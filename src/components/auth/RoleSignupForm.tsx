import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { RouterLink, navigate } from '../../lib/router.tsx';
import AuthLayout from './AuthLayout.tsx';
import AuthPasswordInput from './AuthPasswordInput.tsx';
import AuthSubmitButton from './AuthSubmitButton.tsx';
import { AuthInput, PasswordStrengthIndicator } from './AuthInputs.tsx';
import {
  evaluatePasswordStrength,
  validateConfirmPassword,
  validateEmail,
  validateFullName,
  validatePassword,
} from './authValidation.ts';

export type PublicSignupRole = 'student' | 'volunteer' | 'judge';

export interface RoleSignupConfig {
  role: PublicSignupRole;
  title: string;
  description: string;
  nameLabel: string;
  loginHref: string;
  loginLabel: string;
  backHref: string;
}

type FieldName = 'fullName' | 'email' | 'password' | 'confirmPassword';

export default function RoleSignupForm({ config }: { config: RoleSignupConfig }) {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [touched, setTouched] = useState<Partial<Record<FieldName, boolean>>>({});
  const [submittedOnce, setSubmittedOnce] = useState(false);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [submittedSuccess, setSubmittedSuccess] = useState<string | null>(null);

  const nameRef = useRef<HTMLInputElement | null>(null);
  const emailRef = useRef<HTMLInputElement | null>(null);
  const passwordRef = useRef<HTMLInputElement | null>(null);
  const confirmRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
    };
  }, []);

  const strength = useMemo(() => evaluatePasswordStrength(password, 8), [password]);

  const fieldErrors = useMemo((): Partial<Record<FieldName, string>> => {
    const errs: Partial<Record<FieldName, string>> = {};
    const nErr = validateFullName(fullName);
    if (nErr) errs.fullName = nErr;
    const eErr = validateEmail(email);
    if (eErr) errs.email = eErr;
    const pErr = validatePassword(password, 8, true);
    if (pErr) errs.password = pErr;
    const cErr = validateConfirmPassword(password, confirmPassword);
    if (cErr) errs.confirmPassword = cErr;
    return errs;
  }, [fullName, email, password, confirmPassword]);

  const shouldShowError = (field: FieldName): string | null => {
    if (!submittedOnce && !touched[field]) return null;
    return fieldErrors[field] ?? null;
  };

  const markTouched = (field: FieldName) => {
    setTouched((prev) => (prev[field] ? prev : { ...prev, [field]: true }));
  };

  const focusFirstInvalid = (errs: Partial<Record<FieldName, string>>) => {
    if (errs.fullName) nameRef.current?.focus();
    else if (errs.email) emailRef.current?.focus();
    else if (errs.password) passwordRef.current?.focus();
    else if (errs.confirmPassword) confirmRef.current?.focus();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;

    setSubmittedOnce(true);
    setFormError(null);

    if (Object.keys(fieldErrors).length > 0) {
      focusFirstInvalid(fieldErrors);
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setBusy(true);
    try {
      const res = await fetch('/api/auth/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: fullName.trim(),
          email: email.trim(),
          role: config.role,
          password,
        }),
        signal: controller.signal,
      });
      const data = await res.json();
      if (!mountedRef.current || controller.signal.aborted) return;

      if (!res.ok) {
        setFormError(data?.error || 'Could not create account. Verify your details and retry.');
        return;
      }

      setPassword('');
      setConfirmPassword('');
      setSubmittedSuccess(
        data?.message ||
          'Account request submitted. Once approved by the event administrator, you can sign in directly.',
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      if (mountedRef.current) {
        setFormError('Unable to reach the server. Check your connection and try again.');
      }
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      if (mountedRef.current) setBusy(false);
    }
  };

  return (
    <AuthLayout
      title={config.title}
      description={config.description}
      onBack={() => navigate(config.backHref)}
      backLabel={`Back to ${config.loginLabel}`}
    >
      {submittedSuccess ? (
        <div className="space-y-5">
          <div className="auth-alert auth-alert-info" role="status">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-[#187449] shrink-0 mt-0.5" aria-hidden="true" />
              <div className="text-sm leading-relaxed text-[#201c17]">
                <p className="font-semibold m-0">Account Request Submitted</p>
                <p className="text-[#665e54] m-0 mt-1">{submittedSuccess}</p>
              </div>
            </div>
          </div>

          <AuthSubmitButton
            type="button"
            onClick={() => navigate(`${config.loginHref}?pending=1`, { replace: true })}
          >
            Go to {config.loginLabel}
          </AuthSubmitButton>
        </div>
      ) : (
        <>
          {formError && (
            <div className="auth-alert auth-alert-error" role="alert">
              <span>{formError}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate className="auth-form">
            <AuthInput
              inputRef={nameRef}
              label={config.nameLabel}
              type="text"
              required
              disabled={busy}
              autoComplete="name"
              placeholder="Enter your full name"
              value={fullName}
              onChange={(e) => {
                setFullName(e.target.value);
                if (formError) setFormError(null);
              }}
              onBlur={() => markTouched('fullName')}
              error={shouldShowError('fullName')}
              valid={Boolean(touched.fullName && !fieldErrors.fullName)}
            />

            <AuthInput
              inputRef={emailRef}
              label="Registered Email Address"
              type="email"
              inputMode="email"
              required
              disabled={busy}
              autoComplete="email"
              placeholder="Enter your registered email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (formError) setFormError(null);
              }}
              onBlur={() => markTouched('email')}
              error={shouldShowError('email')}
              valid={Boolean(touched.email && !fieldErrors.email)}
            />

            <div className="space-y-2">
              <AuthPasswordInput
                ref={passwordRef}
                label="Create Password"
                required
                disabled={busy}
                autoComplete="new-password"
                placeholder="Create a password"
                hint="Minimum 8 characters with at least one letter and one number"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (formError) setFormError(null);
                }}
                onBlur={() => markTouched('password')}
                error={shouldShowError('password')}
              />
              <PasswordStrengthIndicator strength={strength} visible={password.length > 0} />
            </div>

            <AuthPasswordInput
              ref={confirmRef}
              label="Confirm Password"
              required
              disabled={busy}
              autoComplete="new-password"
              placeholder="Re-enter your password"
              value={confirmPassword}
              onChange={(e) => {
                setConfirmPassword(e.target.value);
                if (formError) setFormError(null);
              }}
              onBlur={() => markTouched('confirmPassword')}
              error={shouldShowError('confirmPassword')}
            />

            <AuthSubmitButton loading={busy} disabled={busy} loadingText="Creating account...">
              Create Account
            </AuthSubmitButton>

            <p className="auth-footer-text">
              Already have an account?{' '}
              <RouterLink to={config.loginHref} className="auth-link">
                {config.loginLabel}
              </RouterLink>
            </p>
          </form>
        </>
      )}
    </AuthLayout>
  );
}
