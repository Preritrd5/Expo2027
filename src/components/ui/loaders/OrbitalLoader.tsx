import React from 'react';
import { CubeLoader } from './CubeLoader.tsx';

export type OrbitalLoaderSize = 'sm' | 'md' | 'lg';

const ORBITAL_TO_CUBE_SIZE: Record<OrbitalLoaderSize, 'sm' | 'md' | 'lg'> = {
  sm: 'md',
  md: 'md',
  lg: 'lg',
};

/**
 * Renders the Isometric Cube Assembly section loader (replacing circular orbital spinners).
 */
export const OrbitalLoader: React.FC<{
  size?: OrbitalLoaderSize;
  label?: string;
  accessibleLabel?: string;
  className?: string;
}> = ({
  size = 'md',
  label,
  accessibleLabel = 'Please wait...',
  className = '',
}) => (
  <CubeLoader
    variant="section"
    size={ORBITAL_TO_CUBE_SIZE[size]}
    message={label}
    accessibleLabel={accessibleLabel}
    className={className}
  />
);

export const WorkspaceInitFallback: React.FC<{ label?: string }> = ({
  label = 'Loading dashboard...',
}) => <CubeLoader variant="full-page" message={label} />;
