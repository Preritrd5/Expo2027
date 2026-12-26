import React, { useState } from 'react';
import { Archive, Download, MapPin } from 'lucide-react';
import { generateQrDataUrl } from '../../../lib/qrUtils.ts';
import { triggerBlobDownload } from '../../../lib/pdfUtils.ts';
import { Badge, Button, Modal, QRImage } from '../../ui/Primitives.tsx';
import { BatchProgressPanel } from '../../ui/loaders/index.ts';
import type { AdminTeam } from './adminUtils.ts';

export const QrManagementModal: React.FC<{
  team: AdminTeam | null;
  onClose: () => void;
  onToast: (type: 'success' | 'error', message: string) => void;
}> = ({ team, onClose, onToast }) => {
  const [packBusy, setPackBusy] = useState(false);
  const [downloadingToken, setDownloadingToken] = useState<string | null>(null);
  const [packProgress, setPackProgress] = useState<{
    stage: string;
    completed: number;
    total: number;
    percent: number;
  } | null>(null);

  const downloadQrPng = async (token: string, filename: string) => {
    if (downloadingToken) return;
    setDownloadingToken(token);
    try {
      const url = await generateQrDataUrl(token, 520);
      const res = await fetch(url);
      const blob = await res.blob();
      triggerBlobDownload(blob, filename);
    } catch {
      onToast('error', 'Failed to export QR image.');
    } finally {
      setDownloadingToken(null);
    }
  };

  const downloadTeamQrPack = async () => {
    if (!team || packBusy) return;
    const total = team.members.length + 1;
    setPackBusy(true);
    setPackProgress({ stage: 'Generating QR passes...', completed: 0, total, percent: 0 });
    try {
      const { default: JSZip } = await import('jszip');
      const zip = new JSZip();
      const dataUrlToBytes = (dataUrl: string) => {
        const base64 = dataUrl.split(',')[1] ?? '';
        const bin = atob(base64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i += 1) {
          bytes[i] = bin.charCodeAt(i);
        }
        return bytes;
      };

      const teamQr = await generateQrDataUrl(team.qrToken, 520);
      zip.file(`${team.teamCode}_Team_QR.png`, dataUrlToBytes(teamQr));
      let completed = 1;
      setPackProgress({
        stage: 'Generating QR passes...',
        completed,
        total,
        percent: Math.round((completed / total) * 100),
      });

      for (const m of team.members) {
        const stuQr = await generateQrDataUrl(m.qrToken, 520);
        zip.file(
          `members/${m.studentCode}_${m.fullName.replace(/\W+/g, '_')}_QR.png`,
          dataUrlToBytes(stuQr),
        );
        completed += 1;
        setPackProgress({
          stage: 'Generating QR passes...',
          completed,
          total,
          percent: Math.round((completed / total) * 100),
        });
      }

      setPackProgress({ stage: 'Compressing QR ZIP archive...', completed, total, percent: 0 });
      const content = await zip.generateAsync({ type: 'blob' }, (meta) => {
        setPackProgress({
          stage: 'Compressing QR ZIP archive...',
          completed,
          total,
          percent: Math.round(meta.percent),
        });
      });
      triggerBlobDownload(content, `${team.teamCode}_QR_Pack.zip`);
      onToast('success', `Downloaded QR pack for ${team.teamName}.`);
    } catch {
      onToast('error', 'Could not create QR ZIP archive.');
    } finally {
      setPackBusy(false);
      setPackProgress(null);
    }
  };

  return (
    <Modal
      open={Boolean(team)}
      onClose={onClose}
      title={team ? `${team.teamName} — QR Codes` : 'QR Codes'}
      subtitle={
        team ? `${team.teamCode} · Room: ${team.roomNo || 'Unassigned'}` : undefined
      }
      maxWidth="max-w-3xl"
    >
      {team && (
        <div className="space-y-6">
          {/* Team Pass Card */}
          <div className="flex flex-col sm:flex-row items-center gap-6 p-5 rounded-[var(--radius-md)] theme-canvas-subtle border border-[var(--border-subtle)]">
            <QRImage value={team.qrToken} size={156} alt={`${team.teamName} Team QR`} />
            <div className="text-center sm:text-left space-y-2 flex-1 min-w-0">
              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                <span className="text-xs uppercase tracking-wider theme-accent-text font-semibold">
                  Team Check-In Pass
                </span>
                <Badge variant="neutral" className="font-mono">
                  {team.teamCode}
                </Badge>
                {team.roomNo && (
                  <Badge variant="accent" className="font-mono">
                    <MapPin className="w-3 h-3" aria-hidden="true" />
                    {team.roomNo}
                  </Badge>
                )}
              </div>
              <p className="text-lg font-bold text-[var(--text-primary)]">{team.teamName}</p>
              <p className="type-caption">
                High-contrast QR compatible with Volunteer Desk camera and image check-in.
              </p>
              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 pt-1">
                <Button
                  size="sm"
                  variant="secondary"
                  loading={downloadingToken === team.qrToken}
                  disabled={Boolean(downloadingToken)}
                  onClick={() => void downloadQrPng(team.qrToken, `${team.teamCode}_Team_QR.png`)}
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  {downloadingToken === team.qrToken ? 'Preparing...' : 'Download Team PNG'}
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  loading={packBusy}
                  onClick={() => void downloadTeamQrPack()}
                >
                  <Archive className="w-3.5 h-3.5" aria-hidden="true" />
                  {packBusy ? 'Packing...' : 'Download Team QR ZIP'}
                </Button>
              </div>
              {packProgress && (
                <BatchProgressPanel
                  stage={packProgress.stage}
                  completed={packProgress.completed}
                  total={packProgress.total}
                  percent={packProgress.percent}
                />
              )}
            </div>
          </div>

          {/* Individual Member QRs */}
          <div>
            <h4 className="type-card-title text-sm mb-3">
              Individual Student Passes ({team.members.length})
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {team.members.map((m) => (
                <div
                  key={m.id}
                  className="flex items-center gap-4 p-3.5 rounded-[var(--radius-md)] theme-canvas-subtle border border-[var(--border-subtle)]"
                >
                  <QRImage value={m.qrToken} size={88} alt={`${m.fullName} QR`} />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="text-sm font-semibold text-[var(--text-primary)] truncate">
                        {m.fullName}
                      </p>
                      {m.isLeader && <Badge variant="accent">Leader</Badge>}
                    </div>
                    <p className="type-mono-id text-[var(--text-muted)]">{m.studentCode}</p>
                    <button
                      type="button"
                      onClick={() => void downloadQrPng(m.qrToken, `${m.studentCode}_QR.png`)}
                      className="inline-flex items-center gap-1 text-xs theme-accent-text hover:underline cursor-pointer pt-0.5"
                    >
                      <Download className="w-3 h-3" aria-hidden="true" />
                      Download PNG
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
};
