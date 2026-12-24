import { forwardRef, useId, useState } from 'react';
import type { InputHTMLAttributes, ReactNode } from 'react';
import { Eye, EyeOff } from 'lucide-react';

interface AuthPasswordInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label: string;
  error?: string | null;
  action?: ReactNode;
  hint?: string;
}

const AuthPasswordInput = forwardRef<HTMLInputElement, AuthPasswordInputProps>(
  function AuthPasswordInput(
    { label, error, action, hint, id, className, disabled, required, ...props },
    ref,
  ) {
    const [visible, setVisible] = useState(false);
    const generatedId = useId();

    const inputId = id ?? generatedId;
    const errorId = `${inputId}-error`;
    const hintId = `${inputId}-hint`;

    const describedBy =
      [props['aria-describedby'], hint ? hintId : undefined, error ? errorId : undefined]
        .filter(Boolean)
        .join(' ') || undefined;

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

          {action ?? null}
        </div>

        <div className="auth-password-wrapper">
          <input
            {...props}
            ref={ref}
            id={inputId}
            required={required}
            type={visible ? 'text' : 'password'}
            disabled={disabled}
            className={`auth-input auth-field-input ${className ?? ''}`.trim()}
            aria-invalid={error ? true : props['aria-invalid']}
            aria-describedby={describedBy}
          />

          <button
            type="button"
            disabled={disabled}
            className="auth-password-toggle"
            aria-label={visible ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
            aria-pressed={visible}
            onClick={() => setVisible((v) => !v)}
          >
            {visible ? <EyeOff size={21} aria-hidden="true" /> : <Eye size={21} aria-hidden="true" />}
          </button>
        </div>

        {error ? (
          <p id={errorId} className="auth-field-error" role="alert">
            {error}
          </p>
        ) : hint ? (
          <p id={hintId} className="auth-field-helper">
            {hint}
          </p>
        ) : null}
      </div>
    );
  },
);

export default AuthPasswordInput;
