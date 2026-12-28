import type { ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';
import brandLogo from '../../assets/branding/innovedge-logo-128.webp';
import AuthBrandingPanel from './AuthBrandingPanel.tsx';
import { WarmBackground } from '../ui/WarmBackground.tsx';
import './AuthLayout.css';

interface AuthLayoutProps {
  children: ReactNode;
  title: string;
  description?: string;
  wide?: boolean;
  onBack?: () => void;
  backLabel?: string;
}

export default function AuthLayout({
  children,
  title,
  description,
  wide = false,
  onBack,
  backLabel = 'Back to Project Expo 2027',
}: AuthLayoutProps) {
  return (
    <main className="auth-layout">
      <section className="auth-form-panel" aria-labelledby="auth-page-title">
        <WarmBackground variant="auth-left" />
        <div className={`auth-form-container relative z-10 ${wide ? 'auth-form-wide' : ''}`}>
          {onBack && (
            <div className="auth-top-nav">
              <button type="button" onClick={onBack} className="auth-back-link">
                <ArrowLeft size={16} aria-hidden="true" />
                <span>{backLabel}</span>
              </button>
            </div>
          )}

          <header className="auth-brand-header">
            <img
              src={brandLogo}
              alt="INNOVEDGE"
              width={84}
              height={84}
              decoding="sync"
              fetchPriority="high"
              draggable={false}
              className="auth-brand-logo"
            />
            <div className="auth-brand-name">INNOVEDGE</div>
            <div className="auth-brand-tagline">
              Innovation • Entrepreneurship • Excellence
            </div>
          </header>

          <div className="auth-heading">
            <h1 id="auth-page-title">{title}</h1>
            {description && <p>{description}</p>}
          </div>

          <div className="auth-form-content">{children}</div>
        </div>
      </section>

      <AuthBrandingPanel />
    </main>
  );
}
