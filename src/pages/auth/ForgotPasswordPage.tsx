import React, { useMemo, useState } from 'react';
import AuthLayout from '../../components/auth/AuthLayout.tsx';
import AuthPasswordInput from '../../components/auth/AuthPasswordInput.tsx';
import AuthSubmitButton from '../../components/auth/AuthSubmitButton.tsx';
import { AuthInput, PasswordStrengthIndicator } from '../../components/auth/AuthInputs.tsx';
import {
  evaluatePasswordStrength,
  validateConfirmPassword,
  validateEmail,
  validateOtpCode,
  validatePassword,
} from '../../components/auth/authValidation.ts';
import { getLoginPath, navigate } from '../../lib/router.tsx';
import type { UserRole } from '../../shared/types.ts';

type RecoveryStep = 'email' | 'otp' | 'password';

export default function ForgotPasswordPage() {
  const originRole = useMemo(() => {
    const r = new URLSearchParams(window.location.search).get('role');
    return r === 'student' || r === 'volunteer' || r === 'judge' || r === 'admin'
      ? (r as UserRole)
      : null;
  }, []);

  const backTarget = originRole ? getLoginPath(originRole) : '/auth';

  const [step, setStep] = useState<RecoveryStep>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [busy, setBusy] = useState(false);
  const [submittedStep, setSubmittedStep] = useState<RecoveryStep | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resultMsg, setResultMsg] = useState<string | null>(null);

  const emailErr = validateEmail(email);
  const codeErr = validateOtpCode(code);
  const strength = useMemo(() => evaluatePasswordStrength(password, 8), [password]);
  const passErr = validatePassword(password, 8, true);
  const confirmErr = validateConfirmPassword(password, confirmPassword);

  const handleRequestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setSubmittedStep('email');
    setError(null);
    if (emailErr) return;

    setBusy(true);
    try {
      const res = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error || 'Could not process recovery request.');
      } else {
        setResultMsg(
          data.message ||
            'If an active account matches that email, recovery instructions and a verification code have been sent.',
        );
        setStep('otp');
        setSubmittedStep(null);
      }
    } catch {
      setError('Unable to reach server. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setSubmittedStep('otp');
    setError(null);
    if (codeErr) return;

    setBusy(true);
    try {
      const res = await fetch('/api/auth/verify-reset-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), code: code.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error || 'Invalid or expired recovery code.');
      } else {
        setResetToken(data.resetToken);
        setStep('password');
        setSubmittedStep(null);
        setResultMsg(null);
      }
    } catch {
      setError('Unable to verify recovery code.');
    } finally {
      setBusy(false);
    }
  };

  const handleResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !resetToken) return;
    setSubmittedStep('password');
    setError(null);
    if (passErr || confirmErr) return;

    setBusy(true);
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: resetToken, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error || 'Could not update password.');
      } else {
        navigate(`${backTarget}?reset=1`, { replace: true });
      }
    } catch {
      setError('Unable to update password right now.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout
      title="Reset Your Password"
      description="Enter your registered account email to verify recovery ownership."
      onBack={() => navigate(backTarget)}
      backLabel="Back to Sign In"
    >
      {error && (
        <div className="auth-alert auth-alert-error" role="alert">
          <span>{error}</span>
        </div>
      )}

      {resultMsg && !error && (
        <div className="auth-alert auth-alert-info" role="status">
          <span>{resultMsg}</span>
        </div>
      )}

      {step === 'email' && (
        <form onSubmit={handleRequestSubmit} noValidate className="auth-form">
          <AuthInput
            label="Email Address"
            type="email"
            inputMode="email"
            required
            disabled={busy}
            autoComplete="email"
            placeholder="Enter your email address"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (error) setError(null);
            }}
            error={submittedStep === 'email' ? emailErr : null}
          />
          <AuthSubmitButton loading={busy} disabled={busy} loadingText="Sending recovery instructions...">
            Send Recovery Code
          </AuthSubmitButton>
        </form>
      )}

      {step === 'otp' && (
        <form onSubmit={handleVerifyOtp} noValidate className="auth-form">
          <AuthInput
            label="Recovery Verification Code"
            type="text"
            inputMode="numeric"
            maxLength={6}
            required
            disabled={busy}
            autoComplete="one-time-code"
            placeholder="Enter 6-digit code from your email"
            hint="Enter the 6-digit code or open the reset link sent to your inbox."
            value={code}
            onChange={(e) => {
              setCode(e.target.value.replace(/\D/g, '').slice(0, 6));
              if (error) setError(null);
            }}
            error={submittedStep === 'otp' ? codeErr : null}
          />
          <AuthSubmitButton loading={busy} disabled={busy} loadingText="Verifying...">
            Verify Recovery Code
          </AuthSubmitButton>
          <p className="auth-footer-text">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setStep('email');
                setResultMsg(null);
                setError(null);
              }}
              className="auth-link"
            >
              Use a different email
            </button>
          </p>
        </form>
      )}

      {step === 'password' && (
        <form onSubmit={handleResetSubmit} noValidate className="auth-form">
          <div className="space-y-2">
            <AuthPasswordInput
              label="New Password"
              required
              disabled={busy}
              autoComplete="new-password"
              placeholder="Enter new strong password"
              hint="Minimum 8 characters with at least one letter and one number"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (error) setError(null);
              }}
              error={submittedStep === 'password' ? passErr : null}
            />
            <PasswordStrengthIndicator strength={strength} visible={password.length > 0} />
          </div>

          <AuthPasswordInput
            label="Confirm New Password"
            required
            disabled={busy}
            autoComplete="new-password"
            placeholder="Re-enter your new password"
            value={confirmPassword}
            onChange={(e) => {
              setConfirmPassword(e.target.value);
              if (error) setError(null);
            }}
            error={submittedStep === 'password' ? confirmErr : null}
          />

          <AuthSubmitButton loading={busy} disabled={busy} loadingText="Updating password...">
            Update Password
          </AuthSubmitButton>
        </form>
      )}
    </AuthLayout>
  );
}
