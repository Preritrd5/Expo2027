import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from 'recharts';
import {
  Plus,
  Trash2,
  Edit2,
  QrCode,
  Download,
  Upload,
  Search,
  Award,
  CheckSquare,
  Square,
  FileSpreadsheet,
  MapPin,
  Shuffle,
  UserPlus,
  CheckCircle2,
  XCircle,
  ClipboardList,
} from 'lucide-react';
import { apiFetch } from '../../lib/api.ts';
import {
  downloadAttendancePdf,
  downloadRoomAllocationPdf,
  downloadStudentCertificatePdf,
  downloadTeamCertificatesZip,
  generateQrDataUrl,
  triggerBlobDownload,
  type AttendancePdfRow,
} from '../../lib/pdfUtils.ts';
import {
  downloadTeamImportTemplate,
  exportToExcel,
  parseTeamsExcel,
} from '../../lib/excelUtils.ts';
import { useTheme } from '../../context/ThemeContext.tsx';
import type {
  CertificateSignatory,
  CertificateTemplateSettings,
  EvaluationCriterion,
  ExpoConfig,
  Judge,
  Room,
  Team,
  TeamMember,
} from '../../shared/types.ts';
import {
  Modal,
  QRImage,
  Field,
  SkeletonRows,
  EmptyState,
  inputClass,
  buttonPrimary,
  buttonSecondary,
  buttonDanger,
} from '../ui/Primitives.tsx';

export type AdminTab =
  | 'overview'
  | 'teams'
  | 'rooms'
  | 'attendance'
  | 'judges'
  | 'certificates'
  | 'volunteers';

interface AdminTeam extends Team {
  leaderName: string;
  members: TeamMember[];
  presentCount: number;
  avgScore: number | null;
  evalCount: number;
}

interface AdminRoom extends Room {
  assignedCount: number;
  teams: Team[];
}

interface AdminJudge extends Judge {
  evalCount: number;
}

interface EvalRow {
  teamId: string;
  teamCode: string;
  teamName: string;
  projectTitle: string;
  department: string;
  section: string;
  roomNo: string;
  evalCount: number;
  avgScore: number;
  maxTotal: number;
  details: Array<{ judgeName: string; totalScore: number; maxTotal: number; comments: string }>;
}

interface VolunteerItem {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  isDemo: boolean;
}

interface OverviewPayload {
  config: ExpoConfig;
  stats: {
    totalTeams: number;
    totalStudents: number;
    presentStudents: number;
    absentStudents: number;
    totalRooms: number;
    assignedTeams: number;
    totalJudges: number;
    totalVolunteers: number;
    evaluatedTeams: number;
    certificatesApproved: number;
  };
  departments: Array<{ department: string; teams: number; students: number; present: number }>;
  roomStats: Array<{ roomNo: string; assigned: number; capacity: number }>;
}

const DEFAULT_MEMBER = () => ({
  studentCode: '',
  fullName: '',
  email: '',
  phone: '',
  isLeader: false,
});

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.readAsDataURL(file);
  });
}

export const AdminPortal: React.FC<{
  activeTab: AdminTab;
  onNavigate: (tab: AdminTab) => void;
  onToast: (type: 'success' | 'error', message: string) => void;
}> = ({ activeTab, onNavigate, onToast }) => {
  switch (activeTab) {
    case 'overview':
      return <AdminOverviewTab onNavigate={onNavigate} onToast={onToast} />;
    case 'teams':
      return <AdminTeamsTab onToast={onToast} />;
    case 'rooms':
      return <AdminRoomsTab onToast={onToast} />;
    case 'attendance':
      return <AdminAttendanceTab onToast={onToast} />;
    case 'judges':
      return <AdminJudgesTab onToast={onToast} />;
    case 'certificates':
      return <AdminCertificatesTab onToast={onToast} />;
    case 'volunteers':
      return <AdminVolunteersTab onToast={onToast} />;
  }
};

// ---------------------------------------------------------------------------
// 1. OVERVIEW
// ---------------------------------------------------------------------------
const AdminOverviewTab: React.FC<{
  onNavigate: (tab: AdminTab) => void;
  onToast: (type: 'success' | 'error', message: string) => void;
}> = ({ onNavigate, onToast }) => {
  const { option } = useTheme();
  const [data, setData] = useState<OverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<OverviewPayload>('/api/admin/overview');
      setData(res);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to load dashboard overview');
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading || !data) return <SkeletonRows count={6} />;

  const { stats, departments, roomStats, config } = data;
  const attendancePct =
    stats.totalStudents > 0 ? Math.round((stats.presentStudents / stats.totalStudents) * 100) : 0;

  const kpis: Array<{ label: string; value: string | number; sub: string; tab?: AdminTab }> = [
    { label: 'Teams', value: stats.totalTeams, sub: `${stats.assignedTeams} assigned to rooms`, tab: 'teams' },
    { label: 'Students', value: stats.totalStudents, sub: `${stats.presentStudents} present (${attendancePct}%)`, tab: 'attendance' },
    { label: 'Absent', value: stats.absentStudents, sub: 'Pending check-in', tab: 'attendance' },
    { label: 'Rooms', value: stats.totalRooms, sub: 'Active expo halls', tab: 'rooms' },
    { label: 'Judges', value: stats.totalJudges, sub: `${stats.evaluatedTeams} teams evaluated`, tab: 'judges' },
    { label: 'Volunteers', value: stats.totalVolunteers, sub: 'Check-in desk accounts', tab: 'volunteers' },
    { label: 'Certificates Released', value: stats.certificatesApproved, sub: `of ${stats.totalTeams} teams ticked`, tab: 'certificates' },
    { label: 'Evaluated Teams', value: stats.evaluatedTeams, sub: `of ${stats.totalTeams} total teams`, tab: 'judges' },
  ];

  return (
    <div className="space-y-6">
      <div className="rounded-xl theme-surface p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <p className="text-xs uppercase tracking-[0.18em] theme-accent-text font-semibold">
            {config.clubName} · Admin Control Room
          </p>
          <h2 className="text-2xl font-bold text-white mt-1">{config.title}</h2>
          <p className="text-sm text-slate-400 mt-1">
            {config.eventDate} · {config.venue} · Coordinators: {config.coordinators.join(' & ')}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => onNavigate('teams')} className={buttonPrimary}>
            <Plus className="w-4 h-4" />
            Manage Teams
          </button>
          <button type="button" onClick={() => onNavigate('certificates')} className={buttonSecondary}>
            <Award className="w-4 h-4" />
            Approve Certificates
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {kpis.map((k) => (
          <button
            key={k.label}
            type="button"
            onClick={() => k.tab && onNavigate(k.tab)}
            className="text-left rounded-xl theme-surface p-5 hover:border-white/[0.22] transition-colors cursor-pointer"
          >
            <p className="text-xs text-slate-400">{k.label}</p>
            <p className="text-3xl font-mono font-semibold text-white tabular-nums mt-1.5">
              {k.value}
            </p>
            <p className="text-xs text-slate-500 mt-1.5">{k.sub}</p>
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 rounded-xl theme-surface p-6">
          <div className="mb-4">
            <h3 className="text-base font-semibold text-white">Department Attendance</h3>
            <p className="text-xs text-slate-400 mt-0.5">Enrolled vs marked-present students by department</p>
          </div>
          {departments.length === 0 ? (
            <p className="text-sm text-slate-500 py-10 text-center">No departments yet.</p>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={departments} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.1)" />
                  <XAxis dataKey="department" stroke="#94a3b8" fontSize={12} tickLine={false} />
                  <YAxis stroke="#94a3b8" fontSize={12} tickLine={false} allowDecimals={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0d1527',
                      border: '1px solid rgba(255,255,255,0.12)',
                      borderRadius: '8px',
                      color: '#f1f5f9',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="students" name="Students" fill="rgba(148,163,184,0.35)" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="present" name="Present" fill={option.swatch} radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 rounded-xl theme-surface p-6 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-4">
            <div>
              <h3 className="text-base font-semibold text-white">Room Occupancy</h3>
              <p className="text-xs text-slate-400 mt-0.5">Teams assigned per expo hall</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('rooms')}
              className="text-xs theme-accent-text hover:underline cursor-pointer"
            >
              Manage
            </button>
          </div>
          <div className="space-y-4 flex-1">
            {roomStats.length === 0 ? (
              <p className="text-sm text-slate-500 py-8 text-center">No rooms added yet.</p>
            ) : (
              roomStats.map((r) => {
                const pct = r.capacity > 0 ? Math.min(100, Math.round((r.assigned / r.capacity) * 100)) : 0;
                return (
                  <div key={r.roomNo} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono font-medium text-white">{r.roomNo}</span>
                      <span className="text-slate-400 tabular-nums">
                        {r.assigned} / {r.capacity} teams
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-white/[0.08] overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{ width: `${pct}%`, backgroundColor: option.swatch }}
                      />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// 2. TEAMS & STUDENTS (CRUD + Excel + QRs + Certificate Tick)
// ---------------------------------------------------------------------------
const AdminTeamsTab: React.FC<{
  onToast: (type: 'success' | 'error', message: string) => void;
}> = ({ onToast }) => {
  const [teams, setTeams] = useState<AdminTeam[]>([]);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const fileRef = useRef<HTMLInputElement | null>(null);

  const [addOpen, setAddOpen] = useState(false);
  const [editTeam, setEditTeam] = useState<AdminTeam | null>(null);
  const [qrTeam, setQrTeam] = useState<AdminTeam | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [form, setForm] = useState({
    teamName: '',
    projectTitle: '',
    projectDescription: '',
    department: 'CSE',
    section: 'A',
    subject: 'Project Expo',
    className: '6th Sem CSE-A',
    roomNo: '',
    members: [{ ...DEFAULT_MEMBER(), isLeader: true }, DEFAULT_MEMBER()],
  });

  const [editForm, setEditForm] = useState({
    teamName: '',
    projectTitle: '',
    projectDescription: '',
    department: '',
    section: '',
    subject: '',
    className: '',
    roomNo: '',
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [tRes, rRes] = await Promise.all([
        apiFetch<{ teams: AdminTeam[] }>('/api/admin/teams'),
        apiFetch<{ rooms: AdminRoom[] }>('/api/admin/rooms'),
      ]);
      setTeams(tRes.teams);
      setRooms(rRes.rooms);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to load teams');
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return teams;
    return teams.filter(
      (t) =>
        t.teamCode.toLowerCase().includes(q) ||
        t.teamName.toLowerCase().includes(q) ||
        t.projectTitle.toLowerCase().includes(q) ||
        t.department.toLowerCase().includes(q) ||
        t.roomNo.toLowerCase().includes(q) ||
        t.leaderName.toLowerCase().includes(q) ||
        t.members.some((m) => m.fullName.toLowerCase().includes(q) || m.studentCode.toLowerCase().includes(q)),
    );
  }, [teams, query]);

  const handleToggleCert = async (team: AdminTeam) => {
    const next = !team.certificateApproved;
    try {
      await apiFetch(`/api/admin/teams/${team.id}/certificate-toggle`, {
        method: 'POST',
        body: JSON.stringify({ approved: next }),
      });
      setTeams((prev) =>
        prev.map((t) =>
          t.id === team.id
            ? {
                ...t,
                certificateApproved: next,
                certificateApprovedAt: next ? new Date().toISOString() : undefined,
              }
            : t,
        ),
      );
      onToast(
        'success',
        next ? `Certificate released for ${team.teamName}.` : `Certificate withheld for ${team.teamName}.`,
      );
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to update certificate status');
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const validMembers = form.members.filter((m) => m.fullName.trim() && m.studentCode.trim() && m.email.trim());
    if (validMembers.length === 0) {
      onToast('error', 'Add at least one student with USN, Name, and Email.');
      return;
    }
    setBusy(true);
    try {
      await apiFetch('/api/admin/teams', {
        method: 'POST',
        body: JSON.stringify({
          teamName: form.teamName,
          projectTitle: form.projectTitle,
          projectDescription: form.projectDescription,
          department: form.department,
          section: form.section,
          subject: form.subject,
          className: form.className,
          roomNo: form.roomNo,
          members: validMembers,
        }),
      });
      onToast('success', `Team "${form.teamName}" added.`);
      setAddOpen(false);
      setForm({
        teamName: '',
        projectTitle: '',
        projectDescription: '',
        department: 'CSE',
        section: 'A',
        subject: 'Project Expo',
        className: '6th Sem CSE-A',
        roomNo: '',
        members: [{ ...DEFAULT_MEMBER(), isLeader: true }, DEFAULT_MEMBER()],
      });
      void load();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Could not add team');
    } finally {
      setBusy(false);
    }
  };

  const openEdit = (t: AdminTeam) => {
    setEditTeam(t);
    setEditForm({
      teamName: t.teamName,
      projectTitle: t.projectTitle,
      projectDescription: t.projectDescription,
      department: t.department,
      section: t.section,
      subject: t.subject,
      className: t.className,
      roomNo: t.roomNo,
    });
  };

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTeam) return;
    setBusy(true);
    try {
      await apiFetch(`/api/admin/teams/${editTeam.id}`, {
        method: 'PATCH',
        body: JSON.stringify(editForm),
      });
      onToast('success', `Updated ${editForm.teamName}.`);
      setEditTeam(null);
      void load();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Update failed');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await apiFetch(`/api/admin/teams/${id}`, { method: 'DELETE' });
      onToast('success', 'Team removed.');
      setDeleteId(null);
      void load();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const handleExcelImport = async (file: File) => {
    try {
      const rows = await parseTeamsExcel(file);
      if (rows.length === 0) {
        onToast('error', 'No valid student rows found in the Excel file.');
        return;
      }
      const res = await apiFetch<{ importedTeams: number; importedStudents: number; skipped: string[] }>(
        '/api/admin/teams/bulk-import',
        { method: 'POST', body: JSON.stringify({ rows }) },
      );
      onToast(
        'success',
        `Imported ${res.importedTeams} teams (${res.importedStudents} students)${
          res.skipped.length ? `, skipped ${res.skipped.length} duplicate(s)` : ''
        }.`,
      );
      void load();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Excel import failed');
    }
  };

  const handleExportExcel = () => {
    const rows = teams.flatMap((t) =>
      t.members.map((m) => ({
        TeamCode: t.teamCode,
        TeamName: t.teamName,
        ProjectTitle: t.projectTitle,
        Department: t.department,
        Section: t.section,
        Subject: t.subject,
        Class: t.className,
        RoomNo: t.roomNo || 'Unassigned',
        StudentCode: m.studentCode,
        StudentName: m.fullName,
        Role: m.isLeader ? 'Leader' : 'Member',
        Email: m.email,
        Phone: m.phone,
        Attendance: m.present ? 'Present' : 'Absent',
        CertificateApproved: t.certificateApproved ? 'Yes' : 'No',
      })),
    );
    exportToExcel(rows, 'TeamsAndStudents', 'Innovnexus_Teams.xlsx');
  };

  const downloadQrPng = async (token: string, filename: string) => {
    const url = await generateQrDataUrl(token, 520);
    const res = await fetch(url);
    const blob = await res.blob();
    triggerBlobDownload(blob, filename);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search team, project, USN, dept, room..."
            className={`${inputClass} pl-9`}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleExcelImport(f);
              e.target.value = '';
            }}
          />
          <button type="button" onClick={downloadTeamImportTemplate} className={buttonSecondary}>
            <FileSpreadsheet className="w-4 h-4" />
            Template
          </button>
          <button type="button" onClick={() => fileRef.current?.click()} className={buttonSecondary}>
            <Upload className="w-4 h-4" />
            Import Excel
          </button>
          <button type="button" onClick={handleExportExcel} className={buttonSecondary}>
            <Download className="w-4 h-4" />
            Export
          </button>
          <button type="button" onClick={() => setAddOpen(true)} className={buttonPrimary}>
            <Plus className="w-4 h-4" />
            Add Team
          </button>
        </div>
      </div>

      {loading ? (
        <SkeletonRows count={6} />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="No teams found"
          description="Add a team manually or import a spreadsheet to register students for the Project Expo."
          actionLabel="Add First Team"
          onAction={() => setAddOpen(true)}
        />
      ) : (
        <div className="rounded-xl theme-surface overflow-x-auto">
          <table className="w-full text-sm text-left min-w-[920px]">
            <thead className="border-b border-white/[0.08] text-xs text-slate-400">
              <tr>
                <th className="px-4 py-3 font-medium">Team</th>
                <th className="px-4 py-3 font-medium">Project Title</th>
                <th className="px-4 py-3 font-medium">Class / Dept / Sec</th>
                <th className="px-4 py-3 font-medium">Room</th>
                <th className="px-4 py-3 font-medium">Attendance</th>
                <th className="px-4 py-3 font-medium text-center">Cert Tick</th>
                <th className="px-4 py-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {filtered.map((t) => (
                <tr key={t.id} className="hover:bg-white/[0.025] transition-colors">
                  <td className="px-4 py-3">
                    <p className="font-semibold text-white">{t.teamName}</p>
                    <p className="text-xs text-slate-400 font-mono">
                      {t.teamCode} · Leader: {t.leaderName || '—'}
                    </p>
                  </td>
                  <td className="px-4 py-3 max-w-[240px]">
                    <p className="text-slate-200 truncate" title={t.projectTitle}>
                      {t.projectTitle}
                    </p>
                    <p className="text-xs text-slate-500 truncate">{t.subject}</p>
                  </td>
                  <td className="px-4 py-3">
                    <p className="text-slate-200">
                      {t.department} · Sec {t.section}
                    </p>
                    <p className="text-xs text-slate-500">{t.className}</p>
                  </td>
                  <td className="px-4 py-3 font-mono text-xs">
                    {t.roomNo ? (
                      <span className="px-2 py-1 rounded-md theme-accent-soft border">{t.roomNo}</span>
                    ) : (
                      <span className="text-slate-500">Unassigned</span>
                    )}
                  </td>
                  <td className="px-4 py-3 tabular-nums text-xs">
                    <span className="text-white font-medium">{t.presentCount}</span>
                    <span className="text-slate-500"> / {t.members.length} present</span>
                  </td>
                  <td className="px-4 py-3 text-center">
                    <button
                      type="button"
                      onClick={() => void handleToggleCert(t)}
                      title={t.certificateApproved ? 'Click to withhold certificate' : 'Tick to produce certificate for this team'}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-white/[0.1] hover:bg-white/[0.06] transition-colors cursor-pointer"
                    >
                      {t.certificateApproved ? (
                        <CheckSquare className="w-4 h-4 theme-accent-text" />
                      ) : (
                        <Square className="w-4 h-4 text-slate-500" />
                      )}
                      <span className="text-[11px] font-medium text-slate-200">
                        {t.certificateApproved ? 'Released' : 'Pending'}
                      </span>
                    </button>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setQrTeam(t)}
                        title="View Team & Student QR Codes"
                        className="p-2 rounded-lg text-slate-300 hover:text-white hover:bg-white/[0.08] cursor-pointer"
                      >
                        <QrCode className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => openEdit(t)}
                        title="Edit team"
                        className="p-2 rounded-lg text-slate-300 hover:text-white hover:bg-white/[0.08] cursor-pointer"
                      >
                        <Edit2 className="w-4 h-4" />
                      </button>
                      {deleteId === t.id ? (
                        <div className="flex items-center gap-1">
                          <button type="button" onClick={() => void handleDelete(t.id)} className={buttonDanger}>
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteId(null)}
                            className="px-2 py-1 text-xs text-slate-400 hover:text-white cursor-pointer"
                          >
                            No
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setDeleteId(t.id)}
                          title="Delete team"
                          className="p-2 rounded-lg text-rose-400 hover:bg-rose-500/15 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Add Team Modal */}
      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Add New Team"
        subtitle="Enter project details, class info, room number, and team members."
        maxWidth="max-w-3xl"
      >
        <form onSubmit={handleCreate} className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <Field label="Team Name">
              <input
                type="text"
                required
                value={form.teamName}
                onChange={(e) => setForm({ ...form, teamName: e.target.value })}
                className={inputClass}
                placeholder="e.g. Quantum Spark"
              />
            </Field>
            <Field label="Project Title">
              <input
                type="text"
                required
                value={form.projectTitle}
                onChange={(e) => setForm({ ...form, projectTitle: e.target.value })}
                className={inputClass}
                placeholder="e.g. Smart Energy Grid"
              />
            </Field>
            <Field label="Department">
              <input
                type="text"
                required
                value={form.department}
                onChange={(e) => setForm({ ...form, department: e.target.value })}
                className={inputClass}
                placeholder="CSE"
              />
            </Field>
            <Field label="Section">
              <input
                type="text"
                required
                value={form.section}
                onChange={(e) => setForm({ ...form, section: e.target.value })}
                className={inputClass}
                placeholder="A"
              />
            </Field>
            <Field label="Subject">
              <input
                type="text"
                required
                value={form.subject}
                onChange={(e) => setForm({ ...form, subject: e.target.value })}
                className={inputClass}
                placeholder="Embedded Systems"
              />
            </Field>
            <Field label="Class">
              <input
                type="text"
                required
                value={form.className}
                onChange={(e) => setForm({ ...form, className: e.target.value })}
                className={inputClass}
                placeholder="6th Sem CSE-A"
              />
            </Field>
            <Field label="Room No" hint="Optional">
              <input
                type="text"
                list="admin-rooms-datalist"
                value={form.roomNo}
                onChange={(e) => setForm({ ...form, roomNo: e.target.value })}
                className={inputClass}
                placeholder="e.g. C-101"
              />
              <datalist id="admin-rooms-datalist">
                {rooms.map((r) => (
                  <option key={r.id} value={r.roomNo} />
                ))}
              </datalist>
            </Field>
            <Field label="Project Description" hint="Optional">
              <input
                type="text"
                value={form.projectDescription}
                onChange={(e) => setForm({ ...form, projectDescription: e.target.value })}
                className={inputClass}
                placeholder="Short summary"
              />
            </Field>
          </div>

          <div className="space-y-3 pt-2 border-t border-white/[0.08]">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-semibold text-white">Team Members</h4>
              <button
                type="button"
                onClick={() =>
                  form.members.length < 8 &&
                  setForm({ ...form, members: [...form.members, DEFAULT_MEMBER()] })
                }
                className={`${buttonSecondary} py-1 px-2.5 text-xs`}
              >
                <Plus className="w-3.5 h-3.5" />
                Add Member
              </button>
            </div>
            {form.members.map((m, idx) => (
              <div
                key={idx}
                className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 p-3 rounded-lg bg-black/25 border border-white/[0.06] items-center"
              >
                <input
                  className={`${inputClass} sm:col-span-2`}
                  placeholder="USN / ID"
                  required={idx === 0}
                  value={m.studentCode}
                  onChange={(e) => {
                    const next = [...form.members];
                    next[idx] = { ...next[idx], studentCode: e.target.value };
                    setForm({ ...form, members: next });
                  }}
                />
                <input
                  className={`${inputClass} sm:col-span-3`}
                  placeholder="Full Name"
                  required={idx === 0}
                  value={m.fullName}
                  onChange={(e) => {
                    const next = [...form.members];
                    next[idx] = { ...next[idx], fullName: e.target.value };
                    setForm({ ...form, members: next });
                  }}
                />
                <input
                  type="email"
                  className={`${inputClass} sm:col-span-3`}
                  placeholder="Email"
                  required={idx === 0}
                  value={m.email}
                  onChange={(e) => {
                    const next = [...form.members];
                    next[idx] = { ...next[idx], email: e.target.value };
                    setForm({ ...form, members: next });
                  }}
                />
                <input
                  className={`${inputClass} sm:col-span-2`}
                  placeholder="Phone"
                  value={m.phone}
                  onChange={(e) => {
                    const next = [...form.members];
                    next[idx] = { ...next[idx], phone: e.target.value };
                    setForm({ ...form, members: next });
                  }}
                />
                <div className="sm:col-span-2 flex items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
                    <input
                      type="radio"
                      name="leaderIdx"
                      checked={m.isLeader}
                      onChange={() =>
                        setForm({
                          ...form,
                          members: form.members.map((x, i) => ({ ...x, isLeader: i === idx })),
                        })
                      }
                    />
                    Leader
                  </label>
                  {form.members.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setForm({ ...form, members: form.members.filter((_, i) => i !== idx) })
                      }
                      className="text-rose-400 hover:text-rose-300 p-1 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setAddOpen(false)} className={buttonSecondary}>
              Cancel
            </button>
            <button type="submit" disabled={busy} className={buttonPrimary}>
              {busy ? 'Saving...' : 'Save Team'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Edit Team Modal */}
      <Modal
        open={Boolean(editTeam)}
        onClose={() => setEditTeam(null)}
        title={`Edit ${editTeam?.teamName || 'Team'}`}
        subtitle="Changes sync immediately to the student portal and member records."
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleUpdate} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Team Name">
              <input
                type="text"
                required
                value={editForm.teamName}
                onChange={(e) => setEditForm({ ...editForm, teamName: e.target.value })}
                className={inputClass}
              />
            </Field>
            <Field label="Project Title">
              <input
                type="text"
                required
                value={editForm.projectTitle}
                onChange={(e) => setEditForm({ ...editForm, projectTitle: e.target.value })}
                className={inputClass}
              />
            </Field>
            <Field label="Department">
              <input
                type="text"
                required
                value={editForm.department}
                onChange={(e) => setEditForm({ ...editForm, department: e.target.value })}
                className={inputClass}
              />
            </Field>
            <Field label="Section">
              <input
                type="text"
                required
                value={editForm.section}
                onChange={(e) => setEditForm({ ...editForm, section: e.target.value })}
                className={inputClass}
              />
            </Field>
            <Field label="Subject">
              <input
                type="text"
                required
                value={editForm.subject}
                onChange={(e) => setEditForm({ ...editForm, subject: e.target.value })}
                className={inputClass}
              />
            </Field>
            <Field label="Class">
              <input
                type="text"
                required
                value={editForm.className}
                onChange={(e) => setEditForm({ ...editForm, className: e.target.value })}
                className={inputClass}
              />
            </Field>
          </div>
          <Field label="Room No">
            <select
              value={editForm.roomNo}
              onChange={(e) => setEditForm({ ...editForm, roomNo: e.target.value })}
              className={inputClass}
            >
              <option value="">Unassigned</option>
              {rooms.map((r) => (
                <option key={r.id} value={r.roomNo}>
                  {r.roomNo} ({r.building}, {r.floor})
                </option>
              ))}
            </select>
          </Field>
          <Field label="Project Description">
            <textarea
              rows={3}
              value={editForm.projectDescription}
              onChange={(e) => setEditForm({ ...editForm, projectDescription: e.target.value })}
              className={inputClass}
            />
          </Field>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setEditTeam(null)} className={buttonSecondary}>
              Cancel
            </button>
            <button type="submit" disabled={busy} className={buttonPrimary}>
              {busy ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      </Modal>

      {/* QR Codes Modal */}
      <Modal
        open={Boolean(qrTeam)}
        onClose={() => setQrTeam(null)}
        title={qrTeam ? `${qrTeam.teamName} — QR Codes` : 'QR Codes'}
        subtitle={qrTeam ? `${qrTeam.teamCode} · Room: ${qrTeam.roomNo || 'Unassigned'}` : ''}
        maxWidth="max-w-3xl"
      >
        {qrTeam && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row items-center gap-6 p-5 rounded-xl bg-black/25 border border-white/[0.08]">
              <QRImage value={qrTeam.qrToken} size={140} alt={`${qrTeam.teamName} Team QR`} />
              <div className="text-center sm:text-left space-y-2">
                <p className="text-xs uppercase tracking-wider theme-accent-text font-semibold">Team QR Code</p>
                <p className="text-lg font-bold text-white">{qrTeam.teamName}</p>
                <p className="text-xs font-mono text-slate-400">{qrTeam.qrToken}</p>
                <button
                  type="button"
                  onClick={() => void downloadQrPng(qrTeam.qrToken, `${qrTeam.teamCode}_Team_QR.png`)}
                  className={`${buttonSecondary} py-1.5 px-3 text-xs mt-1`}
                >
                  <Download className="w-3.5 h-3.5" />
                  Download Team QR
                </button>
              </div>
            </div>

            <div>
              <h4 className="text-sm font-semibold text-white mb-3">Individual Student QR Codes</h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {qrTeam.members.map((m) => (
                  <div
                    key={m.id}
                    className="flex items-center gap-4 p-4 rounded-xl bg-black/25 border border-white/[0.08]"
                  >
                    <QRImage value={m.qrToken} size={84} alt={`${m.fullName} QR`} />
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="text-sm font-semibold text-white truncate">{m.fullName}</p>
                      <p className="text-xs text-slate-400 font-mono">
                        {m.studentCode} {m.isLeader ? '· Leader' : ''}
                      </p>
                      <button
                        type="button"
                        onClick={() => void downloadQrPng(m.qrToken, `${m.studentCode}_QR.png`)}
                        className="inline-flex items-center gap-1 text-xs theme-accent-text hover:underline cursor-pointer"
                      >
                        <Download className="w-3 h-3" />
                        PNG
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};

// ---------------------------------------------------------------------------
// 3. ROOMS & ALLOCATION
// ---------------------------------------------------------------------------
const AdminRoomsTab: React.FC<{
  onToast: (type: 'success' | 'error', message: string) => void;
}> = ({ onToast }) => {
  const [rooms, setRooms] = useState<AdminRoom[]>([]);
  const [unassigned, setUnassigned] = useState<Team[]>([]);
  const [loading, setLoading] = useState(true);
  const [addOpen, setAddOpen] = useState(false);
  const [roomForm, setRoomForm] = useState({ roomNo: '', building: 'Block C', floor: '1st Floor', capacity: 4 });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ rooms: AdminRoom[]; unassigned: Team[] }>('/api/admin/rooms');
      setRooms(res.rooms);
      setUnassigned(res.unassigned);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to load rooms');
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleAddRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/rooms', {
        method: 'POST',
        body: JSON.stringify({ ...roomForm, capacity: Number(roomForm.capacity) }),
      });
      onToast('success', `Room ${roomForm.roomNo.toUpperCase()} added.`);
      setAddOpen(false);
      setRoomForm({ roomNo: '', building: 'Block C', floor: '1st Floor', capacity: 4 });
      void load();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Could not add room');
    }
  };

  const handleDeleteRoom = async (id: string) => {
    try {
      await apiFetch(`/api/admin/rooms/${id}`, { method: 'DELETE' });
      onToast('success', 'Room deleted; its teams are now unassigned.');
      void load();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to delete room');
    }
  };

  const handleAssign = async (teamId: string, roomNo: string) => {
    try {
      await apiFetch('/api/admin/rooms/assign', {
        method: 'POST',
        body: JSON.stringify({ teamId, roomNo }),
      });
      onToast('success', roomNo ? `Assigned to ${roomNo}.` : 'Moved to unassigned.');
      void load();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Could not assign room');
    }
  };

  const handleAutoAllocate = async (mode: 'department_wise' | 'mixed') => {
    try {
      const res = await apiFetch<{ assigned: number; remaining: number }>('/api/admin/rooms/auto-allocate', {
        method: 'POST',
        body: JSON.stringify({ mode }),
      });
      onToast(
        'success',
        `Auto-allocated ${res.assigned} team(s)${res.remaining ? `, ${res.remaining} left unassigned (capacity full)` : ''}.`,
      );
      void load();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Auto-allocation failed');
    }
  };

  if (loading) return <SkeletonRows count={5} />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold text-white">Room Allocation</h3>
          <p className="text-xs text-slate-400">
            {unassigned.length} unassigned team(s) · {rooms.length} expo room(s)
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void handleAutoAllocate('department_wise')}
            className={buttonSecondary}
          >
            <Shuffle className="w-4 h-4" />
            Auto (Dept-wise)
          </button>
          <button
            type="button"
            onClick={() => void handleAutoAllocate('mixed')}
            className={buttonSecondary}
          >
            <Shuffle className="w-4 h-4" />
            Auto (Mixed)
          </button>
          <button
            type="button"
            onClick={() => downloadRoomAllocationPdf(rooms)}
            className={buttonSecondary}
          >
            <Download className="w-4 h-4" />
            Download PDF
          </button>
          <button type="button" onClick={() => setAddOpen(true)} className={buttonPrimary}>
            <Plus className="w-4 h-4" />
            Add Room
          </button>
        </div>
      </div>

      {unassigned.length > 0 && (
        <div className="rounded-xl theme-surface p-5 border-dashed border-amber-500/35">
          <h4 className="text-sm font-semibold text-amber-200 mb-3">
            Unassigned Teams ({unassigned.length})
          </h4>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {unassigned.map((t) => (
              <div
                key={t.id}
                className="flex items-center justify-between gap-3 p-3 rounded-lg bg-black/25 border border-white/[0.08]"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-white truncate">{t.teamName}</p>
                  <p className="text-xs text-slate-400 font-mono">
                    {t.teamCode} · {t.department}-{t.section}
                  </p>
                </div>
                <select
                  defaultValue=""
                  onChange={(e) => e.target.value && void handleAssign(t.id, e.target.value)}
                  className="rounded-lg bg-black/40 border border-white/[0.15] text-xs px-2 py-1.5 text-slate-100"
                >
                  <option value="">Assign...</option>
                  {rooms.map((r) => (
                    <option key={r.id} value={r.roomNo}>
                      {r.roomNo} ({r.assignedCount}/{r.capacity})
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {rooms.map((r) => (
          <div key={r.id} className="rounded-xl theme-surface p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <MapPin className="w-4 h-4 theme-accent-text" />
                  <h4 className="text-base font-bold text-white font-mono">{r.roomNo}</h4>
                  <span className="text-xs px-2 py-0.5 rounded-md bg-white/[0.06] text-slate-300 tabular-nums">
                    {r.assignedCount} / {r.capacity}
                  </span>
                </div>
                <p className="text-xs text-slate-400 mt-1">
                  {r.building} · {r.floor}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleDeleteRoom(r.id)}
                title="Delete room"
                className="p-1.5 rounded-lg text-rose-400 hover:bg-rose-500/15 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>

            {r.teams.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center border border-dashed border-white/[0.08] rounded-lg">
                No teams assigned to this room yet.
              </p>
            ) : (
              <div className="space-y-2">
                {r.teams.map((t) => (
                  <div
                    key={t.id}
                    className="flex items-center justify-between gap-3 p-3 rounded-lg bg-black/25 border border-white/[0.06]"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-white truncate">{t.teamName}</p>
                      <p className="text-xs text-slate-400 truncate">
                        {t.teamCode} · {t.department}-{t.section} · {t.projectTitle}
                      </p>
                    </div>
                    <select
                      value={t.roomNo}
                      onChange={(e) => void handleAssign(t.id, e.target.value)}
                      className="rounded-lg bg-black/40 border border-white/[0.12] text-xs px-2 py-1 text-slate-200 shrink-0"
                    >
                      <option value="">Unassign</option>
                      {rooms.map((opt) => (
                        <option key={opt.id} value={opt.roomNo}>
                          {opt.roomNo}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>

      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Add Expo Room" maxWidth="max-w-md">
        <form onSubmit={handleAddRoom} className="space-y-4">
          <Field label="Room No">
            <input
              type="text"
              required
              value={roomForm.roomNo}
              onChange={(e) => setRoomForm({ ...roomForm, roomNo: e.target.value })}
              className={inputClass}
              placeholder="e.g. C-301"
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Building">
              <input
                type="text"
                required
                value={roomForm.building}
                onChange={(e) => setRoomForm({ ...roomForm, building: e.target.value })}
                className={inputClass}
              />
            </Field>
            <Field label="Floor">
              <input
                type="text"
                required
                value={roomForm.floor}
                onChange={(e) => setRoomForm({ ...roomForm, floor: e.target.value })}
                className={inputClass}
              />
            </Field>
          </div>
          <Field label="Team Capacity">
            <input
              type="number"
              min={1}
              max={60}
              required
              value={roomForm.capacity}
              onChange={(e) => setRoomForm({ ...roomForm, capacity: Number(e.target.value) })}
              className={inputClass}
            />
          </Field>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setAddOpen(false)} className={buttonSecondary}>
              Cancel
            </button>
            <button type="submit" className={buttonPrimary}>
              Create Room
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

// ---------------------------------------------------------------------------
// 4. ATTENDANCE (Admin view + manual correction + PDF download)
// ---------------------------------------------------------------------------
const AdminAttendanceTab: React.FC<{
  onToast: (type: 'success' | 'error', message: string) => void;
}> = ({ onToast }) => {
  const [teams, setTeams] = useState<AdminTeam[]>([]);
  const [presentRows, setPresentRows] = useState<AttendancePdfRow[]>([]);
  const [eventTitle, setEventTitle] = useState('Innovnexus');
  const [viewMode, setViewMode] = useState<'present' | 'all'>('present');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [att, tRes] = await Promise.all([
        apiFetch<{ eventTitle: string; rows: AttendancePdfRow[] }>('/api/volunteer/attendance-list'),
        apiFetch<{ teams: AdminTeam[] }>('/api/admin/teams'),
      ]);
      setEventTitle(att.eventTitle);
      setPresentRows(att.rows);
      setTeams(tRes.teams);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to load attendance');
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const toggleStudent = async (studentId: string, present: boolean) => {
    try {
      await apiFetch('/api/volunteer/mark-attendance', {
        method: 'POST',
        body: JSON.stringify({ studentIds: [studentId], present }),
      });
      onToast('success', present ? 'Marked present.' : 'Marked absent.');
      void load();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Could not update attendance');
    }
  };

  const allStudents = useMemo(
    () =>
      teams.flatMap((t) =>
        t.members.map((m) => ({
          ...m,
          teamCode: t.teamCode,
          teamName: t.teamName,
          roomNo: t.roomNo || 'Unassigned',
        })),
      ),
    [teams],
  );

  const filteredPresent = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return presentRows;
    return presentRows.filter(
      (r) =>
        r.teamName.toLowerCase().includes(q) ||
        r.fullName.toLowerCase().includes(q) ||
        r.studentCode.toLowerCase().includes(q) ||
        r.department.toLowerCase().includes(q) ||
        r.roomNo.toLowerCase().includes(q),
    );
  }, [presentRows, query]);

  const filteredAll = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allStudents;
    return allStudents.filter(
      (r) =>
        r.teamName.toLowerCase().includes(q) ||
        r.fullName.toLowerCase().includes(q) ||
        r.studentCode.toLowerCase().includes(q) ||
        r.department.toLowerCase().includes(q) ||
        r.roomNo.toLowerCase().includes(q),
    );
  }, [allStudents, query]);

  if (loading) return <SkeletonRows count={6} />;

  return (
    <div className="space-y-5">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <div className="inline-flex p-1 rounded-lg bg-black/30 border border-white/[0.08]">
            <button
              type="button"
              onClick={() => setViewMode('present')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                viewMode === 'present' ? 'bg-white/[0.12] text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              Present Only ({presentRows.length})
            </button>
            <button
              type="button"
              onClick={() => setViewMode('all')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                viewMode === 'all' ? 'bg-white/[0.12] text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              All Students ({allStudents.length})
            </button>
          </div>
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter..."
              className={`${inputClass} pl-9 w-48 sm:w-64`}
            />
          </div>
        </div>

        <button
          type="button"
          onClick={() => downloadAttendancePdf(eventTitle, filteredPresent)}
          className={buttonPrimary}
        >
          <Download className="w-4 h-4" />
          Download Present PDF
        </button>
      </div>

      <div className="rounded-xl theme-surface overflow-x-auto">
        {viewMode === 'present' ? (
          <table className="w-full text-sm text-left min-w-[820px]">
            <thead className="border-b border-white/[0.08] text-xs text-slate-400">
              <tr>
                <th className="px-4 py-3 font-medium">Team</th>
                <th className="px-4 py-3 font-medium">Student</th>
                <th className="px-4 py-3 font-medium">Dept / Sec</th>
                <th className="px-4 py-3 font-medium">Subject / Class</th>
                <th className="px-4 py-3 font-medium">Room No</th>
                <th className="px-4 py-3 font-medium">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {filteredPresent.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    No students marked present yet.
                  </td>
                </tr>
              ) : (
                filteredPresent.map((r, idx) => (
                  <tr key={`${r.studentCode}-${idx}`}>
                    <td className="px-4 py-3 font-medium text-white">
                      {r.teamName} <span className="text-xs font-mono text-slate-500">({r.teamCode})</span>
                    </td>
                    <td className="px-4 py-3">
                      <p className="text-slate-100">{r.fullName}</p>
                      <p className="text-xs font-mono text-slate-500">{r.studentCode}</p>
                    </td>
                    <td className="px-4 py-3 text-slate-300">
                      {r.department} · {r.section}
                    </td>
                    <td className="px-4 py-3">
                      <p className="text-slate-200">{r.subject}</p>
                      <p className="text-xs text-slate-500">{r.className}</p>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs theme-accent-text">{r.roomNo}</td>
                    <td className="px-4 py-3 text-xs text-slate-400">
                      {r.markedAt
                        ? new Date(r.markedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                        : '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        ) : (
          <table className="w-full text-sm text-left min-w-[820px]">
            <thead className="border-b border-white/[0.08] text-xs text-slate-400">
              <tr>
                <th className="px-4 py-3 font-medium">Team</th>
                <th className="px-4 py-3 font-medium">Student</th>
                <th className="px-4 py-3 font-medium">Dept / Sec / Room</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium text-right">Manual Correction</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {filteredAll.map((s) => (
                <tr key={s.id}>
                  <td className="px-4 py-3 text-white font-medium">{s.teamName}</td>
                  <td className="px-4 py-3">
                    <p className="text-slate-100">{s.fullName}</p>
                    <p className="text-xs font-mono text-slate-500">{s.studentCode}</p>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-300">
                    {s.department}-{s.section} · <span className="font-mono theme-accent-text">{s.roomNo}</span>
                  </td>
                  <td className="px-4 py-3">
                    {s.present ? (
                      <span className="inline-flex items-center gap-1 text-xs text-emerald-300">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Present
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                        <XCircle className="w-3.5 h-3.5" /> Absent
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => void toggleStudent(s.id, !s.present)}
                      className={`${buttonSecondary} py-1 px-3 text-xs`}
                    >
                      Mark {s.present ? 'Absent' : 'Present'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// 5. JUDGES & MARKS (Admin-only evaluations & judge assignments)
// ---------------------------------------------------------------------------
const AdminJudgesTab: React.FC<{
  onToast: (type: 'success' | 'error', message: string) => void;
}> = ({ onToast }) => {
  const [judges, setJudges] = useState<AdminJudge[]>([]);
  const [criteria, setCriteria] = useState<EvaluationCriterion[]>([]);
  const [evalRows, setEvalRows] = useState<EvalRow[]>([]);
  const [rooms, setRooms] = useState<AdminRoom[]>([]);
  const [teams, setTeams] = useState<AdminTeam[]>([]);
  const [loading, setLoading] = useState(true);

  const [addOpen, setAddOpen] = useState(false);
  const [assignJudge, setAssignJudge] = useState<AdminJudge | null>(null);
  const [selectedRooms, setSelectedRooms] = useState<string[]>([]);
  const [selectedTeams, setSelectedTeams] = useState<string[]>([]);

  const [jForm, setJForm] = useState({
    fullName: '',
    email: '',
    organization: '',
    specialization: 'Project Evaluation',
    password: '',
    assignedRooms: '',
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [jRes, eRes, rRes, tRes] = await Promise.all([
        apiFetch<{ judges: AdminJudge[]; criteria: EvaluationCriterion[] }>('/api/admin/judges'),
        apiFetch<{ rows: EvalRow[] }>('/api/admin/evaluations'),
        apiFetch<{ rooms: AdminRoom[] }>('/api/admin/rooms'),
        apiFetch<{ teams: AdminTeam[] }>('/api/admin/teams'),
      ]);
      setJudges(jRes.judges);
      setCriteria(jRes.criteria);
      setEvalRows(eRes.rows);
      setRooms(rRes.rooms);
      setTeams(tRes.teams);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to load judges and marks');
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleAddJudge = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const roomList = jForm.assignedRooms
        .split(',')
        .map((x) => x.trim().toUpperCase())
        .filter(Boolean);
      await apiFetch('/api/admin/judges', {
        method: 'POST',
        body: JSON.stringify({
          fullName: jForm.fullName,
          email: jForm.email,
          organization: jForm.organization,
          specialization: jForm.specialization,
          password: jForm.password || undefined,
          assignedRooms: roomList,
          assignedTeamIds: [],
        }),
      });
      onToast('success', `Judge ${jForm.fullName} added.`);
      setAddOpen(false);
      setJForm({
        fullName: '',
        email: '',
        organization: '',
        specialization: 'Project Evaluation',
        password: '',
        assignedRooms: '',
      });
      void load();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Could not add judge');
    }
  };

  const openAssign = (j: AdminJudge) => {
    setAssignJudge(j);
    setSelectedRooms(j.assignedRooms);
    setSelectedTeams(j.assignedTeamIds);
  };

  const handleSaveAssign = async () => {
    if (!assignJudge) return;
    try {
      await apiFetch(`/api/admin/judges/${assignJudge.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ assignedRooms: selectedRooms, assignedTeamIds: selectedTeams }),
      });
      onToast('success', `Updated assignments for ${assignJudge.fullName}.`);
      setAssignJudge(null);
      void load();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Assignment failed');
    }
  };

  const handleDeleteJudge = async (id: string) => {
    try {
      await apiFetch(`/api/admin/judges/${id}`, { method: 'DELETE' });
      onToast('success', 'Judge removed.');
      void load();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Could not remove judge');
    }
  };

  const exportMarks = () => {
    exportToExcel(
      evalRows.map((r, i) => ({
        Rank: r.evalCount > 0 ? i + 1 : '—',
        TeamCode: r.teamCode,
        TeamName: r.teamName,
        ProjectTitle: r.projectTitle,
        Department: r.department,
        Section: r.section,
        RoomNo: r.roomNo,
        Evaluations: r.evalCount,
        AverageScore: r.avgScore,
        OutOf: r.maxTotal,
      })),
      'Marks',
      'Innovnexus_Marks_Summary.xlsx',
    );
  };

  if (loading) return <SkeletonRows count={6} />;

  return (
    <div className="space-y-8">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-lg font-semibold text-white">Judges & Room Assignments</h3>
            <p className="text-xs text-slate-400">
              Each judge only sees teams in their assigned room(s) or explicitly assigned teams.
            </p>
          </div>
          <button type="button" onClick={() => setAddOpen(true)} className={buttonPrimary}>
            <UserPlus className="w-4 h-4" />
            Add Judge
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {judges.map((j) => (
            <div key={j.id} className="rounded-xl theme-surface p-5 flex flex-col justify-between gap-4">
              <div>
                <h4 className="font-semibold text-white">{j.fullName}</h4>
                <p className="text-xs text-slate-400">{j.organization} · {j.specialization}</p>
                <p className="text-xs text-slate-500 mt-0.5">{j.email}</p>
                <div className="mt-3 space-y-1 text-xs">
                  <p className="text-slate-300">
                    Rooms:{' '}
                    <span className="font-mono theme-accent-text">
                      {j.assignedRooms.length ? j.assignedRooms.join(', ') : 'None'}
                    </span>
                  </p>
                  <p className="text-slate-400">
                    Specific teams: {j.assignedTeamIds.length} · Submitted marks: {j.evalCount}
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.06]">
                <button
                  type="button"
                  onClick={() => openAssign(j)}
                  className={`${buttonSecondary} py-1.5 px-3 text-xs`}
                >
                  Assign Rooms / Teams
                </button>
                <button
                  type="button"
                  onClick={() => void handleDeleteJudge(j.id)}
                  className="p-1.5 rounded-lg text-rose-400 hover:bg-rose-500/15 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Admin-only Marks & Rankings Table */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-lg font-semibold text-white flex items-center gap-2">
              <ClipboardList className="w-5 h-5 theme-accent-text" />
              Project Marks & Rankings (Admin Only)
            </h3>
            <p className="text-xs text-slate-400">
              Criteria: {criteria.map((c) => `${c.name} (${c.maxMarks})`).join(' · ')}
            </p>
          </div>
          <button type="button" onClick={exportMarks} className={buttonSecondary}>
            <Download className="w-4 h-4" />
            Export Excel
          </button>
        </div>

        <div className="rounded-xl theme-surface overflow-x-auto">
          <table className="w-full text-sm text-left min-w-[760px]">
            <thead className="border-b border-white/[0.08] text-xs text-slate-400">
              <tr>
                <th className="px-4 py-3 font-medium">Rank</th>
                <th className="px-4 py-3 font-medium">Team</th>
                <th className="px-4 py-3 font-medium">Project</th>
                <th className="px-4 py-3 font-medium">Room</th>
                <th className="px-4 py-3 font-medium">Judges Scored</th>
                <th className="px-4 py-3 font-medium text-right">Avg Marks</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {evalRows.map((r, i) => (
                <tr key={r.teamId}>
                  <td className="px-4 py-3 font-mono text-xs text-slate-400">
                    {r.evalCount > 0 ? `#${i + 1}` : '—'}
                  </td>
                  <td className="px-4 py-3">
                    <p className="font-semibold text-white">{r.teamName}</p>
                    <p className="text-xs text-slate-500">
                      {r.teamCode} · {r.department}-{r.section}
                    </p>
                  </td>
                  <td className="px-4 py-3 text-slate-300 max-w-[240px] truncate">{r.projectTitle}</td>
                  <td className="px-4 py-3 font-mono text-xs theme-accent-text">{r.roomNo}</td>
                  <td className="px-4 py-3 text-xs text-slate-400">{r.evalCount}</td>
                  <td className="px-4 py-3 text-right font-mono font-semibold text-white tabular-nums">
                    {r.evalCount > 0 ? `${r.avgScore} / ${r.maxTotal}` : 'Pending'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add Judge Modal */}
      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Add Judge" maxWidth="max-w-md">
        <form onSubmit={handleAddJudge} className="space-y-4">
          <Field label="Full Name">
            <input
              type="text"
              required
              value={jForm.fullName}
              onChange={(e) => setJForm({ ...jForm, fullName: e.target.value })}
              className={inputClass}
            />
          </Field>
          <Field label="Email">
            <input
              type="email"
              required
              value={jForm.email}
              onChange={(e) => setJForm({ ...jForm, email: e.target.value })}
              className={inputClass}
            />
          </Field>
          <Field label="Organization">
            <input
              type="text"
              required
              value={jForm.organization}
              onChange={(e) => setJForm({ ...jForm, organization: e.target.value })}
              className={inputClass}
            />
          </Field>
          <Field label="Assigned Room Numbers" hint="Comma-separated">
            <input
              type="text"
              value={jForm.assignedRooms}
              onChange={(e) => setJForm({ ...jForm, assignedRooms: e.target.value })}
              className={inputClass}
              placeholder="C-101, C-102"
            />
          </Field>
          <Field label="Login Password" hint="Optional (min 6 chars)">
            <input
              type="password"
              minLength={6}
              value={jForm.password}
              onChange={(e) => setJForm({ ...jForm, password: e.target.value })}
              className={inputClass}
            />
          </Field>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setAddOpen(false)} className={buttonSecondary}>
              Cancel
            </button>
            <button type="submit" className={buttonPrimary}>
              Add Judge
            </button>
          </div>
        </form>
      </Modal>

      {/* Assign Judge Modal */}
      <Modal
        open={Boolean(assignJudge)}
        onClose={() => setAssignJudge(null)}
        title={`Assign ${assignJudge?.fullName || 'Judge'}`}
        subtitle="Select room numbers or specific teams this judge should evaluate."
        maxWidth="max-w-lg"
      >
        <div className="space-y-5">
          <div>
            <p className="text-xs font-semibold text-slate-300 mb-2">Assigned Rooms</p>
            <div className="flex flex-wrap gap-2">
              {rooms.map((r) => {
                const active = selectedRooms.includes(r.roomNo);
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() =>
                      setSelectedRooms((prev) =>
                        prev.includes(r.roomNo) ? prev.filter((x) => x !== r.roomNo) : [...prev, r.roomNo],
                      )
                    }
                    className={`px-3 py-1.5 rounded-lg text-xs font-mono border cursor-pointer ${
                      active ? 'theme-accent-soft border' : 'border-white/[0.1] text-slate-400 hover:text-white'
                    }`}
                  >
                    {r.roomNo}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <p className="text-xs font-semibold text-slate-300 mb-2">Specific Teams (optional override)</p>
            <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
              {teams.map((t) => {
                const active = selectedTeams.includes(t.id);
                return (
                  <label
                    key={t.id}
                    className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg bg-black/25 border border-white/[0.06] cursor-pointer text-xs"
                  >
                    <span className="flex items-center gap-2 text-slate-200">
                      <input
                        type="checkbox"
                        checked={active}
                        onChange={() =>
                          setSelectedTeams((prev) =>
                            prev.includes(t.id) ? prev.filter((x) => x !== t.id) : [...prev, t.id],
                          )
                        }
                      />
                      {t.teamName} ({t.teamCode})
                    </span>
                    <span className="font-mono text-slate-500">{t.roomNo || 'Unassigned'}</span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setAssignJudge(null)} className={buttonSecondary}>
              Cancel
            </button>
            <button type="button" onClick={() => void handleSaveAssign()} className={buttonPrimary}>
              Save Assignments
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};

// ---------------------------------------------------------------------------
// 6. CERTIFICATES (Tick teams to release + template & signatories)
// ---------------------------------------------------------------------------
const AdminCertificatesTab: React.FC<{
  onToast: (type: 'success' | 'error', message: string) => void;
}> = ({ onToast }) => {
  const [teams, setTeams] = useState<AdminTeam[]>([]);
  const [settings, setSettings] = useState<CertificateTemplateSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [zipBusy, setZipBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [tRes, cRes] = await Promise.all([
        apiFetch<{ teams: AdminTeam[] }>('/api/admin/teams'),
        apiFetch<{ settings: CertificateTemplateSettings }>('/api/admin/certificate-settings'),
      ]);
      setTeams(tRes.teams);
      setSettings(cRes.settings);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to load certificates');
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const toggleTeam = async (t: AdminTeam) => {
    const next = !t.certificateApproved;
    try {
      await apiFetch(`/api/admin/teams/${t.id}/certificate-toggle`, {
        method: 'POST',
        body: JSON.stringify({ approved: next }),
      });
      setTeams((prev) =>
        prev.map((x) =>
          x.id === t.id
            ? { ...x, certificateApproved: next, certificateApprovedAt: next ? new Date().toISOString() : undefined }
            : x,
        ),
      );
      onToast('success', next ? `Released certificates for ${t.teamName}.` : `Withheld ${t.teamName}.`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Toggle failed');
    }
  };

  const approvedTeams = teams.filter((t) => t.certificateApproved);

  const handleDownloadZip = async () => {
    if (!settings || approvedTeams.length === 0) return;
    setZipBusy(true);
    try {
      await downloadTeamCertificatesZip(approvedTeams, settings);
      onToast('success', `Downloaded ZIP for ${approvedTeams.length} approved team(s).`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to build ZIP');
    } finally {
      setZipBusy(false);
    }
  };

  const handlePreviewSample = async () => {
    if (!settings) return;
    const sampleTeam = approvedTeams[0] ?? teams[0];
    if (!sampleTeam || sampleTeam.members.length === 0) return;
    await downloadStudentCertificatePdf(sampleTeam.members[0], sampleTeam, settings);
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setSaving(true);
    try {
      const res = await apiFetch<{ settings: CertificateTemplateSettings }>('/api/admin/certificate-settings', {
        method: 'POST',
        body: JSON.stringify({
          eventName: settings.eventName,
          clubName: settings.clubName,
          issuerLine: settings.issuerLine,
          bodyText: settings.bodyText,
          backgroundDataUrl: settings.backgroundDataUrl,
          signatories: settings.signatories,
        }),
      });
      setSettings(res.settings);
      onToast('success', 'Certificate template saved.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to save template');
    } finally {
      setSaving(false);
    }
  };

  const updateSig = (idx: number, patch: Partial<CertificateSignatory>) => {
    if (!settings) return;
    setSettings({
      ...settings,
      signatories: settings.signatories.map((s, i) => (i === idx ? { ...s, ...patch } : s)),
    });
  };

  if (loading || !settings) return <SkeletonRows count={6} />;

  return (
    <div className="space-y-8">
      {/* Team Release Checklist */}
      <div className="rounded-xl theme-surface p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-lg font-semibold text-white">Release Certificates by Team</h3>
            <p className="text-xs text-slate-400">
              Tick a team below to produce certificates for its students. Until ticked, the student certificate page stays empty.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void handlePreviewSample()} className={buttonSecondary}>
              Sample PDF
            </button>
            <button
              type="button"
              disabled={zipBusy || approvedTeams.length === 0}
              onClick={() => void handleDownloadZip()}
              className={buttonPrimary}
            >
              <Download className="w-4 h-4" />
              {zipBusy ? 'Packing ZIP...' : `Download Approved (${approvedTeams.length})`}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {teams.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => void toggleTeam(t)}
              className={`text-left p-4 rounded-xl border transition-colors cursor-pointer flex items-start gap-3 ${
                t.certificateApproved
                  ? 'theme-accent-soft border'
                  : 'bg-black/25 border-white/[0.08] hover:border-white/[0.18]'
              }`}
            >
              {t.certificateApproved ? (
                <CheckSquare className="w-5 h-5 shrink-0 mt-0.5" />
              ) : (
                <Square className="w-5 h-5 shrink-0 mt-0.5 text-slate-500" />
              )}
              <div className="min-w-0">
                <p className="text-sm font-semibold text-white truncate">{t.teamName}</p>
                <p className="text-xs text-slate-400 truncate">{t.projectTitle}</p>
                <p className="text-[11px] font-mono text-slate-500 mt-1">
                  {t.teamCode} · {t.members.length} members · {t.presentCount} present
                </p>
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Template & Signatories */}
      <form onSubmit={handleSaveSettings} className="rounded-xl theme-surface p-6 space-y-5">
        <div>
          <h3 className="text-base font-semibold text-white">Certificate Template & Signatories</h3>
          <p className="text-xs text-slate-400">
            Configure text, optional background image, and coordinator signatures shown on generated PDFs.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Club Name">
            <input
              type="text"
              value={settings.clubName}
              onChange={(e) => setSettings({ ...settings, clubName: e.target.value })}
              className={inputClass}
            />
          </Field>
          <Field label="Event Name">
            <input
              type="text"
              value={settings.eventName}
              onChange={(e) => setSettings({ ...settings, eventName: e.target.value })}
              className={inputClass}
            />
          </Field>
          <Field label="Issuer Subtitle">
            <input
              type="text"
              value={settings.issuerLine}
              onChange={(e) => setSettings({ ...settings, issuerLine: e.target.value })}
              className={inputClass}
            />
          </Field>
          <Field label="Background Image (PNG/JPG)" hint="Optional">
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                const url = await readFileAsDataUrl(f);
                setSettings({ ...settings, backgroundDataUrl: url });
              }}
              className="text-xs text-slate-400 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-white/[0.08] file:text-slate-100 cursor-pointer"
            />
          </Field>
        </div>

        <Field label="Certificate Body Text">
          <textarea
            rows={2}
            value={settings.bodyText}
            onChange={(e) => setSettings({ ...settings, bodyText: e.target.value })}
            className={inputClass}
          />
        </Field>

        <div className="space-y-3 pt-2 border-t border-white/[0.08]">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-semibold text-white">Signatories</h4>
            {settings.signatories.length < 3 && (
              <button
                type="button"
                onClick={() =>
                  setSettings({
                    ...settings,
                    signatories: [
                      ...settings.signatories,
                      { id: `sig_${Date.now()}`, name: '', title: 'Coordinator', organization: settings.clubName },
                    ],
                  })
                }
                className={`${buttonSecondary} py-1 px-2.5 text-xs`}
              >
                <Plus className="w-3.5 h-3.5" /> Add Signatory
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {settings.signatories.map((sig, i) => (
              <div key={sig.id || i} className="p-4 rounded-xl bg-black/25 border border-white/[0.08] space-y-2.5">
                <input
                  className={inputClass}
                  placeholder="Name (e.g. Dr Denny Andrews)"
                  value={sig.name}
                  onChange={(e) => updateSig(i, { name: e.target.value })}
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    className={inputClass}
                    placeholder="Title"
                    value={sig.title}
                    onChange={(e) => updateSig(i, { title: e.target.value })}
                  />
                  <input
                    className={inputClass}
                    placeholder="Organization"
                    value={sig.organization}
                    onChange={(e) => updateSig(i, { organization: e.target.value })}
                  />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      const url = await readFileAsDataUrl(f);
                      updateSig(i, { signatureDataUrl: url });
                    }}
                    className="text-[11px] text-slate-400 file:mr-2 file:py-1 file:px-2 file:rounded file:border-0 file:bg-white/[0.08] file:text-slate-100"
                  />
                  {settings.signatories.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setSettings({
                          ...settings,
                          signatories: settings.signatories.filter((_, idx) => idx !== i),
                        })
                      }
                      className="text-rose-400 hover:text-rose-300 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="flex justify-end">
          <button type="submit" disabled={saving} className={buttonPrimary}>
            {saving ? 'Saving...' : 'Save Template'}
          </button>
        </div>
      </form>
    </div>
  );
};

// ---------------------------------------------------------------------------
// 7. VOLUNTEERS
// ---------------------------------------------------------------------------
const AdminVolunteersTab: React.FC<{
  onToast: (type: 'success' | 'error', message: string) => void;
}> = ({ onToast }) => {
  const [volunteers, setVolunteers] = useState<VolunteerItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [addOpen, setAddOpen] = useState(false);
  const [form, setForm] = useState({ fullName: '', email: '', phone: '', password: '' });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ volunteers: VolunteerItem[] }>('/api/admin/volunteers');
      setVolunteers(res.volunteers);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to load volunteers');
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/volunteers', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      onToast('success', `Volunteer ${form.fullName} added.`);
      setAddOpen(false);
      setForm({ fullName: '', email: '', phone: '', password: '' });
      void load();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Could not add volunteer');
    }
  };

  if (loading) return <SkeletonRows count={4} />;

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold text-white">Volunteer Desk Accounts</h3>
          <p className="text-xs text-slate-400">
            Volunteers can scan/photo team QRs, mark teammates present, and export the attendance PDF.
          </p>
        </div>
        <button type="button" onClick={() => setAddOpen(true)} className={buttonPrimary}>
          <UserPlus className="w-4 h-4" />
          Add Volunteer
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {volunteers.map((v) => (
          <div key={v.id} className="rounded-xl theme-surface p-5">
            <p className="font-semibold text-white">{v.fullName}</p>
            <p className="text-xs text-slate-400 mt-0.5">{v.email}</p>
            {v.phone && <p className="text-xs text-slate-500 mt-1">{v.phone}</p>}
          </div>
        ))}
      </div>

      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Add Volunteer" maxWidth="max-w-md">
        <form onSubmit={handleAdd} className="space-y-4">
          <Field label="Full Name">
            <input
              type="text"
              required
              value={form.fullName}
              onChange={(e) => setForm({ ...form, fullName: e.target.value })}
              className={inputClass}
            />
          </Field>
          <Field label="Email">
            <input
              type="email"
              required
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              className={inputClass}
            />
          </Field>
          <Field label="Phone" hint="Optional">
            <input
              type="text"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              className={inputClass}
            />
          </Field>
          <Field label="Password" hint="Min 6 characters">
            <input
              type="password"
              required
              minLength={6}
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              className={inputClass}
            />
          </Field>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setAddOpen(false)} className={buttonSecondary}>
              Cancel
            </button>
            <button type="submit" className={buttonPrimary}>
              Create Account
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
