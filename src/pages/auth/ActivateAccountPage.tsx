import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import AuthLayout from '../../components/auth/AuthLayout.tsx';
import AuthPasswordInput from '../../components/auth/AuthPasswordInput.tsx';
import AuthSubmitButton from '../../components/auth/AuthSubmitButton.tsx';
import { PasswordStrengthIndicator } from '../../components/auth/AuthInputs.tsx';
import {
  evaluatePasswordStrength,
  validateConfirmPassword,
  validatePassword,
} from '../../components/auth/authValidation.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { getDashboardPath, navigate } from '../../lib/router.tsx';
import { CircularLoader } from '../../components/ui/loaders/index.ts';

interface ActivationInfo {
  valid: boolean;
  kind: 'activation' | 'password_reset';
  email: string;
  fullName: string;
  teamName: string | null;
  teamCode: string | null;
}

export default function ActivateAccountPage() {
  const { activateAccount } = useAuth();
  const token = useMemo(
    () => new URLSearchParams(window.location.search).get('token')?.trim() ?? '',
    [],
  );

  const [checking, setChecking] = useState(true);
  const [info, setInfo] = useState<ActivationInfo | null>(null);
  const [tokenError, setTokenError] = useState<string | null>(null);

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    let active = true;
    if (!token) {
      setTokenError('Activation token is missing. Open the link from your invitation email.');
      setChecking(false);
      return;
    }
    fetch(`/api/auth/activation-info?token=${encodeURIComponent(token)}`)
      .then(async (res) => {
        const data = await res.json();
        if (!active) return;
        if (!res.ok) {
          setTokenError(data?.error || 'Invalid or expired activation link.');
        } else {
          setInfo(data as ActivationInfo);
        }
      })
      .catch(() => {
        if (active) setTokenError('Unable to verify activation link right now.');
      })
      .finally(() => {
        if (active) setChecking(false);
      });
    return () => {
      active = false;
      abortRef.current?.abort();
    };
  }, [token]);

  const strength = useMemo(() => evaluatePasswordStrength(password, 6), [password]);
  const passErr = validatePassword(password, 6);
  const confirmErr = validateConfirmPassword(password, confirmPassword);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !info) return;
    setSubmitted(true);
    setFormError(null);
    if (passErr || confirmErr) return;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setBusy(true);
    try {
      const user = await activateAccount(token, password, { signal: controller.signal });
      if (!controller.signal.aborted && user) {
        navigate(getDashboardPath(user.role), { replace: true });
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setFormError(err instanceof Error ? err.message : 'Activation failed. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout
      title="Activate Your Account"
      description="Set your password to activate team leader Student Portal access."
      onBack={() => navigate('/auth')}
      backLabel="Back to Role Selection"
    >
      {checking ? (
        <div className="py-10 flex flex-col items-center justify-center gap-3 text-[#3d5070]">
          <CircularLoader size={24} className="text-[#003080]" />
          <p className="text-sm font-medium m-0">Verifying your activation link…</p>
        </div>
      ) : tokenError || !info ? (
        <div className="space-y-4">
          <div className="auth-alert auth-alert-error" role="alert">
            <span>{tokenError || 'Activation link unavailable.'}</span>
          </div>
          <p className="auth-footer-text">
            Ask your Expo Administrator to resend your activation invitation, or{' '}
            <button type="button" onClick={() => navigate('/student/login')} className="auth-link">
              return to Student Sign In
            </button>
            .
          </p>
        </div>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="auth-form">
          <div className="auth-alert auth-alert-info">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-[#003080] shrink-0 mt-0.5" aria-hidden="true" />
              <div className="text-sm leading-relaxed">
                <p className="font-semibold text-[#001d4d] m-0">
                  {info.fullName} ({info.email})
                </p>
                {info.teamName && (
                  <p className="text-[#3d5070] m-0 mt-0.5">
                    Team: {info.teamName} {info.teamCode ? `(${info.teamCode})` : ''}
                  </p>
                )}
              </div>
            </div>
          </div>

          {formError && (
            <div className="auth-alert auth-alert-error" role="alert">
              <span>{formError}</span>
            </div>
          )}

          <div className="space-y-2">
            <AuthPasswordInput
              label="Create Password"
              required
              disabled={busy}
              autoComplete="new-password"
              placeholder="Enter your password"
              hint="Minimum 6 characters"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              error={submitted ? passErr : null}
            />
            <PasswordStrengthIndicator strength={strength} visible={password.length > 0} />
          </div>

          <AuthPasswordInput
            label="Confirm Password"
            required
            disabled={busy}
            autoComplete="new-password"
            placeholder="Re-enter your password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            error={submitted ? confirmErr : null}
          />

          <AuthSubmitButton loading={busy} disabled={busy} loadingText="Activating account...">
            Activate Account &amp; Sign In
          </AuthSubmitButton>
        </form>
      )}
    </AuthLayout>
  );
}
