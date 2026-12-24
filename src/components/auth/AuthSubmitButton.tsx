import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { ArrowRight, LoaderCircle } from 'lucide-react';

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
  ...props
}: AuthSubmitButtonProps) {
  return (
    <button
      {...props}
      type="submit"
      disabled={disabled || loading}
      aria-busy={loading}
      className={`auth-submit ${className ?? ''}`}
    >
      {loading ? (
        <>
          <LoaderCircle size={20} className="auth-spinner" aria-hidden="true" />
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
