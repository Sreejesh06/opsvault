import React from 'react';

/**
 * Multi-layered atmospheric backdrop:
 * 1) Burnt-copper overhead ambient spotlight radial
 * 2) Perspective structural wireframe grid fading quietly toward margins
 * 3) Subtle 1px dot-matrix stipple field
 */
export const AtmosphericBackdrop: React.FC = () => (
  <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden" aria-hidden="true">
    {/* Warm burnt-copper ambient halo */}
    <div
      className="absolute -inset-x-[20%] top-0 h-[820px]"
      style={{
        backgroundImage:
          'radial-gradient(40% 34% at 50% 18%, rgba(232, 128, 74, 0.085), rgba(210, 86, 17, 0.025) 54%, rgba(10, 10, 10, 0) 78%)',
      }}
    />

    {/* Subtle architectural dot-matrix stipple */}
    <div
      className="absolute inset-0 opacity-45"
      style={{
        backgroundImage: 'radial-gradient(rgba(255, 255, 255, 0.085) 1px, transparent 1px)',
        backgroundSize: '20px 20px',
        maskImage: 'radial-gradient(ellipse 75% 58% at 50% 24%, black 20%, transparent 80%)',
        WebkitMaskImage: 'radial-gradient(ellipse 75% 58% at 50% 24%, black 20%, transparent 80%)',
      }}
    />

    {/* Perspective architectural wireframe grid */}
    <svg
      viewBox="0 0 1440 720"
      preserveAspectRatio="xMidYMin slice"
      className="absolute inset-x-0 top-0 w-full h-[640px] opacity-60"
    >
      <defs>
        <radialGradient id="opsvault-grid-fade" cx="50%" cy="22%" r="60%">
          <stop offset="0%" stopColor="white" stopOpacity="0.9" />
          <stop offset="65%" stopColor="white" stopOpacity="0.3" />
          <stop offset="100%" stopColor="white" stopOpacity="0" />
        </radialGradient>
        <mask id="opsvault-grid-mask">
          <rect width="1440" height="720" fill="url(#opsvault-grid-fade)" />
        </mask>
      </defs>
      <g mask="url(#opsvault-grid-mask)" stroke="rgba(255, 255, 255, 0.055)" strokeWidth="1" fill="none">
        {/* Perspective verticals converging slightly above viewport */}
        {[-540, -360, -210, -90, 0, 90, 210, 360, 540].map((dx, i) => (
          <line
            key={`v-${i}`}
            x1={720 + dx * 0.42}
            y1={0}
            x2={720 + dx * 1.48}
            y2={720}
          />
        ))}
        {/* Horizontal cadence rings */}
        {[64, 132, 216, 316, 434, 570].map((y, i) => (
          <line key={`h-${i}`} x1={0} y1={y} x2={1440} y2={y} />
        ))}
        {/* Focal highlight crosshair lines */}
        <line x1="720" y1="0" x2="720" y2="570" stroke="rgba(232, 128, 74, 0.09)" />
        <line x1="180" y1="216" x2="1260" y2="216" stroke="rgba(232, 128, 74, 0.07)" />
      </g>
    </svg>
  </div>
);
