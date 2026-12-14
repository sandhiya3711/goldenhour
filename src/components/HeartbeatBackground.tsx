import React from 'react';

export const HeartbeatBackground: React.FC<{ emergency?: boolean }> = ({
  emergency = false,
}) => {
  const strokeColor = emergency ? '#d6283c' : '#0e7c86';
  const accentColor = emergency ? '#d6283c' : '#f0a30a';

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 overflow-hidden select-none"
    >
      {/* Subtle radial atmospheric glow */}
      <div
        className="absolute -top-32 -left-32 h-96 w-96 rounded-full opacity-20 blur-3xl transition-colors duration-500 dark:opacity-15"
        style={{ backgroundColor: accentColor }}
      />
      <div
        className="absolute -right-24 bottom-0 h-96 w-96 rounded-full opacity-15 blur-3xl transition-colors duration-500 dark:opacity-15"
        style={{ backgroundColor: strokeColor }}
      />

      {/* Animated ECG Heartbeat Waveform */}
      <svg
        viewBox="0 0 1440 240"
        fill="none"
        preserveAspectRatio="none"
        className="absolute top-1/2 left-0 w-full -translate-y-1/2 opacity-[0.14] dark:opacity-[0.18]"
      >
        <path
          d="M0 130 L180 130 L215 130 L235 108 L255 152 L275 45 L298 195 L320 112 L340 130 L560 130 L595 130 L615 108 L635 152 L655 45 L678 195 L700 112 L720 130 L960 130 L995 130 L1015 108 L1035 152 L1055 45 L1078 195 L1100 112 L1120 130 L1440 130"
          stroke={strokeColor}
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="animate-ecg"
        />
        <path
          d="M0 130 L180 130 L215 130 L235 108 L255 152 L275 45 L298 195 L320 112 L340 130 L560 130 L595 130 L615 108 L635 152 L655 45 L678 195 L700 112 L720 130 L960 130 L995 130 L1015 108 L1035 152 L1055 45 L1078 195 L1100 112 L1120 130 L1440 130"
          stroke={accentColor}
          strokeWidth="1.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity="0.45"
        />
      </svg>
    </div>
  );
};
