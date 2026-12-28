import React from 'react';

/** Lightweight navy & golden gyroscope SVG fallback when WebGL is loading or unavailable */
export const HeroFallbackVisual: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div className={`w-full h-full flex items-center justify-center relative select-none ${className}`}>
    <svg
      viewBox="0 0 440 440"
      className="w-full max-w-[380px] h-auto"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="Engineering gyroscope geometric emblem"
    >
      <defs>
        <radialGradient id="inx-ice-halo" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#85AEDB" stopOpacity="0.34" />
          <stop offset="60%" stopColor="#D8E8FA" stopOpacity="0.24" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="inx-gold-metal" x1="120" y1="110" x2="320" y2="330" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFDE62" />
          <stop offset="50%" stopColor="#FFD447" />
          <stop offset="100%" stopColor="#2563EB" />
        </linearGradient>
      </defs>

      <circle cx="220" cy="220" r="196" fill="url(#inx-ice-halo)" />

      {/* Outer precision ring */}
      <ellipse
        cx="220"
        cy="220"
        rx="168"
        ry="58"
        transform="rotate(-24 220 220)"
        stroke="#2563EB"
        strokeWidth="3.5"
        strokeOpacity="0.72"
      />
      <ellipse
        cx="220"
        cy="220"
        rx="168"
        ry="58"
        transform="rotate(24 220 220)"
        stroke="#172D4C"
        strokeWidth="2.5"
        strokeOpacity="0.34"
      />
      <ellipse
        cx="220"
        cy="220"
        rx="132"
        ry="132"
        stroke="#85AEDB"
        strokeWidth="1.2"
        strokeDasharray="6 6"
      />

      {/* Center geometric core */}
      <polygon
        points="220,132 296,176 296,264 220,308 144,264 144,176"
        fill="url(#inx-gold-metal)"
        fillOpacity="0.18"
        stroke="#2563EB"
        strokeWidth="2.5"
      />
      <polygon
        points="220,164 268,192 268,248 220,276 172,248 172,192"
        fill="none"
        stroke="#172D4C"
        strokeWidth="1.75"
        strokeOpacity="0.72"
      />

      {/* Inner structural ribs */}
      <line x1="220" y1="132" x2="220" y2="308" stroke="#2563EB" strokeOpacity="0.45" strokeWidth="1" />
      <line x1="144" y1="176" x2="296" y2="264" stroke="#2563EB" strokeOpacity="0.45" strokeWidth="1" />
      <line x1="296" y1="176" x2="144" y2="264" stroke="#2563EB" strokeOpacity="0.45" strokeWidth="1" />

      {/* Center core jewel */}
      <circle cx="220" cy="220" r="9" fill="#FFD447" stroke="#2563EB" strokeWidth="1.5" />
      <circle cx="64" cy="272" r="5.5" fill="#172D4C" />
      <circle cx="376" cy="168" r="5.5" fill="#172D4C" />
      <circle cx="114" cy="138" r="4.5" fill="#2563EB" />
      <circle cx="326" cy="302" r="4.5" fill="#FFD447" />
    </svg>
  </div>
);
