import React, { useEffect, useState } from 'react';
import {
  Building2,
  HeartPulse,
  Loader2,
  LogOut,
  Moon,
  Radio,
  Shield,
  Sun,
} from 'lucide-react';
import type {
  AlertEnvironment,
  AuthUser,
  ControlRoomUser,
  HospitalProfile,
  RiderProfile,
  UserRole,
} from '../shared/types.ts';
import { api, getStoredToken, setStoredToken } from './services/api.ts';
import { HeartbeatBackground } from './components/HeartbeatBackground.tsx';
import { RiderAuthView } from './components/rider/RiderAuthView.tsx';
import { SensorOnboardingView } from './components/rider/SensorOnboardingView.tsx';
import { RiderDashboard } from './components/rider/RiderDashboard.tsx';
import { HospitalPortal } from './components/hospital/HospitalPortal.tsx';
import { ControlRoomPortal } from './components/control/ControlRoomPortal.tsx';

type PortalTab = 'RIDER' | 'HOSPITAL' | 'CONTROL_ROOM';

export function App() {
  const [dark, setDark] = useState<boolean>(() => {
    const saved = localStorage.getItem('goldenhour_theme');
    return saved ? saved === 'dark' : false;
  });

  const [portal, setPortal] = useState<PortalTab>('RIDER');
  const [user, setUser] = useState<AuthUser | null>(null);
  const [bootstrapping, setBootstrapping] = useState(true);
  const [riderView, setRiderView] = useState<'SENSOR_SETUP' | 'DASHBOARD'>('DASHBOARD');
  const [dashboardModeHint, setDashboardModeHint] = useState<AlertEnvironment>('production');

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    localStorage.setItem('goldenhour_theme', dark ? 'dark' : 'light');
  }, [dark]);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setBootstrapping(false);
      return;
    }
    api
      .getMe()
      .then((res) => {
        setUser(res.user);
        setPortal(res.user.role);
        if (res.user.role === 'RIDER' && res.user.sensorSetupStatus === 'NOT_STARTED') {
          setRiderView('SENSOR_SETUP');
        }
      })
      .catch(() => {
        setStoredToken(null);
      })
      .finally(() => setBootstrapping(false));
  }, []);

  const handleSignOut = () => {
    setStoredToken(null);
    setUser(null);
    setRiderView('DASHBOARD');
  };

  const handlePortalSwitch = (next: PortalTab) => {
    if (user && user.role !== next) {
      // Switching portals clears current portal session so role-based auth stays strictly separated
      setStoredToken(null);
      setUser(null);
    }
    setPortal(next);
  };

  const riderUser = user?.role === 'RIDER' ? (user as RiderProfile) : null;
  const hospitalUser = user?.role === 'HOSPITAL' ? (user as HospitalProfile) : null;
  const controlUser = user?.role === 'CONTROL_ROOM' ? (user as ControlRoomUser) : null;

  return (
    <div className="relative min-h-screen text-slate-900 dark:text-slate-100">
      <HeartbeatBackground emergency={false} />

      {/* Top Navigation */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/85 backdrop-blur-md dark:border-slate-800/80 dark:bg-[#0c1017]/85">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="relative flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-[#f0a30a] via-[#d6283c] to-[#0e7c86] text-white shadow-md">
              <HeartPulse className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-lg font-extrabold tracking-tight">GoldenHour</span>
                <span className="rounded-full bg-[#f0a30a]/20 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#9c6600] dark:text-[#f0a30a]">
                  Emergency Care
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Multi-Sensor Crash Detection &amp; Trauma Dispatch
              </p>
            </div>
          </div>

          {/* Three Separate Role-Based Portals */}
          <nav
            aria-label="GoldenHour role portals"
            className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-slate-200 bg-slate-100/80 p-1 dark:border-slate-800 dark:bg-slate-900/80"
          >
            {(
              [
                ['RIDER', 'Rider Portal', Shield],
                ['HOSPITAL', 'Hospital Portal', Building2],
                ['CONTROL_ROOM', 'Control Room', Radio],
              ] as [UserRole, string, typeof Shield][]
            ).map(([roleKey, label, Icon]) => {
              const active = portal === roleKey;
              return (
                <button
                  key={roleKey}
                  type="button"
                  onClick={() => handlePortalSwitch(roleKey)}
                  className={`flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                    active
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {label}
                </button>
              );
            })}
          </nav>

          {/* Theme Toggle & Session Controls */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setDark((d) => !d)}
              aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 transition hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              {dark ? <Sun className="h-4 w-4 text-[#f0a30a]" /> : <Moon className="h-4 w-4" />}
            </button>

            {user && (
              <button
                type="button"
                onClick={handleSignOut}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign Out
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        {bootstrapping ? (
          <div className="flex min-h-[40vh] flex-col items-center justify-center gap-3 text-sm text-slate-500">
            <Loader2 className="h-6 w-6 animate-spin text-[#0e7c86]" />
            Loading GoldenHour session...
          </div>
        ) : (
          <>
            {portal === 'RIDER' && (
              <>
                {!riderUser ? (
                  <RiderAuthView
                    onSuccess={(authedUser, redirectTo) => {
                      setUser(authedUser);
                      setRiderView(redirectTo);
                    }}
                  />
                ) : riderView === 'SENSOR_SETUP' ? (
                  <SensorOnboardingView
                    rider={riderUser}
                    onRiderUpdated={(updated) => setUser(updated)}
                    onFinishToDashboard={(modeHint = 'production') => {
                      setDashboardModeHint(modeHint);
                      setRiderView('DASHBOARD');
                    }}
                  />
                ) : (
                  <RiderDashboard
                    rider={riderUser}
                    initialMode={dashboardModeHint}
                    onRiderUpdated={(updated) => setUser(updated)}
                    onOpenSensorSetup={() => setRiderView('SENSOR_SETUP')}
                  />
                )}
              </>
            )}

            {portal === 'HOSPITAL' && (
              <HospitalPortal
                hospital={hospitalUser}
                onAuthenticated={(hosp) => setUser(hosp)}
              />
            )}

            {portal === 'CONTROL_ROOM' && (
              <ControlRoomPortal
                user={controlUser}
                onAuthenticated={(ctrl) => setUser(ctrl)}
              />
            )}
          </>
        )}
      </main>
    </div>
  );
}

export default App;
