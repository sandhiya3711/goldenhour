import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, PhoneCall, ShieldAlert } from 'lucide-react';
import type { AlertEnvironment, CrashAnalysisResult } from '../../../shared/types.ts';

interface CrashCountdownModalProps {
  analysis: CrashAnalysisResult;
  environment: AlertEnvironment;
  onCancelSafe: () => void;
  onConfirmSendHelp: (triggerMethod: 'AUTO_TIMEOUT' | 'MANUAL_SOS') => void;
}

export const CrashCountdownModal: React.FC<CrashCountdownModalProps> = ({
  analysis,
  environment,
  onCancelSafe,
  onConfirmSendHelp,
}) => {
  const [secondsLeft, setSecondsLeft] = useState(20);
  const [triggered, setTriggered] = useState(false);

  useEffect(() => {
    // Attempt gentle vibration pattern on mobile devices
    if ('vibrate' in navigator) {
      try {
        navigator.vibrate([300, 150, 300, 150, 300]);
      } catch {
        // Ignore if blocked
      }
    }

    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (secondsLeft === 0 && !triggered) {
      setTriggered(true);
      onConfirmSendHelp('AUTO_TIMEOUT');
    }
  }, [secondsLeft, triggered, onConfirmSendHelp]);

  const progress = (secondsLeft / 20) * 100;
  const circumference = 2 * Math.PI * 52;
  const strokeOffset = circumference * (1 - progress / 100);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="crash-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-md"
    >
      <div className="w-full max-w-lg overflow-hidden rounded-3xl border-2 border-[#d6283c] bg-white shadow-2xl dark:bg-[#141a24]">
        <div className="bg-[#d6283c] px-6 py-4 text-white">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <ShieldAlert className="h-6 w-6 animate-pulse" />
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-rose-100">
                  {environment === 'demo'
                    ? 'DEMO SANDBOX CRASH CONFIRMATION'
                    : 'POSSIBLE CRASH DETECTED'}
                </p>
                <h2 id="crash-modal-title" className="text-lg font-extrabold">
                  Are you okay?
                </h2>
              </div>
            </div>
            <span className="rounded-full bg-white/20 px-3 py-1 text-xs font-bold">
              {analysis.confidenceScore}% confidence
            </span>
          </div>
        </div>

        <div className="p-6 text-center">
          {/* 20-second SVG Ring */}
          <div className="relative mx-auto flex h-36 w-36 items-center justify-center">
            <svg className="h-36 w-36 -rotate-90" viewBox="0 0 120 120">
              <circle
                cx="60"
                cy="60"
                r="52"
                fill="none"
                stroke="currentColor"
                strokeWidth="8"
                className="text-slate-200 dark:text-slate-800"
              />
              <circle
                cx="60"
                cy="60"
                r="52"
                fill="none"
                stroke="#d6283c"
                strokeWidth="8"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={strokeOffset}
                className="transition-all duration-700 ease-linear"
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="font-mono text-4xl font-extrabold text-[#d6283c]">
                {secondsLeft}s
              </span>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Auto SOS
              </span>
            </div>
          </div>

          <p className="mt-4 text-sm text-slate-700 dark:text-slate-300">
            If you do not respond within <strong>{secondsLeft} seconds</strong>, GoldenHour will{' '}
            {environment === 'demo'
              ? 'generate a Demo Sandbox alert (no real hospitals will be contacted).'
              : 'automatically send your GPS coordinates, impact telemetry, and medical profile to Control Room, nearby hospitals, and your emergency contact.'}
          </p>

          <div className="mt-4 grid grid-cols-3 gap-2 rounded-2xl border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-800 dark:bg-slate-900">
            <div>
              <div className="text-slate-500 dark:text-slate-400">Impact</div>
              <div className="font-mono font-bold text-slate-900 dark:text-white">
                {analysis.metrics.impactForceG.toFixed(1)} G
              </div>
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400">Rotation</div>
              <div className="font-mono font-bold text-slate-900 dark:text-white">
                {analysis.metrics.peakRotationDegPerSec}°/s
              </div>
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400">Speed Drop</div>
              <div className="font-mono font-bold text-slate-900 dark:text-white">
                {Math.round(analysis.metrics.speedBeforeKmh)} → {Math.round(analysis.metrics.speedAfterKmh)} km/h
              </div>
            </div>
          </div>

          <div className="mt-6 grid gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={onCancelSafe}
              className="flex items-center justify-center gap-2 rounded-2xl border-2 border-emerald-600 bg-emerald-50 px-5 py-4 text-base font-bold text-emerald-800 transition hover:bg-emerald-100 dark:border-emerald-500 dark:bg-emerald-950/50 dark:text-emerald-200 dark:hover:bg-emerald-900/60"
            >
              <CheckCircle2 className="h-5 w-5" />
              I&apos;m OK, cancel
            </button>
            <button
              type="button"
              onClick={() => {
                if (!triggered) {
                  setTriggered(true);
                  onConfirmSendHelp('MANUAL_SOS');
                }
              }}
              className="flex items-center justify-center gap-2 rounded-2xl bg-[#d6283c] px-5 py-4 text-base font-bold text-white shadow-lg shadow-[#d6283c]/30 transition hover:bg-[#b81f31]"
            >
              <PhoneCall className="h-5 w-5" />
              Send help now
            </button>
          </div>

          {environment === 'demo' && (
            <div className="mt-4 flex items-center justify-center gap-1.5 text-xs font-medium text-[#b87800] dark:text-[#f0a30a]">
              <AlertTriangle className="h-3.5 w-3.5" />
              Demo Mode active — testing workflow without contacting real hospitals.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
