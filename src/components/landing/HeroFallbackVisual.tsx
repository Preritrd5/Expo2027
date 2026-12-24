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
          <stop offset="0%" stopColor="#E9C77C" stopOpacity="0.32" />
          <stop offset="60%" stopColor="#F5E6C5" stopOpacity="0.16" />
          <stop offset="100%" stopColor="#FAF6ED" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="inx-gold-metal" x1="120" y1="110" x2="320" y2="330" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#E9C77C" />
          <stop offset="50%" stopColor="#D4A64E" />
          <stop offset="100%" stopColor="#A66A19" />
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
        stroke="#C79537"
        strokeWidth="1.75"
      />
      <ellipse
        cx="220"
        cy="220"
        rx="150"
        ry="64"
        transform="rotate(28 220 220)"
        stroke="#241F19"
        strokeOpacity="0.55"
        strokeWidth="1.4"
        strokeDasharray="5 5"
      />
      <circle
        cx="220"
        cy="220"
        r="116"
        stroke="#CDBB9D"
        strokeWidth="1.25"
      />

      {/* Precision faceted metallic gold core */}
      <polygon
        points="220,132 296,176 296,264 220,308 144,264 144,176"
        fill="url(#inx-gold-metal)"
        fillOpacity="0.22"
        stroke="#A66A19"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      <polygon
        points="220,160 272,190 272,250 220,280 168,250 168,190"
        stroke="#85500E"
        strokeOpacity="0.65"
        strokeWidth="1.1"
        strokeLinejoin="round"
      />
      <line x1="220" y1="132" x2="220" y2="308" stroke="#A66A19" strokeOpacity="0.45" strokeWidth="1" />
      <line x1="144" y1="176" x2="296" y2="264" stroke="#A66A19" strokeOpacity="0.45" strokeWidth="1" />
      <line x1="296" y1="176" x2="144" y2="264" stroke="#A66A19" strokeOpacity="0.45" strokeWidth="1" />

      {/* Center axis & orbital satellite nodes */}
      <circle cx="220" cy="220" r="9" fill="#D4A64E" stroke="#85500E" strokeWidth="1.5" />
      <circle cx="64" cy="272" r="5.5" fill="#241F19" />
      <circle cx="376" cy="168" r="5.5" fill="#241F19" />
      <circle cx="114" cy="138" r="4.5" fill="#A66A19" />
      <circle cx="326" cy="302" r="4.5" fill="#A66A19" />
    </svg>
  </div>
);
