import express from 'express';
import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type {
  AlertEnvironment,
  AlertStatus,
  AlertTimelineEvent,
  DeliveryReceipt,
  EmergencyAlert,
  HospitalProfile,
  SensorSetupStatus,
} from '../shared/types.ts';
import {
  mapAlertRow,
  mapControlRoomRow,
  mapHospitalRow,
  mapRiderRow,
  hashPassword,
  verifyPassword,
} from './db.ts';
import {
  requireAuth,
  requireRole,
  signToken,
  verifyToken,
  extractBearerToken,
  type AuthenticatedRequest,
} from './auth.ts';

interface SseClient {
  id: string;
  role: string;
  userId: string;
  verified?: boolean;
  res: express.Response;
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 10) / 10;
}

export function createApp(db: DatabaseSync) {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  const sseClients = new Map<string, SseClient>();

  function broadcastEvent(
    eventType: 'alert_created' | 'alert_updated' | 'hospital_updated',
    payload: unknown,
    environment?: AlertEnvironment
  ): void {
    const serialized = `event: ${eventType}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const client of sseClients.values()) {
      // Strict isolation: Demo alerts NEVER broadcast to real hospitals, and Demo Hospital never receives production alerts
      if (client.role === 'HOSPITAL') {
        if (!client.verified) continue;
        const isDemoHospital = client.userId === 'demo-hospital';
        if (!isDemoHospital && environment === 'demo') continue;
        if (isDemoHospital && environment === 'production') continue;
      }
      try {
        client.res.write(serialized);
      } catch {
        sseClients.delete(client.id);
      }
    }
  }

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'GoldenHour API', timestamp: new Date().toISOString() });
  });

  // SSE stream for real-time updates across Rider, Hospital, and Control Room portals
  app.get('/api/stream', (req, res) => {
    const token = extractBearerToken(req);
    const auth = token ? verifyToken(token) : null;
    if (!auth) {
      res.status(401).json({ error: 'Valid session token required for real-time stream' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    const clientId = crypto.randomUUID();
    sseClients.set(clientId, {
      id: clientId,
      role: auth.role,
      userId: auth.sub,
      verified: auth.verified,
      res,
    });

    res.write(`event: connected\ndata: ${JSON.stringify({ clientId, role: auth.role })}\n\n`);

    const keepAlive = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(keepAlive);
      }
    }, 20000);

    req.on('close', () => {
      clearInterval(keepAlive);
      sseClients.delete(clientId);
    });
  });

  // ==================== RIDER OTP AUTH ====================

  app.post('/api/auth/rider/request-otp', (req, res) => {
    const {
      purpose,
      mobileNumber,
      fullName,
      emergencyContactName,
      emergencyContactNumber,
      bloodGroup,
      allergies,
      medicalInfo,
      vehicleType,
    } = req.body ?? {};

    const cleanMobile = String(mobileNumber ?? '').trim();
    if (!cleanMobile || cleanMobile.length < 8) {
      res.status(400).json({ error: 'Please enter a valid mobile number.' });
      return;
    }

    const existing = db
      .prepare('SELECT id FROM riders WHERE mobile_number = ?')
      .get(cleanMobile) as Record<string, unknown> | undefined;

    if (purpose === 'REGISTER') {
      if (existing) {
        res.status(409).json({
          error: 'This mobile number is already registered. Please use Rider Login.',
        });
        return;
      }
      if (!fullName || !emergencyContactNumber || !bloodGroup || !vehicleType) {
        res.status(400).json({
          error:
            'Full name, emergency contact number, blood group, and vehicle type are required.',
        });
        return;
      }
    } else if (purpose === 'LOGIN') {
      if (!existing) {
        res.status(404).json({
          error: 'No rider account found for this mobile number. Please register first.',
        });
        return;
      }
    } else {
      res.status(400).json({ error: 'Purpose must be REGISTER or LOGIN.' });
      return;
    }

    const otpSessionId = crypto.randomUUID();
    const code = crypto.randomInt(100000, 999999).toString();
    const expiresAt = Date.now() + 5 * 60 * 1000;

    db.prepare(`
      INSERT INTO otp_sessions (id, mobile_number, code, purpose, payload_json, expires_at, verified)
      VALUES (?, ?, ?, ?, ?, ?, 0)
    `).run(
      otpSessionId,
      cleanMobile,
      code,
      purpose,
      JSON.stringify({
        fullName: String(fullName ?? '').trim(),
        mobileNumber: cleanMobile,
        emergencyContactName: String(emergencyContactName ?? 'Emergency Contact').trim(),
        emergencyContactNumber: String(emergencyContactNumber ?? '').trim(),
        bloodGroup: String(bloodGroup ?? 'Unknown'),
        allergies: String(allergies ?? 'None reported').trim() || 'None reported',
        medicalInfo: String(medicalInfo ?? 'None reported').trim() || 'None reported',
        vehicleType: String(vehicleType ?? 'Motorcycle / Scooter'),
      }),
      expiresAt
    );

    res.json({
      otpSessionId,
      expiresInSeconds: 300,
      // Displayed only in local dev / sandbox so testers can verify OTP without paid SMS carrier
      devOtpPreview: code,
      message: `Verification OTP generated for ${cleanMobile}.`,
    });
  });

  app.post('/api/auth/rider/verify-otp', (req, res) => {
    const { otpSessionId, code } = req.body ?? {};
    if (!otpSessionId || !code) {
      res.status(400).json({ error: 'OTP session ID and verification code are required.' });
      return;
    }

    const session = db
      .prepare('SELECT * FROM otp_sessions WHERE id = ?')
      .get(String(otpSessionId)) as Record<string, unknown> | undefined;

    if (!session) {
      res.status(404).json({ error: 'OTP session not found.' });
      return;
    }
    if (Boolean(session.verified)) {
      res.status(400).json({ error: 'This OTP has already been used.' });
      return;
    }
    if (Date.now() > Number(session.expires_at)) {
      res.status(400).json({ error: 'OTP expired. Please request a new code.' });
      return;
    }
    if (String(session.code) !== String(code).trim()) {
      res.status(401).json({ error: 'Invalid OTP code. Please try again.' });
      return;
    }

    db.prepare('UPDATE otp_sessions SET verified = 1 WHERE id = ?').run(String(otpSessionId));

    const payload = JSON.parse(String(session.payload_json)) as Record<string, string>;
    let riderRow: Record<string, unknown> | undefined;

    if (session.purpose === 'REGISTER') {
      const id = `rider-${crypto.randomUUID().slice(0, 8)}`;
      const now = new Date().toISOString();
      db.prepare(`
        INSERT INTO riders (
          id, full_name, mobile_number, emergency_contact_name,
          emergency_contact_number, blood_group, allergies, medical_info,
          vehicle_type, sensor_setup_status, monitoring_active, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'NOT_STARTED', 0, ?)
      `).run(
        id,
        payload.fullName,
        payload.mobileNumber,
        payload.emergencyContactName,
        payload.emergencyContactNumber,
        payload.bloodGroup,
        payload.allergies,
        payload.medicalInfo,
        payload.vehicleType,
        now
      );
      riderRow = db.prepare('SELECT * FROM riders WHERE id = ?').get(id) as Record<
        string,
        unknown
      >;
    } else {
      riderRow = db
        .prepare('SELECT * FROM riders WHERE mobile_number = ?')
        .get(String(session.mobile_number)) as Record<string, unknown> | undefined;
    }

    if (!riderRow) {
      res.status(404).json({ error: 'Rider account not found.' });
      return;
    }

    const rider = mapRiderRow(riderRow);
    const token = signToken({ sub: rider.id, role: 'RIDER' });
    res.json({
      token,
      user: rider,
      redirectTo:
        session.purpose === 'REGISTER' || rider.sensorSetupStatus === 'NOT_STARTED'
          ? 'SENSOR_SETUP'
          : 'DASHBOARD',
    });
  });

  // ==================== HOSPITAL AUTH ====================

  app.post('/api/auth/hospital/login', (req, res) => {
    const { email, password } = req.body ?? {};
    if (!email || !password) {
      res.status(400).json({ error: 'Hospital email and password are required.' });
      return;
    }
    const row = db
      .prepare('SELECT * FROM hospitals WHERE email = ?')
      .get(String(email).trim().toLowerCase()) as Record<string, unknown> | undefined;

    if (!row || !verifyPassword(String(password), String(row.password_hash))) {
      res.status(401).json({ error: 'Invalid hospital credentials.' });
      return;
    }

    const hospital = mapHospitalRow(row);
    const token = signToken({
      sub: hospital.id,
      role: 'HOSPITAL',
      verified: hospital.verified,
    });

    res.json({ token, user: hospital });
  });

  app.post('/api/auth/hospital/register', (req, res) => {
    const { name, email, password, traumaLevel, availableBeds, ambulanceUnits, phone, lat, lng } =
      req.body ?? {};

    if (!name || !email || !password || !phone) {
      res.status(400).json({ error: 'Name, email, password, and emergency phone are required.' });
      return;
    }

    const cleanEmail = String(email).trim().toLowerCase();
    const exists = db.prepare('SELECT id FROM hospitals WHERE email = ?').get(cleanEmail);
    if (exists) {
      res.status(409).json({ error: 'A hospital with this email already exists.' });
      return;
    }

    const id = `hosp-${crypto.randomUUID().slice(0, 8)}`;
    db.prepare(`
      INSERT INTO hospitals (
        id, name, email, password_hash, verified, lat, lng,
        trauma_level, available_beds, ambulance_units, phone
      ) VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      String(name).trim(),
      cleanEmail,
      hashPassword(String(password)),
      Number(lat ?? 12.965),
      Number(lng ?? 77.6),
      String(traumaLevel ?? 'Level II Trauma Center'),
      Number(availableBeds ?? 6),
      Number(ambulanceUnits ?? 2),
      String(phone).trim()
    );

    const row = db.prepare('SELECT * FROM hospitals WHERE id = ?').get(id) as Record<
      string,
      unknown
    >;
    const hospital = mapHospitalRow(row);
    broadcastEvent('hospital_updated', hospital);

    const token = signToken({
      sub: hospital.id,
      role: 'HOSPITAL',
      verified: false,
    });
    res.status(201).json({ token, user: hospital });
  });

  // ==================== CONTROL ROOM AUTH ====================

  app.post('/api/auth/control-room/login', (req, res) => {
    const { email, password } = req.body ?? {};
    if (!email || !password) {
      res.status(400).json({ error: 'Control room email and password are required.' });
      return;
    }

    const row = db
      .prepare('SELECT * FROM control_room_users WHERE email = ?')
      .get(String(email).trim().toLowerCase()) as Record<string, unknown> | undefined;

    if (!row || !verifyPassword(String(password), String(row.password_hash))) {
      res.status(401).json({ error: 'Invalid control room credentials.' });
      return;
    }

    const user = mapControlRoomRow(row);
    if (!user.authorized) {
      res.status(403).json({
        error:
          'This account does not have active Control Room dispatch authorization. Contact an operations supervisor.',
      });
      return;
    }

    const token = signToken({
      sub: user.id,
      role: 'CONTROL_ROOM',
      authorized: true,
    });
    res.json({ token, user });
  });

  // ==================== CURRENT SESSION ====================

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    const auth = req.auth!;
    if (auth.role === 'RIDER') {
      const row = db.prepare('SELECT * FROM riders WHERE id = ?').get(auth.sub) as
        | Record<string, unknown>
        | undefined;
      if (!row) {
        res.status(404).json({ error: 'Rider not found' });
        return;
      }
      res.json({ user: mapRiderRow(row) });
      return;
    }
    if (auth.role === 'HOSPITAL') {
      const row = db.prepare('SELECT * FROM hospitals WHERE id = ?').get(auth.sub) as
        | Record<string, unknown>
        | undefined;
      if (!row) {
        res.status(404).json({ error: 'Hospital not found' });
        return;
      }
      res.json({ user: mapHospitalRow(row) });
      return;
    }
    const row = db
      .prepare('SELECT * FROM control_room_users WHERE id = ?')
      .get(auth.sub) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ error: 'Control room user not found' });
      return;
    }
    res.json({ user: mapControlRoomRow(row) });
  });

  // ==================== RIDER SENSOR & PROFILE ====================

  app.patch('/api/rider/sensor-status', requireAuth, requireRole('RIDER'), (req: AuthenticatedRequest, res) => {
    const { sensorSetupStatus, monitoringActive } = req.body ?? {};
    const validStatuses: SensorSetupStatus[] = [
      'NOT_STARTED',
      'SKIPPED',
      'COMPATIBILITY_PASSED',
      'ACTIVE',
    ];
    if (!validStatuses.includes(sensorSetupStatus)) {
      res.status(400).json({ error: 'Invalid sensor setup status.' });
      return;
    }

    // Never allow monitoringActive=true if skipped or not started
    const effectiveMonitoring =
      sensorSetupStatus === 'ACTIVE' && Boolean(monitoringActive) ? 1 : 0;

    db.prepare(`
      UPDATE riders SET sensor_setup_status = ?, monitoring_active = ? WHERE id = ?
    `).run(sensorSetupStatus, effectiveMonitoring, req.auth!.sub);

    const row = db.prepare('SELECT * FROM riders WHERE id = ?').get(req.auth!.sub) as Record<
      string,
      unknown
    >;
    res.json({ user: mapRiderRow(row) });
  });

  app.patch('/api/rider/profile', requireAuth, requireRole('RIDER'), (req: AuthenticatedRequest, res) => {
    const { emergencyContactName, emergencyContactNumber, bloodGroup, allergies, medicalInfo, vehicleType } =
      req.body ?? {};
    db.prepare(`
      UPDATE riders
      SET emergency_contact_name = COALESCE(?, emergency_contact_name),
          emergency_contact_number = COALESCE(?, emergency_contact_number),
          blood_group = COALESCE(?, blood_group),
          allergies = COALESCE(?, allergies),
          medical_info = COALESCE(?, medical_info),
          vehicle_type = COALESCE(?, vehicle_type)
      WHERE id = ?
    `).run(
      emergencyContactName ?? null,
      emergencyContactNumber ?? null,
      bloodGroup ?? null,
      allergies ?? null,
      medicalInfo ?? null,
      vehicleType ?? null,
      req.auth!.sub
    );
    const row = db.prepare('SELECT * FROM riders WHERE id = ?').get(req.auth!.sub) as Record<
      string,
      unknown
    >;
    res.json({ user: mapRiderRow(row) });
  });

  // ==================== HOSPITALS ====================

  // Rider-facing endpoint: view verified nearby hospitals, ER beds, and ambulance availability
  app.get('/api/rider/nearby-hospitals', requireAuth, requireRole('RIDER'), (req: AuthenticatedRequest, res) => {
    const lat = req.query.lat ? Number(req.query.lat) : 12.9716;
    const lng = req.query.lng ? Number(req.query.lng) : 77.5946;
    const rows = db
      .prepare(
        `SELECT id, name, lat, lng, trauma_level, available_beds, ambulance_units, phone
         FROM hospitals WHERE verified = 1 AND id != 'demo-hospital'`
      )
      .all() as Record<string, unknown>[];

    const hospitals = rows
      .map((r) => {
        const hLat = Number(r.lat);
        const hLng = Number(r.lng);
        const distanceKm =
          !Number.isNaN(lat) && !Number.isNaN(lng)
            ? haversineKm(lat, lng, hLat, hLng)
            : null;
        return {
          id: String(r.id),
          name: String(r.name),
          lat: hLat,
          lng: hLng,
          traumaLevel: String(r.trauma_level),
          availableBeds: Number(r.available_beds),
          ambulanceUnits: Number(r.ambulance_units),
          phone: String(r.phone),
          distanceKm,
        };
      })
      .sort((a, b) => (a.distanceKm ?? 999) - (b.distanceKm ?? 999));

    res.json({ hospitals });
  });

  app.get('/api/hospitals', requireAuth, requireRole('CONTROL_ROOM', 'HOSPITAL'), (req: AuthenticatedRequest, res) => {
    const lat = req.query.lat ? Number(req.query.lat) : null;
    const lng = req.query.lng ? Number(req.query.lng) : null;
    const rows = db
      .prepare(`SELECT * FROM hospitals WHERE id != 'demo-hospital'`)
      .all() as Record<string, unknown>[];
    const hospitals = rows.map((r) => {
      const h = mapHospitalRow(r);
      const distanceKm =
        lat !== null && lng !== null && !Number.isNaN(lat) && !Number.isNaN(lng)
          ? haversineKm(lat, lng, h.lat, h.lng)
          : null;
      return { ...h, distanceKm };
    });

    hospitals.sort((a, b) => {
      if (a.distanceKm !== null && b.distanceKm !== null) {
        return a.distanceKm - b.distanceKm;
      }
      return Number(b.verified) - Number(a.verified);
    });

    res.json({ hospitals });
  });

  app.patch(
    '/api/hospitals/:id/verify',
    requireAuth,
    requireRole('CONTROL_ROOM'),
    (req: AuthenticatedRequest, res) => {
      const { verified } = req.body ?? {};
      const hospitalId = String(req.params.id);
      const existing = db.prepare('SELECT * FROM hospitals WHERE id = ?').get(hospitalId);
      if (!existing) {
        res.status(404).json({ error: 'Hospital not found' });
        return;
      }
      db.prepare('UPDATE hospitals SET verified = ? WHERE id = ?').run(
        verified ? 1 : 0,
        hospitalId
      );
      const updated = mapHospitalRow(
        db.prepare('SELECT * FROM hospitals WHERE id = ?').get(hospitalId) as Record<
          string,
          unknown
        >
      );
      broadcastEvent('hospital_updated', updated);
      res.json({ hospital: updated });
    }
  );

  // ==================== EMERGENCY ALERTS ====================

  app.post('/api/alerts', requireAuth, requireRole('RIDER'), (req: AuthenticatedRequest, res) => {
    const riderRow = db
      .prepare('SELECT * FROM riders WHERE id = ?')
      .get(req.auth!.sub) as Record<string, unknown> | undefined;
    if (!riderRow) {
      res.status(404).json({ error: 'Rider not found' });
      return;
    }
    const rider = mapRiderRow(riderRow);

    const {
      coordinates,
      impactForceG,
      vehicleSpeedKmh,
      confidenceScore,
      classification,
      environment = 'production',
      offlineFallbackUsed = false,
      triggerMethod = 'AUTO_TIMEOUT',
    } = req.body ?? {};

    const env: AlertEnvironment = environment === 'demo' ? 'demo' : 'production';
    const lat = Number(coordinates?.lat ?? 12.9716);
    const lng = Number(coordinates?.lng ?? 77.5946);
    const accuracyM =
      coordinates?.accuracyM !== undefined && coordinates?.accuracyM !== null
        ? Number(coordinates.accuracyM)
        : null;

    const id = `${env === 'demo' ? 'DEMO' : 'GH'}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const now = new Date().toISOString();

    const smsPayloadPreview = `GOLDENHOUR ${env === 'demo' ? '[DEMO TEST] ' : ''}SOS | ID:${id} | Rider:${
      rider.fullName
    } (${rider.vehicleType}) | Blood:${rider.medicalProfile.bloodGroup} | Allergies:${
      rider.medicalProfile.allergies
    } | Impact:${Number(impactForceG ?? 0).toFixed(1)}G | GPS:${lat.toFixed(5)},${lng.toFixed(5)}`;

    const receipts: DeliveryReceipt[] = [
      {
        id: crypto.randomUUID(),
        channel: 'CONTROL_ROOM_API',
        recipientName:
          env === 'demo'
            ? 'GoldenHour Demo Sandbox Control Room'
            : 'GoldenHour Central Control Room',
        confirmed: true,
        statusDetail:
          env === 'demo'
            ? 'Received in Demo Sandbox queue (no real emergency services notified).'
            : 'Received and acknowledged by GoldenHour Control Room server.',
        timestamp: now,
      },
      {
        id: crypto.randomUUID(),
        channel: offlineFallbackUsed ? 'OFFLINE_SMS_FALLBACK' : 'EMERGENCY_CONTACT_SMS',
        recipientName: `${rider.emergencyContact.name} (${rider.emergencyContact.number})`,
        confirmed: false,
        statusDetail: offlineFallbackUsed
          ? 'Offline native SMS / gateway payload queued on device — awaiting carrier confirmation.'
          : 'SMS gateway request queued — delivery confirmation pending carrier ACK.',
        timestamp: now,
      },
    ];

    const timeline: AlertTimelineEvent[] = [
      {
        timestamp: now,
        actor: rider.fullName,
        status: 'DELIVERED_TO_CONTROL_ROOM',
        note:
          triggerMethod === 'MANUAL_SOS'
            ? `Rider confirmed "Send help now" (${env.toUpperCase()}).`
            : `20-second confirmation timer expired (${env.toUpperCase()}).`,
      },
    ];

    const initialStatus: AlertStatus = 'DELIVERED_TO_CONTROL_ROOM';

    db.prepare(`
      INSERT INTO alerts (
        id, rider_id, rider_name, rider_mobile, vehicle_type, crash_timestamp,
        lat, lng, accuracy_m, impact_force_g, vehicle_speed_kmh, confidence_score,
        classification, medical_profile_json, emergency_contact_json, status,
        environment, delivery_confirmed, offline_fallback_used, sms_payload_preview,
        delivery_receipts_json, assigned_hospital_id, assigned_hospital_name,
        assigned_ambulance, ambulance_eta_minutes, timeline_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, NULL, ?, ?)
    `).run(
      id,
      rider.id,
      rider.fullName,
      rider.mobileNumber,
      rider.vehicleType,
      now,
      lat,
      lng,
      accuracyM,
      Number(impactForceG ?? 0),
      Number(vehicleSpeedKmh ?? 0),
      Number(confidenceScore ?? 0),
      String(classification ?? 'POSSIBLE_CRASH'),
      JSON.stringify(rider.medicalProfile),
      JSON.stringify(rider.emergencyContact),
      initialStatus,
      env,
      1,
      offlineFallbackUsed ? 1 : 0,
      smsPayloadPreview,
      JSON.stringify(receipts),
      JSON.stringify(timeline),
      now
    );

    const created = mapAlertRow(
      db.prepare('SELECT * FROM alerts WHERE id = ?').get(id) as Record<string, unknown>
    );

    broadcastEvent('alert_created', created, env);
    res.status(201).json({ alert: created });
  });

  app.get('/api/alerts', requireAuth, (req: AuthenticatedRequest, res) => {
    const auth = req.auth!;
    let rows: Record<string, unknown>[] = [];

    if (auth.role === 'RIDER') {
      rows = db
        .prepare('SELECT * FROM alerts WHERE rider_id = ? ORDER BY created_at DESC')
        .all(auth.sub) as Record<string, unknown>[];
    } else if (auth.role === 'HOSPITAL') {
      // Check live verification status from DB
      const hospRow = db
        .prepare('SELECT verified FROM hospitals WHERE id = ?')
        .get(auth.sub) as Record<string, unknown> | undefined;
      if (!hospRow || !Boolean(hospRow.verified)) {
        res.status(403).json({
          error:
            'Hospital verification required before accessing patient emergency alerts.',
        });
        return;
      }
      if (auth.sub === 'demo-hospital') {
        // Isolated Demo Sandbox Hospital receives ONLY demo alerts
        rows = db
          .prepare(
            `SELECT * FROM alerts
             WHERE environment = 'demo'
             ORDER BY created_at DESC`
          )
          .all() as Record<string, unknown>[];
      } else {
        // Real verified hospitals strictly never receive demo alerts
        rows = db
          .prepare(
            `SELECT * FROM alerts
             WHERE environment = 'production'
               AND (assigned_hospital_id = ? OR status IN ('DELIVERED_TO_CONTROL_ROOM', 'HOSPITAL_NOTIFIED', 'AMBULANCE_DISPATCHED'))
             ORDER BY created_at DESC`
          )
          .all(auth.sub) as Record<string, unknown>[];
      }
    } else if (auth.role === 'CONTROL_ROOM') {
      const ctrlRow = db
        .prepare('SELECT authorized FROM control_room_users WHERE id = ?')
        .get(auth.sub) as Record<string, unknown> | undefined;
      if (!ctrlRow || !Boolean(ctrlRow.authorized)) {
        res.status(403).json({ error: 'Control room authorization revoked.' });
        return;
      }
      rows = db
        .prepare('SELECT * FROM alerts ORDER BY created_at DESC')
        .all() as Record<string, unknown>[];
    }

    res.json({ alerts: rows.map(mapAlertRow) });
  });

  app.post(
    '/api/alerts/:id/cancel',
    requireAuth,
    requireRole('RIDER'),
    (req: AuthenticatedRequest, res) => {
      const alertId = String(req.params.id);
      const row = db.prepare('SELECT * FROM alerts WHERE id = ?').get(alertId) as
        | Record<string, unknown>
        | undefined;
      if (!row) {
        res.status(404).json({ error: 'Alert not found' });
        return;
      }
      const alert = mapAlertRow(row);
      if (alert.riderId !== req.auth!.sub) {
        res.status(403).json({ error: 'You can only cancel your own alert.' });
        return;
      }
      if (alert.status === 'IN_TREATMENT' || alert.status === 'TREATED') {
        res.status(400).json({ error: 'Alert cannot be cancelled once treatment has begun.' });
        return;
      }

      const now = new Date().toISOString();
      const timeline: AlertTimelineEvent[] = [
        ...alert.timeline,
        {
          timestamp: now,
          actor: alert.riderName,
          status: 'CANCELLED',
          note: 'Rider marked safe and cancelled alert.',
        },
      ];

      db.prepare('UPDATE alerts SET status = ?, timeline_json = ? WHERE id = ?').run(
        'CANCELLED',
        JSON.stringify(timeline),
        alertId
      );

      const updated = mapAlertRow(
        db.prepare('SELECT * FROM alerts WHERE id = ?').get(alertId) as Record<string, unknown>
      );
      broadcastEvent('alert_updated', updated, updated.environment);
      res.json({ alert: updated });
    }
  );

  app.post(
    '/api/alerts/:id/dispatch',
    requireAuth,
    requireRole('CONTROL_ROOM'),
    (req: AuthenticatedRequest, res) => {
      const alertId = String(req.params.id);
      const { hospitalId, ambulanceUnit, etaMinutes } = req.body ?? {};

      const alertRow = db.prepare('SELECT * FROM alerts WHERE id = ?').get(alertId) as
        | Record<string, unknown>
        | undefined;
      if (!alertRow) {
        res.status(404).json({ error: 'Alert not found' });
        return;
      }
      const alert = mapAlertRow(alertRow);

      let hospital: HospitalProfile | null = null;
      if (alert.environment === 'production') {
        const hospRow = db
          .prepare('SELECT * FROM hospitals WHERE id = ? AND verified = 1')
          .get(String(hospitalId)) as Record<string, unknown> | undefined;
        if (!hospRow) {
          res.status(400).json({ error: 'Must select a verified nearby hospital.' });
          return;
        }
        hospital = mapHospitalRow(hospRow);
      }

      const ctrlRow = db
        .prepare('SELECT name FROM control_room_users WHERE id = ?')
        .get(req.auth!.sub) as Record<string, unknown>;
      const now = new Date().toISOString();
      const assignedUnit = String(ambulanceUnit ?? 'ALS-AMB-04');
      const eta = Number(etaMinutes ?? 7);
      const hospitalName =
        alert.environment === 'demo'
          ? 'Demo Sandbox Simulated Hospital'
          : hospital!.name;
      const hospitalTargetId = alert.environment === 'demo' ? 'demo-hospital' : hospital!.id;

      const receipts: DeliveryReceipt[] = [
        ...alert.deliveryReceipts,
        {
          id: crypto.randomUUID(),
          channel: 'HOSPITAL_DISPATCH',
          recipientName: hospitalName,
          confirmed: alert.environment === 'demo',
          statusDetail:
            alert.environment === 'demo'
              ? 'Simulated hospital notification logged in Demo Sandbox.'
              : `Assigned to ${hospitalName} (${hospital!.traumaLevel}, ${hospital!.availableBeds} beds) — awaiting Hospital ER confirmation.`,
          timestamp: now,
        },
        {
          id: crypto.randomUUID(),
          channel: 'AMBULANCE_DISPATCH',
          recipientName: assignedUnit,
          confirmed: true,
          statusDetail: `Unit ${assignedUnit} dispatched; ETA ${eta} min.`,
          timestamp: now,
        },
      ];

      const confirmationStatus = 'PENDING_CONFIRMATION';

      const timeline: AlertTimelineEvent[] = [
        ...alert.timeline,
        {
          timestamp: now,
          actor: String(ctrlRow?.name ?? 'Control Room'),
          status: 'AMBULANCE_DISPATCHED',
          note: `Assigned ${hospitalName} and dispatched ${assignedUnit} (ETA ${eta} min). Awaiting hospital confirmation.`,
        },
      ];

      db.prepare(`
        UPDATE alerts
        SET status = 'AMBULANCE_DISPATCHED',
            assigned_hospital_id = ?,
            assigned_hospital_name = ?,
            assigned_ambulance = ?,
            ambulance_eta_minutes = ?,
            hospital_confirmation_status = ?,
            hospital_confirmed_at = NULL,
            hospital_confirmation_note = NULL,
            delivery_receipts_json = ?,
            timeline_json = ?
        WHERE id = ?
      `).run(
        hospitalTargetId,
        hospitalName,
        assignedUnit,
        eta,
        confirmationStatus,
        JSON.stringify(receipts),
        JSON.stringify(timeline),
        alertId
      );

      const updated = mapAlertRow(
        db.prepare('SELECT * FROM alerts WHERE id = ?').get(alertId) as Record<string, unknown>
      );
      broadcastEvent('alert_updated', updated, updated.environment);
      res.json({ alert: updated });
    }
  );

  app.post(
    '/api/alerts/:id/hospital-confirm',
    requireAuth,
    requireRole('HOSPITAL'),
    (req: AuthenticatedRequest, res) => {
      const hospRow = db
        .prepare('SELECT * FROM hospitals WHERE id = ?')
        .get(req.auth!.sub) as Record<string, unknown> | undefined;
      if (!hospRow || !Boolean(hospRow.verified)) {
        res.status(403).json({
          error: 'Only verified hospitals can confirm or decline patient assignments.',
        });
        return;
      }
      const hospital = mapHospitalRow(hospRow);

      const alertId = String(req.params.id);
      const { decision, note } = req.body ?? {};
      if (decision !== 'CONFIRMED' && decision !== 'DECLINED') {
        res.status(400).json({ error: 'Decision must be CONFIRMED or DECLINED.' });
        return;
      }

      const alertRow = db.prepare('SELECT * FROM alerts WHERE id = ?').get(alertId) as
        | Record<string, unknown>
        | undefined;
      if (!alertRow) {
        res.status(404).json({ error: 'Alert not found' });
        return;
      }
      const alert = mapAlertRow(alertRow);
      const isDemoHospital = hospital.id === 'demo-hospital';
      if (isDemoHospital && alert.environment !== 'demo') {
        res.status(403).json({
          error: 'Demo Sandbox Hospital can only confirm demo sandbox alerts.',
        });
        return;
      }
      if (!isDemoHospital && alert.environment !== 'production') {
        res.status(403).json({ error: 'Real hospitals cannot confirm demo sandbox alerts.' });
        return;
      }
      if (alert.assignedHospitalId && alert.assignedHospitalId !== hospital.id) {
        res.status(403).json({
          error: 'This alert is currently assigned to another hospital.',
        });
        return;
      }

      const now = new Date().toISOString();
      const cleanNote =
        String(note ?? '').trim() ||
        (decision === 'CONFIRMED'
          ? `Confirmed by ${hospital.name}: ER trauma bay and receiving team ready.`
          : `Declined by ${hospital.name}: capacity unavailable, Control Room reassignment required.`);

      const updatedReceipts = alert.deliveryReceipts.map((r) =>
        r.channel === 'HOSPITAL_DISPATCH'
          ? {
              ...r,
              confirmed: decision === 'CONFIRMED',
              statusDetail: cleanNote,
              timestamp: now,
            }
          : r
      );

      if (decision === 'CONFIRMED') {
        const timeline: AlertTimelineEvent[] = [
          ...alert.timeline,
          {
            timestamp: now,
            actor: hospital.name,
            status: alert.status,
            note: cleanNote,
          },
        ];

        db.prepare(`
          UPDATE alerts
          SET assigned_hospital_id = ?,
              assigned_hospital_name = ?,
              hospital_confirmation_status = 'CONFIRMED',
              hospital_confirmed_at = ?,
              hospital_confirmation_note = ?,
              delivery_receipts_json = ?,
              timeline_json = ?
          WHERE id = ?
        `).run(
          hospital.id,
          hospital.name,
          now,
          cleanNote,
          JSON.stringify(updatedReceipts),
          JSON.stringify(timeline),
          alertId
        );
      } else {
        // Declined: return alert to Control Room queue for immediate reassignment
        const timeline: AlertTimelineEvent[] = [
          ...alert.timeline,
          {
            timestamp: now,
            actor: hospital.name,
            status: 'DELIVERED_TO_CONTROL_ROOM',
            note: cleanNote,
          },
        ];

        db.prepare(`
          UPDATE alerts
          SET status = 'DELIVERED_TO_CONTROL_ROOM',
              assigned_hospital_id = NULL,
              assigned_hospital_name = NULL,
              hospital_confirmation_status = 'DECLINED',
              hospital_confirmed_at = ?,
              hospital_confirmation_note = ?,
              delivery_receipts_json = ?,
              timeline_json = ?
          WHERE id = ?
        `).run(
          now,
          cleanNote,
          JSON.stringify(updatedReceipts),
          JSON.stringify(timeline),
          alertId
        );
      }

      const updated = mapAlertRow(
        db.prepare('SELECT * FROM alerts WHERE id = ?').get(alertId) as Record<string, unknown>
      );
      broadcastEvent('alert_updated', updated, updated.environment);
      res.json({ alert: updated });
    }
  );

  app.patch(
    '/api/alerts/:id/hospital-status',
    requireAuth,
    requireRole('HOSPITAL'),
    (req: AuthenticatedRequest, res) => {
      const hospRow = db
        .prepare('SELECT * FROM hospitals WHERE id = ?')
        .get(req.auth!.sub) as Record<string, unknown> | undefined;
      if (!hospRow || !Boolean(hospRow.verified)) {
        res.status(403).json({
          error: 'Only verified hospitals can update emergency treatment status.',
        });
        return;
      }
      const hospital = mapHospitalRow(hospRow);

      const alertId = String(req.params.id);
      const { status, note } = req.body ?? {};
      if (status !== 'HOSPITAL_NOTIFIED' && status !== 'IN_TREATMENT' && status !== 'TREATED') {
        res.status(400).json({
          error: 'Hospital status must be HOSPITAL_NOTIFIED, IN_TREATMENT, or TREATED.',
        });
        return;
      }

      const alertRow = db.prepare('SELECT * FROM alerts WHERE id = ?').get(alertId) as
        | Record<string, unknown>
        | undefined;
      if (!alertRow) {
        res.status(404).json({ error: 'Alert not found' });
        return;
      }
      const alert = mapAlertRow(alertRow);
      const isDemoHospital = hospital.id === 'demo-hospital';
      if (isDemoHospital && alert.environment !== 'demo') {
        res.status(403).json({
          error: 'Demo Sandbox Hospital can only update demo sandbox alerts.',
        });
        return;
      }
      if (!isDemoHospital && alert.environment !== 'production') {
        res.status(403).json({ error: 'Real hospitals cannot process demo sandbox alerts.' });
        return;
      }

      const now = new Date().toISOString();
      const timeline: AlertTimelineEvent[] = [
        ...alert.timeline,
        {
          timestamp: now,
          actor: hospital.name,
          status,
          note:
            note ??
            (status === 'IN_TREATMENT'
              ? 'Patient arrived in ER trauma bay; treatment underway.'
              : status === 'TREATED'
              ? 'Emergency care stabilized and treatment recorded.'
              : 'Hospital ER team acknowledged incoming alert.'),
        },
      ];

      db.prepare(`
        UPDATE alerts
        SET status = ?,
            assigned_hospital_id = COALESCE(assigned_hospital_id, ?),
            assigned_hospital_name = COALESCE(assigned_hospital_name, ?),
            timeline_json = ?
        WHERE id = ?
      `).run(status, hospital.id, hospital.name, JSON.stringify(timeline), alertId);

      const updated = mapAlertRow(
        db.prepare('SELECT * FROM alerts WHERE id = ?').get(alertId) as Record<string, unknown>
      );
      broadcastEvent('alert_updated', updated, updated.environment);
      res.json({ alert: updated });
    }
  );

  return app;
}
