import { Award, QrCode, Sparkles } from 'lucide-react';
import crestLogo from '../../assets/branding/innovedge-logo-360.webp';
import GoldenParticles from './GoldenParticles.tsx';
import TypewriterQuote from './TypewriterQuote.tsx';

export default function AuthBrandingPanel() {
  return (
    <aside className="auth-visual" aria-label="Innovnexus Project Expo">
      <div className="auth-visual-inner">
        <div className="auth-ambient auth-ambient-top" aria-hidden="true" />
        <div className="auth-ambient auth-ambient-bottom" aria-hidden="true" />
        <div className="auth-grid-background" aria-hidden="true" />

        <GoldenParticles />

        <div className="auth-edition">
          <span className="auth-edition-dot" aria-hidden="true" />
          <span>Innovation Showcase</span>
          <Sparkles size={16} aria-hidden="true" />
        </div>

        <div className="auth-visual-content">
          <div className="auth-crest-wrapper">
            <div className="auth-crest-glow" aria-hidden="true" />
            <div className="auth-orbit auth-orbit-one" aria-hidden="true" />
            <div className="auth-orbit auth-orbit-two" aria-hidden="true" />

            <div className="auth-crest-frame">
              <img
                src={crestLogo}
                alt="INNOVEDGE Club Crest"
                width={120}
                height={120}
                decoding="async"
                draggable={false}
                className="auth-crest"
              />
            </div>
          </div>

          <div className="auth-identity">
            <div className="auth-gold-title">INNOVEDGE</div>
            <p className="auth-identity-caption">
              Innovation &amp; Entrepreneurship Development Club
            </p>
          </div>

          <div className="auth-connection" aria-hidden="true">
            <span />
            <div className="auth-connection-icon">×</div>
            <span />
          </div>

          <div className="auth-identity">
            <div className="auth-expo-title">INNOVNEXUS</div>
            <p className="auth-identity-caption">Project Expo</p>
          </div>

          <div className="auth-feature-badges">
            <div className="auth-feature">
              <QrCode size={16} aria-hidden="true" />
              <span>QR-Based Attendance</span>
            </div>
            <div className="auth-feature">
              <Award size={16} aria-hidden="true" />
              <span>Live Project Evaluation</span>
            </div>
          </div>
        </div>

        <TypewriterQuote />
      </div>
    </aside>
  );
}
