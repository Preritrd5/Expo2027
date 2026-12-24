import RoleSignupForm, { type RoleSignupConfig } from '../../components/auth/RoleSignupForm.tsx';

const VOLUNTEER_SIGNUP_CONFIG: RoleSignupConfig = {
  role: 'volunteer',
  title: 'Create Volunteer Account',
  description: 'For registered volunteers only.',
  nameLabel: 'Volunteer Name',
  loginHref: '/volunteer/login',
  loginLabel: 'Volunteer Sign In',
  backHref: '/volunteer/login',
};

export default function VolunteerSignupPage() {
  return <RoleSignupForm config={VOLUNTEER_SIGNUP_CONFIG} />;
}
