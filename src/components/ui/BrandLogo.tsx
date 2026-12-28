import React from 'react';
import logoSmall from '../../assets/branding/innovedge-logo-128.webp';
import logoEmblem from '../../assets/branding/innovedge-logo-360.webp';

export type BrandLogoSize =
  | 'heroBadge'
  | 'sm'
  | 'portal'
  | 'nav'
  | 'sidebar'
  | 'sidebarCollapsed'
  | 'auth'
  | 'footer'
  | 'emblem';

export type BrandLogoVariant = 'mark' | 'lockup';

interface SizeConfig {
  imgClass: string;
  textClass: string;
  gapClass: string;
  source: 'small' | 'emblem';
  intrinsic: number;
}

const SIZE_MAP: Record<BrandLogoSize, SizeConfig> = {
  heroBadge: {
    imgClass: 'w-6 h-6 sm:w-7 sm:h-7',
    textClass: 'text-base',
    gapClass: 'gap-2.5',
    source: 'small',
    intrinsic: 128,
  },
  sm: {
    imgClass: 'w-9 h-9',
    textClass: 'text-lg',
    gapClass: 'gap-2.5',
    source: 'small',
    intrinsic: 128,
  },
  portal: {
    imgClass: 'w-10 h-10 sm:w-11 sm:h-11',
    textClass: 'text-xl',
    gapClass: 'gap-3',
    source: 'small',
    intrinsic: 128,
  },
  nav: {
    imgClass: 'w-8 h-8 min-[400px]:w-10 min-[400px]:h-10 sm:w-11 sm:h-11 lg:w-[52px] lg:h-[52px]',
    textClass: 'text-[15px] min-[375px]:text-[17px] min-[400px]:text-[20px] sm:text-[23px] lg:text-[26px]',
    gapClass: 'gap-2 min-[400px]:gap-3 sm:gap-3.5',
    source: 'small',
    intrinsic: 128,
  },
  sidebar: {
    imgClass: 'w-11 h-11 sm:w-12 sm:h-12',
    textClass: 'text-xl',
    gapClass: 'gap-3',
    source: 'small',
    intrinsic: 128,
  },
  sidebarCollapsed: {
    imgClass: 'w-11 h-11',
    textClass: 'text-lg',
    gapClass: 'gap-0',
    source: 'small',
    intrinsic: 128,
  },
  auth: {
    imgClass: 'w-14 h-14 sm:w-16 sm:h-16',
    textClass: 'text-2xl',
    gapClass: 'gap-3.5',
    source: 'small',
    intrinsic: 128,
  },
  footer: {
    imgClass: 'w-12 h-12 sm:w-16 sm:h-16',
    textClass: 'text-2xl',
    gapClass: 'gap-4',
    source: 'emblem',
    intrinsic: 360,
  },
  emblem: {
    imgClass: 'w-[104px] h-[104px] sm:w-[136px] sm:h-[136px] lg:w-[164px] lg:h-[164px]',
    textClass: 'text-2xl',
    gapClass: 'gap-4',
    source: 'emblem',
    intrinsic: 360,
  },
};

const PRESERVE_ARTWORK_STYLE: React.CSSProperties = {
  filter: 'none',
  mixBlendMode: 'normal',
  backgroundColor: 'transparent',
};

export interface BrandLogoProps {
  size?: BrandLogoSize;
  variant?: BrandLogoVariant;
  showWordmark?: boolean;
  subtitle?: string;
  alt?: string;
  priority?: boolean;
  className?: string;
}

/**
 * Renders the official INNOVEDGE club emblem with optional Project Expo 2027 lockup text.
 * Preserves original artwork, proportions, and colors without CSS filters or theme recoloring.
 */
export const BrandLogo: React.FC<BrandLogoProps> = ({
  size = 'nav',
  variant = 'lockup',
  showWordmark,
  subtitle,
  alt = 'INNOVEDGE Club Logo',
  priority = false,
  className = '',
}) => {
  const cfg = SIZE_MAP[size];
  const displayWordmark = showWordmark ?? variant === 'lockup';
  const src = cfg.source === 'emblem' ? logoEmblem : logoSmall;

  const image = (
    <img
      src={src}
      alt={alt}
      width={cfg.intrinsic}
      height={cfg.intrinsic}
      loading={priority ? 'eager' : 'lazy'}
      decoding={priority ? 'sync' : 'async'}
      fetchPriority={priority ? 'high' : undefined}
      draggable={false}
      style={PRESERVE_ARTWORK_STYLE}
      className={`${cfg.imgClass} aspect-square object-contain shrink-0 max-w-full select-none pointer-events-none`}
    />
  );

  if (!displayWordmark) {
    return (
      <span className={`inline-flex items-center justify-center shrink-0 ${className}`}>
        {image}
      </span>
    );
  }

  return (
    <span className={`inline-flex items-center ${cfg.gapClass} min-w-0 ${className}`}>
      {image}
      <span className="min-w-0 leading-tight">
        <span
          className={`block font-bold tracking-tight text-[var(--text-heading)] truncate ${cfg.textClass}`}
          style={{ fontFamily: 'var(--font-sans)' }}
        >
          Project Expo 2027
        </span>
        {subtitle && (
          <span className="block text-[12px] font-semibold tracking-[0.08em] uppercase text-[var(--accent-deep)] truncate mt-0.5">
            {subtitle}
          </span>
        )}
      </span>
    </span>
  );
};
