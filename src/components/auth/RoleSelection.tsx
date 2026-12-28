import { ArrowLeft, ArrowRight, GraduationCap, Scale, ScanLine } from 'lucide-react';
import { RouterLink } from '../../lib/router.tsx';
import AuthLayout from './AuthLayout.tsx';

const PUBLIC_ROLES = [
  {
    id: 'student',
    title: 'Student',
    description: 'Team leader access to projects, members and participation details.',
    icon: GraduationCap,
    destination: '/student/login',
  },
  {
    id: 'volunteer',
    title: 'Volunteer',
    description: 'Manage attendance, check-ins and participant verification.',
    icon: ScanLine,
    destination: '/volunteer/login',
  },
  {
    id: 'judge',
    title: 'Judge',
    description: 'Review assigned projects and submit evaluations.',
    icon: Scale,
    destination: '/judge/login',
  },
] as const;

export default function RoleSelection() {
  return (
    <AuthLayout
      title="Welcome to Project Expo 2027"
      description="Organized by Innovedge Club. Select your role to continue."
      wide
    >
      <nav className="auth-role-list" aria-label="Select your role">
        {PUBLIC_ROLES.map((role) => {
          const Icon = role.icon;
          return (
            <RouterLink key={role.id} to={role.destination} className="auth-role-card">
              <span className="auth-role-icon">
                <Icon size={26} aria-hidden="true" />
              </span>

              <span className="auth-role-content">
                <span className="auth-role-title">{role.title}</span>
                <span className="auth-role-description">{role.description}</span>
              </span>

              <ArrowRight size={22} className="auth-role-arrow" aria-hidden="true" />
            </RouterLink>
          );
        })}
      </nav>

      <RouterLink to="/" className="auth-back-link-centered">
        <ArrowLeft size={18} aria-hidden="true" />
        <span>Back to Home</span>
      </RouterLink>
    </AuthLayout>
  );
}
