import React, { useEffect, useState } from 'react';
import { Download, Edit2, MapPin, QrCode, Users, Award } from 'lucide-react';
import { apiFetch } from '../../lib/api.ts';
import {
  downloadStudentCertificatePdf,
  generateQrDataUrl,
  triggerBlobDownload,
} from '../../lib/pdfUtils.ts';
import type { CertificateTemplateSettings, Room, Team, TeamMember } from '../../shared/types.ts';
import { Modal, QRImage, Field, inputClass, buttonPrimary, buttonSecondary, SkeletonRows } from '../ui/Primitives.tsx';

interface StudentMeResponse {
  student: TeamMember | null;
  team: (Team & { leaderName: string; room: Room | null }) | null;
  members: TeamMember[];
  certificateSettings: CertificateTemplateSettings | null;
}

export const StudentPortal: React.FC<{
  onToast: (type: 'success' | 'error', message: string) => void;
}> = ({ onToast }) => {
  const [data, setData] = useState<StudentMeResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [editOpen, setEditOpen] = useState(false);
  const [qrView, setQrView] = useState<{ title: string; sub: string; token: string } | null>(null);

  const [teamName, setTeamName] = useState('');
  const [projectTitle, setProjectTitle] = useState('');
  const [projectDescription, setProjectDescription] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<StudentMeResponse>('/api/student/me');
      setData(res);
      if (res.team) {
        setTeamName(res.team.teamName);
        setProjectTitle(res.team.projectTitle);
        setProjectDescription(res.team.projectDescription);
      }
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to load your details');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/student/team', {
        method: 'PATCH',
        body: JSON.stringify({ teamName, projectTitle, projectDescription }),
      });
      onToast('success', 'Team name and project title updated.');
      setEditOpen(false);
      await load();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to save changes');
    }
  };

  const downloadQr = async (token: string, filename: string) => {
    const url = await generateQrDataUrl(token, 512);
    const res = await fetch(url);
    triggerBlobDownload(await res.blob(), `${filename}.png`);
  };

  if (loading) return <SkeletonRows count={5} />;

  if (!data?.team || !data.student) {
    return (
      <div className="rounded-xl theme-surface p-12 text-center">
        <Users className="w-9 h-9 text-slate-500 mx-auto mb-3" />
        <h3 className="text-lg font-semibold text-white">No team linked to your account yet</h3>
        <p className="text-sm text-slate-400 mt-1 max-w-md mx-auto">
          Once the Admin registers your team with your email address, your QR codes, teammates,
          room number, and certificate will appear here.
        </p>
      </div>
    );
  }

  const { team, student, members, certificateSettings } = data;

  return (
    <div className="space-y-6">
      {/* Top Team Info Card */}
      <div className="rounded-xl theme-surface p-6">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-6">
          <div className="space-y-2 flex-1">
            <p className="text-xs font-mono theme-accent-text">{team.teamCode}</p>
            <h2 className="text-2xl sm:text-3xl font-bold text-white">{team.teamName}</h2>
            <p className="text-base text-slate-200 font-medium">{team.projectTitle}</p>
            {team.projectDescription && (
              <p className="text-sm text-slate-400 max-w-2xl leading-relaxed">{team.projectDescription}</p>
            )}

            <div className="pt-4 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 text-xs border-t border-white/[0.08] mt-4">
              <div>
                <p className="text-slate-500">Leader</p>
                <p className="text-white font-medium mt-0.5">{team.leaderName}</p>
              </div>
              <div>
                <p className="text-slate-500">Department</p>
                <p className="text-white font-medium mt-0.5">{team.department}</p>
              </div>
              <div>
                <p className="text-slate-500">Section</p>
                <p className="text-white font-medium mt-0.5">{team.section}</p>
              </div>
              <div>
                <p className="text-slate-500">Subject</p>
                <p className="text-white font-medium mt-0.5">{team.subject}</p>
              </div>
              <div>
                <p className="text-slate-500">Class</p>
                <p className="text-white font-medium mt-0.5">{team.className}</p>
              </div>
              <div>
                <p className="text-slate-500">Room No</p>
                <p className="theme-accent-text font-mono font-semibold mt-0.5 inline-flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5" />
                  {team.roomNo || 'Pending'}
                </p>
              </div>
            </div>

            {team.room && (
              <p className="text-xs text-slate-500 pt-1">
                Location: {team.room.building}, {team.room.floor}
              </p>
            )}
          </div>

          <div className="flex flex-col sm:flex-row lg:flex-col items-center gap-3 shrink-0">
            <div className="rounded-xl bg-black/25 border border-white/[0.08] p-3 text-center">
              <QRImage value={team.qrToken} size={136} alt={`Team QR for ${team.teamName}`} />
              <p className="text-[11px] font-mono text-slate-300 mt-2">Team QR</p>
            </div>
            <div className="flex flex-col gap-2 w-full">
              <button type="button" onClick={() => setEditOpen(true)} className={`${buttonPrimary} text-xs py-2`}>
                <Edit2 className="w-3.5 h-3.5" />
                Edit Team &amp; Title
              </button>
              <button
                type="button"
                onClick={() => void downloadQr(team.qrToken, `${team.teamCode}_Team_QR`)}
                className={`${buttonSecondary} text-xs py-2`}
              >
                <Download className="w-3.5 h-3.5" />
                Download Team QR
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Team Members & Individual QRs */}
      <div className="rounded-xl theme-surface p-6">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="text-lg font-semibold text-white">Team Members &amp; Individual QRs</h3>
            <p className="text-xs text-slate-400 mt-0.5">Show the team QR or any individual QR badge to the Volunteer at check-in.</p>
          </div>
          <span className="text-xs font-mono text-slate-400 tabular-nums">
            {members.filter((m) => m.present).length}/{members.length} present
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {members.map((m) => (
            <div key={m.id} className="rounded-xl bg-black/25 border border-white/[0.08] p-4 flex items-center gap-4">
              <button
                type="button"
                onClick={() => setQrView({ title: m.fullName, sub: `${m.studentCode} · ${team.teamName}`, token: m.qrToken })}
                className="shrink-0 cursor-pointer"
                title="Enlarge QR"
              >
                <QRImage value={m.qrToken} size={76} alt={`QR for ${m.fullName}`} />
              </button>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <p className="text-sm font-semibold text-white truncate">{m.fullName}</p>
                  {m.isLeader && <span className="text-[11px] theme-accent-text font-medium">Leader</span>}
                </div>
                <p className="text-xs font-mono text-slate-400">{m.studentCode}</p>
                <p className="text-[11px] text-slate-500 truncate mt-0.5">
                  {m.email} · {m.present ? 'Present' : 'Not marked yet'}
                </p>
                <div className="flex items-center gap-3 mt-2">
                  <button
                    type="button"
                    onClick={() => setQrView({ title: m.fullName, sub: `${m.studentCode} · ${team.teamName}`, token: m.qrToken })}
                    className="text-xs theme-accent-text hover:underline inline-flex items-center gap-1 cursor-pointer"
                  >
                    <QrCode className="w-3 h-3" />
                    View QR
                  </button>
                  <button
                    type="button"
                    onClick={() => void downloadQr(m.qrToken, `${m.studentCode}_QR`)}
                    className="text-xs text-slate-300 hover:text-white inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    Download
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Certificate Section — strictly EMPTY until Admin ticks this team */}
      <div className="rounded-xl theme-surface p-6">
        <div className="flex items-center gap-2 mb-4">
          <Award className="w-5 h-5 theme-accent-text" />
          <h3 className="text-lg font-semibold text-white">Certificate</h3>
        </div>

        {team.certificateApproved && certificateSettings ? (
          <div className="rounded-xl bg-black/25 border border-white/[0.1] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-white">
                Innovnexus Participation Certificate Ready
              </p>
              <p className="text-xs text-slate-400 mt-1">
                Approved for team {team.teamName}. Download your personal PDF certificate below.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void downloadStudentCertificatePdf(student, team, certificateSettings)}
              className={buttonPrimary}
            >
              <Download className="w-4 h-4" />
              Download Certificate PDF
            </button>
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-white/[0.12] py-10 px-6 text-center">
            <p className="text-sm text-slate-400">
              Your certificate is empty right now. Once the Admin approves your team, your
              Innovnexus certificate will appear here automatically.
            </p>
          </div>
        )}
      </div>

      {/* Edit Team Name & Project Title Modal */}
      <Modal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title="Edit Team & Project Title"
        subtitle="Changes reflect immediately for Volunteers, Judges, and Admin."
        maxWidth="max-w-md"
      >
        <form onSubmit={handleSaveEdit} className="space-y-4">
          <Field label="Team Name">
            <input type="text" required value={teamName} onChange={(e) => setTeamName(e.target.value)} className={inputClass} />
          </Field>
          <Field label="Project Title">
            <input type="text" required value={projectTitle} onChange={(e) => setProjectTitle(e.target.value)} className={inputClass} />
          </Field>
          <Field label="Project Description" hint="Optional">
            <textarea rows={3} value={projectDescription} onChange={(e) => setProjectDescription(e.target.value)} className={inputClass} />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setEditOpen(false)} className={buttonSecondary}>Cancel</button>
            <button type="submit" className={buttonPrimary}>Save Changes</button>
          </div>
        </form>
      </Modal>

      {/* Enlarged QR Modal */}
      <Modal
        open={Boolean(qrView)}
        onClose={() => setQrView(null)}
        title={qrView?.title ?? 'QR Code'}
        subtitle={qrView?.sub}
        maxWidth="max-w-sm"
      >
        {qrView && (
          <div className="flex flex-col items-center gap-4 py-2">
            <QRImage value={qrView.token} size={220} alt={qrView.title} />
            <p className="text-xs font-mono text-slate-400">{qrView.token}</p>
            <button
              type="button"
              onClick={() => void downloadQr(qrView.token, qrView.title.replace(/\W+/g, '_'))}
              className={buttonPrimary}
            >
              <Download className="w-4 h-4" />
              Download PNG
            </button>
          </div>
        )}
      </Modal>
    </div>
  );
};
