import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { ArrowRight } from 'lucide-react';
import { CubeLoader } from '../ui/loaders/CubeLoader.tsx';
import { LiquidRippleLayer, useLiquidRipple } from '../ui/LiquidRipple.tsx';

interface AuthSubmitButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  children: ReactNode;
  loading?: boolean;
  loadingText?: string;
}

export default function AuthSubmitButton({
  children,
  loading = false,
  loadingText = 'Please wait…',
  disabled,
  className,
  onPointerDown,
  onKeyDown,
  ...props
}: AuthSubmitButtonProps) {
  const isDisabled = Boolean(disabled || loading);
  const { ripples, onPointerDown: triggerRipple, onKeyDown: triggerKeyRipple } =
    useLiquidRipple(isDisabled);

  return (
    <button
      {...props}
      type="submit"
      disabled={isDisabled}
      aria-busy={loading}
      onPointerDown={(e) => {
        triggerRipple(e);
        onPointerDown?.(e);
      }}
      onKeyDown={(e) => {
        triggerKeyRipple(e);
        onKeyDown?.(e);
      }}
      className={`inx-liquid-btn auth-submit ${className ?? ''}`}
    >
      <LiquidRippleLayer ripples={ripples} variant="primary" />
      {loading ? (
        <>
          <CubeLoader variant="compact" size={19} />
          <span>{loadingText}</span>
        </>
      ) : (
        <>
          <span>{children}</span>
          <ArrowRight size={20} aria-hidden="true" />
        </>
      )}
    </button>
  );
}
