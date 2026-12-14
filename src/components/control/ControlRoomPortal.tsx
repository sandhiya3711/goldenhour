import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Ambulance,
  Building2,
  CheckCircle2,
  Clock,
  FlaskConical,
  Loader2,
  Lock,
  MapPin,
  Phone,
  Radio,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  X,
} from 'lucide-react';
import type {
  ControlRoomUser,
  EmergencyAlert,
  HospitalProfile,
} from '../../../shared/types.ts';
import { api, getStoredToken, setStoredToken } from '../../services/api.ts';
import { AlertStatusPill } from '../StatusBadge.tsx';
import { IncidentLocationMap, distanceKmBetween } from '../IncidentLocationMap.tsx';

interface ControlRoomPortalProps {
  user: ControlRoomUser | null;
  onAuthenticated: (user: ControlRoomUser) => void;
}

export const ControlRoomPortal: React.FC<ControlRoomPortalProps> = ({
  user,
  onAuthenticated,
}) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [tab, setTab] = useState<'LIVE_ALERTS' | 'DEMO_QUEUE' | 'HOSPITALS'>('LIVE_ALERTS');
  const [alerts, setAlerts] = useState<EmergencyAlert[]>([]);
  const [hospitals, setHospitals] = useState<(HospitalProfile & { distanceKm: number | null })[]>(
    []
  );
  const [selectedHospByAlert, setSelectedHospByAlert] = useState<Record<string, string>>({});
  const [dispatchingId, setDispatchingId] = useState<string | null>(null);
  const [incomingAlertPopup, setIncomingAlertPopup] = useState<EmergencyAlert | null>(null);

  const loadData = useCallback(async () => {
    if (!user?.authorized) return;
    try {
      const [alertsRes, hospRes] = await Promise.all([api.getAlerts(), api.getHospitals(12.9716, 77.5946)]);
      setAlerts(alertsRes.alerts);
      setHospitals(hospRes.hospitals);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load control room data');
    }
  }, [user?.authorized]);

  useEffect(() => {
    if (!user?.authorized) return;
    loadData();
    const token = getStoredToken();
    if (!token) return;
    const es = new EventSource(`/api/stream?token=${encodeURIComponent(token)}`);
    const handleAlertCreated = (ev: MessageEvent) => {
      try {
        const alert = JSON.parse(ev.data) as EmergencyAlert;
        setAlerts((prev) => {
          const exists = prev.some((a) => a.id === alert.id);
          return exists
            ? prev.map((a) => (a.id === alert.id ? alert : a))
            : [alert, ...prev];
        });
        setIncomingAlertPopup(alert);
      } catch {
        // ignore
      }
    };
    const handleAlertUpdated = (ev: MessageEvent) => {
      try {
        const alert = JSON.parse(ev.data) as EmergencyAlert;
        setAlerts((prev) => {
          const exists = prev.some((a) => a.id === alert.id);
          return exists
            ? prev.map((a) => (a.id === alert.id ? alert : a))
            : [alert, ...prev];
        });
      } catch {
        // ignore
      }
    };
    const handleHospital = (ev: MessageEvent) => {
      try {
        const h = JSON.parse(ev.data) as HospitalProfile;
        setHospitals((prev) => {
          const exists = prev.some((x) => x.id === h.id);
          return exists
            ? prev.map((x) => (x.id === h.id ? { ...h, distanceKm: x.distanceKm } : x))
            : [{ ...h, distanceKm: null }, ...prev];
        });
      } catch {
        // ignore
      }
    };
    es.addEventListener('alert_created', handleAlertCreated);
    es.addEventListener('alert_updated', handleAlertUpdated);
    es.addEventListener('hospital_updated', handleHospital);
    return () => es.close();
  }, [user?.authorized, loadData]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await api.controlRoomLogin(email, password);
      setStoredToken(res.token);
      onAuthenticated(res.user as ControlRoomUser);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authorization failed');
    } finally {
      setLoading(false);
    }
  };

  const handleDispatch = async (alert: EmergencyAlert, nearestHospitalId?: string) => {
    setDispatchingId(alert.id);
    setError(null);
    try {
      const verifiedHospitals = hospitals.filter((h) => h.verified);
      const chosenId =
        selectedHospByAlert[alert.id] ?? nearestHospitalId ?? verifiedHospitals[0]?.id;
      const res = await api.dispatchAlert(alert.id, {
        hospitalId: alert.environment === 'production' ? chosenId : undefined,
        ambulanceUnit: alert.environment === 'demo' ? 'DEMO-AMB-01' : 'ALS-AMB-04',
        etaMinutes: 6,
      });
      setAlerts((prev) => prev.map((a) => (a.id === alert.id ? res.alert : a)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Dispatch failed');
    } finally {
      setDispatchingId(null);
    }
  };

  const handleToggleVerifyHospital = async (hosp: HospitalProfile) => {
    try {
      const res = await api.verifyHospital(hosp.id, !hosp.verified);
      setHospitals((prev) =>
        prev.map((h) => (h.id === hosp.id ? { ...res.hospital, distanceKm: h.distanceKm } : h))
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update verification');
    }
  };

  if (!user) {
    return (
      <div className="mx-auto max-w-xl">
        <div className="rounded-3xl border border-slate-200/80 bg-white/95 p-6 shadow-xl dark:border-slate-800 dark:bg-[#141a24]/95 sm:p-8">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#d6283c]/15 px-3 py-1 text-xs font-semibold text-[#d6283c]">
            <Radio className="h-3.5 w-3.5" />
            GoldenHour Command Center
          </span>
          <h2 className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">
            Control Room Dispatcher Sign In
          </h2>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
            Authorized control room accounts only. Role-based access protects rider telemetry and
            dispatch controls.
          </p>

          {error && (
            <div
              role="alert"
              className="mt-4 flex items-start gap-2 rounded-xl border border-[#d6283c]/30 bg-[#d6283c]/10 p-3 text-sm text-[#a61b2b] dark:text-rose-300"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleLogin} className="mt-5 space-y-4">
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase text-slate-600 dark:text-slate-400">
                Dispatcher Email
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="dispatch@goldenhour.local"
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-900"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase text-slate-600 dark:text-slate-400">
                Password
              </label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-900"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 py-3 text-sm font-bold text-white hover:bg-slate-800 dark:bg-[#f0a30a] dark:text-slate-950"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Lock className="h-4 w-4" />}
              Authorize Control Room Session
            </button>

            <div className="space-y-1.5 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-3 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-900/50 dark:text-slate-400">
              <div className="font-semibold">Local Test Accounts:</div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setEmail('dispatch@goldenhour.local');
                    setPassword('control123');
                  }}
                  className="rounded-lg bg-emerald-100 px-2.5 py-1 font-semibold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
                >
                  Authorized: Lead Dispatcher
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEmail('trainee@goldenhour.local');
                    setPassword('trainee123');
                  }}
                  className="rounded-lg bg-rose-100 px-2.5 py-1 font-semibold text-rose-800 dark:bg-rose-950 dark:text-rose-300"
                >
                  Unauthorized: Trainee (Tests 403)
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>
    );
  }

  const productionAlerts = alerts.filter((a) => a.environment === 'production');
  const demoAlerts = alerts.filter((a) => a.environment === 'demo');
  const displayedAlerts = tab === 'LIVE_ALERTS' ? productionAlerts : demoAlerts;
  const verifiedHospitals = hospitals.filter((h) => h.verified);

  return (
    <div className="space-y-6">
      {/* Incoming Accident Pop-up Alert for Control Room */}
      {incomingAlertPopup && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="ctrl-incident-popup-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-xl overflow-hidden rounded-3xl border-2 border-[#d6283c] bg-white shadow-2xl dark:bg-[#141a24]">
            <div className="flex items-center justify-between bg-[#d6283c] px-6 py-4 text-white">
              <div className="flex items-center gap-2.5">
                <ShieldAlert className="h-6 w-6 animate-pulse" />
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-rose-100">
                    {incomingAlertPopup.environment === 'demo'
                      ? 'DEMO SANDBOX ACCIDENT ALERT'
                      : 'NEW ACCIDENT ALERT RECEIVED'}
                  </p>
                  <h3 id="ctrl-incident-popup-title" className="text-lg font-extrabold">
                    {incomingAlertPopup.riderName} • {incomingAlertPopup.impactForceG.toFixed(1)}G Impact
                  </h3>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close accident alert popup"
                onClick={() => setIncomingAlertPopup(null)}
                className="rounded-lg p-1 text-white/80 hover:bg-white/20 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-4 p-6">
              <div className="grid grid-cols-3 gap-2 rounded-2xl border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-800 dark:bg-slate-900">
                <div>
                  <span className="text-slate-500">Vehicle</span>
                  <div className="font-bold text-slate-900 dark:text-white">
                    {incomingAlertPopup.vehicleType}
                  </div>
                </div>
                <div>
                  <span className="text-slate-500">Speed</span>
                  <div className="font-mono font-bold text-slate-900 dark:text-white">
                    {incomingAlertPopup.vehicleSpeedKmh.toFixed(0)} km/h
                  </div>
                </div>
                <div>
                  <span className="text-slate-500">Blood Group</span>
                  <div className="font-bold text-[#d6283c]">
                    {incomingAlertPopup.medicalProfile.bloodGroup}
                  </div>
                </div>
              </div>

              <IncidentLocationMap
                lat={incomingAlertPopup.coordinates.lat}
                lng={incomingAlertPopup.coordinates.lng}
                accuracyM={incomingAlertPopup.coordinates.accuracyM}
                title="Exact Incident Location"
                compact
              />

              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIncomingAlertPopup(null)}
                  className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200"
                >
                  Dismiss
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTab(incomingAlertPopup.environment === 'demo' ? 'DEMO_QUEUE' : 'LIVE_ALERTS');
                    setIncomingAlertPopup(null);
                  }}
                  className="rounded-xl bg-[#d6283c] px-4 py-2 text-xs font-bold text-white hover:bg-[#b81f31]"
                >
                  Open Incident &amp; Dispatch Ambulance
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-slate-200/80 bg-white/95 p-6 shadow-md dark:border-slate-800 dark:bg-[#141a24]/95">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#0e7c86]/15 px-3 py-0.5 text-xs font-bold text-[#0e7c86] dark:text-cyan-300">
            Badge {user.badgeId} • Authorized Dispatcher
          </span>
          <h2 className="mt-1.5 text-2xl font-extrabold text-slate-900 dark:text-white">
            GoldenHour Control Room — {user.name}
          </h2>
        </div>

        <div className="inline-flex rounded-2xl bg-slate-100 p-1 dark:bg-slate-800">
          <button
            type="button"
            onClick={() => setTab('LIVE_ALERTS')}
            className={`rounded-xl px-3.5 py-2 text-xs font-bold ${
              tab === 'LIVE_ALERTS'
                ? 'bg-[#d6283c] text-white'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            Live Production ({productionAlerts.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('DEMO_QUEUE')}
            className={`rounded-xl px-3.5 py-2 text-xs font-bold ${
              tab === 'DEMO_QUEUE'
                ? 'bg-[#f0a30a] text-slate-950'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            Demo Sandbox ({demoAlerts.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('HOSPITALS')}
            className={`rounded-xl px-3.5 py-2 text-xs font-bold ${
              tab === 'HOSPITALS'
                ? 'bg-[#0e7c86] text-white'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            Hospitals ({hospitals.length})
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-[#d6283c]/30 bg-[#d6283c]/10 p-3 text-sm text-[#a61b2b] dark:text-rose-300">
          {error}
        </div>
      )}

      {tab === 'HOSPITALS' ? (
        <div className="grid gap-4 md:grid-cols-2">
          {hospitals.map((h) => (
            <div
              key={h.id}
              className="flex flex-col justify-between gap-4 rounded-3xl border border-slate-200/80 bg-white/95 p-5 shadow-md dark:border-slate-800 dark:bg-[#141a24]/95"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-500">{h.traumaLevel}</span>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ${
                      h.verified
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                        : 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-300'
                    }`}
                  >
                    {h.verified ? (
                      <>
                        <ShieldCheck className="h-3.5 w-3.5" /> Verified
                      </>
                    ) : (
                      <>
                        <ShieldOff className="h-3.5 w-3.5" /> Pending Verification
                      </>
                    )}
                  </span>
                </div>
                <h3 className="mt-1.5 text-lg font-bold text-slate-900 dark:text-white">
                  {h.name}
                </h3>
                <p className="text-xs text-slate-500">
                  {h.email} • {h.phone} • Beds: {h.availableBeds} • Ambulances: {h.ambulanceUnits}
                </p>
              </div>

              <button
                type="button"
                onClick={() => handleToggleVerifyHospital(h)}
                className={`rounded-xl px-4 py-2 text-xs font-bold ${
                  h.verified
                    ? 'border border-slate-300 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300'
                    : 'bg-[#0e7c86] text-white hover:bg-[#0a636b]'
                }`}
              >
                {h.verified ? 'Revoke Verification' : 'Verify Hospital Now'}
              </button>
            </div>
          ))}
        </div>
      ) : displayedAlerts.length === 0 ? (
        <div className="rounded-3xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-[#141a24]">
          {tab === 'LIVE_ALERTS'
            ? 'No active production crash alerts right now.'
            : 'No Demo Sandbox alerts recorded yet.'}
        </div>
      ) : (
        <div className="space-y-4">
          {displayedAlerts.map((alert) => {
            const rankedHospitals = verifiedHospitals
              .map((h) => ({
                ...h,
                incidentDistanceKm: distanceKmBetween(
                  alert.coordinates.lat,
                  alert.coordinates.lng,
                  h.lat,
                  h.lng
                ),
              }))
              .sort((a, b) => a.incidentDistanceKm - b.incidentDistanceKm);

            const selectedHospId =
              selectedHospByAlert[alert.id] ?? rankedHospitals[0]?.id ?? '';
            const selectedHospital =
              rankedHospitals.find((h) => h.id === selectedHospId) ?? rankedHospitals[0];

            return (
              <div
                key={alert.id}
                className="rounded-3xl border border-slate-200/80 bg-white/95 p-6 shadow-md dark:border-slate-800 dark:bg-[#141a24]/95"
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-bold text-slate-900 dark:text-white">
                        {alert.id}
                      </span>
                      <AlertStatusPill status={alert.status} />
                      {alert.environment === 'demo' && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#f0a30a]/20 px-2.5 py-0.5 text-[11px] font-bold text-[#9c6600] dark:text-[#f0a30a]">
                          <FlaskConical className="h-3 w-3" /> DEMO SANDBOX
                        </span>
                      )}
                      {alert.hospitalConfirmationStatus === 'PENDING_CONFIRMATION' && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-900 dark:bg-amber-950 dark:text-amber-300">
                          <Clock className="h-3 w-3" /> Awaiting Hospital Confirmation
                        </span>
                      )}
                      {alert.hospitalConfirmationStatus === 'CONFIRMED' && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                          <CheckCircle2 className="h-3 w-3" /> Hospital Confirmed
                        </span>
                      )}
                    </div>
                    <h3 className="mt-1 text-lg font-bold text-slate-900 dark:text-white">
                      {alert.riderName} ({alert.riderId}) • {alert.vehicleType}
                    </h3>
                    <p className="text-xs text-slate-500">
                      Mobile: {alert.riderMobile} • Impact:{' '}
                      <strong>{alert.impactForceG.toFixed(1)}G</strong> • Speed:{' '}
                      <strong>{alert.vehicleSpeedKmh.toFixed(0)} km/h</strong> • Blood:{' '}
                      <strong className="text-[#d6283c]">{alert.medicalProfile.bloodGroup}</strong>
                    </p>
                    <p className="mt-1 flex items-center gap-1 font-mono text-xs text-slate-500">
                      <MapPin className="h-3.5 w-3.5 text-[#d6283c]" />
                      {alert.coordinates.lat.toFixed(5)}, {alert.coordinates.lng.toFixed(5)}
                    </p>
                  </div>

                  {alert.assignedHospitalName && (
                    <div
                      className={`rounded-2xl border px-4 py-2.5 text-xs ${
                        alert.hospitalConfirmationStatus === 'CONFIRMED'
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200'
                          : 'border-amber-200 bg-amber-50 text-amber-950 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200'
                      }`}
                    >
                      <div className="flex items-center gap-1 font-bold">
                        {alert.hospitalConfirmationStatus === 'CONFIRMED' ? (
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                        ) : (
                          <Clock className="h-3.5 w-3.5 text-[#f0a30a]" />
                        )}
                        Dispatched: {alert.assignedAmbulance} (ETA {alert.ambulanceEtaMinutes}m)
                      </div>
                      <div className="mt-0.5 flex items-center gap-1">
                        <Building2 className="h-3 w-3" /> Assigned: {alert.assignedHospitalName}
                      </div>
                      <div className="mt-0.5 text-[11px] font-semibold">
                        Hospital Status:{' '}
                        {alert.hospitalConfirmationStatus === 'CONFIRMED'
                          ? 'Confirmed ER Readiness'
                          : alert.hospitalConfirmationStatus === 'PENDING_CONFIRMATION'
                          ? 'Pending Hospital ER Confirmation'
                          : alert.hospitalConfirmationStatus}
                      </div>
                    </div>
                  )}
                </div>

                {alert.hospitalConfirmationStatus === 'DECLINED' &&
                  alert.status === 'DELIVERED_TO_CONTROL_ROOM' && (
                    <div className="mt-3 rounded-xl border border-[#d6283c]/40 bg-[#d6283c]/10 p-3 text-xs font-semibold text-[#a61b2b] dark:text-rose-200">
                      Previous hospital declined assignment ({alert.hospitalConfirmationNote}).
                      Please assign the next nearest hospital below.
                    </div>
                  )}

                {/* Nearest Hospital Details & Ambulance Assignment Section */}
                {alert.status === 'DELIVERED_TO_CONTROL_ROOM' && (
                  <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50/90 p-4 dark:border-slate-800 dark:bg-slate-900/70">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#0e7c86] dark:text-cyan-400">
                        <Building2 className="h-4 w-4" />
                        Nearest Verified Hospital &amp; Ambulance Dispatch Assignment
                      </div>
                      {selectedHospital && alert.environment === 'production' && (
                        <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                          Nearest Match: {selectedHospital.incidentDistanceKm} km away
                        </span>
                      )}
                    </div>

                    {alert.environment === 'production' && selectedHospital ? (
                      <div className="mt-3 grid gap-3 lg:grid-cols-3">
                        <div className="space-y-2 lg:col-span-2">
                          <label className="block text-[11px] font-semibold text-slate-500">
                            Select Hospital to Assign (ranked nearest to crash site)
                          </label>
                          <div className="grid gap-2 sm:grid-cols-2">
                            {rankedHospitals.map((h, idx) => {
                              const isSelected = h.id === selectedHospital.id;
                              return (
                                <button
                                  key={h.id}
                                  type="button"
                                  onClick={() =>
                                    setSelectedHospByAlert((prev) => ({
                                      ...prev,
                                      [alert.id]: h.id,
                                    }))
                                  }
                                  className={`rounded-xl border p-3 text-left text-xs transition ${
                                    isSelected
                                      ? 'border-[#0e7c86] bg-[#0e7c86]/10 ring-1 ring-[#0e7c86] dark:bg-[#0e7c86]/20'
                                      : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-700 dark:bg-slate-800/70'
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-1">
                                    <span className="font-bold text-slate-900 dark:text-white">
                                      {idx === 0 ? '★ Nearest: ' : ''}
                                      {h.name}
                                    </span>
                                    <span className="font-mono font-bold text-[#0e7c86] dark:text-cyan-300">
                                      {h.incidentDistanceKm} km
                                    </span>
                                  </div>
                                  <div className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">
                                    {h.traumaLevel} • <strong>{h.availableBeds}</strong> ER beds •{' '}
                                    <strong>{h.ambulanceUnits}</strong> ambulances
                                  </div>
                                  <div className="mt-1 flex items-center gap-1 text-[11px] text-slate-500">
                                    <Phone className="h-3 w-3" /> {h.phone}
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-3.5 text-xs dark:border-slate-700 dark:bg-slate-800/80">
                          <div>
                            <div className="text-[11px] font-bold uppercase text-slate-500">
                              Selected Hospital Summary
                            </div>
                            <div className="mt-1 font-bold text-slate-900 dark:text-white">
                              {selectedHospital.name}
                            </div>
                            <div className="mt-1 space-y-0.5 text-[11px] text-slate-600 dark:text-slate-300">
                              <div>Distance: {selectedHospital.incidentDistanceKm} km</div>
                              <div>Available ER Beds: {selectedHospital.availableBeds}</div>
                              <div>Ambulance Units: {selectedHospital.ambulanceUnits}</div>
                              <div>Trauma: {selectedHospital.traumaLevel}</div>
                            </div>
                          </div>

                          <button
                            type="button"
                            disabled={dispatchingId === alert.id}
                            onClick={() => handleDispatch(alert, selectedHospital.id)}
                            className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#d6283c] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#b81f31]"
                          >
                            <Ambulance className="h-4 w-4" />
                            Assign Hospital &amp; Dispatch Ambulance
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="mt-3 flex justify-end">
                        <button
                          type="button"
                          disabled={dispatchingId === alert.id}
                          onClick={() => handleDispatch(alert)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-[#d6283c] px-4 py-2 text-xs font-bold text-white hover:bg-[#b81f31]"
                        >
                          <Ambulance className="h-4 w-4" />
                          Simulate Ambulance Dispatch
                        </button>
                      </div>
                    )}
                  </div>
                )}

                <div className="mt-4">
                  <IncidentLocationMap
                    lat={alert.coordinates.lat}
                    lng={alert.coordinates.lng}
                    accuracyM={alert.coordinates.accuracyM}
                    originLat={selectedHospital?.lat}
                    originLng={selectedHospital?.lng}
                    title="Where the Incident Happened"
                    compact
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
