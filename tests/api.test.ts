import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createDatabase } from '../server/db.ts';
import { createApp } from '../server/app.ts';

let server: http.Server;
let baseUrl: string;

before(async () => {
  const db = createDatabase(':memory:');
  const app = createApp(db);
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr && typeof addr === 'object') {
        baseUrl = `http://127.0.0.1:${addr.port}`;
      }
      resolve();
    });
  });
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

async function jsonReq(path: string, method = 'GET', body?: unknown, token?: string) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  return { status: res.status, data };
}

describe('GoldenHour RBAC, Onboarding & Alert Workflow API', () => {
  it('completes rider OTP registration -> sensor setup -> emergency alert -> control room dispatch -> hospital treatment', async () => {
    // 1. Register Rider via OTP
    const otpReq = await jsonReq('/api/auth/rider/request-otp', 'POST', {
      purpose: 'REGISTER',
      mobileNumber: '+919900112233',
      fullName: 'Vikram Rao',
      emergencyContactName: 'Sita Rao',
      emergencyContactNumber: '+919900112244',
      bloodGroup: 'B+',
      allergies: 'None',
      medicalInfo: 'Healthy',
      vehicleType: 'Motorcycle / Scooter',
    });
    assert.equal(otpReq.status, 200);
    assert.ok(otpReq.data.devOtpPreview);

    const verify = await jsonReq('/api/auth/rider/verify-otp', 'POST', {
      otpSessionId: otpReq.data.otpSessionId,
      code: otpReq.data.devOtpPreview,
    });
    assert.equal(verify.status, 200);
    assert.equal(verify.data.redirectTo, 'SENSOR_SETUP');
    const riderToken = verify.data.token as string;

    // 2. Skip sensors enforces monitoringActive = false
    const skipRes = await jsonReq(
      '/api/rider/sensor-status',
      'PATCH',
      { sensorSetupStatus: 'SKIPPED', monitoringActive: true },
      riderToken
    );
    assert.equal(skipRes.status, 200);
    assert.equal(skipRes.data.user.monitoringActive, false);

    // 3. Activate sensors properly
    const activeRes = await jsonReq(
      '/api/rider/sensor-status',
      'PATCH',
      { sensorSetupStatus: 'ACTIVE', monitoringActive: true },
      riderToken
    );
    assert.equal(activeRes.status, 200);
    assert.equal(activeRes.data.user.monitoringActive, true);

    // 3b. Rider checks nearby verified hospitals and ambulance availability
    const nearbyRes = await jsonReq(
      '/api/rider/nearby-hospitals?lat=12.9716&lng=77.5946',
      'GET',
      undefined,
      riderToken
    );
    assert.equal(nearbyRes.status, 200);
    assert.equal(nearbyRes.data.hospitals.length, 2);
    assert.ok(nearbyRes.data.hospitals[0].availableBeds > 0);
    assert.ok(nearbyRes.data.hospitals[0].ambulanceUnits > 0);

    // 4. Rider generates production emergency alert AND a demo alert
    const prodAlert = await jsonReq(
      '/api/alerts',
      'POST',
      {
        coordinates: { lat: 12.9716, lng: 77.5946, accuracyM: 8 },
        impactForceG: 4.1,
        vehicleSpeedKmh: 52,
        confidenceScore: 89,
        classification: 'POSSIBLE_CRASH',
        environment: 'production',
        offlineFallbackUsed: false,
        triggerMethod: 'AUTO_TIMEOUT',
      },
      riderToken
    );
    assert.equal(prodAlert.status, 201);

    const demoAlert = await jsonReq(
      '/api/alerts',
      'POST',
      {
        coordinates: { lat: 12.9716, lng: 77.5946, accuracyM: 8 },
        impactForceG: 4.0,
        vehicleSpeedKmh: 54,
        confidenceScore: 86,
        classification: 'POSSIBLE_CRASH',
        environment: 'demo',
        offlineFallbackUsed: false,
        triggerMethod: 'MANUAL_SOS',
      },
      riderToken
    );
    assert.equal(demoAlert.status, 201);

    // 5. Unverified hospital is blocked (403) from viewing alerts
    const unverifiedLogin = await jsonReq('/api/auth/hospital/login', 'POST', {
      email: 'pending@cityclinic.local',
      password: 'pending123',
    });
    assert.equal(unverifiedLogin.status, 200);
    assert.equal(unverifiedLogin.data.user.verified, false);

    const blockedAlerts = await jsonReq(
      '/api/alerts',
      'GET',
      undefined,
      unverifiedLogin.data.token
    );
    assert.equal(blockedAlerts.status, 403);

    // 6. Unauthorized control room user is blocked (403) on login
    const unauthorizedCtrl = await jsonReq('/api/auth/control-room/login', 'POST', {
      email: 'trainee@goldenhour.local',
      password: 'trainee123',
    });
    assert.equal(unauthorizedCtrl.status, 403);

    // 7. Authorized Control Room dispatches verified hospital & ambulance
    const ctrlLogin = await jsonReq('/api/auth/control-room/login', 'POST', {
      email: 'dispatch@goldenhour.local',
      password: 'control123',
    });
    assert.equal(ctrlLogin.status, 200);
    const ctrlToken = ctrlLogin.data.token as string;

    const dispatchRes = await jsonReq(
      `/api/alerts/${prodAlert.data.alert.id}/dispatch`,
      'POST',
      { hospitalId: 'hosp-apollo-01', ambulanceUnit: 'ALS-AMB-04', etaMinutes: 6 },
      ctrlToken
    );
    assert.equal(dispatchRes.status, 200);
    assert.equal(dispatchRes.data.alert.status, 'AMBULANCE_DISPATCHED');
    assert.equal(dispatchRes.data.alert.hospitalConfirmationStatus, 'PENDING_CONFIRMATION');

    // 8. Verified hospital sees ONLY production alert (NEVER demo alert), confirms assignment, and starts treatment
    const hospLogin = await jsonReq('/api/auth/hospital/login', 'POST', {
      email: 'er@apollotrauma.local',
      password: 'hospital123',
    });
    assert.equal(hospLogin.status, 200);
    const hospToken = hospLogin.data.token as string;

    const hospAlerts = await jsonReq('/api/alerts', 'GET', undefined, hospToken);
    assert.equal(hospAlerts.status, 200);
    assert.ok(hospAlerts.data.alerts.every((a: { environment: string }) => a.environment === 'production'));

    const confirmRes = await jsonReq(
      `/api/alerts/${prodAlert.data.alert.id}/hospital-confirm`,
      'POST',
      { decision: 'CONFIRMED' },
      hospToken
    );
    assert.equal(confirmRes.status, 200);
    assert.equal(confirmRes.data.alert.hospitalConfirmationStatus, 'CONFIRMED');

    const treatRes = await jsonReq(
      `/api/alerts/${prodAlert.data.alert.id}/hospital-status`,
      'PATCH',
      { status: 'IN_TREATMENT' },
      hospToken
    );
    assert.equal(treatRes.status, 200);
    assert.equal(treatRes.data.alert.status, 'IN_TREATMENT');

    // 9. Demo Sandbox Hospital sees ONLY demo alerts and can confirm/accept demo dispatch
    const demoDispatch = await jsonReq(
      `/api/alerts/${demoAlert.data.alert.id}/dispatch`,
      'POST',
      { ambulanceUnit: 'DEMO-AMB-01', etaMinutes: 6 },
      ctrlToken
    );
    assert.equal(demoDispatch.status, 200);
    assert.equal(demoDispatch.data.alert.hospitalConfirmationStatus, 'PENDING_CONFIRMATION');

    const demoHospLogin = await jsonReq('/api/auth/hospital/login', 'POST', {
      email: 'demo-hospital@goldenhour.local',
      password: 'demo123',
    });
    assert.equal(demoHospLogin.status, 200);
    const demoHospToken = demoHospLogin.data.token as string;

    const demoHospAlerts = await jsonReq('/api/alerts', 'GET', undefined, demoHospToken);
    assert.equal(demoHospAlerts.status, 200);
    assert.ok(demoHospAlerts.data.alerts.every((a: { environment: string }) => a.environment === 'demo'));

    const demoConfirm = await jsonReq(
      `/api/alerts/${demoAlert.data.alert.id}/hospital-confirm`,
      'POST',
      { decision: 'CONFIRMED' },
      demoHospToken
    );
    assert.equal(demoConfirm.status, 200);
    assert.equal(demoConfirm.data.alert.hospitalConfirmationStatus, 'CONFIRMED');
  });
});
