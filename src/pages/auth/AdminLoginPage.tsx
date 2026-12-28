import RoleLoginForm, { type RoleLoginConfig } from '../../components/auth/RoleLoginForm.tsx';
import { useNoIndexMeta } from '../../lib/router.tsx';

const ADMIN_CONFIG: RoleLoginConfig = {
  role: 'admin',
  title: 'Admin Sign In',
  description: 'Sign in to manage Project Expo 2027, organized by Innovedge Club.',
};

export default function AdminLoginPage() {
  useNoIndexMeta(true);
  return <RoleLoginForm config={ADMIN_CONFIG} />;
}
