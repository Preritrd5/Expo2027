import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../../context/AuthContext.tsx';
import { RouterLink, getDashboardPath, navigate } from '../../lib/router.tsx';
import type { UserRole } from '../../shared/types.ts';
import AuthLayout from './AuthLayout.tsx';
import AuthPasswordInput from './AuthPasswordInput.tsx';
import AuthSubmitButton from './AuthSubmitButton.tsx';
import { AuthInput } from './AuthInputs.tsx';
import { validateEmail, validatePassword } from './authValidation.ts';

type FieldName = 'email' | 'password';

export interface RoleLoginConfig {
  role: UserRole;
  title: string;
  description: string;
  backHref?: string;
  backLabel?: string;
  signupHref?: string;
  showForgotPassword?: boolean;
}

export default function RoleLoginForm({ config }: { config: RoleLoginConfig }) {
  const { login, cancelPendingAuth } = useAuth();

  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const searchNotice = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('activated') === '1') {
      return 'Account activated successfully. Sign in with your new credentials.';
    }
    if (params.get('pending') === '1') {
      return 'Account request submitted. Once approved by the administrator, sign in here with your password.';
    }
    if (params.get('reset') === '1') {
      return 'Password updated successfully. Sign in with your new password.';
    }
    return null;
  }, []);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const [touched, setTouched] = useState<Partial<Record<FieldName, boolean>>>({});
  const [submittedOnce, setSubmittedOnce] = useState(false);

  const emailRef = useRef<HTMLInputElement | null>(null);
  const passwordRef = useRef<HTMLInputElement | null>(null);

  const activeAbortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      activeAbortRef.current?.abort();
      cancelPendingAuth();
    };
  }, [cancelPendingAuth]);

  const clearSensitive = useCallback(() => {
    setPassword('');
    setFormError(null);
    setTouched({});
    setSubmittedOnce(false);
  }, []);

  const fieldErrors = useMemo((): Partial<Record<FieldName, string>> => {
    const errs: Partial<Record<FieldName, string>> = {};
    const emailErr = validateEmail(email);
    if (emailErr) errs.email = emailErr;

    const passErr = validatePassword(password, 6);
    if (passErr) errs.password = passErr;

    return errs;
  }, [email, password]);

  const shouldShowError = (field: FieldName): string | null => {
    if (!submittedOnce && !touched[field]) return null;
    return fieldErrors[field] ?? null;
  };

  const markTouched = (field: FieldName) => {
    setTouched((prev) => (prev[field] ? prev : { ...prev, [field]: true }));
  };

  const focusFirstInvalid = (errs: Partial<Record<FieldName, string>>) => {
    if (errs.email) {
      emailRef.current?.focus();
    } else if (errs.password) {
      passwordRef.current?.focus();
    }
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

    activeAbortRef.current?.abort();
    const controller = new AbortController();
    activeAbortRef.current = controller;

    setBusy(true);
    try {
      const signedInUser = await login(email.trim(), password, {
        expectedRole: config.role,
        signal: controller.signal,
      });

      if (!controller.signal.aborted && mountedRef.current && signedInUser) {
        clearSensitive();
        navigate(getDashboardPath(signedInUser.role), { replace: true });
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      if (mountedRef.current) {
        setFormError(
          err instanceof Error ? err.message : 'Authentication failed. Please try again.',
        );
      }
    } finally {
      if (mountedRef.current) {
        setBusy(false);
      }
      if (activeAbortRef.current === controller) {
        activeAbortRef.current = null;
      }
    }
  };

  return (
    <AuthLayout
      title={config.title}
      description={config.description}
      onBack={config.backHref ? () => navigate(config.backHref!) : undefined}
      backLabel={config.backLabel}
    >
      {searchNotice && !formError && (
        <div className="auth-alert auth-alert-info" role="status">
          <span>{searchNotice}</span>
        </div>
      )}

      {formError && (
        <div className="auth-alert auth-alert-error" role="alert">
          <span>{formError}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} noValidate className="auth-form">
        <AuthInput
          inputRef={emailRef}
          label="Email Address"
          type="email"
          inputMode="email"
          required
          disabled={busy}
          autoComplete="username"
          placeholder="Enter your email address"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            if (formError) setFormError(null);
          }}
          onBlur={() => markTouched('email')}
          error={shouldShowError('email')}
          valid={Boolean(touched.email && !fieldErrors.email)}
        />

        <AuthPasswordInput
          ref={passwordRef}
          label="Password"
          required
          disabled={busy}
          autoComplete="current-password"
          placeholder="Enter your password"
          action={
            config.showForgotPassword !== false ? (
              <RouterLink to={`/forgot-password?role=${config.role}`} className="auth-link">
                Forgot password?
              </RouterLink>
            ) : undefined
          }
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            if (formError) setFormError(null);
          }}
          onBlur={() => markTouched('password')}
          error={shouldShowError('password')}
        />

        <AuthSubmitButton loading={busy} disabled={busy} loadingText="Signing in...">
          Sign In
        </AuthSubmitButton>

        {config.signupHref && (
          <p className="auth-footer-text">
            Don&apos;t have an account?{' '}
            <RouterLink to={config.signupHref} className="auth-link">
              Create Account
            </RouterLink>
          </p>
        )}
      </form>
    </AuthLayout>
  );
}
