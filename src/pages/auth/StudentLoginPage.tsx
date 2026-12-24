import RoleLoginForm, { type RoleLoginConfig } from '../../components/auth/RoleLoginForm.tsx';

const STUDENT_CONFIG: RoleLoginConfig = {
  role: 'student',
  title: 'Student Sign In',
  description: "Access your team's project and participation details.",
  backHref: '/auth',
  backLabel: 'Back to Role Selection',
  signupHref: '/student/signup',
};

export default function StudentLoginPage() {
  return <RoleLoginForm config={STUDENT_CONFIG} />;
}
