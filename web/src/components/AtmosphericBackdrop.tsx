import React from 'react';

/**
 * Soft graphite atmospheric backdrop:
 * 1) Subtle warm amber ambient glow above the hero
 * 2) Fine dot-matrix texture masked into the viewport
 * 3) Perspective wireframe cadence lines
 */
export const AtmosphericBackdrop: React.FC = () => (
  <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden" aria-hidden="true">
    <div
      className="absolute -inset-x-[20%] top-0 h-[780px]"
      style={{
        backgroundImage:
          'radial-gradient(42% 34% at 50% 16%, rgba(229, 154, 89, 0.075), rgba(229, 154, 89, 0.02) 55%, rgba(19, 20, 23, 0) 78%)',
      }}
    />

    <div
      className="absolute inset-0 opacity-40"
      style={{
        backgroundImage: 'radial-gradient(rgba(255, 255, 255, 0.08) 1px, transparent 1px)',
        backgroundSize: '20px 20px',
        maskImage: 'radial-gradient(ellipse 75% 58% at 50% 24%, black 20%, transparent 80%)',
        WebkitMaskImage: 'radial-gradient(ellipse 75% 58% at 50% 24%, black 20%, transparent 80%)',
      }}
    />

    <svg
      viewBox="0 0 1440 720"
      preserveAspectRatio="xMidYMin slice"
      className="absolute inset-x-0 top-0 w-full h-[640px] opacity-55"
    >
      <defs>
        <radialGradient id="opsvault-grid-fade" cx="50%" cy="22%" r="60%">
          <stop offset="0%" stopColor="white" stopOpacity="0.85" />
          <stop offset="65%" stopColor="white" stopOpacity="0.28" />
          <stop offset="100%" stopColor="white" stopOpacity="0" />
        </radialGradient>
        <mask id="opsvault-grid-mask">
          <rect width="1440" height="720" fill="url(#opsvault-grid-fade)" />
        </mask>
      </defs>
      <g mask="url(#opsvault-grid-mask)" stroke="rgba(255, 255, 255, 0.05)" strokeWidth="1" fill="none">
        {[-540, -360, -210, -90, 0, 90, 210, 360, 540].map((dx, i) => (
          <line key={`v-${i}`} x1={720 + dx * 0.42} y1={0} x2={720 + dx * 1.48} y2={720} />
        ))}
        {[64, 132, 216, 316, 434, 570].map((y, i) => (
          <line key={`h-${i}`} x1={0} y1={y} x2={1440} y2={y} />
        ))}
        <line x1="720" y1="0" x2="720" y2="570" stroke="rgba(229, 154, 89, 0.08)" />
        <line x1="180" y1="216" x2="1260" y2="216" stroke="rgba(229, 154, 89, 0.06)" />
      </g>
    </svg>
  </div>
);
