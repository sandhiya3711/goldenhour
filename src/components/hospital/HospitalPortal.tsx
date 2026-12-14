import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Ambulance,
  Building2,
  CheckCircle2,
  Clock,
  HeartPulse,
  Loader2,
  Lock,
  MapPin,
  ShieldAlert,
  ShieldCheck,
  Stethoscope,
  X,
} from 'lucide-react';
import type { EmergencyAlert, HospitalProfile } from '../../../shared/types.ts';
import { api, getStoredToken, setStoredToken } from '../../services/api.ts';
import { AlertStatusPill } from '../StatusBadge.tsx';
import { IncidentLocationMap } from '../IncidentLocationMap.tsx';

interface HospitalPortalProps {
  hospital: HospitalProfile | null;
  onAuthenticated: (hospital: HospitalProfile) => void;
}

export const HospitalPortal: React.FC<HospitalPortalProps> = ({
  hospital,
  onAuthenticated,
}) => {
  const [authTab, setAuthTab] = useState<'LOGIN' | 'REGISTER'>('LOGIN');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [traumaLevel, setTraumaLevel] = useState('Level I Trauma Center');
  const [availableBeds, setAvailableBeds] = useState(8);
  const [ambulanceUnits, setAmbulanceUnits] = useState(3);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [alerts, setAlerts] = useState<EmergencyAlert[]>([]);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [incomingCasePopup, setIncomingCasePopup] = useState<EmergencyAlert | null>(null);

  const loadAlerts = useCallback(async () => {
    if (!hospital?.verified) return;
    try {
      const res = await api.getAlerts();
      setAlerts(res.alerts);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load hospital alerts');
    }
  }, [hospital?.verified]);

  useEffect(() => {
    if (!hospital) return;
    loadAlerts();
    const token = getStoredToken();
    if (!token) return;

    const es = new EventSource(`/api/stream?token=${encodeURIComponent(token)}`);
    const handleAlert = (ev: MessageEvent) => {
      try {
        const alert = JSON.parse(ev.data) as EmergencyAlert;
        const isDemoHospital = hospital.id === 'demo-hospital';
        if (isDemoHospital && alert.environment !== 'demo') return;
        if (!isDemoHospital && alert.environment !== 'production') return;
        setAlerts((prev) => {
          const exists = prev.some((a) => a.id === alert.id);
          return exists
            ? prev.map((a) => (a.id === alert.id ? alert : a))
            : [alert, ...prev];
        });
        if (
          alert.status === 'DELIVERED_TO_CONTROL_ROOM' ||
          alert.status === 'AMBULANCE_DISPATCHED'
        ) {
          setIncomingCasePopup(alert);
        }
      } catch {
        // ignore
      }
    };
    const handleHospitalUpdate = (ev: MessageEvent) => {
      try {
        const updated = JSON.parse(ev.data) as HospitalProfile;
        if (updated.id === hospital.id) {
          onAuthenticated(updated);
        }
      } catch {
        // ignore
      }
    };
    es.addEventListener('alert_created', handleAlert);
    es.addEventListener('alert_updated', handleAlert);
    es.addEventListener('hospital_updated', handleHospitalUpdate);
    return () => es.close();
  }, [hospital, loadAlerts, onAuthenticated]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await api.hospitalLogin(email, password);
      setStoredToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await api.hospitalRegister({
        name,
        email,
        password,
        phone,
        traumaLevel,
        availableBeds,
        ambulanceUnits,
      });
      setStoredToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed');
    } finally {
      setLoading(false);
    }
  };

  const handleStatusUpdate = async (
    alertId: string,
    status: 'HOSPITAL_NOTIFIED' | 'IN_TREATMENT' | 'TREATED'
  ) => {
    setUpdatingId(alertId);
    setError(null);
    try {
      const res = await api.updateHospitalAlertStatus(alertId, status);
      setAlerts((prev) => prev.map((a) => (a.id === alertId ? res.alert : a)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update status');
    } finally {
      setUpdatingId(null);
    }
  };

  const handleConfirmAssignment = async (
    alertId: string,
    decision: 'CONFIRMED' | 'DECLINED'
  ) => {
    setUpdatingId(alertId);
    setError(null);
    try {
      const res = await api.confirmHospitalAssignment(alertId, decision);
      setAlerts((prev) =>
        decision === 'DECLINED'
          ? prev.map((a) => (a.id === alertId ? res.alert : a))
          : prev.map((a) => (a.id === alertId ? res.alert : a))
      );
      if (incomingCasePopup?.id === alertId) {
        setIncomingCasePopup(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to confirm hospital assignment');
    } finally {
      setUpdatingId(null);
    }
  };

  if (!hospital) {
    return (
      <div className="mx-auto max-w-xl">
        <div className="rounded-3xl border border-slate-200/80 bg-white/95 p-6 shadow-xl dark:border-slate-800 dark:bg-[#141a24]/95 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#0e7c86]/15 px-3 py-1 text-xs font-semibold text-[#0e7c86] dark:text-cyan-300">
                <Building2 className="h-3.5 w-3.5" />
                Hospital Emergency Portal
              </span>
              <h2 className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">
                {authTab === 'LOGIN' ? 'Hospital Staff Sign In' : 'Register Facility for Verification'}
              </h2>
            </div>

            <div className="inline-flex rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => {
                  setAuthTab('LOGIN');
                  setError(null);
                }}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                  authTab === 'LOGIN'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Login
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthTab('REGISTER');
                  setError(null);
                }}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                  authTab === 'REGISTER'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Apply
              </button>
            </div>
          </div>

          <p className="mt-2 text-xs text-slate-600 dark:text-slate-400">
            Hospital accounts must be verified by GoldenHour Control Room before accessing
            live crash alerts or rider medical profiles.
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

          {authTab === 'LOGIN' ? (
            <form onSubmit={handleLogin} className="mt-5 space-y-4">
              <div>
                <label className="mb-1 block text-xs font-semibold uppercase text-slate-600 dark:text-slate-400">
                  Hospital Email
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="er@apollotrauma.local"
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
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#0e7c86] px-5 py-3 text-sm font-bold text-white hover:bg-[#0a636b] disabled:opacity-60"
              >
                {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Lock className="h-4 w-4" />}
                Sign In to Hospital Portal
              </button>

              <div className="space-y-1.5 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-3 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-900/50 dark:text-slate-400">
                <div className="font-semibold">Local Test Accounts:</div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setEmail('er@apollotrauma.local');
                      setPassword('hospital123');
                    }}
                    className="rounded-lg bg-emerald-100 px-2.5 py-1 font-semibold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
                  >
                    Verified: Apollo Trauma
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEmail('pending@cityclinic.local');
                      setPassword('pending123');
                    }}
                    className="rounded-lg bg-amber-100 px-2.5 py-1 font-semibold text-amber-900 dark:bg-amber-950 dark:text-amber-300"
                  >
                    Unverified: Sunrise Clinic
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEmail('demo-hospital@goldenhour.local');
                      setPassword('demo123');
                    }}
                    className="rounded-lg bg-[#f0a30a]/25 px-2.5 py-1 font-semibold text-[#9c6600] dark:text-[#f0a30a]"
                  >
                    Demo Sandbox Hospital
                  </button>
                </div>
              </div>
            </form>
          ) : (
            <form onSubmit={handleRegister} className="mt-5 space-y-3">
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Hospital Name"
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-900"
              />
              <div className="grid gap-3 sm:grid-cols-2">
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Official ER Email"
                  className="rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-900"
                />
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Password"
                  className="rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-900"
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <input
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="ER Phone"
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
                />
                <input
                  type="number"
                  min={1}
                  value={availableBeds}
                  onChange={(e) => setAvailableBeds(Number(e.target.value))}
                  placeholder="ER Beds"
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
                />
                <input
                  type="number"
                  min={0}
                  value={ambulanceUnits}
                  onChange={(e) => setAmbulanceUnits(Number(e.target.value))}
                  placeholder="Ambulances"
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
                />
              </div>
              <select
                value={traumaLevel}
                onChange={(e) => setTraumaLevel(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
              >
                <option>Level I Trauma Center</option>
                <option>Level II Trauma Center</option>
                <option>Primary Urgent Care</option>
              </select>
              <button
                type="submit"
                disabled={loading}
                className="w-full rounded-xl bg-[#f0a30a] px-5 py-3 text-sm font-bold text-slate-950 hover:bg-[#d99106]"
              >
                {loading ? 'Submitting...' : 'Submit for Control Room Verification'}
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  // Unverified Hospital Gate
  if (!hospital.verified) {
    return (
      <div className="mx-auto max-w-2xl rounded-3xl border-2 border-[#f0a30a]/50 bg-white/95 p-8 text-center shadow-xl dark:bg-[#141a24]/95">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#f0a30a]/20 text-[#b87800] dark:text-[#f0a30a]">
          <Clock className="h-7 w-7" />
        </div>
        <h2 className="mt-4 text-2xl font-extrabold text-slate-900 dark:text-white">
          Hospital Verification Pending
        </h2>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
          <strong>{hospital.name}</strong> ({hospital.email}) is not yet verified. To protect
          rider medical and location privacy, unverified facilities cannot access patient
          emergency alerts or trauma dashboards.
        </p>
        <div className="mt-5 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
          An authorized dispatcher in the <strong>Control Room Portal</strong> can verify this
          hospital under the &ldquo;Hospitals&rdquo; tab. This screen updates automatically once
          verified.
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Hospital Incoming Accident & Ambulance Location Pop-up */}
      {incomingCasePopup && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="hosp-incident-popup-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-xl overflow-hidden rounded-3xl border-2 border-[#d6283c] bg-white shadow-2xl dark:bg-[#141a24]">
            <div className="flex items-center justify-between bg-[#d6283c] px-6 py-4 text-white">
              <div className="flex items-center gap-2.5">
                <ShieldAlert className="h-6 w-6 animate-pulse" />
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-rose-100">
                    EMERGENCY AMBULANCE &amp; TRAUMA ALERT
                  </p>
                  <h3 id="hosp-incident-popup-title" className="text-lg font-extrabold">
                    {incomingCasePopup.riderName} • Blood {incomingCasePopup.medicalProfile.bloodGroup}
                  </h3>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close hospital emergency popup"
                onClick={() => setIncomingCasePopup(null)}
                className="rounded-lg p-1 text-white/80 hover:bg-white/20 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-4 p-6">
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Exact accident site coordinates &amp; ambulance dispatch route from{' '}
                <strong>{hospital.name}</strong>:
              </p>
              <IncidentLocationMap
                lat={incomingCasePopup.coordinates.lat}
                lng={incomingCasePopup.coordinates.lng}
                accuracyM={incomingCasePopup.coordinates.accuracyM}
                originLat={hospital.lat}
                originLng={hospital.lng}
                title="Exact Accident Site (Ambulance Emergency Target)"
                compact
              />
              <div className="flex flex-wrap justify-end gap-2">
                {incomingCasePopup.assignedHospitalId === hospital.id &&
                incomingCasePopup.hospitalConfirmationStatus === 'PENDING_CONFIRMATION' ? (
                  <>
                    <button
                      type="button"
                      disabled={updatingId === incomingCasePopup.id}
                      onClick={() => handleConfirmAssignment(incomingCasePopup.id, 'DECLINED')}
                      className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200"
                    >
                      Decline (No Capacity)
                    </button>
                    <button
                      type="button"
                      disabled={updatingId === incomingCasePopup.id}
                      onClick={() => handleConfirmAssignment(incomingCasePopup.id, 'CONFIRMED')}
                      className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                    >
                      Confirm Assignment &amp; Accept Patient
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setIncomingCasePopup(null)}
                    className="rounded-xl bg-[#0e7c86] px-4 py-2 text-xs font-bold text-white hover:bg-[#0a636b]"
                  >
                    Acknowledge &amp; Prepare Trauma Bay
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Verified Facility Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-slate-200/80 bg-white/95 p-6 shadow-md dark:border-slate-800 dark:bg-[#141a24]/95">
        <div>
          <div className="flex items-center gap-2">
            {hospital.id === 'demo-hospital' ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#f0a30a]/20 px-2.5 py-0.5 text-xs font-bold text-[#9c6600] dark:text-[#f0a30a]">
                DEMO SANDBOX HOSPITAL (TRAINING ONLY)
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                <ShieldCheck className="h-3.5 w-3.5" />
                Verified Facility
              </span>
            )}
            <span className="text-xs font-semibold text-slate-500">{hospital.traumaLevel}</span>
          </div>
          <h2 className="mt-1.5 text-2xl font-extrabold text-slate-900 dark:text-white">
            {hospital.name}
          </h2>
          <p className="text-xs text-slate-500">
            {hospital.id === 'demo-hospital'
              ? 'Isolated Demo Sandbox Hospital — receives ONLY Demo Sandbox alerts so you can accept and test DEMO ambulance dispatches without contacting real hospitals.'
              : 'Production Emergency Queue only — Demo Sandbox alerts are strictly isolated and never routed to real hospital dashboards.'}
          </p>
        </div>

        <div className="flex gap-3 text-center">
          <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-2.5 dark:border-slate-800 dark:bg-slate-900">
            <div className="font-mono text-lg font-extrabold text-[#0e7c86] dark:text-cyan-400">
              {hospital.availableBeds}
            </div>
            <div className="text-[11px] text-slate-500">ER Beds</div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-2.5 dark:border-slate-800 dark:bg-slate-900">
            <div className="font-mono text-lg font-extrabold text-[#f0a30a]">
              {hospital.ambulanceUnits}
            </div>
            <div className="text-[11px] text-slate-500">Ambulances</div>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-[#d6283c]/30 bg-[#d6283c]/10 p-3 text-sm text-[#a61b2b] dark:text-rose-300">
          {error}
        </div>
      )}

      {alerts.length === 0 ? (
        <div className="rounded-3xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-[#141a24]">
          No active production emergency cases currently routed to {hospital.name}.
        </div>
      ) : (
        <div className="space-y-4">
          {alerts.map((alert) => (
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
                    {alert.assignedHospitalId === hospital.id &&
                      (alert.hospitalConfirmationStatus === 'PENDING_CONFIRMATION' ||
                        alert.hospitalConfirmationStatus === 'UNASSIGNED') && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-900 dark:bg-amber-950 dark:text-amber-300">
                          <Clock className="h-3.5 w-3.5" /> Confirmation Required
                        </span>
                      )}
                    {alert.assignedHospitalId === hospital.id &&
                      alert.hospitalConfirmationStatus === 'CONFIRMED' && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                          <CheckCircle2 className="h-3.5 w-3.5" /> Assignment Confirmed
                        </span>
                      )}
                  </div>
                  <h3 className="mt-1 text-lg font-bold text-slate-900 dark:text-white">
                    {alert.riderName} • {alert.vehicleType}
                  </h3>
                  <p className="text-xs text-slate-500">
                    Crash: {new Date(alert.crashTimestamp).toLocaleString()} • Impact:{' '}
                    <strong>{alert.impactForceG.toFixed(1)}G</strong> • Pre-crash Speed:{' '}
                    <strong>{alert.vehicleSpeedKmh.toFixed(0)} km/h</strong>
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  {alert.assignedHospitalId === hospital.id &&
                    (alert.hospitalConfirmationStatus === 'PENDING_CONFIRMATION' ||
                      alert.hospitalConfirmationStatus === 'UNASSIGNED') && (
                      <>
                        <button
                          type="button"
                          disabled={updatingId === alert.id}
                          onClick={() => handleConfirmAssignment(alert.id, 'CONFIRMED')}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-[#f0a30a] px-4 py-2 text-xs font-extrabold text-slate-950 shadow-xs hover:bg-[#dc9306]"
                        >
                          <CheckCircle2 className="h-4 w-4" />
                          Confirm Assignment &amp; Accept Patient
                        </button>
                        <button
                          type="button"
                          disabled={updatingId === alert.id}
                          onClick={() => handleConfirmAssignment(alert.id, 'DECLINED')}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-[#d6283c]/40 px-3 py-2 text-xs font-bold text-[#d6283c] hover:bg-[#d6283c]/10"
                        >
                          Decline / Redirect
                        </button>
                      </>
                    )}
                  {alert.status !== 'IN_TREATMENT' && alert.status !== 'TREATED' && (
                    <button
                      type="button"
                      disabled={updatingId === alert.id}
                      onClick={() => handleStatusUpdate(alert.id, 'IN_TREATMENT')}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#0e7c86] px-4 py-2 text-xs font-bold text-white hover:bg-[#0a636b]"
                    >
                      <Stethoscope className="h-4 w-4" />
                      Admit / Start Treatment
                    </button>
                  )}
                  {alert.status !== 'TREATED' && (
                    <button
                      type="button"
                      disabled={updatingId === alert.id}
                      onClick={() => handleStatusUpdate(alert.id, 'TREATED')}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      Mark Treated
                    </button>
                  )}
                </div>
              </div>

              <div className="mt-4 grid gap-3 sm:grid-cols-3">
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-800 dark:bg-slate-900">
                  <div className="flex items-center gap-1 font-bold text-[#d6283c]">
                    <HeartPulse className="h-3.5 w-3.5" /> Medical Profile
                  </div>
                  <div className="mt-1">
                    Blood Group: <strong>{alert.medicalProfile.bloodGroup}</strong>
                  </div>
                  <div>Allergies: {alert.medicalProfile.allergies}</div>
                  <div className="text-slate-500">{alert.medicalProfile.medicalInfo}</div>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-800 dark:bg-slate-900">
                  <div className="flex items-center gap-1 font-bold text-[#0e7c86] dark:text-cyan-400">
                    <MapPin className="h-3.5 w-3.5" /> Crash Coordinates
                  </div>
                  <div className="mt-1 font-mono">
                    {alert.coordinates.lat.toFixed(5)}, {alert.coordinates.lng.toFixed(5)}
                  </div>
                  <div className="mt-1 text-slate-500">
                    Emergency Contact: {alert.emergencyContact.name} ({alert.emergencyContact.number})
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-800 dark:bg-slate-900">
                  <div className="flex items-center gap-1 font-bold text-[#f0a30a]">
                    <Ambulance className="h-3.5 w-3.5" /> Dispatch Status
                  </div>
                  <div className="mt-1">
                    Unit: <strong>{alert.assignedAmbulance ?? 'Awaiting dispatch'}</strong>
                  </div>
                  <div>ETA: {alert.ambulanceEtaMinutes ? `${alert.ambulanceEtaMinutes} min` : '—'}</div>
                </div>
              </div>

              <div className="mt-4">
                <IncidentLocationMap
                  lat={alert.coordinates.lat}
                  lng={alert.coordinates.lng}
                  accuracyM={alert.coordinates.accuracyM}
                  originLat={hospital.lat}
                  originLng={hospital.lng}
                  title="Exact Accident Location (Ambulance Emergency Requirement)"
                  compact
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
