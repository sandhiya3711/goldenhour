import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import type {
  ControlRoomUser,
  EmergencyAlert,
  HospitalProfile,
  RiderProfile,
} from '../shared/types.ts';

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, key] = stored.split(':');
  if (!salt || !key) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(key, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export function createDatabase(dbPath?: string): DatabaseSync {
  const resolvedPath =
    dbPath ?? path.join(process.cwd(), 'data', 'goldenhour.sqlite');

  if (resolvedPath !== ':memory:') {
    fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
  }

  const db = new DatabaseSync(resolvedPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS riders (
      id TEXT PRIMARY KEY,
      full_name TEXT NOT NULL,
      mobile_number TEXT NOT NULL UNIQUE,
      emergency_contact_name TEXT NOT NULL,
      emergency_contact_number TEXT NOT NULL,
      blood_group TEXT NOT NULL,
      allergies TEXT NOT NULL,
      medical_info TEXT NOT NULL,
      vehicle_type TEXT NOT NULL,
      sensor_setup_status TEXT NOT NULL DEFAULT 'NOT_STARTED',
      monitoring_active INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS otp_sessions (
      id TEXT PRIMARY KEY,
      mobile_number TEXT NOT NULL,
      code TEXT NOT NULL,
      purpose TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      verified INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS hospitals (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      verified INTEGER NOT NULL DEFAULT 0,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      trauma_level TEXT NOT NULL,
      available_beds INTEGER NOT NULL,
      ambulance_units INTEGER NOT NULL,
      phone TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS control_room_users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      badge_id TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      authorized INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS alerts (
      id TEXT PRIMARY KEY,
      rider_id TEXT NOT NULL,
      rider_name TEXT NOT NULL,
      rider_mobile TEXT NOT NULL,
      vehicle_type TEXT NOT NULL,
      crash_timestamp TEXT NOT NULL,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      accuracy_m REAL,
      impact_force_g REAL NOT NULL,
      vehicle_speed_kmh REAL NOT NULL,
      confidence_score REAL NOT NULL,
      classification TEXT NOT NULL,
      medical_profile_json TEXT NOT NULL,
      emergency_contact_json TEXT NOT NULL,
      status TEXT NOT NULL,
      environment TEXT NOT NULL,
      delivery_confirmed INTEGER NOT NULL DEFAULT 0,
      offline_fallback_used INTEGER NOT NULL DEFAULT 0,
      sms_payload_preview TEXT NOT NULL,
      delivery_receipts_json TEXT NOT NULL,
      assigned_hospital_id TEXT,
      assigned_hospital_name TEXT,
      assigned_ambulance TEXT,
      ambulance_eta_minutes INTEGER,
      hospital_confirmation_status TEXT NOT NULL DEFAULT 'UNASSIGNED',
      hospital_confirmed_at TEXT,
      hospital_confirmation_note TEXT,
      timeline_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);

  // Safe migration for existing SQLite databases created before hospital confirmation fields
  const alertCols = db.prepare(`PRAGMA table_info(alerts)`).all() as { name: string }[];
  const colNames = new Set(alertCols.map((c) => c.name));
  if (!colNames.has('hospital_confirmation_status')) {
    db.exec(`ALTER TABLE alerts ADD COLUMN hospital_confirmation_status TEXT NOT NULL DEFAULT 'UNASSIGNED';`);
  }
  if (!colNames.has('hospital_confirmed_at')) {
    db.exec(`ALTER TABLE alerts ADD COLUMN hospital_confirmed_at TEXT;`);
  }
  if (!colNames.has('hospital_confirmation_note')) {
    db.exec(`ALTER TABLE alerts ADD COLUMN hospital_confirmation_note TEXT;`);
  }

  seedInitialData(db);
  return db;
}

function seedInitialData(db: DatabaseSync): void {
  const existingHospital = db
    .prepare('SELECT id FROM hospitals LIMIT 1')
    .get();

  if (!existingHospital) {
    const insertHospital = db.prepare(`
      INSERT INTO hospitals (
        id, name, email, password_hash, verified, lat, lng,
        trauma_level, available_beds, ambulance_units, phone
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    insertHospital.run(
      'hosp-apollo-01',
      'Apollo Trauma & Emergency Center',
      'er@apollotrauma.local',
      hashPassword('hospital123'),
      1,
      12.9716,
      77.5946,
      'Level I Trauma Center',
      14,
      5,
      '+91-80-4000-1100'
    );

    insertHospital.run(
      'hosp-metro-02',
      'Metro City Emergency Hospital',
      'er@metroemergency.local',
      hashPassword('hospital123'),
      1,
      12.9352,
      77.6245,
      'Level II Trauma Center',
      9,
      3,
      '+91-80-4000-2200'
    );

    insertHospital.run(
      'hosp-pending-03',
      'Sunrise Community Clinic (Pending Verification)',
      'pending@cityclinic.local',
      hashPassword('pending123'),
      0,
      12.985,
      77.55,
      'Primary Urgent Care',
      4,
      1,
      '+91-80-4000-3300'
    );
  }

  // Always ensure isolated Demo Sandbox Hospital exists for accepting demo alerts
  db.prepare(`
    INSERT OR IGNORE INTO hospitals (
      id, name, email, password_hash, verified, lat, lng,
      trauma_level, available_beds, ambulance_units, phone
    ) VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?)
  `).run(
    'demo-hospital',
    'Demo Sandbox Simulated Hospital',
    'demo-hospital@goldenhour.local',
    hashPassword('demo123'),
    12.9716,
    77.5946,
    'Demo Sandbox Training Unit',
    10,
    4,
    'DEMO-SANDBOX-ONLY'
  );

  // Backfill any already-dispatched demo alerts from UNASSIGNED to PENDING_CONFIRMATION so they can be accepted
  db.exec(`
    UPDATE alerts
    SET hospital_confirmation_status = 'PENDING_CONFIRMATION'
    WHERE assigned_hospital_id = 'demo-hospital'
      AND hospital_confirmation_status = 'UNASSIGNED'
      AND status = 'AMBULANCE_DISPATCHED';
  `);

  const existingControl = db
    .prepare('SELECT id FROM control_room_users LIMIT 1')
    .get();

  if (!existingControl) {
    const insertControl = db.prepare(`
      INSERT INTO control_room_users (
        id, name, badge_id, email, password_hash, authorized
      ) VALUES (?, ?, ?, ?, ?, ?)
    `);

    insertControl.run(
      'ctrl-ops-01',
      'Priya Nair (Lead Dispatcher)',
      'GH-OPS-01',
      'dispatch@goldenhour.local',
      hashPassword('control123'),
      1
    );

    insertControl.run(
      'ctrl-trainee-02',
      'Unverified Trainee Account',
      'GH-TRN-09',
      'trainee@goldenhour.local',
      hashPassword('trainee123'),
      0
    );
  }

  const existingRider = db
    .prepare('SELECT id FROM riders LIMIT 1')
    .get();

  if (!existingRider) {
    db.prepare(`
      INSERT INTO riders (
        id, full_name, mobile_number, emergency_contact_name,
        emergency_contact_number, blood_group, allergies, medical_info,
        vehicle_type, sensor_setup_status, monitoring_active, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'rider-demo-01',
      'Aarav Sharma',
      '+919876543210',
      'Meera Sharma (Spouse)',
      '+919811122233',
      'O+',
      'Penicillin',
      'No chronic conditions; wears corrective lenses.',
      'Motorcycle / Scooter',
      'NOT_STARTED',
      0,
      new Date().toISOString()
    );
  }
}

export function mapRiderRow(row: Record<string, unknown>): RiderProfile {
  return {
    id: String(row.id),
    role: 'RIDER',
    fullName: String(row.full_name),
    mobileNumber: String(row.mobile_number),
    emergencyContact: {
      name: String(row.emergency_contact_name),
      number: String(row.emergency_contact_number),
    },
    medicalProfile: {
      bloodGroup: String(row.blood_group) as RiderProfile['medicalProfile']['bloodGroup'],
      allergies: String(row.allergies),
      medicalInfo: String(row.medical_info),
    },
    vehicleType: String(row.vehicle_type) as RiderProfile['vehicleType'],
    sensorSetupStatus: String(row.sensor_setup_status) as RiderProfile['sensorSetupStatus'],
    monitoringActive: Boolean(row.monitoring_active),
    createdAt: String(row.created_at),
  };
}

export function mapHospitalRow(row: Record<string, unknown>): HospitalProfile {
  return {
    id: String(row.id),
    role: 'HOSPITAL',
    name: String(row.name),
    email: String(row.email),
    verified: Boolean(row.verified),
    lat: Number(row.lat),
    lng: Number(row.lng),
    traumaLevel: String(row.trauma_level),
    availableBeds: Number(row.available_beds),
    ambulanceUnits: Number(row.ambulance_units),
    phone: String(row.phone),
  };
}

export function mapControlRoomRow(row: Record<string, unknown>): ControlRoomUser {
  return {
    id: String(row.id),
    role: 'CONTROL_ROOM',
    name: String(row.name),
    badgeId: String(row.badge_id),
    email: String(row.email),
    authorized: Boolean(row.authorized),
  };
}

export function mapAlertRow(row: Record<string, unknown>): EmergencyAlert {
  return {
    id: String(row.id),
    riderId: String(row.rider_id),
    riderName: String(row.rider_name),
    riderMobile: String(row.rider_mobile),
    vehicleType: String(row.vehicle_type) as EmergencyAlert['vehicleType'],
    crashTimestamp: String(row.crash_timestamp),
    coordinates: {
      lat: Number(row.lat),
      lng: Number(row.lng),
      accuracyM: row.accuracy_m !== null && row.accuracy_m !== undefined ? Number(row.accuracy_m) : null,
    },
    impactForceG: Number(row.impact_force_g),
    vehicleSpeedKmh: Number(row.vehicle_speed_kmh),
    confidenceScore: Number(row.confidence_score),
    classification: String(row.classification) as EmergencyAlert['classification'],
    medicalProfile: JSON.parse(String(row.medical_profile_json)),
    emergencyContact: JSON.parse(String(row.emergency_contact_json)),
    status: String(row.status) as EmergencyAlert['status'],
    environment: String(row.environment) as EmergencyAlert['environment'],
    deliveryConfirmed: Boolean(row.delivery_confirmed),
    offlineFallbackUsed: Boolean(row.offline_fallback_used),
    smsPayloadPreview: String(row.sms_payload_preview),
    deliveryReceipts: JSON.parse(String(row.delivery_receipts_json)),
    assignedHospitalId: row.assigned_hospital_id ? String(row.assigned_hospital_id) : null,
    assignedHospitalName: row.assigned_hospital_name ? String(row.assigned_hospital_name) : null,
    assignedAmbulance: row.assigned_ambulance ? String(row.assigned_ambulance) : null,
    ambulanceEtaMinutes:
      row.ambulance_eta_minutes !== null && row.ambulance_eta_minutes !== undefined
        ? Number(row.ambulance_eta_minutes)
        : null,
    hospitalConfirmationStatus: String(
      row.hospital_confirmation_status ?? 'UNASSIGNED'
    ) as EmergencyAlert['hospitalConfirmationStatus'],
    hospitalConfirmedAt: row.hospital_confirmed_at ? String(row.hospital_confirmed_at) : null,
    hospitalConfirmationNote: row.hospital_confirmation_note
      ? String(row.hospital_confirmation_note)
      : null,
    timeline: JSON.parse(String(row.timeline_json)),
  };
}
