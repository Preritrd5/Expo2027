import React from 'react';

/** Lightweight metallic gold gyroscope SVG fallback when WebGL is loading or unavailable */
export const HeroFallbackVisual: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div
    aria-hidden="true"
    className={`w-full h-full flex items-center justify-center select-none pointer-events-none ${className}`}
  >
    <svg
      viewBox="0 0 440 440"
      fill="none"
      className="w-full max-w-[400px] h-auto"
    >
      <defs>
        <radialGradient id="inx-champagne-halo" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#3B82F6" stopOpacity="0.24" />
          <stop offset="60%" stopColor="#DBEAFE" stopOpacity="0.18" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="inx-gold-metal" x1="120" y1="110" x2="320" y2="330" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#2563EB" />
          <stop offset="50%" stopColor="#0044B3" />
          <stop offset="100%" stopColor="#002666" />
        </linearGradient>
      </defs>

      <circle cx="220" cy="220" r="196" fill="url(#inx-champagne-halo)" />

      {/* Outer calibrated gimbal rings */}
      <ellipse
        cx="220"
        cy="220"
        rx="178"
        ry="78"
        transform="rotate(-24 220 220)"
        stroke="#0044B3"
        strokeWidth="1.75"
      />
      <ellipse
        cx="220"
        cy="220"
        rx="150"
        ry="64"
        transform="rotate(28 220 220)"
        stroke="#0F172A"
        strokeOpacity="0.55"
        strokeWidth="1.4"
        strokeDasharray="5 5"
      />
      <circle
        cx="220"
        cy="220"
        r="116"
        stroke="#93C5FD"
        strokeWidth="1.25"
      />

      {/* Precision faceted royal blue core */}
      <polygon
        points="220,132 296,176 296,264 220,308 144,264 144,176"
        fill="url(#inx-gold-metal)"
        fillOpacity="0.22"
        stroke="#003080"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      <polygon
        points="220,160 272,190 272,250 220,280 168,250 168,190"
        stroke="#002666"
        strokeOpacity="0.65"
        strokeWidth="1.1"
        strokeLinejoin="round"
      />
      <line x1="220" y1="132" x2="220" y2="308" stroke="#003080" strokeOpacity="0.45" strokeWidth="1" />
      <line x1="144" y1="176" x2="296" y2="264" stroke="#003080" strokeOpacity="0.45" strokeWidth="1" />
      <line x1="296" y1="176" x2="144" y2="264" stroke="#003080" strokeOpacity="0.45" strokeWidth="1" />

      {/* Center axis & orbital satellite nodes */}
      <circle cx="220" cy="220" r="9" fill="#FAD038" stroke="#003080" strokeWidth="1.5" />
      <circle cx="64" cy="272" r="5.5" fill="#0F172A" />
      <circle cx="376" cy="168" r="5.5" fill="#0F172A" />
      <circle cx="114" cy="138" r="4.5" fill="#0044B3" />
      <circle cx="326" cy="302" r="4.5" fill="#0044B3" />
    </svg>
  </div>
);
