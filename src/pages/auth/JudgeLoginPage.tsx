import RoleLoginForm, { type RoleLoginConfig } from '../../components/auth/RoleLoginForm.tsx';

const JUDGE_CONFIG: RoleLoginConfig = {
  role: 'judge',
  title: 'Judge Sign In',
  description: 'Access assigned projects and submit evaluations.',
  backHref: '/auth',
  backLabel: 'Back to Role Selection',
  signupHref: '/judge/signup',
};

export default function JudgeLoginPage() {
  return <RoleLoginForm config={JUDGE_CONFIG} />;
}
