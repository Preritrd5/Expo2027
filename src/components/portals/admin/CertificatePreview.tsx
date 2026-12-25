import React, { useState } from 'react';
import { Maximize2, ZoomIn, ZoomOut } from 'lucide-react';
import type { CertificateTemplateSettings, Team, TeamMember } from '../../../shared/types.ts';
import { Badge, Button, Modal } from '../../ui/Primitives.tsx';
import { ImagePlaceholder } from '../../ui/loaders/index.ts';

const SAMPLE_TEAM: Team = {
  id: 'sample_tm',
  teamCode: 'INX-SAMPLE',
  teamName: 'Sample Innovation Team',
  projectTitle: 'Autonomous Microgrid Energy Controller',
  projectDescription: '',
  department: 'CSE',
  section: 'A',
  subject: 'Project Expo',
  className: '6th Sem CSE-A',
  roomNo: 'C-101',
  leaderId: 'sample_st',
  qrToken: 'SAMPLE',
  certificateApproved: false,
  isSampleData: true,
  createdAt: '2026-12-20T09:00:00.000Z',
};

const SAMPLE_STUDENT: TeamMember = {
  id: 'sample_st',
  teamId: 'sample_tm',
  studentCode: '1VE23CS000',
  fullName: 'Sample Participant Name',
  email: 'sample@campus.edu',
  phone: '',
  department: 'CSE',
  section: 'A',
  subject: 'Project Expo',
  className: '6th Sem CSE-A',
  isLeader: true,
  qrToken: 'SAMPLE',
  present: true,
};

const CertificateSheet: React.FC<{
  settings: CertificateTemplateSettings;
  team: Team;
  student: TeamMember;
  zoom?: number;
}> = ({ settings, team, student, zoom = 1 }) => {
  const sigs = settings.signatories.length
    ? settings.signatories.slice(0, 3)
    : [
        {
          id: 'd1',
          name: 'Dr Denny Andrews',
          title: 'Faculty Coordinator',
          organization: 'Innovedge Club',
        },
        {
          id: 'd2',
          name: 'Dr Bhavya',
          title: 'Faculty Coordinator',
          organization: 'Innovedge Club',
        },
      ];

  const primaryColor = settings.primaryColor || '#0F172A';
  const accentColor = settings.accentColor || '#0284C7';
  const issuedDate = (team.certificateApprovedAt || new Date().toISOString()).slice(0, 10);

  return (
    <div
      className="relative overflow-hidden rounded-[6px] border shadow-md select-none mx-auto"
      style={{
        width: zoom === 1 ? '100%' : `${Math.round(zoom * 100)}%`,
        minWidth: zoom > 1 ? `${Math.round(zoom * 100)}%` : undefined,
        aspectRatio: '297 / 210',
        backgroundColor: '#FAFBFD',
        borderColor: '#CBD5E1',
        color: '#0F172A',
      }}
    >
      {/* Background image or vector frame matching pdfUtils drawFrame */}
      {settings.backgroundDataUrl ? (
        <ImagePlaceholder
          src={settings.backgroundDataUrl}
          alt="Certificate background preview"
          wrapperClassName="absolute inset-0 w-full h-full overflow-hidden"
          className="w-full h-full object-cover"
        />
      ) : (
        <svg
          viewBox="0 0 297 210"
          className="absolute inset-0 w-full h-full pointer-events-none"
          aria-hidden="true"
        >
          <rect x="0" y="0" width="297" height="210" fill="#FAFBFD" />
          <rect x="10" y="10" width="277" height="190" fill="none" stroke={primaryColor} strokeWidth="1.4" />
          <rect x="14" y="14" width="269" height="182" fill="none" stroke={accentColor} strokeWidth="0.45" />
          <path
            d="M17 29V17H29 M268 17H280V29 M17 181V193H29 M268 193H280V181"
            fill="none"
            stroke={primaryColor}
            strokeWidth="0.9"
          />
        </svg>
      )}

      {/* Certificate Typography Layout matching buildStudentCertificatePdf */}
      <div className="relative z-10 h-full flex flex-col justify-between px-[8%] py-[6.5%] text-center">
        <div className="space-y-[1%]">
          <p
            className="uppercase font-bold tracking-[0.14em]"
            style={{ color: '#0284C7', fontSize: 'clamp(7px, 1.05vw, 11px)' }}
          >
            {(settings.clubName || 'INNOVEDGE CLUB').toUpperCase()}
          </p>
          <p
            className="font-semibold"
            style={{ color: '#0F172A', fontSize: 'clamp(6.5px, 0.98vw, 10.5px)' }}
          >
            {settings.eventName || 'Innovnexus Project Expo'}
          </p>
          <p
            style={{ color: '#475569', fontSize: 'clamp(6px, 0.85vw, 9px)' }}
          >
            {settings.issuerLine || 'Project Expo'}
          </p>
          <h4
            className="font-serif font-bold pt-[1%]"
            style={{ color: '#0F172A', fontSize: 'clamp(13px, 2.5vw, 28px)', lineHeight: 1.15 }}
          >
            Certificate of Participation
          </h4>
          <div
            className="mx-auto"
            style={{ width: '28%', height: '1.5px', backgroundColor: '#0284C7' }}
          />
        </div>

        <div className="space-y-[1.3%] my-auto py-1">
          <p style={{ color: '#475569', fontSize: 'clamp(7px, 1vw, 10.5px)' }}>
            This certifies that
          </p>
          <p
            className="font-serif font-bold truncate px-4"
            style={{ color: '#0F172A', fontSize: 'clamp(12px, 2.2vw, 24px)', lineHeight: 1.15 }}
          >
            {student.fullName}
          </p>
          <div
            className="mx-auto"
            style={{ width: '44%', height: '1px', backgroundColor: '#94A3B8' }}
          />
          <p
            className="truncate px-4"
            style={{ color: '#334155', fontSize: 'clamp(6.5px, 0.95vw, 10.5px)' }}
          >
            {student.studentCode} · {student.department} ({student.section}) · {student.className}
          </p>
          <p
            className="px-6 line-clamp-2"
            style={{ color: '#334155', fontSize: 'clamp(6.5px, 0.95vw, 10.5px)' }}
          >
            Team &ldquo;{team.teamName}&rdquo; — Project: &ldquo;{team.projectTitle}&rdquo;
          </p>
          <p
            className="px-8 line-clamp-2"
            style={{ color: '#475569', fontSize: 'clamp(6px, 0.88vw, 10px)' }}
          >
            {settings.bodyText}
          </p>
        </div>

        <div className="space-y-[2%]">
          <div
            className="grid gap-4 px-[6%]"
            style={{ gridTemplateColumns: `repeat(${sigs.length}, minmax(0, 1fr))` }}
          >
            {sigs.map((sig, i) => (
              <div key={sig.id || i} className="flex flex-col items-center">
                <div className="h-[18px] sm:h-[24px] flex items-end justify-center mb-0.5">
                  {sig.signatureDataUrl && (
                    <img
                      src={sig.signatureDataUrl}
                      alt={`${sig.name} signature`}
                      className="max-h-full max-w-[72px] object-contain"
                    />
                  )}
                </div>
                <div className="w-[78%] border-t mb-0.5" style={{ borderColor: '#64748B' }} />
                <p
                  className="font-bold truncate max-w-full"
                  style={{ color: '#0F172A', fontSize: 'clamp(6px, 0.85vw, 9.5px)' }}
                >
                  {sig.name || 'Signatory'}
                </p>
                <p
                  className="truncate max-w-full"
                  style={{ color: '#64748B', fontSize: 'clamp(5.5px, 0.72vw, 8px)' }}
                >
                  {sig.title}
                </p>
                {sig.organization && (
                  <p
                    className="truncate max-w-full"
                    style={{ color: '#64748B', fontSize: 'clamp(5px, 0.68vw, 7.5px)' }}
                  >
                    {sig.organization}
                  </p>
                )}
              </div>
            ))}
          </div>

          <div
            className="flex items-center justify-between font-mono px-1 pt-1"
            style={{ color: '#64748B', fontSize: 'clamp(5px, 0.7vw, 8px)' }}
          >
            <span>ID: {team.teamCode}-{student.studentCode}</span>
            <span>Issued: {issuedDate}</span>
          </div>
        </div>
      </div>
    </div>
  );
};

export const CertificatePreview: React.FC<{
  settings: CertificateTemplateSettings;
  sampleTeam?: Team & { members: TeamMember[] };
}> = ({ settings, sampleTeam }) => {
  const [zoom, setZoom] = useState<number>(1);
  const [expanded, setExpanded] = useState(false);

  const previewTeam = sampleTeam ?? SAMPLE_TEAM;
  const previewStudent = sampleTeam?.members[0] ?? SAMPLE_STUDENT;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-[var(--text-primary)]">
            Live PDF Layout Preview
          </span>
          <Badge variant="neutral">Sample Preview</Badge>
        </div>

        <div className="flex items-center gap-1">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setZoom((z) => Math.max(0.75, Math.round((z - 0.15) * 100) / 100))}
            disabled={zoom <= 0.75}
            aria-label="Zoom out preview"
          >
            <ZoomOut className="w-3.5 h-3.5" aria-hidden="true" />
          </Button>
          <button
            type="button"
            onClick={() => setZoom(1)}
            className="px-2 py-1 text-[11px] font-mono text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer tabular-nums"
            title="Reset zoom to fit"
          >
            {Math.round(zoom * 100)}%
          </button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setZoom((z) => Math.min(1.3, Math.round((z + 0.15) * 100) / 100))}
            disabled={zoom >= 1.3}
            aria-label="Zoom in preview"
          >
            <ZoomIn className="w-3.5 h-3.5" aria-hidden="true" />
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setExpanded(true)}
            aria-label="Expand certificate preview"
          >
            <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
            Expand
          </Button>
        </div>
      </div>

      <div className="p-3 rounded-[var(--radius-md)] theme-canvas-subtle border border-[var(--border-subtle)] overflow-auto">
        <CertificateSheet
          settings={settings}
          team={previewTeam}
          student={previewStudent}
          zoom={zoom}
        />
      </div>

      <p className="text-[11px] text-[var(--text-subtle)]">
        Preview uses light A4 landscape paper styling matching the exported PDF regardless of the active workspace theme.
      </p>

      <Modal
        open={expanded}
        onClose={() => setExpanded(false)}
        title="Expanded Certificate Preview"
        subtitle={`Previewing layout for ${previewStudent.fullName} (${previewTeam.teamCode})`}
        maxWidth="max-w-5xl"
      >
        <div className="space-y-3">
          <CertificateSheet
            settings={settings}
            team={previewTeam}
            student={previewStudent}
          />
        </div>
      </Modal>
    </div>
  );
};
