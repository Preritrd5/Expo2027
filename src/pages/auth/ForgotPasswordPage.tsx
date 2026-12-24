import React, { useState } from 'react';
import AuthLayout from '../../components/auth/AuthLayout.tsx';
import AuthSubmitButton from '../../components/auth/AuthSubmitButton.tsx';
import { AuthInput } from '../../components/auth/AuthInputs.tsx';
import { validateEmail } from '../../components/auth/authValidation.ts';
import { navigate } from '../../lib/router.tsx';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resultMsg, setResultMsg] = useState<string | null>(null);

  const emailErr = validateEmail(email);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setSubmitted(true);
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
        setError(data?.error || 'Could not process reset request.');
      } else {
        setResultMsg(
          data.message ||
            'If an active account matches that email, password reset instructions have been processed.',
        );
      }
    } catch {
      setError('Unable to reach server. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout
      title="Reset Your Password"
      description="Enter your registered account email to request a password reset link."
      onBack={() => navigate('/auth')}
      backLabel="Back to Sign In"
    >
      {error && (
        <div className="auth-alert auth-alert-error" role="alert">
          <span>{error}</span>
        </div>
      )}

      {resultMsg ? (
        <div className="space-y-4">
          <div className="auth-alert auth-alert-info" role="status">
            <span>{resultMsg}</span>
          </div>
          <p className="auth-footer-text">
            <button type="button" onClick={() => navigate('/auth')} className="auth-link">
              Return to Role Selection
            </button>
          </p>
        </div>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="auth-form">
          <AuthInput
            label="Email Address"
            type="email"
            inputMode="email"
            required
            disabled={busy}
            autoComplete="email"
            placeholder="Enter your email address"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            error={submitted ? emailErr : null}
          />
          <AuthSubmitButton loading={busy} disabled={busy} loadingText="Sending instructions...">
            Send Reset Link
          </AuthSubmitButton>
        </form>
      )}
    </AuthLayout>
  );
}
