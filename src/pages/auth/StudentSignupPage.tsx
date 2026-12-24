import RoleSignupForm, { type RoleSignupConfig } from '../../components/auth/RoleSignupForm.tsx';

const STUDENT_SIGNUP_CONFIG: RoleSignupConfig = {
  role: 'student',
  title: 'Create Student Account',
  description: 'For registered team leaders only.',
  nameLabel: 'Team Leader Name',
  loginHref: '/student/login',
  loginLabel: 'Student Sign In',
  backHref: '/student/login',
};

export default function StudentSignupPage() {
  return <RoleSignupForm config={STUDENT_SIGNUP_CONFIG} />;
}
