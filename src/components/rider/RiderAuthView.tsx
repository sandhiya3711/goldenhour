import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Bike,
  CheckCircle2,
  HeartPulse,
  KeyRound,
  Loader2,
  Phone,
  ShieldCheck,
  User,
} from 'lucide-react';
import type { AuthUser, BloodGroup, VehicleType } from '../../../shared/types.ts';
import { api, setStoredToken } from '../../services/api.ts';

interface RiderAuthViewProps {
  onSuccess: (user: AuthUser, redirectTo: 'SENSOR_SETUP' | 'DASHBOARD') => void;
}

const BLOOD_GROUPS: BloodGroup[] = ['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'Unknown'];
const VEHICLE_TYPES: VehicleType[] = [
  'Motorcycle / Scooter',
  'Car / Sedan / SUV',
  'Bicycle / E-Bike',
  'Auto-Rickshaw',
  'Commercial / Delivery EV',
];

export const RiderAuthView: React.FC<RiderAuthViewProps> = ({ onSuccess }) => {
  const [mode, setMode] = useState<'REGISTER' | 'LOGIN'>('REGISTER');
  const [step, setStep] = useState<'FORM' | 'OTP'>('FORM');

  const [fullName, setFullName] = useState('');
  const [mobileNumber, setMobileNumber] = useState('+91');
  const [emergencyContactName, setEmergencyContactName] = useState('');
  const [emergencyContactNumber, setEmergencyContactNumber] = useState('+91');
  const [bloodGroup, setBloodGroup] = useState<BloodGroup>('O+');
  const [allergies, setAllergies] = useState('');
  const [medicalInfo, setMedicalInfo] = useState('');
  const [vehicleType, setVehicleType] = useState<VehicleType>('Motorcycle / Scooter');

  const [otpSessionId, setOtpSessionId] = useState<string | null>(null);
  const [devOtpPreview, setDevOtpPreview] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await api.requestRiderOtp(
        mode === 'REGISTER'
          ? {
              purpose: 'REGISTER',
              mobileNumber,
              fullName,
              emergencyContactName: emergencyContactName || 'Emergency Contact',
              emergencyContactNumber,
              bloodGroup,
              allergies: allergies || 'None reported',
              medicalInfo: medicalInfo || 'None reported',
              vehicleType,
            }
          : {
              purpose: 'LOGIN',
              mobileNumber,
            }
      );
      setOtpSessionId(res.otpSessionId);
      setDevOtpPreview(res.devOtpPreview);
      setStep('OTP');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to request OTP');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!otpSessionId) return;
    setError(null);
    setLoading(true);
    try {
      const res = await api.verifyRiderOtp({ otpSessionId, code: otpCode });
      setStoredToken(res.token);
      onSuccess(res.user, res.redirectTo);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'OTP verification failed');
    } finally {
      setLoading(false);
    }
  };

  const fillSeededRiderLogin = () => {
    setMode('LOGIN');
    setStep('FORM');
    setMobileNumber('+919876543210');
    setError(null);
  };

  return (
    <div className="mx-auto max-w-2xl">
      <div className="rounded-2xl border border-slate-200/80 bg-white/95 p-6 shadow-xl shadow-slate-900/5 backdrop-blur dark:border-slate-800 dark:bg-[#141a24]/95 sm:p-8">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#f0a30a]/15 px-3 py-1 text-xs font-semibold text-[#b87800] dark:text-[#f0a30a]">
              <ShieldCheck className="h-3.5 w-3.5" />
              Rider Safety Portal
            </span>
            <h2 className="mt-2 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              {mode === 'REGISTER' ? 'Create Your Rider Safety Profile' : 'Rider OTP Sign In'}
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              {mode === 'REGISTER'
                ? 'Your medical profile and emergency contacts are shared only during a confirmed crash.'
                : 'Sign in securely with your registered mobile number and OTP verification.'}
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Rider authentication mode"
            className="inline-flex rounded-xl bg-slate-100 p-1 dark:bg-slate-800/80"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'REGISTER'}
              onClick={() => {
                setMode('REGISTER');
                setStep('FORM');
                setError(null);
              }}
              className={`rounded-lg px-3.5 py-1.5 text-sm font-semibold transition ${
                mode === 'REGISTER'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              Register
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'LOGIN'}
              onClick={() => {
                setMode('LOGIN');
                setStep('FORM');
                setError(null);
              }}
              className={`rounded-lg px-3.5 py-1.5 text-sm font-semibold transition ${
                mode === 'LOGIN'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              Login
            </button>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="mb-5 flex items-start gap-2.5 rounded-xl border border-[#d6283c]/30 bg-[#d6283c]/10 p-3.5 text-sm text-[#a61b2b] dark:text-rose-300"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {step === 'FORM' ? (
          <form onSubmit={handleRequestOtp} className="space-y-4">
            {mode === 'REGISTER' && (
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="rider-full-name"
                    className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400"
                  >
                    Full Name *
                  </label>
                  <div className="relative">
                    <User className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-slate-400" />
                    <input
                      id="rider-full-name"
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="e.g. Ananya Verma"
                      className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pr-3 pl-9 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="rider-vehicle"
                    className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400"
                  >
                    Vehicle Type *
                  </label>
                  <div className="relative">
                    <Bike className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-slate-400" />
                    <select
                      id="rider-vehicle"
                      value={vehicleType}
                      onChange={(e) => setVehicleType(e.target.value as VehicleType)}
                      className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pr-3 pl-9 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                    >
                      {VEHICLE_TYPES.map((v) => (
                        <option key={v} value={v}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            )}

            <div>
              <label
                htmlFor="rider-mobile"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400"
              >
                Mobile Number *
              </label>
              <div className="relative">
                <Phone className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-slate-400" />
                <input
                  id="rider-mobile"
                  type="tel"
                  required
                  value={mobileNumber}
                  onChange={(e) => setMobileNumber(e.target.value)}
                  placeholder="+91 98765 43210"
                  className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pr-3 pl-9 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
              </div>
            </div>

            {mode === 'REGISTER' && (
              <>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="emg-name"
                      className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400"
                    >
                      Emergency Contact Name
                    </label>
                    <input
                      id="emg-name"
                      type="text"
                      value={emergencyContactName}
                      onChange={(e) => setEmergencyContactName(e.target.value)}
                      placeholder="e.g. Rohan Verma (Father)"
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="emg-number"
                      className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400"
                    >
                      Emergency Contact Number *
                    </label>
                    <input
                      id="emg-number"
                      type="tel"
                      required
                      value={emergencyContactNumber}
                      onChange={(e) => setEmergencyContactNumber(e.target.value)}
                      placeholder="+91 98111 22233"
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                    />
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-slate-900/60">
                  <div className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#0e7c86] dark:text-cyan-400">
                    <HeartPulse className="h-4 w-4" />
                    Emergency Medical Profile
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="blood-group"
                        className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-400"
                      >
                        Blood Group *
                      </label>
                      <select
                        id="blood-group"
                        value={bloodGroup}
                        onChange={(e) => setBloodGroup(e.target.value as BloodGroup)}
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                      >
                        {BLOOD_GROUPS.map((bg) => (
                          <option key={bg} value={bg}>
                            {bg}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label
                        htmlFor="allergies"
                        className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-400"
                      >
                        Known Allergies
                      </label>
                      <input
                        id="allergies"
                        type="text"
                        value={allergies}
                        onChange={(e) => setAllergies(e.target.value)}
                        placeholder="e.g. Penicillin, Sulfa drugs, or None"
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                      />
                    </div>
                  </div>
                  <div className="mt-3">
                    <label
                      htmlFor="medical-info"
                      className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-400"
                    >
                      Medical Information (conditions, medications, implants)
                    </label>
                    <textarea
                      id="medical-info"
                      rows={2}
                      value={medicalInfo}
                      onChange={(e) => setMedicalInfo(e.target.value)}
                      placeholder="e.g. Type 1 Diabetes, carries inhaler, or None"
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                    />
                  </div>
                </div>
              </>
            )}

            <button
              type="submit"
              disabled={loading}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#f0a30a] px-5 py-3 text-sm font-bold text-slate-950 shadow-sm transition hover:bg-[#dc9306] disabled:opacity-60"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
              {mode === 'REGISTER' ? 'Send OTP & Continue to Sensor Setup' : 'Send Login OTP'}
              <ArrowRight className="h-4 w-4" />
            </button>

            {mode === 'LOGIN' && (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-3 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-900/50 dark:text-slate-400">
                Quick test rider account:{' '}
                <button
                  type="button"
                  onClick={fillSeededRiderLogin}
                  className="font-semibold text-[#0e7c86] underline hover:opacity-80 dark:text-cyan-400"
                >
                  Use +919876543210 (Aarav Sharma)
                </button>
              </div>
            )}
          </form>
        ) : (
          <form onSubmit={handleVerifyOtp} className="space-y-4">
            <div className="rounded-xl border border-[#0e7c86]/30 bg-[#0e7c86]/10 p-4 text-sm text-slate-800 dark:text-slate-200">
              <div className="flex items-center gap-2 font-semibold text-[#0e7c86] dark:text-cyan-300">
                <CheckCircle2 className="h-4 w-4" />
                OTP Sent to {mobileNumber}
              </div>
              {devOtpPreview && (
                <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-300">
                  Localhost test OTP preview:{' '}
                  <span className="rounded bg-white px-2 py-0.5 font-mono font-bold text-slate-900 shadow-xs dark:bg-slate-900 dark:text-[#f0a30a]">
                    {devOtpPreview}
                  </span>
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="otp-code"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400"
              >
                Enter 6-digit OTP *
              </label>
              <input
                id="otp-code"
                type="text"
                inputMode="numeric"
                maxLength={6}
                required
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value)}
                placeholder="6-digit verification code"
                className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-center font-mono text-lg font-bold tracking-[0.3em] text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />
            </div>

            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setStep('FORM')}
                className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Back
              </button>
              <button
                type="submit"
                disabled={loading}
                className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-[#0e7c86] px-5 py-2.5 text-sm font-bold text-white transition hover:bg-[#0a636b] disabled:opacity-60"
              >
                {loading && <Loader2 className="h-4 w-4 animate-spin" />}
                Verify OTP & Proceed
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
