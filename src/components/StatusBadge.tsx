import React from 'react';
import type { AlertStatus, HardwareSensorState } from '../../shared/types.ts';

export const SensorStatusPill: React.FC<{ state: HardwareSensorState }> = ({ state }) => {
  const styles: Record<HardwareSensorState, string> = {
    AVAILABLE:
      'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/60',
    UNAVAILABLE:
      'bg-amber-100 text-amber-900 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800/60',
    PERMISSION_REQUIRED:
      'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
    PERMISSION_DENIED:
      'bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800/60',
    CHECKING:
      'bg-cyan-100 text-cyan-800 border-cyan-200 dark:bg-cyan-950/60 dark:text-cyan-300 dark:border-cyan-800/60',
  };

  const labels: Record<HardwareSensorState, string> = {
    AVAILABLE: 'Available',
    UNAVAILABLE: 'Unavailable',
    PERMISSION_REQUIRED: 'Permission Needed',
    PERMISSION_DENIED: 'Permission Denied',
    CHECKING: 'Checking...',
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${styles[state]}`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${
          state === 'AVAILABLE'
            ? 'bg-emerald-500'
            : state === 'PERMISSION_DENIED'
            ? 'bg-[#d6283c]'
            : state === 'UNAVAILABLE'
            ? 'bg-[#f0a30a]'
            : 'bg-[#0e7c86]'
        }`}
      />
      {labels[state]}
    </span>
  );
};

export const AlertStatusPill: React.FC<{ status: AlertStatus }> = ({ status }) => {
  const styles: Record<AlertStatus, string> = {
    CREATED: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
    DELIVERY_PENDING: 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300',
    QUEUED_OFFLINE: 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300',
    DELIVERED_TO_CONTROL_ROOM:
      'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300',
    HOSPITAL_NOTIFIED:
      'bg-cyan-100 text-cyan-800 dark:bg-cyan-950/60 dark:text-cyan-300',
    AMBULANCE_DISPATCHED:
      'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200',
    IN_TREATMENT:
      'bg-teal-100 text-teal-900 dark:bg-teal-950/60 dark:text-teal-300',
    TREATED:
      'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300',
    CANCELLED:
      'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-400',
  };

  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold tracking-wide ${styles[status]}`}
    >
      {status.replace(/_/g, ' ')}
    </span>
  );
};
