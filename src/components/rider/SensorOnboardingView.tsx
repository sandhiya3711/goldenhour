import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Compass,
  ExternalLink,
  Info,
  Loader2,
  MapPin,
  Play,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import type {
  AccelerometerReading,
  GpsReading,
  GyroscopeReading,
  RiderProfile,
  SensorAvailabilityReport,
} from '../../../shared/types.ts';
import {
  runFullAvailabilityCheck,
  startHardwareSensorStream,
} from '../../services/sensorService.ts';
import { api } from '../../services/api.ts';
import { SensorStatusPill } from '../StatusBadge.tsx';

interface SensorOnboardingViewProps {
  rider: RiderProfile;
  onRiderUpdated: (rider: RiderProfile) => void;
  onFinishToDashboard: (modeHint?: 'production' | 'demo') => void;
}

const PLAY_STORE_URL =
  'https://play.google.com/store/apps/details?id=com.chrystianvieyra.physicstoolboxsuite';
const APP_STORE_URL =
  'https://apps.apple.com/us/app/physics-toolbox-sensor-suite/id1527872013';

export const SensorOnboardingView: React.FC<SensorOnboardingViewProps> = ({
  rider,
  onRiderUpdated,
  onFinishToDashboard,
}) => {
  const [stage, setStage] = useState<'ONBOARDING' | 'COMPATIBILITY'>('ONBOARDING');
  const [checking, setChecking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [skipWarningVisible, setSkipWarningVisible] = useState(false);

  const [report, setReport] = useState<SensorAvailabilityReport | null>(null);
  const [accel, setAccel] = useState<AccelerometerReading | null>(null);
  const [gyro, setGyro] = useState<GyroscopeReading | null>(null);
  const [gps, setGps] = useState<GpsReading | null>(null);

  const [testingSensors, setTestingSensors] = useState(false);
  const [testResult, setTestResult] = useState<{
    passed: boolean;
    message: string;
    sampleCount: number;
  } | null>(null);

  const stopStreamRef = useRef<(() => void) | null>(null);
  const sampleCounterRef = useRef({ accel: 0, gyro: 0, gps: 0 });

  useEffect(() => {
    return () => {
      stopStreamRef.current?.();
    };
  }, []);

  const handleEnableSensors = async () => {
    setError(null);
    setChecking(true);
    setSkipWarningVisible(false);
    try {
      const { report: avail, initialGps, locationError } = await runFullAvailabilityCheck();
      setReport(avail);
      if (initialGps) {
        setGps(initialGps);
        sampleCounterRef.current.gps += 1;
      }
      if (locationError && avail.locationPermission === 'denied') {
        setError(
          `Location permission was denied (${locationError}). Please enable location access in browser/device settings to monitor GPS coordinates and speed.`
        );
      }

      stopStreamRef.current?.();
      stopStreamRef.current = startHardwareSensorStream({
        onAccelerometer: (r) => {
          setAccel(r);
          sampleCounterRef.current.accel += 1;
          setReport((prev) => (prev ? { ...prev, accelerometer: 'AVAILABLE' } : prev));
        },
        onGyroscope: (r) => {
          setGyro(r);
          sampleCounterRef.current.gyro += 1;
          setReport((prev) => (prev ? { ...prev, gyroscope: 'AVAILABLE' } : prev));
        },
        onOrientation: () => undefined,
        onGps: (r) => {
          setGps(r);
          sampleCounterRef.current.gps += 1;
          setReport((prev) =>
            prev ? { ...prev, gps: 'AVAILABLE', locationPermission: 'granted' } : prev
          );
        },
        onError: (msg) => setError(msg),
      });

      setStage('COMPATIBILITY');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to check device sensors');
    } finally {
      setChecking(false);
    }
  };

  const handleStartSensorTest = () => {
    setTestingSensors(true);
    setTestResult(null);
    const startCounts = { ...sampleCounterRef.current };

    // Collect real hardware readings for 2 seconds without triggering any emergency alert
    window.setTimeout(() => {
      const accelDelta = sampleCounterRef.current.accel - startCounts.accel;
      const gyroDelta = sampleCounterRef.current.gyro - startCounts.gyro;
      const hasGpsFix = Boolean(gps);
      const totalMotionSamples = accelDelta + gyroDelta;

      if (accelDelta > 0 && gyroDelta > 0 && hasGpsFix) {
        setTestResult({
          passed: true,
          sampleCount: totalMotionSamples,
          message:
            'Sensor compatibility test passed! Accelerometer, Gyroscope, and GPS produced valid live hardware readings. No emergency alert was triggered.',
        });
      } else if (hasGpsFix && (accelDelta > 0 || gyroDelta > 0)) {
        setTestResult({
          passed: true,
          sampleCount: totalMotionSamples,
          message:
            'Partial motion + GPS readings verified. Some secondary axis sensors are unavailable on this hardware, so multi-factor confidence will be adjusted accordingly.',
        });
      } else if (hasGpsFix) {
        setTestResult({
          passed: false,
          sampleCount: 0,
          message:
            'GPS is available, but hardware Accelerometer and Gyroscope returned no readings (typical on desktop browsers without an IMU). Open GoldenHour on a smartphone for real motion sensor monitoring, or use the clearly labeled Demo Sandbox.',
        });
      } else {
        setTestResult({
          passed: false,
          sampleCount: 0,
          message:
            'Valid sensor readings could not be confirmed. Check motion/location permissions or test on a smartphone with built-in IMU and GPS.',
        });
      }
      setTestingSensors(false);
    }, 1800);
  };

  const handleActivateMonitoring = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await api.updateSensorStatus('ACTIVE', true);
      onRiderUpdated(res.user as RiderProfile);
      stopStreamRef.current?.();
      onFinishToDashboard('production');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not activate ride monitoring');
    } finally {
      setSaving(false);
    }
  };

  const handleSkipForNow = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await api.updateSensorStatus('SKIPPED', false);
      onRiderUpdated(res.user as RiderProfile);
      setSkipWarningVisible(true);
      stopStreamRef.current?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update status');
    } finally {
      setSaving(false);
    }
  };

  const allCoreSensorsAvailable =
    report?.accelerometer === 'AVAILABLE' &&
    report?.gyroscope === 'AVAILABLE' &&
    report?.gps === 'AVAILABLE';

  const canActivateProductionMonitoring = Boolean(
    testResult?.passed || allCoreSensorsAvailable || report?.gps === 'AVAILABLE'
  );

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      {/* Main Onboarding Card */}
      <div className="rounded-3xl border border-slate-200/80 bg-white/95 p-6 shadow-xl shadow-slate-900/5 backdrop-blur dark:border-slate-800 dark:bg-[#141a24]/95 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#0e7c86]/15 px-3 py-1 text-xs font-semibold text-[#0e7c86] dark:text-cyan-300">
              <Smartphone className="h-3.5 w-3.5" />
              Welcome, {rider.fullName}
            </span>
            <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
              Let&apos;s prepare your phone
            </h1>
            <p className="mt-2 max-w-2xl text-base text-slate-600 dark:text-slate-300">
              GoldenHour uses your phone&apos;s built-in sensors to detect possible road accidents
              and get emergency help when you need it.
            </p>
          </div>
          {stage === 'COMPATIBILITY' && (
            <button
              type="button"
              onClick={() => setStage('ONBOARDING')}
              className="rounded-xl border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Back to Overview
            </button>
          )}
        </div>

        {/* Built-in sensor reassurance banner */}
        <div className="mt-5 flex items-start gap-3 rounded-2xl border border-[#f0a30a]/30 bg-[#f0a30a]/10 p-4 text-sm text-slate-800 dark:text-amber-100">
          <Info className="mt-0.5 h-5 w-5 shrink-0 text-[#c28100] dark:text-[#f0a30a]" />
          <div>
            <p className="font-semibold">
              These sensors are already built into most modern smartphones.
            </p>
            <p className="mt-0.5 text-xs text-slate-700 dark:text-amber-200/80">
              You do not need to download another application to use GoldenHour crash detection.
              GoldenHour reads your phone&apos;s motion and location sensors directly.
            </p>
          </div>
        </div>

        {/* Three Sensor Cards */}
        <div className="mt-6 grid gap-4 md:grid-cols-3">
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-5 dark:border-slate-800 dark:bg-slate-900/60">
            <div className="flex items-center justify-between">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#f0a30a]/20 text-[#b87800] dark:text-[#f0a30a]">
                <Activity className="h-5 w-5" />
              </div>
              {report && <SensorStatusPill state={report.accelerometer} />}
            </div>
            <h3 className="mt-4 text-base font-bold text-slate-900 dark:text-white">
              1. Accelerometer
            </h3>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Detect sudden acceleration and impact.
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-5 dark:border-slate-800 dark:bg-slate-900/60">
            <div className="flex items-center justify-between">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#0e7c86]/20 text-[#0e7c86] dark:text-cyan-300">
                <Compass className="h-5 w-5" />
              </div>
              {report && <SensorStatusPill state={report.gyroscope} />}
            </div>
            <h3 className="mt-4 text-base font-bold text-slate-900 dark:text-white">
              2. Gyroscope
            </h3>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Detect unusual rotation and device orientation.
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-5 dark:border-slate-800 dark:bg-slate-900/60">
            <div className="flex items-center justify-between">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#d6283c]/15 text-[#d6283c]">
                <MapPin className="h-5 w-5" />
              </div>
              {report && <SensorStatusPill state={report.gps} />}
            </div>
            <h3 className="mt-4 text-base font-bold text-slate-900 dark:text-white">
              3. GPS
            </h3>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Track location, speed and crash coordinates.
            </p>
          </div>
        </div>

        {/* Background Location Explanation */}
        <div className="mt-5 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-300">
          <p className="font-bold text-slate-800 dark:text-slate-100">
            Why background location access may be needed during an active ride:
          </p>
          <p className="mt-1 leading-relaxed">
            When your phone sits in a pocket or handlebar mount with the screen locked during a
            ride, native mobile services (Android <code className="font-mono">SensorManager</code> +{' '}
            <code className="font-mono">ForegroundService</code> and iOS{' '}
            <code className="font-mono">CoreMotion</code> +{' '}
            <code className="font-mono">CoreLocation</code>) need background location permission
            to measure pre-impact speed drops and transmit exact crash coordinates.{' '}
            <strong>
              Browser-only sessions cannot guarantee background crash monitoring if the screen
              locks or the tab is suspended.
            </strong>
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-5 flex items-start gap-2.5 rounded-xl border border-[#d6283c]/30 bg-[#d6283c]/10 p-3.5 text-sm text-[#a61b2b] dark:text-rose-300"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {skipWarningVisible && (
          <div
            role="status"
            className="mt-5 rounded-2xl border-2 border-[#d6283c]/40 bg-[#d6283c]/10 p-4 dark:bg-rose-950/30"
          >
            <div className="flex items-start gap-3">
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-[#d6283c]" />
              <div className="flex-1">
                <h4 className="font-bold text-[#a61b2b] dark:text-rose-200">
                  Warning: Automatic crash detection is INACTIVE
                </h4>
                <p className="mt-1 text-sm text-slate-700 dark:text-slate-300">
                  You chose to skip sensor setup for now. GoldenHour will not falsely show that
                  crash monitoring is active. You can activate sensors anytime from your Profile /
                  Settings page.
                </p>
                <button
                  type="button"
                  onClick={() => onFinishToDashboard('production')}
                  className="mt-3 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900"
                >
                  Continue to Rider Dashboard (Monitoring Inactive)
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Two Setup Option Buttons */}
        {stage === 'ONBOARDING' && !skipWarningVisible && (
          <div className="mt-6 flex flex-col gap-3 sm:flex-row">
            <button
              type="button"
              onClick={handleEnableSensors}
              disabled={checking || saving}
              className="flex flex-1 items-center justify-center gap-2 rounded-2xl bg-[#0e7c86] px-6 py-4 text-base font-bold text-white shadow-lg shadow-[#0e7c86]/25 transition hover:bg-[#0a646c] disabled:opacity-60"
            >
              {checking ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : (
                <ShieldCheck className="h-5 w-5" />
              )}
              Enable sensors and continue
            </button>

            <button
              type="button"
              onClick={handleSkipForNow}
              disabled={checking || saving}
              className="flex items-center justify-center gap-2 rounded-2xl border border-slate-300 bg-white px-6 py-4 text-base font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Skip for now
            </button>
          </div>
        )}

        {/* Live Sensor Compatibility Screen */}
        {stage === 'COMPATIBILITY' && report && (
          <div className="mt-6 space-y-5 border-t border-slate-200 pt-6 dark:border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                  Live Sensor Compatibility Check
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Real device telemetry stream — normal sensor testing never triggers an emergency
                  alert.
                </p>
              </div>
              <div className="flex flex-wrap gap-2 text-xs">
                <span className="rounded-lg bg-slate-100 px-2.5 py-1 font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                  Motion permission: <strong>{report.motionPermission}</strong>
                </span>
                <span className="rounded-lg bg-slate-100 px-2.5 py-1 font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                  Location permission: <strong>{report.locationPermission}</strong>
                </span>
              </div>
            </div>

            <div className="grid gap-4 md:grid-cols-3">
              {/* Accelerometer Live Card */}
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Accelerometer (m/s²)
                  </span>
                  <SensorStatusPill state={report.accelerometer} />
                </div>
                {accel ? (
                  <div className="mt-3 space-y-1 font-mono text-sm">
                    <div>X: {accel.x.toFixed(2)}</div>
                    <div>Y: {accel.y.toFixed(2)}</div>
                    <div>Z: {accel.z.toFixed(2)}</div>
                    <div className="pt-1 text-xs font-bold text-[#0e7c86] dark:text-cyan-400">
                      Net: {accel.magnitudeG.toFixed(2)} G
                    </div>
                  </div>
                ) : (
                  <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
                    No hardware accelerometer readings received.
                  </p>
                )}
              </div>

              {/* Gyroscope Live Card */}
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Gyroscope (°/s)
                  </span>
                  <SensorStatusPill state={report.gyroscope} />
                </div>
                {gyro ? (
                  <div className="mt-3 space-y-1 font-mono text-sm">
                    <div>X: {gyro.x.toFixed(2)}</div>
                    <div>Y: {gyro.y.toFixed(2)}</div>
                    <div>Z: {gyro.z.toFixed(2)}</div>
                    <div className="pt-1 text-xs font-bold text-[#0e7c86] dark:text-cyan-400">
                      Rate: {gyro.angularSpeedDegPerSec.toFixed(1)} °/s
                    </div>
                  </div>
                ) : (
                  <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
                    No hardware gyroscope readings received.
                  </p>
                )}
              </div>

              {/* GPS Live Card */}
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    GPS &amp; Speed
                  </span>
                  <SensorStatusPill state={report.gps} />
                </div>
                {gps ? (
                  <div className="mt-3 space-y-1 font-mono text-sm">
                    <div>Lat: {gps.lat.toFixed(5)}</div>
                    <div>Lng: {gps.lng.toFixed(5)}</div>
                    <div>Speed: {(gps.speedKmh ?? 0).toFixed(1)} km/h</div>
                    <div className="pt-1 text-xs text-slate-500 dark:text-slate-400">
                      Accuracy: ±{Math.round(gps.accuracyM ?? 0)} m
                    </div>
                  </div>
                ) : (
                  <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
                    Waiting for GPS coordinates or permission.
                  </p>
                )}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-300">
              {report.backgroundExecutionNote}
            </div>

            {testResult && (
              <div
                role="status"
                className={`flex items-start gap-2.5 rounded-2xl border p-4 text-sm ${
                  testResult.passed
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200'
                    : 'border-[#f0a30a]/40 bg-[#f0a30a]/10 text-slate-800 dark:text-amber-200'
                }`}
              >
                {testResult.passed ? (
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
                ) : (
                  <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#f0a30a]" />
                )}
                <div>
                  <p className="font-semibold">{testResult.message}</p>
                </div>
              </div>
            )}

            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={handleStartSensorTest}
                disabled={testingSensors}
                className="flex items-center gap-2 rounded-xl bg-[#f0a30a] px-5 py-3 text-sm font-bold text-slate-950 transition hover:bg-[#d99106] disabled:opacity-60"
              >
                {testingSensors ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Play className="h-4 w-4" />
                )}
                {testingSensors ? 'Sampling live sensors...' : 'Start sensor test'}
              </button>

              <button
                type="button"
                onClick={handleActivateMonitoring}
                disabled={saving || !canActivateProductionMonitoring}
                className="flex items-center gap-2 rounded-xl bg-[#0e7c86] px-5 py-3 text-sm font-bold text-white transition hover:bg-[#0a636b] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {saving ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <ShieldCheck className="h-4 w-4" />
                )}
                Activate Ride Monitoring
              </button>

              {!allCoreSensorsAvailable && (
                <button
                  type="button"
                  onClick={() => {
                    stopStreamRef.current?.();
                    onFinishToDashboard('demo');
                  }}
                  className="rounded-xl border border-slate-300 px-4 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  Open Demo Sandbox Instead
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Section 4: Optional Sensor Testing App */}
      <section
        aria-labelledby="optional-sensor-app-heading"
        className="rounded-3xl border border-slate-200/80 bg-white/95 p-6 shadow-md dark:border-slate-800 dark:bg-[#141a24]/95"
      >
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              Completely Optional
            </span>
            <h2
              id="optional-sensor-app-heading"
              className="mt-2 text-lg font-bold text-slate-900 dark:text-white"
            >
              Want to test your phone sensors?
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              You can use a sensor diagnostic application to check your phone&apos;s motion
              sensors.
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Verified external listing: Physics Toolbox Sensor Suite (Vieyra Software). GoldenHour
              accesses your device sensors directly and does not depend on or integrate with any
              external diagnostic app&apos;s API.
            </p>
          </div>

          <div className="flex flex-wrap gap-2.5 shrink-0">
            <a
              href={PLAY_STORE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200"
            >
              Download Now (Google Play)
              <ExternalLink className="h-4 w-4" />
            </a>
            <a
              href={APP_STORE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              iOS App Store Alternative
              <ExternalLink className="h-4 w-4" />
            </a>
          </div>
        </div>
      </section>
    </div>
  );
};
