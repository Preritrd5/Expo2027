import React from 'react';
import { Download, MapPin } from 'lucide-react';
import { BrandLogo, Button, Modal, QRImage } from '../../ui/Primitives.tsx';

export interface ExpandedQrTarget {
  title: string;
  subtitle: string;
  badgeLabel: string;
  roomLabel?: string;
  token: string;
  filename: string;
}

export const DigitalPassModal: React.FC<{
  target: ExpandedQrTarget | null;
  downloading: boolean;
  onClose: () => void;
  onDownload: (token: string, filename: string) => void;
}> = ({ target, downloading, onClose, onDownload }) => (
  <Modal
    open={Boolean(target)}
    onClose={onClose}
    title={target?.title ?? 'Expo Pass'}
    subtitle={target?.subtitle}
    maxWidth="max-w-sm"
  >
    {target && (
      <div className="flex flex-col items-center gap-4">
        <div className="w-full rounded-[var(--radius-md)] theme-canvas-subtle border border-[var(--border-subtle)] p-4 flex flex-col items-center gap-3 text-center">
          <div className="w-full flex items-center justify-between gap-2 pb-2 border-b border-[var(--border-subtle)]">
            <BrandLogo size="sm" alt="INNOVEDGE Club Logo" />
            <span className="text-[11px] font-mono theme-accent-text font-medium">
              {target.badgeLabel}
            </span>
          </div>

          <div className="p-2.5 sm:p-3 rounded-[var(--radius-md)] bg-white shadow-xs max-w-full">
            <QRImage
              value={target.token}
              size={224}
              alt={`Scannable QR pass for ${target.title}`}
              className="border-0 p-0 max-w-full h-auto"
            />
          </div>

          {target.roomLabel && (
            <p className="inline-flex items-center gap-1.5 text-xs font-mono text-[var(--text-secondary)]">
              <MapPin className="w-3.5 h-3.5 theme-accent-text shrink-0" aria-hidden="true" />
              {target.roomLabel}
            </p>
          )}
          <p className="text-[11px] text-[var(--text-subtle)]">
            Present this pass to a Volunteer at the check-in desk.
          </p>
        </div>

        <Button
          variant="primary"
          size="md"
          loading={downloading}
          disabled={downloading}
          onClick={() => onDownload(target.token, target.filename)}
          className="w-full"
        >
          <Download className="w-4 h-4" aria-hidden="true" />
          Download High-Res PNG
        </Button>
      </div>
    )}
  </Modal>
);
