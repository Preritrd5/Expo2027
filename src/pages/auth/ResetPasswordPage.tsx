import React, { useEffect, useMemo, useState } from 'react';
import AuthLayout from '../../components/auth/AuthLayout.tsx';
import AuthPasswordInput from '../../components/auth/AuthPasswordInput.tsx';
import AuthSubmitButton from '../../components/auth/AuthSubmitButton.tsx';
import { PasswordStrengthIndicator } from '../../components/auth/AuthInputs.tsx';
import {
  evaluatePasswordStrength,
  validateConfirmPassword,
  validatePassword,
} from '../../components/auth/authValidation.ts';
import { navigate } from '../../lib/router.tsx';
import { CircularLoader } from '../../components/ui/loaders/index.ts';

export default function ResetPasswordPage() {
  const token = useMemo(
    () => new URLSearchParams(window.location.search).get('token')?.trim() ?? '',
    [],
  );

  const [checking, setChecking] = useState(true);
  const [tokenValid, setTokenValid] = useState(false);
  const [tokenError, setTokenError] = useState<string | null>(null);

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    let active = true;
    if (!token) {
      setTokenError('Password reset token is missing.');
      setChecking(false);
      return;
    }
    fetch(`/api/auth/reset-token-info?token=${encodeURIComponent(token)}`)
      .then(async (res) => {
        const data = await res.json();
        if (!active) return;
        if (!res.ok) {
          setTokenError(data?.error || 'Password reset link is invalid or expired.');
        } else {
          setTokenValid(true);
        }
      })
      .catch(() => {
        if (active) setTokenError('Unable to verify reset link.');
      })
      .finally(() => {
        if (active) setChecking(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  const strength = useMemo(() => evaluatePasswordStrength(password, 8), [password]);
  const passErr = validatePassword(password, 8, true);
  const confirmErr = validateConfirmPassword(password, confirmPassword);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !tokenValid) return;
    setSubmitted(true);
    setFormError(null);
    if (passErr || confirmErr) return;

    setBusy(true);
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFormError(data?.error || 'Could not reset password.');
      } else {
        setDone(true);
      }
    } catch {
      setFormError('Unable to reach server. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout
      title="Set New Password"
      description="Choose a strong new password for your Innovnexus account."
      onBack={() => navigate('/auth')}
      backLabel="Back to Sign In"
    >
      {checking ? (
        <div className="py-10 flex flex-col items-center justify-center gap-3 text-[#665e54]">
          <CircularLoader size={24} className="text-[#85500e]" />
          <p className="text-sm font-medium m-0">Verifying reset link…</p>
        </div>
      ) : done ? (
        <div className="space-y-4">
          <div className="auth-alert auth-alert-info" role="status">
            <span>Your password has been updated. You can now sign in with your new password.</span>
          </div>
          <AuthSubmitButton type="button" onClick={() => navigate('/auth', { replace: true })}>
            Continue to Sign In
          </AuthSubmitButton>
        </div>
      ) : !tokenValid || tokenError ? (
        <div className="space-y-4">
          <div className="auth-alert auth-alert-error" role="alert">
            <span>{tokenError || 'Reset link unavailable.'}</span>
          </div>
          <p className="auth-footer-text">
            <button type="button" onClick={() => navigate('/forgot-password')} className="auth-link">
              Request a new password reset link
            </button>
          </p>
        </div>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="auth-form">
          {formError && (
            <div className="auth-alert auth-alert-error" role="alert">
              <span>{formError}</span>
            </div>
          )}

          <div className="space-y-2">
            <AuthPasswordInput
              label="New Password"
              required
              disabled={busy}
              autoComplete="new-password"
              placeholder="Enter your password"
              hint="Minimum 8 characters with a letter and a number"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              error={submitted ? passErr : null}
            />
            <PasswordStrengthIndicator strength={strength} visible={password.length > 0} />
          </div>

          <AuthPasswordInput
            label="Confirm New Password"
            required
            disabled={busy}
            autoComplete="new-password"
            placeholder="Re-enter your password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            error={submitted ? confirmErr : null}
          />

          <AuthSubmitButton loading={busy} disabled={busy} loadingText="Updating password...">
            Update Password
          </AuthSubmitButton>
        </form>
      )}
    </AuthLayout>
  );
}
