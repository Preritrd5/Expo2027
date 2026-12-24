import RoleSignupForm, { type RoleSignupConfig } from '../../components/auth/RoleSignupForm.tsx';

const JUDGE_SIGNUP_CONFIG: RoleSignupConfig = {
  role: 'judge',
  title: 'Create Judge Account',
  description: 'For registered judges only.',
  nameLabel: 'Judge Name',
  loginHref: '/judge/login',
  loginLabel: 'Judge Sign In',
  backHref: '/judge/login',
};

export default function JudgeSignupPage() {
  return <RoleSignupForm config={JUDGE_SIGNUP_CONFIG} />;
}
