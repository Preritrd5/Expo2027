import { useMemo } from 'react';
import { MailCheck } from 'lucide-react';
import AuthLayout from '../../components/auth/AuthLayout.tsx';
import AuthSubmitButton from '../../components/auth/AuthSubmitButton.tsx';
import { navigate } from '../../lib/router.tsx';
import ActivateAccountPage from './ActivateAccountPage.tsx';
import ResetPasswordPage from './ResetPasswordPage.tsx';

export default function VerifyEmailPage() {
  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  const token = params.get('token')?.trim() ?? '';
  const mode = params.get('mode')?.trim() ?? '';
  const role = params.get('role')?.trim() ?? '';

  if (token && mode === 'reset') {
    return <ResetPasswordPage />;
  }
  if (token) {
    return <ActivateAccountPage />;
  }

  const signupDest =
    role === 'volunteer'
      ? '/volunteer/signup'
      : role === 'judge'
        ? '/judge/signup'
        : role === 'student'
          ? '/student/signup'
          : '/auth';

  return (
    <AuthLayout
      title="Email Verification"
      description="Verify ownership of your administrator-registered email address."
      onBack={() => navigate('/auth')}
      backLabel="Back to Role Selection"
    >
      <div className="auth-alert auth-alert-info">
        <div className="flex items-start gap-2.5">
          <MailCheck className="w-5 h-5 text-[#003080] shrink-0 mt-0.5" aria-hidden="true" />
          <p className="text-sm text-[#001d4d] m-0">
            Email ownership is verified directly during role Sign Up using a single-use 6-digit
            verification code sent to your registered email.
          </p>
        </div>
      </div>

      <AuthSubmitButton type="button" onClick={() => navigate(signupDest)}>
        Continue to Sign Up
      </AuthSubmitButton>
    </AuthLayout>
  );
}
