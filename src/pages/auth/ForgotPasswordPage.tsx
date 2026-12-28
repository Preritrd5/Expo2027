import { useMemo } from 'react';
import { ArrowLeft, Info } from 'lucide-react';
import AuthLayout from '../../components/auth/AuthLayout.tsx';
import { getLoginPath, navigate } from '../../lib/router.tsx';
import type { UserRole } from '../../shared/types.ts';

export default function ForgotPasswordPage() {
  const originRole = useMemo(() => {
    const r = new URLSearchParams(window.location.search).get('role');
    return r === 'student' || r === 'volunteer' || r === 'judge' || r === 'admin'
      ? (r as UserRole)
      : null;
  }, []);

  const backTarget = originRole ? getLoginPath(originRole) : '/auth';

  return (
    <AuthLayout
      title="Forgot Password"
      description="Need help accessing your account?"
      onBack={() => navigate(backTarget)}
      backLabel="Back to Sign In"
    >
      <div className="space-y-5">
        <div
          className="auth-alert auth-alert-info flex items-start gap-3"
          role="status"
        >
          <Info size={18} className="shrink-0 mt-0.5" aria-hidden="true" />
          <span className="text-[15px] font-medium leading-relaxed">
            If you forgot your password, please contact the Innovedge team.
          </span>
        </div>

        <button
          type="button"
          onClick={() => navigate(backTarget)}
          className="auth-back-link-centered w-full justify-center"
        >
          <ArrowLeft size={17} aria-hidden="true" />
          <span>Back to Sign In</span>
        </button>
      </div>
    </AuthLayout>
  );
}
