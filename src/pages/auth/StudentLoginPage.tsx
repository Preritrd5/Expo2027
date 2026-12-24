import RoleLoginForm, { type RoleLoginConfig } from '../../components/auth/RoleLoginForm.tsx';

const STUDENT_CONFIG: RoleLoginConfig = {
  role: 'student',
  title: 'Student Sign In',
  description: 'Designated team leader access to projects, members and QR passes.',
  backHref: '/auth',
  backLabel: 'Back to Role Selection',
};

export default function StudentLoginPage() {
  return <RoleLoginForm config={STUDENT_CONFIG} />;
}
