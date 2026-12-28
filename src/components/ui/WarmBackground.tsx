import React, { useId } from 'react';

interface WarmBackgroundProps {
  variant?: 'public' | 'portal' | 'auth-left';
  className?: string;
}

/**
 * Stationary silver-blue expressive diagonal wave background.
 * Layered solid-gradient bezier ribbons with delicate white contour lines
 * over the #EEF2F8 base canvas, engineered for crisp readability behind solid navy cards.
 */
export const WarmBackground: React.FC<WarmBackgroundProps> = ({
  variant = 'portal',
  className,
}) => {
  const rawId = useId();
  const uid = rawId.replace(/[^a-zA-Z0-9_-]/g, '');
  const isAuthLeft = variant === 'auth-left';
  const isPublic = variant === 'public';

  const ids = {
    waveBase: `inx-wave-base-${uid}`,
    wavePrimary: `inx-wave-primary-${uid}`,
    waveSecondary: `inx-wave-secondary-${uid}`,
    waveUpper: `inx-wave-upper-${uid}`,
    waveLower: `inx-wave-lower-${uid}`,
    contourWhite: `inx-contour-white-${uid}`,
  };

  return (
    <div
      aria-hidden="true"
      className={[
        'app-wave-background pointer-events-none overflow-hidden select-none',
        isAuthLeft
          ? 'absolute inset-0 z-0'
          : isPublic
            ? 'fixed inset-0 z-0 app-wave-background--public'
            : 'fixed inset-0 z-0 app-wave-background--portal',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {/* Layer 1: Clean Silver-Blue Gradient Canvas */}
      <div
        className="absolute inset-0"
        style={{
          background: isAuthLeft
            ? 'linear-gradient(135deg, #F5F8FC 0%, #EEF2F8 52%, #E4EEF9 100%)'
            : 'linear-gradient(135deg, #F6F9FD 0%, #EEF2F8 46%, #E1ECF9 100%)',
        }}
      />

      {/* Layer 2: Stationary Diagonal Sweeping Curves & Delicate White Contours */}
      <svg
        viewBox="0 0 1600 1000"
        preserveAspectRatio="xMidYMid slice"
        className="absolute inset-0 h-full w-full"
        style={{ opacity: isAuthLeft ? 0.72 : isPublic ? 0.96 : 0.90 }}
      >
        <defs>
          <linearGradient id={ids.waveBase} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#F5F8FC" stopOpacity="0.95" />
            <stop offset="55%" stopColor="#E6EFFA" stopOpacity="0.88" />
            <stop offset="100%" stopColor="#D7E6F7" stopOpacity="0.92" />
          </linearGradient>

          <linearGradient id={ids.wavePrimary} x1="0%" y1="92%" x2="100%" y2="8%">
            <stop offset="0%" stopColor="#BDD5F2" stopOpacity="0.72" />
            <stop offset="48%" stopColor="#D6E6F9" stopOpacity="0.78" />
            <stop offset="100%" stopColor="#ECF3FC" stopOpacity="0.68" />
          </linearGradient>

          <linearGradient id={ids.waveSecondary} x1="10%" y1="100%" x2="94%" y2="4%">
            <stop offset="0%" stopColor="#C9DEF6" stopOpacity="0.64" />
            <stop offset="52%" stopColor="#DCEAF9" stopOpacity="0.70" />
            <stop offset="100%" stopColor="#F4F8FD" stopOpacity="0.56" />
          </linearGradient>

          <linearGradient id={ids.waveUpper} x1="20%" y1="0%" x2="100%" y2="95%">
            <stop offset="0%" stopColor="#E5EFFB" stopOpacity="0.62" />
            <stop offset="55%" stopColor="#C8DDF6" stopOpacity="0.74" />
            <stop offset="100%" stopColor="#B3CEF0" stopOpacity="0.68" />
          </linearGradient>

          <linearGradient id={ids.waveLower} x1="0%" y1="100%" x2="100%" y2="20%">
            <stop offset="0%" stopColor="#B7D1F1" stopOpacity="0.66" />
            <stop offset="55%" stopColor="#D5E6F9" stopOpacity="0.62" />
            <stop offset="100%" stopColor="#EEF4FC" stopOpacity="0.22" />
          </linearGradient>

          <linearGradient id={ids.contourWhite} x1="0%" y1="90%" x2="100%" y2="10%">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.35" />
            <stop offset="45%" stopColor="#FFFFFF" stopOpacity="0.92" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.48" />
          </linearGradient>
        </defs>

        {/* Soft upper-left sweeping base plane */}
        <path
          d="M-80,-60 L1220,-60 C1040,185 740,340 410,435 C175,502 -10,585 -80,730 Z"
          fill={`url(#${ids.waveBase})`}
        />

        {/* Upper-right flowing curved fold */}
        <path
          d="M640,-60 C890,115 1165,210 1475,258 C1555,270 1625,282 1690,298 L1690,-60 Z"
          fill={`url(#${ids.waveUpper})`}
        />

        {/* Primary diagonal flowing silver-blue ribbon */}
        <path
          d="M-80,960 C255,745 555,605 925,405 C1215,248 1445,112 1690,-35 L1690,395 C1390,488 1105,642 820,842 C645,965 445,1038 220,1080 L-80,1080 Z"
          fill={`url(#${ids.wavePrimary})`}
        />

        {/* Secondary overlapping diagonal ribbon */}
        <path
          d="M270,1065 C525,805 785,602 1118,425 C1345,304 1525,188 1685,42 L1685,252 C1485,365 1280,472 1020,652 C808,798 648,938 500,1075 Z"
          fill={`url(#${ids.waveSecondary})`}
        />

        {/* Bottom-left curved accent fold */}
        <path
          d="M-90,515 C140,585 320,735 470,1065 L-90,1065 Z"
          fill={`url(#${ids.waveLower})`}
          opacity={isAuthLeft ? '0.62' : '0.88'}
        />

        {/* Bottom-right curved accent fold */}
        {!isAuthLeft && (
          <path
            d="M935,1070 C1125,905 1320,788 1680,705 L1680,1070 Z"
            fill={`url(#${ids.waveLower})`}
            opacity="0.82"
          />
        )}

        {/* Delicate crisp white contour lines tracing wave crests */}
        <path
          d="M-60,855 C280,645 615,515 965,330 C1250,180 1468,62 1670,-42"
          fill="none"
          stroke={`url(#${ids.contourWhite})`}
          strokeWidth="2.2"
        />
        <path
          d="M315,1055 C575,795 835,602 1165,428 C1385,312 1545,210 1680,78"
          fill="none"
          stroke={`url(#${ids.contourWhite})`}
          strokeWidth="1.75"
        />
        <path
          d="M655,-45 C895,122 1168,218 1480,266 C1555,278 1625,288 1685,302"
          fill="none"
          stroke="#FFFFFF"
          strokeOpacity="0.62"
          strokeWidth="1.4"
        />
        <path
          d="M-75,525 C148,592 326,742 478,1065"
          fill="none"
          stroke="#FFFFFF"
          strokeOpacity="0.58"
          strokeWidth="1.4"
        />
      </svg>
    </div>
  );
};
