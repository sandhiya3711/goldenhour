import type {
  AccelerometerReading,
  CrashAnalysisResult,
  CrashClassification,
  CrashThresholds,
  GyroscopeReading,
  OrientationReading,
} from './types.ts';

export const DEFAULT_CRASH_THRESHOLDS: CrashThresholds = {
  impactForceG: 3.4,
  jerkGPerSec: 16.0,
  rotationDegPerSec: 180,
  orientationDeltaDeg: 42,
  minRidingSpeedKmh: 12,
  speedDropKmh: 14,
  confidenceThreshold: 68,
};

export interface SensorWindowSample {
  accel: AccelerometerReading;
  gyro: GyroscopeReading | null;
  orientation: OrientationReading | null;
  speedKmh: number | null;
}

export interface MultiSensorEventInput {
  activeRide: boolean;
  samples: SensorWindowSample[];
  speedBeforeKmh: number;
  speedAfterKmh: number;
  thresholds?: Partial<CrashThresholds>;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function angularDeltaDeg(a: OrientationReading | null, b: OrientationReading | null): number {
  if (!a || !b) return 0;
  const dBeta = Math.abs(b.beta - a.beta);
  const dGamma = Math.abs(b.gamma - a.gamma);
  const rawAlpha = Math.abs(b.alpha - a.alpha);
  const dAlpha = rawAlpha > 180 ? 360 - rawAlpha : rawAlpha;
  return Math.round(Math.hypot(dBeta, dGamma, dAlpha * 0.35) * 10) / 10;
}

/**
 * Multi-sensor crash detection engine.
 * Never relies on a single acceleration threshold; combines impact magnitude,
 * jerk (rate of change), gyroscope angular rate, orientation tilt change,
 * GPS speed reduction, and active ride gating to separate crashes from
 * normal braking, potholes, phone drops, sudden turns, and handling.
 */
export function analyzeCrashWindow(input: MultiSensorEventInput): CrashAnalysisResult {
  const cfg: CrashThresholds = {
    ...DEFAULT_CRASH_THRESHOLDS,
    ...(input.thresholds ?? {}),
  };

  const now = Date.now();
  const samples = input.samples;

  if (!input.activeRide || samples.length === 0) {
    return {
      classification: 'IDLE',
      confidenceScore: 0,
      shouldTriggerConfirmation: false,
      factors: {
        impactScore: 0,
        jerkScore: 0,
        gyroScore: 0,
        speedDropScore: 0,
        orientationScore: 0,
        activeRideGate: input.activeRide,
      },
      metrics: {
        impactForceG: 0,
        jerkGPerSec: 0,
        peakRotationDegPerSec: 0,
        orientationDeltaDeg: 0,
        speedBeforeKmh: input.speedBeforeKmh,
        speedAfterKmh: input.speedAfterKmh,
        speedDropKmh: Math.max(0, input.speedBeforeKmh - input.speedAfterKmh),
        freeFallDetected: false,
      },
      reasons: ['Ride monitoring is inactive; crash alerts are gated off.'],
      timestamp: now,
    };
  }

  let peakImpactG = 0;
  let peakVerticalRatio = 0;
  let peakJerkGPerSec = 0;
  let peakRotationDegPerSec = 0;
  let minG = 99;
  let freeFallCount = 0;

  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    if (s.accel.magnitudeG > peakImpactG) {
      peakImpactG = s.accel.magnitudeG;
      const lateral = Math.hypot(s.accel.x, s.accel.y);
      const total = Math.max(0.01, s.accel.magnitudeMs2);
      peakVerticalRatio = Math.abs(s.accel.z) / total;
      if (lateral < Math.abs(s.accel.z) * 0.35 && s.accel.magnitudeG > 2.2) {
        // Primarily vertical impulse (typical of pothole)
        peakVerticalRatio = Math.max(peakVerticalRatio, 0.85);
      }
    }
    if (s.accel.magnitudeG < minG) {
      minG = s.accel.magnitudeG;
    }
    if (s.accel.magnitudeG < 0.38) {
      freeFallCount++;
    }
    if (i > 0) {
      const prev = samples[i - 1];
      const dtSec = Math.max(0.015, (s.accel.timestamp - prev.accel.timestamp) / 1000);
      const jerk = Math.abs(s.accel.magnitudeG - prev.accel.magnitudeG) / dtSec;
      if (jerk > peakJerkGPerSec) peakJerkGPerSec = jerk;
    }
    if (s.gyro && s.gyro.angularSpeedDegPerSec > peakRotationDegPerSec) {
      peakRotationDegPerSec = s.gyro.angularSpeedDegPerSec;
    }
  }

  const firstOrient = samples.find((s) => s.orientation)?.orientation ?? null;
  const lastOrient = [...samples].reverse().find((s) => s.orientation)?.orientation ?? null;
  const orientationDeltaDeg = angularDeltaDeg(firstOrient, lastOrient);

  const speedBeforeKmh = Math.max(0, input.speedBeforeKmh);
  const speedAfterKmh = Math.max(0, input.speedAfterKmh);
  const speedDropKmh = Math.max(0, speedBeforeKmh - speedAfterKmh);
  const freeFallDetected = freeFallCount >= 2 && minG < 0.35;

  // Individual normalized factor scores (0..100)
  const impactScore = clamp(((peakImpactG - 1.2) / (cfg.impactForceG - 1.2)) * 100, 0, 100);
  const jerkScore = clamp((peakJerkGPerSec / cfg.jerkGPerSec) * 100, 0, 100);
  const gyroScore = clamp((peakRotationDegPerSec / cfg.rotationDegPerSec) * 100, 0, 100);
  const orientationScore = clamp((orientationDeltaDeg / cfg.orientationDeltaDeg) * 100, 0, 100);

  let speedDropScore = 0;
  if (speedBeforeKmh >= cfg.minRidingSpeedKmh) {
    const ratioDrop = speedDropKmh / Math.max(1, speedBeforeKmh);
    const absScore = clamp((speedDropKmh / cfg.speedDropKmh) * 70, 0, 70);
    const stopBonus = speedAfterKmh <= 5 && ratioDrop >= 0.65 ? 30 : ratioDrop * 25;
    speedDropScore = clamp(absScore + stopBonus, 0, 100);
  }

  // Weighted confidence score
  let confidenceScore = Math.round(
    impactScore * 0.27 +
      jerkScore * 0.18 +
      gyroScore * 0.2 +
      speedDropScore * 0.22 +
      orientationScore * 0.13
  );

  const reasons: string[] = [];
  let classification: CrashClassification = 'NORMAL_HANDLING';

  // Pattern discrimination logic (prevents false positives on single-axis spikes or drops)
  const isLowSpeedPhoneDrop =
    freeFallDetected && speedBeforeKmh < cfg.minRidingSpeedKmh && speedDropKmh < 6;

  const isPothole =
    peakImpactG >= 2.0 &&
    peakVerticalRatio >= 0.8 &&
    orientationDeltaDeg < 22 &&
    speedDropKmh < 8 &&
    speedAfterKmh >= 10;

  const isSuddenTurn =
    peakRotationDegPerSec >= 90 &&
    peakImpactG < 2.4 &&
    speedDropKmh < 10 &&
    orientationDeltaDeg < 35;

  const isNormalBraking =
    peakImpactG < 2.1 &&
    peakRotationDegPerSec < 60 &&
    orientationDeltaDeg < 18 &&
    speedDropKmh >= 5;

  if (isLowSpeedPhoneDrop) {
    classification = 'PHONE_DROP';
    confidenceScore = Math.min(confidenceScore, 34);
    reasons.push(
      'Brief free-fall (~0g) followed by impact detected while GPS speed remained below riding threshold — classified as Phone Drop.'
    );
  } else if (isPothole) {
    classification = 'ROAD_POTHOLE';
    confidenceScore = Math.min(confidenceScore, 42);
    reasons.push(
      'Vertical Z-axis impulse without significant vehicle tip-over or GPS speed drop — classified as Road Pothole.'
    );
  } else if (isSuddenTurn) {
    classification = 'SUDDEN_TURN';
    confidenceScore = Math.min(confidenceScore, 38);
    reasons.push(
      'High angular yaw rate without severe impact force or sudden stop — classified as Sudden Turn.'
    );
  } else if (isNormalBraking) {
    classification = 'NORMAL_BRAKING';
    confidenceScore = Math.min(confidenceScore, 28);
    reasons.push(
      'Controlled deceleration without high-G impact or rotational instability — classified as Normal Braking.'
    );
  } else if (
    confidenceScore >= cfg.confidenceThreshold &&
    peakImpactG >= 2.6 &&
    (gyroScore >= 45 || orientationScore >= 45) &&
    speedBeforeKmh >= cfg.minRidingSpeedKmh
  ) {
    classification = 'POSSIBLE_CRASH';
    reasons.push(
      `Multi-sensor correlation passed (${confidenceScore}%): ${peakImpactG.toFixed(
        1
      )}g impact, ${Math.round(peakRotationDegPerSec)} deg/s rotation, ${orientationDeltaDeg.toFixed(
        0
      )} deg tilt shift, and ${Math.round(speedBeforeKmh)} -> ${Math.round(
        speedAfterKmh
      )} km/h GPS deceleration.`
    );
  } else {
    classification = 'NORMAL_HANDLING';
    reasons.push(
      'Sensor motion remained within normal riding or device-handling tolerances.'
    );
  }

  return {
    classification,
    confidenceScore: clamp(confidenceScore, 0, 100),
    shouldTriggerConfirmation: classification === 'POSSIBLE_CRASH',
    factors: {
      impactScore: Math.round(impactScore),
      jerkScore: Math.round(jerkScore),
      gyroScore: Math.round(gyroScore),
      speedDropScore: Math.round(speedDropScore),
      orientationScore: Math.round(orientationScore),
      activeRideGate: input.activeRide,
    },
    metrics: {
      impactForceG: Math.round(peakImpactG * 100) / 100,
      jerkGPerSec: Math.round(peakJerkGPerSec * 10) / 10,
      peakRotationDegPerSec: Math.round(peakRotationDegPerSec),
      orientationDeltaDeg: Math.round(orientationDeltaDeg * 10) / 10,
      speedBeforeKmh: Math.round(speedBeforeKmh * 10) / 10,
      speedAfterKmh: Math.round(speedAfterKmh * 10) / 10,
      speedDropKmh: Math.round(speedDropKmh * 10) / 10,
      freeFallDetected,
    },
    reasons,
    timestamp: now,
  };
}

/**
 * Generates realistic multi-sensor sample sequences exclusively for the clearly-labeled
 * Demo / Experimental Sandbox so users on desktop browsers without IMU hardware can
 * test how the classifier separates real crashes from potholes, braking, and phone drops.
 */
export function buildDemoScenarioWindow(
  scenario: 'CRASH' | 'NORMAL_BRAKING' | 'ROAD_POTHOLE' | 'PHONE_DROP' | 'SUDDEN_TURN'
): MultiSensorEventInput {
  const baseTime = Date.now() - 800;

  if (scenario === 'CRASH') {
    return {
      activeRide: true,
      speedBeforeKmh: 54,
      speedAfterKmh: 2,
      samples: [
        {
          accel: { x: 0.4, y: 0.2, z: 9.8, magnitudeMs2: 9.81, magnitudeG: 1.0, timestamp: baseTime },
          gyro: { x: 4, y: 3, z: 5, angularSpeedDegPerSec: 7, timestamp: baseTime },
          orientation: { alpha: 90, beta: 45, gamma: 2, timestamp: baseTime },
          speedKmh: 54,
        },
        {
          accel: { x: 26.5, y: 19.2, z: 22.0, magnitudeMs2: 39.4, magnitudeG: 4.02, timestamp: baseTime + 60 },
          gyro: { x: 185, y: 140, z: 95, angularSpeedDegPerSec: 251, timestamp: baseTime + 60 },
          orientation: { alpha: 112, beta: 64, gamma: 29, timestamp: baseTime + 60 },
          speedKmh: 28,
        },
        {
          accel: { x: 14.0, y: 18.4, z: 6.2, magnitudeMs2: 23.9, magnitudeG: 2.44, timestamp: baseTime + 180 },
          gyro: { x: 140, y: 165, z: 110, angularSpeedDegPerSec: 242, timestamp: baseTime + 180 },
          orientation: { alpha: 148, beta: 10, gamma: 76, timestamp: baseTime + 180 },
          speedKmh: 2,
        },
      ],
    };
  }

  if (scenario === 'PHONE_DROP') {
    return {
      activeRide: true,
      speedBeforeKmh: 3,
      speedAfterKmh: 0,
      samples: [
        {
          accel: { x: 0.1, y: 0.2, z: 1.5, magnitudeMs2: 1.52, magnitudeG: 0.15, timestamp: baseTime },
          gyro: { x: 95, y: 110, z: 45, angularSpeedDegPerSec: 152, timestamp: baseTime },
          orientation: { alpha: 10, beta: 35, gamma: 5, timestamp: baseTime },
          speedKmh: 3,
        },
        {
          accel: { x: 0.2, y: 0.1, z: 1.8, magnitudeMs2: 1.81, magnitudeG: 0.18, timestamp: baseTime + 120 },
          gyro: { x: 120, y: 95, z: 60, angularSpeedDegPerSec: 164, timestamp: baseTime + 120 },
          orientation: { alpha: 24, beta: 50, gamma: 22, timestamp: baseTime + 120 },
          speedKmh: 1,
        },
        {
          accel: { x: 8.2, y: 7.4, z: 28.5, magnitudeMs2: 30.6, magnitudeG: 3.12, timestamp: baseTime + 200 },
          gyro: { x: 40, y: 30, z: 25, angularSpeedDegPerSec: 56, timestamp: baseTime + 200 },
          orientation: { alpha: 30, beta: 2, gamma: 4, timestamp: baseTime + 200 },
          speedKmh: 0,
        },
      ],
    };
  }

  if (scenario === 'ROAD_POTHOLE') {
    return {
      activeRide: true,
      speedBeforeKmh: 42,
      speedAfterKmh: 39,
      samples: [
        {
          accel: { x: 0.5, y: 0.4, z: 9.8, magnitudeMs2: 9.82, magnitudeG: 1.0, timestamp: baseTime },
          gyro: { x: 6, y: 4, z: 3, angularSpeedDegPerSec: 8, timestamp: baseTime },
          orientation: { alpha: 40, beta: 55, gamma: 1, timestamp: baseTime },
          speedKmh: 42,
        },
        {
          accel: { x: 1.8, y: 1.4, z: 27.2, magnitudeMs2: 27.3, magnitudeG: 2.78, timestamp: baseTime + 60 },
          gyro: { x: 24, y: 18, z: 10, angularSpeedDegPerSec: 31, timestamp: baseTime + 60 },
          orientation: { alpha: 41, beta: 59, gamma: 3, timestamp: baseTime + 60 },
          speedKmh: 40,
        },
        {
          accel: { x: 0.6, y: 0.5, z: 10.1, magnitudeMs2: 10.13, magnitudeG: 1.03, timestamp: baseTime + 180 },
          gyro: { x: 5, y: 3, z: 2, angularSpeedDegPerSec: 6, timestamp: baseTime + 180 },
          orientation: { alpha: 40, beta: 56, gamma: 1, timestamp: baseTime + 180 },
          speedKmh: 39,
        },
      ],
    };
  }

  if (scenario === 'SUDDEN_TURN') {
    return {
      activeRide: true,
      speedBeforeKmh: 36,
      speedAfterKmh: 30,
      samples: [
        {
          accel: { x: 1.0, y: 0.5, z: 9.8, magnitudeMs2: 9.86, magnitudeG: 1.0, timestamp: baseTime },
          gyro: { x: 15, y: 20, z: 110, angularSpeedDegPerSec: 113, timestamp: baseTime },
          orientation: { alpha: 60, beta: 50, gamma: 10, timestamp: baseTime },
          speedKmh: 36,
        },
        {
          accel: { x: 11.5, y: 3.1, z: 9.8, magnitudeMs2: 15.42, magnitudeG: 1.57, timestamp: baseTime + 120 },
          gyro: { x: 22, y: 18, z: 135, angularSpeedDegPerSec: 138, timestamp: baseTime + 120 },
          orientation: { alpha: 92, beta: 48, gamma: 24, timestamp: baseTime + 120 },
          speedKmh: 30,
        },
      ],
    };
  }

  // NORMAL_BRAKING
  return {
    activeRide: true,
    speedBeforeKmh: 45,
    speedAfterKmh: 18,
    samples: [
      {
        accel: { x: 0.2, y: -5.2, z: 9.8, magnitudeMs2: 11.1, magnitudeG: 1.13, timestamp: baseTime },
        gyro: { x: 12, y: 4, z: 3, angularSpeedDegPerSec: 13, timestamp: baseTime },
        orientation: { alpha: 10, beta: 50, gamma: 0, timestamp: baseTime },
        speedKmh: 45,
      },
      {
        accel: { x: 0.3, y: -7.1, z: 9.9, magnitudeMs2: 12.18, magnitudeG: 1.24, timestamp: baseTime + 250 },
        gyro: { x: 10, y: 3, z: 2, angularSpeedDegPerSec: 11, timestamp: baseTime + 250 },
        orientation: { alpha: 10, beta: 46, gamma: 0, timestamp: baseTime + 250 },
        speedKmh: 18,
      },
    ],
  };
}
