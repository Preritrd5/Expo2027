import React, { useId } from 'react';
import type { PasswordStrengthResult } from './authValidation.ts';

/* ==========================================================================
   AUTH INPUT (Aligned 3-row CSS grid: label above, 52px input, helper/error below)
   ========================================================================== */
export interface AuthInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label: string;
  hint?: string;
  error?: string | null;
  valid?: boolean;
  rightElement?: React.ReactNode;
  inputRef?: React.Ref<HTMLInputElement>;
}

export const AuthInput: React.FC<AuthInputProps> = ({
  label,
  hint,
  error,
  valid = false,
  required,
  id,
  className = '',
  rightElement,
  inputRef,
  ...rest
}) => {
  const autoId = useId();
  const inputId = id ?? autoId;
  const errorId = `${inputId}-err`;
  const hintId = `${inputId}-hint`;
  const hasError = Boolean(error);

  const describedBy =
    [hasError ? errorId : null, hint ? hintId : null].filter(Boolean).join(' ') || undefined;

  return (
    <div className="auth-field">
      <div className="auth-field-label">
        <label htmlFor={inputId}>
          {label}
          {required && (
            <span className="auth-required" aria-hidden="true">
              {' '}
              *
            </span>
          )}
        </label>
      </div>

      {rightElement ? (
        <div className="auth-password-wrapper">
          <input
            ref={inputRef}
            id={inputId}
            required={required}
            aria-invalid={hasError || undefined}
            aria-describedby={describedBy}
            data-valid={valid && !hasError ? 'true' : undefined}
            className={`auth-input auth-field-input ${className}`.trim()}
            {...rest}
          />
          <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center">
            {rightElement}
          </div>
        </div>
      ) : (
        <input
          ref={inputRef}
          id={inputId}
          required={required}
          aria-invalid={hasError || undefined}
          aria-describedby={describedBy}
          data-valid={valid && !hasError ? 'true' : undefined}
          className={`auth-input auth-field-input ${className}`.trim()}
          {...rest}
        />
      )}

      {hasError ? (
        <p id={errorId} role="alert" className="auth-field-error">
          {error}
        </p>
      ) : hint ? (
        <p id={hintId} className="auth-field-helper">
          {hint}
        </p>
      ) : null}
    </div>
  );
};

/* ==========================================================================
   PASSWORD STRENGTH INDICATOR
   ========================================================================== */
export const PasswordStrengthIndicator: React.FC<{
  strength: PasswordStrengthResult;
  visible: boolean;
}> = ({ strength, visible }) => {
  if (!visible) return null;

  const colorMap: Record<PasswordStrengthResult['score'], string> = {
    0: 'var(--auth-border)',
    1: 'var(--auth-error)',
    2: '#E8AC00',
    3: '#2563EB',
    4: 'var(--auth-success)',
  };

  const activeColor = colorMap[strength.score];

  return (
    <div className="space-y-2 pt-0.5" aria-live="polite">
      <div className="grid grid-cols-4 gap-1.5" aria-hidden="true">
        {[1, 2, 3, 4].map((seg) => (
          <div
            key={seg}
            className="h-1.5 rounded-full transition-colors duration-200"
            style={{
              backgroundColor: strength.score >= seg ? activeColor : 'rgba(184, 212, 242, 0.55)',
            }}
          />
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] leading-snug">
        <span className="font-semibold" style={{ color: activeColor }}>
          Strength: {strength.label}
        </span>
        <span className="text-[var(--auth-muted)] text-right">
          {strength.suggestion}
        </span>
      </div>
    </div>
  );
};
