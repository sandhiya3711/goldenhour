import type {
  AccelerometerReading,
  GpsReading,
  GyroscopeReading,
  OrientationReading,
  PermissionStateValue,
  SensorAvailabilityReport,
} from '../../shared/types.ts';
import { getNativeModuleIfPresent } from '../../native-modules/GoldenHourSensorBridge.ts';

const G_MS2 = 9.80665;

interface DeviceMotionConstructorWithPerm {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

export async function requestMotionSensorPermission(): Promise<PermissionStateValue> {
  const nativeMod = getNativeModuleIfPresent();
  if (nativeMod) {
    return nativeMod.requestMotionPermissions();
  }

  if (typeof window === 'undefined' || !('DeviceMotionEvent' in window)) {
    return 'unsupported';
  }

  const dm = window.DeviceMotionEvent as unknown as DeviceMotionConstructorWithPerm;
  if (typeof dm.requestPermission === 'function') {
    try {
      const res = await dm.requestPermission();
      return res === 'granted' ? 'granted' : 'denied';
    } catch {
      return 'denied';
    }
  }

  // Also request DeviceOrientationEvent permission on iOS 13+ if exposed
  const dOrient = window.DeviceOrientationEvent as unknown as DeviceMotionConstructorWithPerm;
  if (dOrient && typeof dOrient.requestPermission === 'function') {
    try {
      await dOrient.requestPermission();
    } catch {
      // Orientation optional if motion granted
    }
  }

  return 'granted';
}

export async function queryLocationPermissionState(): Promise<PermissionStateValue> {
  if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
    return 'unsupported';
  }
  if ('permissions' in navigator && typeof navigator.permissions.query === 'function') {
    try {
      const status = await navigator.permissions.query({ name: 'geolocation' });
      return status.state as PermissionStateValue;
    } catch {
      return 'unknown';
    }
  }
  return 'prompt';
}

export async function requestLocationAccess(
  backgroundForRide = true
): Promise<{ permission: PermissionStateValue; initialGps: GpsReading | null; error?: string }> {
  const nativeMod = getNativeModuleIfPresent();
  if (nativeMod) {
    const perm = await nativeMod.requestLocationPermissions(backgroundForRide);
    return { permission: perm, initialGps: null };
  }

  if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
    return {
      permission: 'unsupported',
      initialGps: null,
      error: 'Geolocation API is not supported in this browser.',
    };
  }

  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const speedMs = pos.coords.speed;
        resolve({
          permission: 'granted',
          initialGps: {
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            speedMs: speedMs ?? null,
            speedKmh: speedMs !== null && speedMs !== undefined ? Math.max(0, speedMs * 3.6) : 0,
            accuracyM: pos.coords.accuracy ?? null,
            heading: pos.coords.heading ?? null,
            timestamp: pos.timestamp || Date.now(),
          },
        });
      },
      (err) => {
        const denied = err.code === err.PERMISSION_DENIED;
        resolve({
          permission: denied ? 'denied' : 'prompt',
          initialGps: null,
          error: err.message,
        });
      },
      {
        enableHighAccuracy: true,
        timeout: 9000,
        maximumAge: 3000,
      }
    );
  });
}

export async function probeMotionHardware(timeoutMs = 1300): Promise<{
  hasAccelerometer: boolean;
  hasGyroscope: boolean;
}> {
  const nativeMod = getNativeModuleIfPresent();
  if (nativeMod) {
    const status = await nativeMod.getSensorHardwareStatus();
    return {
      hasAccelerometer: status.hasAccelerometer,
      hasGyroscope: status.hasGyroscope,
    };
  }

  if (typeof window === 'undefined' || !('DeviceMotionEvent' in window)) {
    return { hasAccelerometer: false, hasGyroscope: false };
  }

  return new Promise((resolve) => {
    let hasAccel = false;
    let hasGyro = false;

    const handler = (ev: DeviceMotionEvent) => {
      const a = ev.accelerationIncludingGravity ?? ev.acceleration;
      if (a && (a.x !== null || a.y !== null || a.z !== null)) {
        hasAccel = true;
      }
      const r = ev.rotationRate;
      if (r && (r.alpha !== null || r.beta !== null || r.gamma !== null)) {
        hasGyro = true;
      }
      if (hasAccel && hasGyro) {
        cleanup();
        resolve({ hasAccelerometer: true, hasGyroscope: true });
      }
    };

    const timer = window.setTimeout(() => {
      cleanup();
      resolve({ hasAccelerometer: hasAccel, hasGyroscope: hasGyro });
    }, timeoutMs);

    const cleanup = () => {
      window.clearTimeout(timer);
      window.removeEventListener('devicemotion', handler);
    };

    window.addEventListener('devicemotion', handler);
  });
}

export function detectPlatformKind(): SensorAvailabilityReport['platform'] {
  if (typeof navigator === 'undefined') return 'web-desktop';
  const ua = navigator.userAgent.toLowerCase();
  if (/android|iphone|ipad|ipod|mobile/.test(ua)) {
    return 'web-mobile';
  }
  return 'web-desktop';
}

export async function runFullAvailabilityCheck(): Promise<{
  report: SensorAvailabilityReport;
  initialGps: GpsReading | null;
  locationError?: string;
}> {
  const platform = detectPlatformKind();
  const motionPerm = await requestMotionSensorPermission();
  const locResult = await requestLocationAccess(true);
  const motionHardware =
    motionPerm === 'granted'
      ? await probeMotionHardware(1200)
      : { hasAccelerometer: false, hasGyroscope: false };

  const backgroundExecutionNote =
    platform === 'native-android' || platform === 'native-ios'
      ? 'Native background service and Always-On location updates are supported when permissions remain granted.'
      : 'Important: Web browsers cannot guarantee background crash detection when your screen locks or the browser tab is suspended. Install the GoldenHour native mobile build (Android ForegroundService / iOS CoreMotion + CoreLocation) for continuous background ride monitoring.';

  const report: SensorAvailabilityReport = {
    accelerometer:
      motionPerm === 'denied'
        ? 'PERMISSION_DENIED'
        : motionHardware.hasAccelerometer
        ? 'AVAILABLE'
        : 'UNAVAILABLE',
    gyroscope:
      motionPerm === 'denied'
        ? 'PERMISSION_DENIED'
        : motionHardware.hasGyroscope
        ? 'AVAILABLE'
        : 'UNAVAILABLE',
    gps:
      locResult.permission === 'denied'
        ? 'PERMISSION_DENIED'
        : locResult.initialGps
        ? 'AVAILABLE'
        : 'UNAVAILABLE',
    motionPermission: motionPerm,
    locationPermission: locResult.permission,
    backgroundExecutionNote,
    platform,
  };

  return {
    report,
    initialGps: locResult.initialGps,
    locationError: locResult.error,
  };
}

export interface HardwareListenerCallbacks {
  onAccelerometer: (r: AccelerometerReading) => void;
  onGyroscope: (r: GyroscopeReading) => void;
  onOrientation: (r: OrientationReading) => void;
  onGps: (r: GpsReading) => void;
  onError: (message: string) => void;
}

export function startHardwareSensorStream(callbacks: HardwareListenerCallbacks): () => void {
  const handleMotion = (ev: DeviceMotionEvent) => {
    const now = Date.now();
    const acc = ev.accelerationIncludingGravity ?? ev.acceleration;
    if (acc && (acc.x !== null || acc.y !== null || acc.z !== null)) {
      const x = Number(acc.x ?? 0);
      const y = Number(acc.y ?? 0);
      const z = Number(acc.z ?? 0);
      const magMs2 = Math.hypot(x, y, z);
      callbacks.onAccelerometer({
        x,
        y,
        z,
        magnitudeMs2: magMs2,
        magnitudeG: magMs2 / G_MS2,
        timestamp: now,
      });
    }

    const rot = ev.rotationRate;
    if (rot && (rot.alpha !== null || rot.beta !== null || rot.gamma !== null)) {
      const x = Number(rot.beta ?? 0);
      const y = Number(rot.gamma ?? 0);
      const z = Number(rot.alpha ?? 0);
      callbacks.onGyroscope({
        x,
        y,
        z,
        angularSpeedDegPerSec: Math.hypot(x, y, z),
        timestamp: now,
      });
    }
  };

  const handleOrientation = (ev: DeviceOrientationEvent) => {
    if (ev.alpha !== null || ev.beta !== null || ev.gamma !== null) {
      callbacks.onOrientation({
        alpha: Number(ev.alpha ?? 0),
        beta: Number(ev.beta ?? 0),
        gamma: Number(ev.gamma ?? 0),
        timestamp: Date.now(),
      });
    }
  };

  window.addEventListener('devicemotion', handleMotion);
  window.addEventListener('deviceorientation', handleOrientation);

  let watchId: number | null = null;
  if ('geolocation' in navigator) {
    watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const speedMs = pos.coords.speed;
        callbacks.onGps({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          speedMs: speedMs ?? null,
          speedKmh: speedMs !== null && speedMs !== undefined ? Math.max(0, speedMs * 3.6) : 0,
          accuracyM: pos.coords.accuracy ?? null,
          heading: pos.coords.heading ?? null,
          timestamp: pos.timestamp || Date.now(),
        });
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          callbacks.onError('Location permission was revoked or denied by the browser.');
        }
      },
      { enableHighAccuracy: true, maximumAge: 1000, timeout: 10000 }
    );
  }

  return () => {
    window.removeEventListener('devicemotion', handleMotion);
    window.removeEventListener('deviceorientation', handleOrientation);
    if (watchId !== null && 'geolocation' in navigator) {
      navigator.geolocation.clearWatch(watchId);
    }
  };
}
