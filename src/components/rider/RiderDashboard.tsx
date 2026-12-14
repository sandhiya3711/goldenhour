import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Ambulance,
  Building2,
  CheckCircle2,
  Compass,
  FlaskConical,
  HeartPulse,
  MapPin,
  MessageSquareWarning,
  Navigation,
  PhoneCall,
  Radio,
  RefreshCw,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  WifiOff,
  X,
} from 'lucide-react';
import type {
  AccelerometerReading,
  AlertEnvironment,
  BloodGroup,
  CrashAnalysisResult,
  CrashThresholds,
  EmergencyAlert,
  GpsReading,
  GyroscopeReading,
  OrientationReading,
  RiderProfile,
  VehicleType,
} from '../../../shared/types.ts';
import {
  DEFAULT_CRASH_THRESHOLDS,
  analyzeCrashWindow,
  buildDemoScenarioWindow,
  type SensorWindowSample,
} from '../../../shared/crashDetection.ts';
import { api, getStoredToken } from '../../services/api.ts';
import { startHardwareSensorStream, requestLocationAccess } from '../../services/sensorService.ts';
import { AlertStatusPill } from '../StatusBadge.tsx';
import { IncidentLocationMap } from '../IncidentLocationMap.tsx';
import { CrashCountdownModal } from './CrashCountdownModal.tsx';

interface RiderDashboardProps {
  rider: RiderProfile;
  initialMode?: AlertEnvironment;
  onRiderUpdated: (rider: RiderProfile) => void;
  onOpenSensorSetup: () => void;
}

const OFFLINE_QUEUE_KEY = 'goldenhour_offline_alert_queue';

export const RiderDashboard: React.FC<RiderDashboardProps> = ({
  rider,
  initialMode = 'production',
  onRiderUpdated,
  onOpenSensorSetup,
}) => {
  const [tab, setTab] = useState<'MONITOR' | 'LOCATION' | 'ALERTS' | 'SETTINGS'>('MONITOR');
  const [environment, setEnvironment] = useState<AlertEnvironment>(initialMode);
  const [activeRide, setActiveRide] = useState(false);
  const [simulateOffline, setSimulateOffline] = useState(false);

  const [nearbyHospitals, setNearbyHospitals] = useState<
    {
      id: string;
      name: string;
      lat: number;
      lng: number;
      traumaLevel: string;
      availableBeds: number;
      ambulanceUnits: number;
      phone: string;
      distanceKm: number | null;
    }[]
  >([]);
  const [loadingHospitals, setLoadingHospitals] = useState(false);
  const [refreshingGps, setRefreshingGps] = useState(false);
  const [ambulancePopup, setAmbulancePopup] = useState<EmergencyAlert | null>(null);

  const [accel, setAccel] = useState<AccelerometerReading | null>(null);
  const [gyro, setGyro] = useState<GyroscopeReading | null>(null);
  const [orient, setOrient] = useState<OrientationReading | null>(null);
  const [gps, setGps] = useState<GpsReading | null>(null);
  const [sensorError, setSensorError] = useState<string | null>(null);

  const [thresholds, setThresholds] = useState<CrashThresholds>(DEFAULT_CRASH_THRESHOLDS);
  const [lastAnalysis, setLastAnalysis] = useState<CrashAnalysisResult | null>(null);
  const [pendingCrash, setPendingCrash] = useState<CrashAnalysisResult | null>(null);

  const [alerts, setAlerts] = useState<EmergencyAlert[]>([]);
  const [offlineQueuedPayloads, setOfflineQueuedPayloads] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) ?? '[]');
    } catch {
      return [];
    }
  });
  const [actionBanner, setActionBanner] = useState<string | null>(null);

  // Settings form state
  const [emgName, setEmgName] = useState(rider.emergencyContact.name);
  const [emgNumber, setEmgNumber] = useState(rider.emergencyContact.number);
  const [bloodGroup, setBloodGroup] = useState<BloodGroup>(rider.medicalProfile.bloodGroup);
  const [allergies, setAllergies] = useState(rider.medicalProfile.allergies);
  const [medicalInfo, setMedicalInfo] = useState(rider.medicalProfile.medicalInfo);
  const [vehicleType, setVehicleType] = useState<VehicleType>(rider.vehicleType);
  const [savingProfile, setSavingProfile] = useState(false);

  const sampleWindowRef = useRef<SensorWindowSample[]>([]);
  const lastGyroRef = useRef<GyroscopeReading | null>(null);
  const lastOrientRef = useRef<OrientationReading | null>(null);
  const lastGpsRef = useRef<GpsReading | null>(null);
  const speedHistoryRef = useRef<number[]>([]);

  const loadNearbyHospitals = useCallback(async (lat?: number, lng?: number) => {
    setLoadingHospitals(true);
    try {
      const res = await api.getNearbyHospitals(lat, lng);
      setNearbyHospitals(res.hospitals);
    } catch {
      // Handled gracefully
    } finally {
      setLoadingHospitals(false);
    }
  }, []);

  const refreshPatientLocation = useCallback(async () => {
    setRefreshingGps(true);
    try {
      const loc = await requestLocationAccess(false);
      if (loc.initialGps) {
        setGps(loc.initialGps);
        lastGpsRef.current = loc.initialGps;
        await loadNearbyHospitals(loc.initialGps.lat, loc.initialGps.lng);
      } else {
        await loadNearbyHospitals(gps?.lat, gps?.lng);
      }
    } finally {
      setRefreshingGps(false);
    }
  }, [gps?.lat, gps?.lng, loadNearbyHospitals]);

  const loadAlerts = useCallback(async () => {
    try {
      const res = await api.getAlerts();
      setAlerts(res.alerts);
    } catch {
      // Handled gracefully
    }
  }, []);

  useEffect(() => {
    loadAlerts();
    loadNearbyHospitals(gps?.lat, gps?.lng);
    const token = getStoredToken();
    if (!token) return;
    const es = new EventSource(`/api/stream?token=${encodeURIComponent(token)}`);
    const handleUpdate = (ev: MessageEvent) => {
      try {
        const updated = JSON.parse(ev.data) as EmergencyAlert;
        if (updated.riderId !== rider.id) return;
        setAlerts((prev) => {
          const exists = prev.some((a) => a.id === updated.id);
          if (exists) {
            return prev.map((a) => (a.id === updated.id ? updated : a));
          }
          return [updated, ...prev];
        });
        if (
          updated.status === 'AMBULANCE_DISPATCHED' ||
          updated.status === 'HOSPITAL_NOTIFIED' ||
          updated.status === 'IN_TREATMENT'
        ) {
          setAmbulancePopup(updated);
        }
      } catch {
        // ignore parse error
      }
    };
    es.addEventListener('alert_created', handleUpdate);
    es.addEventListener('alert_updated', handleUpdate);
    return () => es.close();
  }, [loadAlerts, loadNearbyHospitals, rider.id]);

  // Hardware sensor listening ONLY when in Production Mode AND monitoringActive AND activeRide
  useEffect(() => {
    if (environment !== 'production' || !rider.monitoringActive || !activeRide) {
      return;
    }

    setSensorError(null);
    const stop = startHardwareSensorStream({
      onAccelerometer: (r) => {
        setAccel(r);
        const speedKmh = lastGpsRef.current?.speedKmh ?? 0;
        sampleWindowRef.current.push({
          accel: r,
          gyro: lastGyroRef.current,
          orientation: lastOrientRef.current,
          speedKmh,
        });
        if (sampleWindowRef.current.length > 25) {
          sampleWindowRef.current.shift();
        }

        if (sampleWindowRef.current.length >= 6 && r.magnitudeG >= 2.2 && !pendingCrash) {
          const prevSpeed =
            speedHistoryRef.current.length > 0 ? Math.max(...speedHistoryRef.current) : speedKmh;
          const result = analyzeCrashWindow({
            activeRide: true,
            samples: sampleWindowRef.current,
            speedBeforeKmh: prevSpeed,
            speedAfterKmh: speedKmh,
            thresholds,
          });
          setLastAnalysis(result);
          if (result.shouldTriggerConfirmation) {
            setPendingCrash(result);
          }
        }
      },
      onGyroscope: (r) => {
        setGyro(r);
        lastGyroRef.current = r;
      },
      onOrientation: (r) => {
        setOrient(r);
        lastOrientRef.current = r;
      },
      onGps: (r) => {
        setGps(r);
        lastGpsRef.current = r;
        if (r.speedKmh !== null) {
          speedHistoryRef.current.push(r.speedKmh);
          if (speedHistoryRef.current.length > 10) speedHistoryRef.current.shift();
        }
      },
      onError: (msg) => setSensorError(msg),
    });

    return () => stop();
  }, [environment, rider.monitoringActive, activeRide, thresholds, pendingCrash]);

  const handleTriggerAlert = useCallback(
    async (
      analysis: CrashAnalysisResult,
      triggerMethod: 'AUTO_TIMEOUT' | 'MANUAL_SOS'
    ) => {
      setPendingCrash(null);
      const coords = {
        lat: gps?.lat ?? 12.9716,
        lng: gps?.lng ?? 77.5946,
        accuracyM: gps?.accuracyM ?? 15,
      };

      const isOffline = simulateOffline || !navigator.onLine;
      const smsText = `GOLDENHOUR ${environment === 'demo' ? '[DEMO] ' : ''}SOS | Rider:${
        rider.fullName
      } | Blood:${rider.medicalProfile.bloodGroup} | Impact:${analysis.metrics.impactForceG}G | GPS:${coords.lat.toFixed(
        5
      )},${coords.lng.toFixed(5)}`;

      if (isOffline) {
        const nextQueue = [smsText, ...offlineQueuedPayloads];
        setOfflineQueuedPayloads(nextQueue);
        localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(nextQueue));
        setActionBanner(
          `Offline detected: Alert queued locally and native SMS fallback payload prepared for ${rider.emergencyContact.number}. Delivery will be confirmed only when network or carrier ACK completes.`
        );
      }

      try {
        const res = await api.createAlert({
          coordinates: coords,
          impactForceG: analysis.metrics.impactForceG,
          vehicleSpeedKmh: analysis.metrics.speedBeforeKmh,
          confidenceScore: analysis.confidenceScore,
          classification: analysis.classification,
          environment,
          offlineFallbackUsed: isOffline,
          triggerMethod,
        });
        setAlerts((prev) => [res.alert, ...prev.filter((a) => a.id !== res.alert.id)]);
        setTab('ALERTS');
        if (!isOffline) {
          setActionBanner(
            environment === 'demo'
              ? `Demo Alert ${res.alert.id} sent to Demo Sandbox Control Room (real hospitals were NOT contacted).`
              : `Emergency Alert ${res.alert.id} delivered to GoldenHour Control Room.`
          );
        }
      } catch (err) {
        setActionBanner(
          `Network error submitting alert (${
            err instanceof Error ? err.message : 'offline'
          }). SMS fallback prepared: ${smsText}`
        );
      }
    },
    [environment, gps, offlineQueuedPayloads, rider, simulateOffline]
  );

  const runDemoScenario = (
    scenario: 'CRASH' | 'NORMAL_BRAKING' | 'ROAD_POTHOLE' | 'PHONE_DROP' | 'SUDDEN_TURN'
  ) => {
    const windowInput = buildDemoScenarioWindow(scenario);
    const sample = windowInput.samples[1] ?? windowInput.samples[0];
    if (sample) {
      setAccel(sample.accel);
      if (sample.gyro) setGyro(sample.gyro);
      if (sample.orientation) setOrient(sample.orientation);
    }

    const result = analyzeCrashWindow({
      ...windowInput,
      activeRide: true,
      thresholds,
    });
    setLastAnalysis(result);
    if (result.shouldTriggerConfirmation) {
      setPendingCrash(result);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const res = await api.updateRiderProfile({
        emergencyContactName: emgName,
        emergencyContactNumber: emgNumber,
        bloodGroup,
        allergies,
        medicalInfo,
        vehicleType,
      });
      onRiderUpdated(res.user as RiderProfile);
      setActionBanner('Medical profile & emergency contacts updated.');
    } catch (err) {
      setActionBanner(err instanceof Error ? err.message : 'Failed to update profile');
    } finally {
      setSavingProfile(false);
    }
  };

  const canStartProductionRide = rider.monitoringActive && rider.sensorSetupStatus === 'ACTIVE';

  return (
    <div className="space-y-6">
      {pendingCrash && (
        <CrashCountdownModal
          analysis={pendingCrash}
          environment={environment}
          onCancelSafe={() => {
            setPendingCrash(null);
            setActionBanner('Crash confirmation cancelled — Rider marked safe.');
          }}
          onConfirmSendHelp={(method) => handleTriggerAlert(pendingCrash, method)}
        />
      )}

      {/* Ambulance On-The-Way Live Pop-up Notification */}
      {ambulancePopup && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="ambulance-popup-title"
          className="fixed right-4 bottom-4 z-50 w-full max-w-md overflow-hidden rounded-3xl border-2 border-[#0e7c86] bg-white shadow-2xl dark:bg-[#141a24]"
        >
          <div className="flex items-center justify-between bg-[#0e7c86] px-5 py-3 text-white">
            <div className="flex items-center gap-2">
              <Ambulance className="h-5 w-5 animate-pulse" />
              <span id="ambulance-popup-title" className="text-sm font-extrabold">
                Ambulance On The Way!
              </span>
            </div>
            <button
              type="button"
              aria-label="Close ambulance notification"
              onClick={() => setAmbulancePopup(null)}
              className="rounded-lg p-1 text-white/80 hover:bg-white/20 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="space-y-2 p-4 text-xs">
            <p className="text-sm font-bold text-slate-900 dark:text-white">
              Unit {ambulancePopup.assignedAmbulance ?? 'ALS-AMB'} dispatched (ETA{' '}
              {ambulancePopup.ambulanceEtaMinutes ?? '—'} min)
            </p>
            <p className="text-slate-600 dark:text-slate-300">
              Hospital: <strong>{ambulancePopup.assignedHospitalName}</strong>
            </p>
            <p className="font-mono text-slate-500">
              Incident GPS: {ambulancePopup.coordinates.lat.toFixed(5)},{' '}
              {ambulancePopup.coordinates.lng.toFixed(5)}
            </p>
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setTab('ALERTS');
                  setAmbulancePopup(null);
                }}
                className="rounded-xl bg-[#0e7c86] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#0a636b]"
              >
                Track Live Status
              </button>
              <button
                type="button"
                onClick={() => setAmbulancePopup(null)}
                className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200"
              >
                Dismiss
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Environment Isolation Banner */}
      <div
        className={`flex flex-wrap items-center justify-between gap-4 rounded-2xl border p-4 ${
          environment === 'demo'
            ? 'border-[#f0a30a] bg-[#f0a30a]/15 text-slate-900 dark:text-amber-100'
            : 'border-[#0e7c86]/30 bg-[#0e7c86]/10 text-slate-900 dark:text-cyan-100'
        }`}
      >
        <div className="flex items-center gap-3">
          {environment === 'demo' ? (
            <FlaskConical className="h-5 w-5 text-[#c28100] dark:text-[#f0a30a]" />
          ) : (
            <Radio className="h-5 w-5 text-[#0e7c86] dark:text-cyan-400" />
          )}
          <div>
            <p className="text-sm font-bold">
              {environment === 'demo'
                ? 'DEMO / EXPERIMENTAL SANDBOX MODE'
                : 'PRODUCTION HARDWARE MONITORING MODE'}
            </p>
            <p className="text-xs opacity-85">
              {environment === 'demo'
                ? 'Isolated test environment — simulated sensor events never trigger real hospitals.'
                : 'Uses real device hardware sensors only. Unverified/missing IMU sensors will not fake readings.'}
            </p>
          </div>
        </div>

        <div className="inline-flex rounded-xl bg-white/80 p-1 shadow-xs dark:bg-slate-900/90">
          <button
            type="button"
            onClick={() => setEnvironment('production')}
            className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
              environment === 'production'
                ? 'bg-[#0e7c86] text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
            }`}
          >
            Production
          </button>
          <button
            type="button"
            onClick={() => setEnvironment('demo')}
            className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
              environment === 'demo'
                ? 'bg-[#f0a30a] text-slate-950'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
            }`}
          >
            Demo Sandbox
          </button>
        </div>
      </div>

      {/* Warning when sensor setup was skipped (NEVER falsely claim active) */}
      {!rider.monitoringActive && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border-2 border-[#d6283c]/40 bg-[#d6283c]/10 p-4 dark:bg-rose-950/30"
        >
          <div className="flex items-start gap-3">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-[#d6283c]" />
            <div>
              <h3 className="text-sm font-bold text-[#a61b2b] dark:text-rose-200">
                Automatic Crash Detection is INACTIVE
              </h3>
              <p className="text-xs text-slate-700 dark:text-slate-300">
                {rider.sensorSetupStatus === 'SKIPPED'
                  ? 'You skipped phone sensor setup during registration. Enable hardware motion & GPS permissions to activate live crash detection.'
                  : 'Complete the sensor compatibility check to activate real-time crash monitoring.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenSensorSetup}
            className="rounded-xl bg-[#d6283c] px-4 py-2 text-xs font-bold text-white hover:bg-[#b81f31]"
          >
            Set up sensors now
          </button>
        </div>
      )}

      {actionBanner && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm text-slate-800 shadow-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
          <span>{actionBanner}</span>
          <button
            type="button"
            onClick={() => setActionBanner(null)}
            className="text-xs font-bold text-slate-500 hover:text-slate-900 dark:hover:text-white"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-2xl border border-slate-200 bg-white p-1 dark:border-slate-800 dark:bg-[#141a24]">
          <button
            type="button"
            onClick={() => setTab('MONITOR')}
            className={`flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold transition ${
              tab === 'MONITOR'
                ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            <Activity className="h-4 w-4" />
            Ride Monitor
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('LOCATION');
              loadNearbyHospitals(gps?.lat, gps?.lng);
            }}
            className={`flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold transition ${
              tab === 'LOCATION'
                ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            <MapPin className="h-4 w-4" />
            Location &amp; Hospitals ({nearbyHospitals.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('ALERTS')}
            className={`flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold transition ${
              tab === 'ALERTS'
                ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            <PhoneCall className="h-4 w-4" />
            Emergency Alerts ({alerts.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('SETTINGS')}
            className={`flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold transition ${
              tab === 'SETTINGS'
                ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            <Settings className="h-4 w-4" />
            Profile &amp; Sensors
          </button>
        </div>

        {/* Manual Emergency SOS button */}
        <button
          type="button"
          onClick={() =>
            setPendingCrash({
              classification: 'POSSIBLE_CRASH',
              confidenceScore: 100,
              shouldTriggerConfirmation: true,
              factors: {
                impactScore: 100,
                jerkScore: 100,
                gyroScore: 100,
                speedDropScore: 100,
                orientationScore: 100,
                activeRideGate: true,
              },
              metrics: {
                impactForceG: accel?.magnitudeG ?? 1.0,
                jerkGPerSec: 0,
                peakRotationDegPerSec: gyro?.angularSpeedDegPerSec ?? 0,
                orientationDeltaDeg: 0,
                speedBeforeKmh: gps?.speedKmh ?? 0,
                speedAfterKmh: 0,
                speedDropKmh: 0,
                freeFallDetected: false,
              },
              reasons: ['Manual rider SOS triggered.'],
              timestamp: Date.now(),
            })
          }
          className="flex items-center gap-2 rounded-xl bg-[#d6283c] px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-[#b81f31]"
        >
          <AlertTriangle className="h-4 w-4" />
          Manual SOS ({environment === 'demo' ? 'Demo' : 'Live'})
        </button>
      </div>

      {tab === 'MONITOR' && (
        <div className="grid gap-6 lg:grid-cols-3">
          {/* Left 2 columns: Ride Controls & Telemetry */}
          <div className="space-y-6 lg:col-span-2">
            <div className="rounded-3xl border border-slate-200/80 bg-white/95 p-6 shadow-md dark:border-slate-800 dark:bg-[#141a24]/95">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                    {environment === 'demo'
                      ? 'Multi-Sensor Crash Simulation Lab'
                      : 'Active Ride Protection'}
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    Vehicle: <strong>{rider.vehicleType}</strong> • Status:{' '}
                    <strong
                      className={
                        rider.monitoringActive
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-[#d6283c]'
                      }
                    >
                      {rider.monitoringActive ? 'Sensors Configured' : 'Sensors Inactive'}
                    </strong>
                  </p>
                </div>

                {environment === 'production' && (
                  <button
                    type="button"
                    disabled={!canStartProductionRide}
                    onClick={() => setActiveRide((v) => !v)}
                    className={`flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-bold transition disabled:cursor-not-allowed disabled:opacity-50 ${
                      activeRide
                        ? 'bg-[#d6283c] text-white hover:bg-[#b81f31]'
                        : 'bg-[#0e7c86] text-white hover:bg-[#0a636b]'
                    }`}
                  >
                    <Navigation className="h-4 w-4" />
                    {activeRide ? 'Stop Active Ride' : 'Start Active Ride'}
                  </button>
                )}
              </div>

              {sensorError && (
                <div className="mt-4 rounded-xl border border-[#d6283c]/30 bg-[#d6283c]/10 p-3 text-xs text-[#a61b2b] dark:text-rose-300">
                  {sensorError}
                </div>
              )}

              {/* Live Telemetry Grid */}
              <div className="mt-5 grid gap-3 sm:grid-cols-3">
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-900">
                  <div className="flex items-center gap-1.5 text-xs font-bold uppercase text-slate-500">
                    <Activity className="h-3.5 w-3.5 text-[#f0a30a]" />
                    Accelerometer
                  </div>
                  <div className="mt-2 font-mono text-lg font-bold text-slate-900 dark:text-white">
                    {accel ? `${accel.magnitudeG.toFixed(2)} G` : '—'}
                  </div>
                  <div className="mt-1 font-mono text-[11px] text-slate-500">
                    {accel
                      ? `X:${accel.x.toFixed(1)} Y:${accel.y.toFixed(1)} Z:${accel.z.toFixed(1)}`
                      : 'Awaiting readings'}
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-900">
                  <div className="flex items-center gap-1.5 text-xs font-bold uppercase text-slate-500">
                    <Compass className="h-3.5 w-3.5 text-[#0e7c86]" />
                    Gyroscope
                  </div>
                  <div className="mt-2 font-mono text-lg font-bold text-slate-900 dark:text-white">
                    {gyro ? `${gyro.angularSpeedDegPerSec.toFixed(0)} °/s` : '—'}
                  </div>
                  <div className="mt-1 font-mono text-[11px] text-slate-500">
                    {orient
                      ? `Tilt β:${orient.beta.toFixed(0)}° γ:${orient.gamma.toFixed(0)}°`
                      : 'Awaiting rotation'}
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-900">
                  <div className="flex items-center gap-1.5 text-xs font-bold uppercase text-slate-500">
                    <MapPin className="h-3.5 w-3.5 text-[#d6283c]" />
                    GPS &amp; Speed
                  </div>
                  <div className="mt-2 font-mono text-lg font-bold text-slate-900 dark:text-white">
                    {gps ? `${(gps.speedKmh ?? 0).toFixed(1)} km/h` : '—'}
                  </div>
                  <div className="mt-1 font-mono text-[11px] text-slate-500">
                    {gps ? `${gps.lat.toFixed(4)}, ${gps.lng.toFixed(4)}` : 'Awaiting GPS fix'}
                  </div>
                </div>
              </div>

              {/* Demo Mode Event Discrimination Controls */}
              {environment === 'demo' && (
                <div className="mt-6 rounded-2xl border border-[#f0a30a]/40 bg-[#f0a30a]/10 p-4">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-amber-100">
                    Test Multi-Sensor Classifier (Demo Sandbox Only)
                  </h3>
                  <p className="mt-1 text-xs text-slate-700 dark:text-amber-200/80">
                    Verify how GoldenHour distinguishes a real crash from potholes, braking,
                    phone drops, and sharp turns using multi-factor confidence scoring:
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => runDemoScenario('CRASH')}
                      className="rounded-xl bg-[#d6283c] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#b81f31]"
                    >
                      Simulate Possible Crash (Triggers 20s Countdown)
                    </button>
                    <button
                      type="button"
                      onClick={() => runDemoScenario('ROAD_POTHOLE')}
                      className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    >
                      Road Pothole
                    </button>
                    <button
                      type="button"
                      onClick={() => runDemoScenario('PHONE_DROP')}
                      className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    >
                      Phone Drop
                    </button>
                    <button
                      type="button"
                      onClick={() => runDemoScenario('NORMAL_BRAKING')}
                      className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    >
                      Normal Braking
                    </button>
                    <button
                      type="button"
                      onClick={() => runDemoScenario('SUDDEN_TURN')}
                      className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    >
                      Sudden Turn
                    </button>
                  </div>
                </div>
              )}

              {/* Offline SMS Fallback Option */}
              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-900/50">
                <div className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-300">
                  <WifiOff className="h-4 w-4 text-slate-500" />
                  <span>
                    <strong>Offline SMS Fallback Test:</strong> Queue emergency payload as native
                    SMS when cellular data drops.
                  </span>
                </div>
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold">
                  <input
                    type="checkbox"
                    checked={simulateOffline}
                    onChange={(e) => setSimulateOffline(e.target.checked)}
                    className="h-4 w-4 rounded accent-[#f0a30a]"
                  />
                  Simulate Offline Mode
                </label>
              </div>
            </div>

            {/* Latest Classifier Breakdown */}
            {lastAnalysis && (
              <div className="rounded-3xl border border-slate-200/80 bg-white/95 p-6 shadow-md dark:border-slate-800 dark:bg-[#141a24]/95">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Multi-Sensor Classification Result
                    </span>
                    <h3 className="mt-1 text-lg font-extrabold text-slate-900 dark:text-white">
                      {lastAnalysis.classification.replace(/_/g, ' ')}
                    </h3>
                  </div>
                  <div className="text-right">
                    <div className="font-mono text-2xl font-extrabold text-[#0e7c86] dark:text-cyan-400">
                      {lastAnalysis.confidenceScore}%
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Threshold: {thresholds.confidenceThreshold}%
                    </div>
                  </div>
                </div>

                <p className="mt-2 text-sm text-slate-700 dark:text-slate-300">
                  {lastAnalysis.reasons[0]}
                </p>

                <div className="mt-4 grid grid-cols-2 gap-2 text-xs sm:grid-cols-5">
                  {[
                    ['Impact', lastAnalysis.factors.impactScore],
                    ['Jerk', lastAnalysis.factors.jerkScore],
                    ['Rotation', lastAnalysis.factors.gyroScore],
                    ['Speed Drop', lastAnalysis.factors.speedDropScore],
                    ['Tilt Shift', lastAnalysis.factors.orientationScore],
                  ].map(([label, score]) => (
                    <div
                      key={String(label)}
                      className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 dark:border-slate-800 dark:bg-slate-900"
                    >
                      <div className="text-slate-500">{label}</div>
                      <div className="mt-0.5 font-mono font-bold text-slate-900 dark:text-white">
                        {score}%
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Right column: Configurable Experimental Thresholds */}
          <div className="space-y-6">
            <div className="rounded-3xl border border-slate-200/80 bg-white/95 p-5 shadow-md dark:border-slate-800 dark:bg-[#141a24]/95">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                <Sliders className="h-4 w-4 text-[#f0a30a]" />
                Experimental Thresholds
              </div>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Multi-factor weights prevent single-sensor false alarms.
              </p>

              <div className="mt-4 space-y-3 text-xs">
                <div>
                  <div className="flex justify-between font-medium">
                    <span>Impact Reference (G)</span>
                    <span className="font-mono font-bold">{thresholds.impactForceG} G</span>
                  </div>
                  <input
                    type="range"
                    min={2.2}
                    max={6.0}
                    step={0.2}
                    value={thresholds.impactForceG}
                    onChange={(e) =>
                      setThresholds((t) => ({ ...t, impactForceG: Number(e.target.value) }))
                    }
                    className="mt-1 w-full accent-[#f0a30a]"
                  />
                </div>

                <div>
                  <div className="flex justify-between font-medium">
                    <span>Gyro Rotation Rate</span>
                    <span className="font-mono font-bold">{thresholds.rotationDegPerSec} °/s</span>
                  </div>
                  <input
                    type="range"
                    min={90}
                    max={360}
                    step={10}
                    value={thresholds.rotationDegPerSec}
                    onChange={(e) =>
                      setThresholds((t) => ({
                        ...t,
                        rotationDegPerSec: Number(e.target.value),
                      }))
                    }
                    className="mt-1 w-full accent-[#0e7c86]"
                  />
                </div>

                <div>
                  <div className="flex justify-between font-medium">
                    <span>Min Riding Speed</span>
                    <span className="font-mono font-bold">{thresholds.minRidingSpeedKmh} km/h</span>
                  </div>
                  <input
                    type="range"
                    min={5}
                    max={30}
                    step={1}
                    value={thresholds.minRidingSpeedKmh}
                    onChange={(e) =>
                      setThresholds((t) => ({
                        ...t,
                        minRidingSpeedKmh: Number(e.target.value),
                      }))
                    }
                    className="mt-1 w-full accent-[#0e7c86]"
                  />
                </div>

                <div>
                  <div className="flex justify-between font-medium">
                    <span>Confidence Trigger</span>
                    <span className="font-mono font-bold">{thresholds.confidenceThreshold}%</span>
                  </div>
                  <input
                    type="range"
                    min={50}
                    max={90}
                    step={2}
                    value={thresholds.confidenceThreshold}
                    onChange={(e) =>
                      setThresholds((t) => ({
                        ...t,
                        confidenceThreshold: Number(e.target.value),
                      }))
                    }
                    className="mt-1 w-full accent-[#d6283c]"
                  />
                </div>
              </div>
            </div>

            {/* Medical Card Summary */}
            <div className="rounded-3xl border border-slate-200/80 bg-white/95 p-5 shadow-md dark:border-slate-800 dark:bg-[#141a24]/95">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                <HeartPulse className="h-4 w-4 text-[#d6283c]" />
                Rider Medical Summary
              </div>
              <dl className="mt-3 space-y-2 text-xs">
                <div className="flex justify-between">
                  <dt className="text-slate-500">Blood Group</dt>
                  <dd className="font-bold text-[#d6283c]">{rider.medicalProfile.bloodGroup}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-500">Emergency Contact</dt>
                  <dd className="font-semibold text-slate-900 dark:text-white">
                    {rider.emergencyContact.number}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Allergies</dt>
                  <dd className="mt-0.5 font-medium text-slate-800 dark:text-slate-200">
                    {rider.medicalProfile.allergies}
                  </dd>
                </div>
              </dl>
            </div>

            {/* Quick Nearby Hospital & Ambulance Availability Card */}
            <div className="rounded-3xl border border-slate-200/80 bg-white/95 p-5 shadow-md dark:border-slate-800 dark:bg-[#141a24]/95">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                  <Building2 className="h-4 w-4 text-[#0e7c86]" />
                  Nearby Help
                </div>
                <button
                  type="button"
                  onClick={() => setTab('LOCATION')}
                  className="text-xs font-bold text-[#0e7c86] hover:underline dark:text-cyan-400"
                >
                  Open Map
                </button>
              </div>
              <div className="mt-3 space-y-2 text-xs">
                {nearbyHospitals.slice(0, 2).map((h) => (
                  <div
                    key={h.id}
                    className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 dark:border-slate-800 dark:bg-slate-900"
                  >
                    <div className="font-bold text-slate-900 dark:text-white">{h.name}</div>
                    <div className="mt-1 flex flex-wrap gap-2 text-[11px] text-slate-600 dark:text-slate-400">
                      <span>{h.distanceKm ?? '—'} km</span>
                      <span>• {h.availableBeds} ER beds</span>
                      <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                        • {h.ambulanceUnits} ambulances
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === 'LOCATION' && (
        <div className="grid gap-6 lg:grid-cols-5">
          <div className="space-y-4 lg:col-span-3">
            <div className="rounded-3xl border border-slate-200/80 bg-white/95 p-6 shadow-md dark:border-slate-800 dark:bg-[#141a24]/95">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                    Patient Live Location Module
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    Exact GPS coordinates shared with Control Room and Hospitals during an emergency.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={refreshingGps}
                  onClick={refreshPatientLocation}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0e7c86] px-4 py-2 text-xs font-bold text-white hover:bg-[#0a636b] disabled:opacity-60"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${refreshingGps ? 'animate-spin' : ''}`} />
                  {refreshingGps ? 'Locating...' : 'Refresh GPS'}
                </button>
              </div>

              <IncidentLocationMap
                lat={gps?.lat ?? 12.9716}
                lng={gps?.lng ?? 77.5946}
                accuracyM={gps?.accuracyM ?? null}
                title={gps ? 'Your Live GPS Coordinates' : 'Default Preview Coordinates (Enable GPS for Live Fix)'}
              />

              {/* Active Ambulance En-Route Status */}
              {alerts.some(
                (a) => a.status === 'AMBULANCE_DISPATCHED' || a.status === 'IN_TREATMENT'
              ) && (
                <div className="mt-4 rounded-2xl border-2 border-[#0e7c86] bg-[#0e7c86]/10 p-4">
                  {alerts
                    .filter(
                      (a) => a.status === 'AMBULANCE_DISPATCHED' || a.status === 'IN_TREATMENT'
                    )
                    .slice(0, 1)
                    .map((activeAlert) => (
                      <div key={activeAlert.id} className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <Ambulance className="h-6 w-6 text-[#0e7c86]" />
                          <div>
                            <div className="text-sm font-extrabold text-slate-900 dark:text-white">
                              Ambulance On The Way: {activeAlert.assignedAmbulance ?? 'Assigned'}
                            </div>
                            <div className="text-xs text-slate-700 dark:text-slate-300">
                              {activeAlert.assignedHospitalName} • ETA{' '}
                              <strong>{activeAlert.ambulanceEtaMinutes ?? '—'} min</strong> •{' '}
                              <span className="font-semibold">
                                {activeAlert.hospitalConfirmationStatus === 'CONFIRMED'
                                  ? 'Hospital Confirmed Readiness'
                                  : 'Awaiting Hospital Confirmation'}
                              </span>
                            </div>
                          </div>
                        </div>
                        <AlertStatusPill status={activeAlert.status} />
                      </div>
                    ))}
                </div>
              )}
            </div>
          </div>

          <div className="space-y-4 lg:col-span-2">
            <div className="rounded-3xl border border-slate-200/80 bg-white/95 p-6 shadow-md dark:border-slate-800 dark:bg-[#141a24]/95">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                  Hospital &amp; Ambulance Availability
                </h3>
                {loadingHospitals && <RefreshCw className="h-4 w-4 animate-spin text-slate-400" />}
              </div>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Verified trauma facilities sorted by distance from your location.
              </p>

              <div className="mt-4 space-y-3">
                {nearbyHospitals.map((h) => (
                  <div
                    key={h.id}
                    className="rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-900"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-sm font-bold text-slate-900 dark:text-white">
                          {h.name}
                        </div>
                        <div className="text-[11px] font-medium text-[#0e7c86] dark:text-cyan-400">
                          {h.traumaLevel} • {h.phone}
                        </div>
                      </div>
                      <span className="rounded-full bg-slate-200 px-2.5 py-0.5 font-mono text-[11px] font-bold text-slate-800 dark:bg-slate-800 dark:text-slate-200">
                        {h.distanceKm ?? '—'} km
                      </span>
                    </div>

                    <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                      <div className="rounded-xl bg-white px-3 py-2 dark:bg-slate-800/80">
                        <div className="text-[11px] text-slate-500">Available ER Beds</div>
                        <div className="font-mono text-base font-extrabold text-[#0e7c86] dark:text-cyan-400">
                          {h.availableBeds}
                        </div>
                      </div>
                      <div className="rounded-xl bg-white px-3 py-2 dark:bg-slate-800/80">
                        <div className="text-[11px] text-slate-500">Ambulances Ready</div>
                        <div className="font-mono text-base font-extrabold text-[#f0a30a]">
                          {h.ambulanceUnits}
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === 'ALERTS' && (
        <div className="space-y-4">
          {offlineQueuedPayloads.length > 0 && (
            <div className="rounded-2xl border border-[#f0a30a]/40 bg-[#f0a30a]/10 p-4">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-amber-100">
                <MessageSquareWarning className="h-4 w-4 text-[#f0a30a]" />
                Offline Native SMS Fallback Queue ({offlineQueuedPayloads.length})
              </div>
              <p className="mt-1 font-mono text-xs text-slate-700 dark:text-amber-200">
                {offlineQueuedPayloads[0]}
              </p>
              <a
                href={`sms:${rider.emergencyContact.number}?body=${encodeURIComponent(
                  offlineQueuedPayloads[0]
                )}`}
                className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-white dark:bg-white dark:text-slate-900"
              >
                Open Native SMS App Fallback
              </a>
            </div>
          )}

          {alerts.length === 0 ? (
            <div className="rounded-3xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-[#141a24]">
              No emergency alerts recorded for your account.
            </div>
          ) : (
            alerts.map((alert) => (
              <div
                key={alert.id}
                className="rounded-3xl border border-slate-200/80 bg-white/95 p-6 shadow-md dark:border-slate-800 dark:bg-[#141a24]/95"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-bold text-slate-900 dark:text-white">
                        {alert.id}
                      </span>
                      <AlertStatusPill status={alert.status} />
                      {alert.environment === 'demo' && (
                        <span className="rounded-full bg-[#f0a30a]/20 px-2.5 py-0.5 text-[11px] font-bold text-[#9c6600] dark:text-[#f0a30a]">
                          DEMO SANDBOX
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      {new Date(alert.crashTimestamp).toLocaleString()} • Impact:{' '}
                      {alert.impactForceG.toFixed(1)}G • Speed: {alert.vehicleSpeedKmh.toFixed(0)}{' '}
                      km/h • GPS: {alert.coordinates.lat.toFixed(5)},{' '}
                      {alert.coordinates.lng.toFixed(5)}
                    </p>
                  </div>

                  {alert.status !== 'CANCELLED' &&
                    alert.status !== 'IN_TREATMENT' &&
                    alert.status !== 'TREATED' && (
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await api.cancelAlert(alert.id);
                          setAlerts((prev) =>
                            prev.map((a) => (a.id === alert.id ? res.alert : a))
                          );
                        }}
                        className="rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300"
                      >
                        Cancel Alert (I&apos;m Safe)
                      </button>
                    )}
                </div>

                {alert.assignedHospitalName && (
                  <div className="mt-4 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-xs dark:border-emerald-900 dark:bg-emerald-950/30">
                    <div className="font-bold text-emerald-900 dark:text-emerald-200">
                      Hospital &amp; Ambulance Dispatch Update
                    </div>
                    <div className="mt-1 text-emerald-800 dark:text-emerald-300">
                      Hospital: <strong>{alert.assignedHospitalName}</strong> (
                      {alert.hospitalConfirmationStatus === 'CONFIRMED'
                        ? 'Confirmed by Hospital ER'
                        : alert.hospitalConfirmationStatus === 'PENDING_CONFIRMATION'
                        ? 'Awaiting Hospital Confirmation'
                        : alert.hospitalConfirmationStatus}
                      ) • Ambulance: <strong>{alert.assignedAmbulance ?? 'Assigning'}</strong> •
                      ETA: <strong>{alert.ambulanceEtaMinutes ?? '—'} min</strong>
                    </div>
                  </div>
                )}

                {/* Honest Delivery Receipts */}
                <div className="mt-4 space-y-2">
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Notification Delivery Status
                  </div>
                  {alert.deliveryReceipts.map((r) => (
                    <div
                      key={r.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-900"
                    >
                      <div>
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {r.recipientName}
                        </span>
                        <span className="ml-2 text-slate-500">({r.channel.replace(/_/g, ' ')})</span>
                        <p className="text-[11px] text-slate-500">{r.statusDetail}</p>
                      </div>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ${
                          r.confirmed
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                            : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                        }`}
                      >
                        {r.confirmed ? (
                          <>
                            <CheckCircle2 className="h-3 w-3" /> Confirmed
                          </>
                        ) : (
                          'Pending Carrier ACK'
                        )}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'SETTINGS' && (
        <div className="grid gap-6 md:grid-cols-2">
          <div className="rounded-3xl border border-slate-200/80 bg-white/95 p-6 shadow-md dark:border-slate-800 dark:bg-[#141a24]/95">
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">
              Sensor &amp; Crash Protection Setup
            </h3>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Current state:{' '}
              <strong
                className={
                  rider.monitoringActive ? 'text-emerald-600 dark:text-emerald-400' : 'text-[#d6283c]'
                }
              >
                {rider.monitoringActive
                  ? 'Active (Compatible Sensors Verified)'
                  : 'Inactive — Sensor Setup Required'}
              </strong>
            </p>
            <button
              type="button"
              onClick={onOpenSensorSetup}
              className="mt-4 inline-flex items-center gap-2 rounded-xl bg-[#0e7c86] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#0a636b]"
            >
              <ShieldCheck className="h-4 w-4" />
              {rider.monitoringActive ? 'Re-run Sensor Compatibility Test' : 'Activate Sensors Now'}
            </button>
          </div>

          <form
            onSubmit={handleSaveProfile}
            className="space-y-3 rounded-3xl border border-slate-200/80 bg-white/95 p-6 shadow-md dark:border-slate-800 dark:bg-[#141a24]/95"
          >
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">
              Update Medical &amp; Emergency Info
            </h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <input
                type="text"
                value={emgName}
                onChange={(e) => setEmgName(e.target.value)}
                placeholder="Emergency Contact Name"
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
              />
              <input
                type="tel"
                value={emgNumber}
                onChange={(e) => setEmgNumber(e.target.value)}
                placeholder="Emergency Contact Number"
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <select
                value={bloodGroup}
                onChange={(e) => setBloodGroup(e.target.value as BloodGroup)}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
              >
                {(['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'Unknown'] as BloodGroup[]).map(
                  (bg) => (
                    <option key={bg} value={bg}>
                      {bg}
                    </option>
                  )
                )}
              </select>
              <select
                value={vehicleType}
                onChange={(e) => setVehicleType(e.target.value as VehicleType)}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
              >
                {(
                  [
                    'Motorcycle / Scooter',
                    'Car / Sedan / SUV',
                    'Bicycle / E-Bike',
                    'Auto-Rickshaw',
                    'Commercial / Delivery EV',
                  ] as VehicleType[]
                ).map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
            <input
              type="text"
              value={allergies}
              onChange={(e) => setAllergies(e.target.value)}
              placeholder="Known allergies"
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
            />
            <textarea
              rows={2}
              value={medicalInfo}
              onChange={(e) => setMedicalInfo(e.target.value)}
              placeholder="Medical conditions or notes"
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
            />
            <button
              type="submit"
              disabled={savingProfile}
              className="rounded-xl bg-[#f0a30a] px-4 py-2.5 text-sm font-bold text-slate-950 hover:bg-[#d99106]"
            >
              {savingProfile ? 'Saving...' : 'Save Medical Profile'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
