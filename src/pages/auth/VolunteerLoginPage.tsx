import RoleLoginForm, { type RoleLoginConfig } from '../../components/auth/RoleLoginForm.tsx';

const VOLUNTEER_CONFIG: RoleLoginConfig = {
  role: 'volunteer',
  title: 'Volunteer Sign In',
  description: 'Manage attendance, check-ins and participant verification.',
  backHref: '/auth',
  backLabel: 'Back to Role Selection',
  signupHref: '/volunteer/signup',
};

export default function VolunteerLoginPage() {
  return <RoleLoginForm config={VOLUNTEER_CONFIG} />;
}
