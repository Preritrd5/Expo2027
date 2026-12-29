import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  CheckCircle2,
  CheckSquare,
  Download,
  FileText,
  Image as ImageIcon,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Square,
  Trash2,
  Users,
} from 'lucide-react';
import { apiFetch } from '../../../lib/api.ts';
import { broadcastPortalSync } from '../../../lib/portalSync.ts';
import {
  downloadStudentCertificatePdf,
  downloadTeamCertificatesZip,
  type CertificateZipProgress,
} from '../../../lib/pdfUtils.ts';
import type {
  CertificateAccessState,
  CertificateSignatory,
  CertificateTemplateSettings,
} from '../../../shared/types.ts';
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  Field,
  TabGroup,
  inputClass,
  selectClass,
} from '../../ui/Primitives.tsx';
import { LiquidRippleLayer, useLiquidRipple } from '../../ui/LiquidRipple.tsx';
import {
  BatchProgressPanel,
  CubeLoader,
  SkeletonCardGrid,
  SkeletonStatGrid,
} from '../../ui/loaders/index.ts';
import { AdminFilterBar, AdminPageHeader, AdminPagination, AdminStatCard } from './AdminShared.tsx';
import { CertificatePreview } from './CertificatePreview.tsx';
import {
  isCertificateSettingsDirty,
  readFileAsDataUrl,
  validateCertificateImageFile,
  type AdminNavigationHint,
  type AdminTeam,
} from './adminUtils.ts';

type CertSubTab = 'distribution' | 'designer';
type CertStatusFilter = 'ALL' | 'RELEASED' | 'PENDING';

export const AdminCertificates: React.FC<{
  navigationHint?: AdminNavigationHint | null;
  onClearHint?: () => void;
  onToast: (type: 'success' | 'error', message: string) => void;
}> = ({ navigationHint, onClearHint, onToast }) => {
  const [teams, setTeams] = useState<AdminTeam[]>([]);
  const [savedSettings, setSavedSettings] = useState<CertificateTemplateSettings | null>(null);
  const [settings, setSettings] = useState<CertificateTemplateSettings | null>(null);
  const [certificateAccess, setCertificateAccess] = useState<CertificateAccessState>({
    enabled: true,
  });
  const [accessToggleBusy, setAccessToggleBusy] = useState(false);
  const [disableAccessConfirmOpen, setDisableAccessConfirmOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [subTab, setSubTab] = useState<CertSubTab>('distribution');
  const [query, setQuery] = useState('');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [semFilter, setSemFilter] = useState('ALL');
  const [subjFilter, setSubjFilter] = useState('ALL');
  const [roomFilter, setRoomFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<CertStatusFilter>('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [bulkAction, setBulkAction] = useState<'release' | 'withhold' | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);

  const [saving, setSaving] = useState(false);
  const [zipBusy, setZipBusy] = useState(false);
  const [zipProgress, setZipProgress] = useState<CertificateZipProgress | null>(null);
  const [samplePdfBusy, setSamplePdfBusy] = useState(false);
  const [leaderPdfTeamId, setLeaderPdfTeamId] = useState<string | null>(null);
  const [togglingCertId, setTogglingCertId] = useState<string | null>(null);
  const [assetError, setAssetError] = useState<string | null>(null);
  const accessToggleRipple = useLiquidRipple(accessToggleBusy);

  const controllerRef = useRef<AbortController | null>(null);
  const onToastRef = useRef(onToast);
  onToastRef.current = onToast;

  const load = useCallback(async () => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setLoading(true);
    setLoadError(null);
    try {
      const [tRes, cRes] = await Promise.all([
        apiFetch<{ teams: AdminTeam[] }>('/api/admin/teams', { signal: controller.signal }),
        apiFetch<{
          settings: CertificateTemplateSettings;
          certificateAccess?: CertificateAccessState;
        }>('/api/admin/certificate-settings', {
          signal: controller.signal,
        }),
      ]);
      if (!controller.signal.aborted) {
        setTeams(tRes.teams);
        setSavedSettings(cRes.settings);
        setSettings(cRes.settings);
        if (cRes.certificateAccess) {
          setCertificateAccess(cRes.certificateAccess);
        }
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      const msg = err instanceof Error ? err.message : 'Unable to load certificates';
      setLoadError(msg);
      onToastRef.current('error', msg);
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void load();
    return () => {
      controllerRef.current?.abort();
    };
  }, [load]);

  useEffect(() => {
    if (!navigationHint || navigationHint.tab !== 'certificates') return;
    if (navigationHint.filter === 'pending') {
      setSubTab('distribution');
      setStatusFilter('PENDING');
    }
    onClearHint?.();
  }, [navigationHint, onClearHint]);

  const approvedTeams = useMemo(() => teams.filter((t) => t.certificateApproved), [teams]);
  const pendingTeamsCount = Math.max(0, teams.length - approvedTeams.length);
  const eligibleStudentsCount = useMemo(
    () => approvedTeams.reduce((s, t) => s + t.members.length, 0),
    [approvedTeams],
  );

  const departments = useMemo(
    () => Array.from(new Set(teams.map((t) => t.department).filter(Boolean))).sort(),
    [teams],
  );
  const semestersList = useMemo(
    () =>
      Array.from(
        new Set(teams.map((t) => t.semester).filter((s): s is number => typeof s === 'number')),
      ).sort((a, b) => a - b),
    [teams],
  );
  const subjectsList = useMemo(
    () =>
      Array.from(
        new Set(teams.map((t) => (t.subjectCode || t.subject || '').trim()).filter(Boolean)),
      ).sort(),
    [teams],
  );
  const roomsList = useMemo(
    () => Array.from(new Set(teams.map((t) => t.roomNo || 'Unassigned'))).sort(),
    [teams],
  );

  const filteredTeams = useMemo(() => {
    const q = query.trim().toLowerCase();
    return teams.filter((t) => {
      if (deptFilter !== 'ALL' && t.department !== deptFilter) return false;
      if (semFilter !== 'ALL' && String(t.semester ?? '') !== semFilter) return false;
      if (
        subjFilter !== 'ALL' &&
        (t.subjectCode || '').toUpperCase() !== subjFilter.toUpperCase() &&
        t.subject !== subjFilter
      ) {
        return false;
      }
      const room = t.roomNo || 'Unassigned';
      if (roomFilter !== 'ALL' && room !== roomFilter) return false;
      if (statusFilter === 'RELEASED' && !t.certificateApproved) return false;
      if (statusFilter === 'PENDING' && t.certificateApproved) return false;
      if (!q) return true;
      return (
        t.teamName.toLowerCase().includes(q) ||
        t.teamCode.toLowerCase().includes(q) ||
        t.projectTitle.toLowerCase().includes(q) ||
        t.department.toLowerCase().includes(q) ||
        (t.subjectCode ?? '').toLowerCase().includes(q) ||
        t.subject.toLowerCase().includes(q) ||
        room.toLowerCase().includes(q)
      );
    });
  }, [teams, query, deptFilter, semFilter, subjFilter, roomFilter, statusFilter]);

  useEffect(() => {
    setPage(1);
  }, [query, deptFilter, semFilter, subjFilter, roomFilter, statusFilter, pageSize]);

  const pagedTeams = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredTeams.slice(start, start + pageSize);
  }, [filteredTeams, page, pageSize]);

  const hasActiveFilters =
    query.trim() !== '' ||
    deptFilter !== 'ALL' ||
    semFilter !== 'ALL' ||
    subjFilter !== 'ALL' ||
    roomFilter !== 'ALL' ||
    statusFilter !== 'ALL';

  const resetFilters = () => {
    setQuery('');
    setDeptFilter('ALL');
    setSemFilter('ALL');
    setSubjFilter('ALL');
    setRoomFilter('ALL');
    setStatusFilter('ALL');
  };

  const toggleTeam = async (t: AdminTeam) => {
    if (togglingCertId === t.id) return;
    setTogglingCertId(t.id);
    const next = !t.certificateApproved;
    try {
      await apiFetch(`/api/admin/teams/${t.id}/certificate-toggle`, {
        method: 'POST',
        body: JSON.stringify({ approved: next }),
      });
      setTeams((prev) =>
        prev.map((x) =>
          x.id === t.id
            ? {
                ...x,
                certificateApproved: next,
                certificateApprovedAt: next ? new Date().toISOString() : undefined,
              }
            : x,
        ),
      );
      onToast(
        'success',
        next ? `Released certificates for ${t.teamName}.` : `Withheld certificates for ${t.teamName}.`,
      );
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Toggle failed');
    } finally {
      setTogglingCertId(null);
    }
  };

  const selectedTeams = useMemo(
    () => teams.filter((t) => selectedIds.has(t.id)),
    [teams, selectedIds],
  );
  const selectedStudentsCount = useMemo(
    () => selectedTeams.reduce((s, t) => s + t.members.length, 0),
    [selectedTeams],
  );

  const handleBulkConfirm = async () => {
    if (!bulkAction || selectedTeams.length === 0 || bulkBusy) return;
    setBulkBusy(true);
    const targetApproved = bulkAction === 'release';
    const candidates = selectedTeams.filter((t) => t.certificateApproved !== targetApproved);
    let updatedCount = 0;
    let failedCount = 0;

    for (const team of candidates) {
      try {
        await apiFetch(`/api/admin/teams/${team.id}/certificate-toggle`, {
          method: 'POST',
          body: JSON.stringify({ approved: targetApproved }),
        });
        updatedCount += 1;
        setTeams((prev) =>
          prev.map((x) =>
            x.id === team.id
              ? {
                  ...x,
                  certificateApproved: targetApproved,
                  certificateApprovedAt: targetApproved ? new Date().toISOString() : undefined,
                }
              : x,
          ),
        );
      } catch {
        failedCount += 1;
      }
    }

    setBulkBusy(false);
    setBulkAction(null);
    setSelectedIds(new Set());

    if (failedCount > 0) {
      onToast(
        'error',
        `Updated ${updatedCount} team(s), failed ${failedCount} team(s). Please retry failed items.`,
      );
    } else if (updatedCount === 0) {
      onToast('success', 'Selected teams were already in that state.');
    } else {
      onToast(
        'success',
        targetApproved
          ? `Released certificates for ${updatedCount} team(s).`
          : `Withheld certificates for ${updatedCount} team(s).`,
      );
    }
  };

  const handleDownloadZip = async () => {
    const activeSettings = savedSettings ?? settings;
    if (!activeSettings || zipBusy) return;
    const selectedApproved = selectedTeams.filter((t) => t.certificateApproved);
    const exportTargets = selectedApproved.length > 0 ? selectedApproved : approvedTeams;
    if (exportTargets.length === 0) return;

    setZipBusy(true);
    setZipProgress({ stage: 'generating', completed: 0, total: 0, percent: 0 });
    try {
      await downloadTeamCertificatesZip(exportTargets, activeSettings, setZipProgress);
      onToast(
        'success',
        `Downloaded ZIP for ${exportTargets.length} approved team(s).`,
      );
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to build ZIP');
    } finally {
      setZipBusy(false);
      setZipProgress(null);
    }
  };

  const handlePreviewSamplePdf = async () => {
    if (!settings || samplePdfBusy) return;
    const sampleTeam = approvedTeams[0] ?? teams[0];
    if (!sampleTeam || sampleTeam.members.length === 0) {
      onToast('error', 'Add at least one team with a student to export a sample PDF.');
      return;
    }
    setSamplePdfBusy(true);
    try {
      await downloadStudentCertificatePdf(sampleTeam.members[0], sampleTeam, settings);
      onToast('success', 'Sample certificate PDF download initiated.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to generate sample PDF.');
    } finally {
      setSamplePdfBusy(false);
    }
  };

  const isDirty = isCertificateSettingsDirty(settings, savedSettings);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings || saving) return;
    if (
      settings.clubName.trim().length < 2 ||
      settings.eventName.trim().length < 2 ||
      settings.issuerLine.trim().length < 2 ||
      settings.bodyText.trim().length < 5
    ) {
      onToast('error', 'Complete all certificate header and body text fields.');
      return;
    }
    if (
      settings.signatories.some(
        (s) => s.name.trim().length < 2 || s.title.trim().length < 2,
      )
    ) {
      onToast('error', 'Each signatory requires a name and title (min 2 characters).');
      return;
    }

    setSaving(true);
    try {
      const res = await apiFetch<{ settings: CertificateTemplateSettings }>(
        '/api/admin/certificate-settings',
        {
          method: 'POST',
          body: JSON.stringify({
            eventName: settings.eventName.trim(),
            clubName: settings.clubName.trim(),
            issuerLine: settings.issuerLine.trim(),
            bodyText: settings.bodyText.trim(),
            backgroundDataUrl: settings.backgroundDataUrl ?? '',
            signatories: settings.signatories.slice(0, 3).map((s) => ({
              id: s.id,
              name: s.name.trim(),
              title: s.title.trim(),
              organization: s.organization.trim(),
              signatureDataUrl: s.signatureDataUrl,
            })),
          }),
        },
      );
      setSavedSettings(res.settings);
      setSettings(res.settings);
      setAssetError(null);
      onToast('success', 'Certificate template saved. Releases remain unchanged.');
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

  const commitCertificateAccess = async (nextEnabled: boolean) => {
    if (accessToggleBusy) return;
    setAccessToggleBusy(true);
    try {
      const res = await apiFetch<{ certificateAccess: CertificateAccessState }>(
        '/api/admin/certificate-access',
        {
          method: 'POST',
          body: JSON.stringify({ enabled: nextEnabled }),
        },
      );
      setCertificateAccess(res.certificateAccess);
      setDisableAccessConfirmOpen(false);
      broadcastPortalSync({
        type: 'certificate_access_updated',
        enabled: res.certificateAccess.enabled,
        at: Date.now(),
      });
      onToast(
        'success',
        res.certificateAccess.enabled
          ? 'Student certificate access enabled. Released certificates are downloadable again.'
          : 'Student certificate access disabled. Existing certificates remain preserved.',
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to update student certificate access.';
      onToast('error', msg);
    } finally {
      setAccessToggleBusy(false);
    }
  };

  const handleToggleCertificateAccessClick = () => {
    if (accessToggleBusy) return;
    if (certificateAccess.enabled) {
      setDisableAccessConfirmOpen(true);
    } else {
      void commitCertificateAccess(true);
    }
  };

  if (loading || !settings) {
    return (
      <div className="space-y-6" aria-busy="true" aria-label="Loading certificates">
        <SkeletonStatGrid count={4} />
        <SkeletonCardGrid count={4} />
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="space-y-4">
        <Alert variant="error">{loadError}</Alert>
        <Button variant="secondary" onClick={() => void load()}>
          <RefreshCw className="w-4 h-4" aria-hidden="true" />
          Retry Certificates
        </Button>
      </div>
    );
  }

  const selectedApprovedCount = selectedTeams.filter((t) => t.certificateApproved).length;

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Certificates & Designer"
        description="Control team certificate release permissions, customize the template layout, and generate PDFs or ZIP archives."
        badge={
          <Badge variant="accent" className="font-mono">
            {approvedTeams.length}/{teams.length} Released
          </Badge>
        }
        actions={
          <>
            <Button
              size="sm"
              variant="secondary"
              loading={samplePdfBusy}
              loadingIcon={<CubeLoader variant="compact" size={15} />}
              disabled={teams.length === 0 || samplePdfBusy}
              onClick={() => void handlePreviewSamplePdf()}
            >
              {!samplePdfBusy && <FileText className="w-3.5 h-3.5" aria-hidden="true" />}
              {samplePdfBusy ? 'Generating certificate...' : 'Sample PDF'}
            </Button>
            <Button
              size="sm"
              variant="primary"
              loading={zipBusy}
              loadingIcon={<CubeLoader variant="compact" size={15} />}
              disabled={approvedTeams.length === 0 || zipBusy}
              onClick={() => void handleDownloadZip()}
            >
              {!zipBusy && <Download className="w-3.5 h-3.5" aria-hidden="true" />}
              {zipBusy
                ? zipProgress?.stage === 'compressing'
                  ? `Preparing download (${zipProgress.percent}%)`
                  : `Generating (${zipProgress?.completed ?? 0}/${zipProgress?.total ?? 0})`
                : selectedApprovedCount > 0
                  ? `Download Selected ZIP (${selectedApprovedCount})`
                  : `Download Approved ZIP (${approvedTeams.length})`}
            </Button>
          </>
        }
      />

      {zipBusy && zipProgress && (
        <BatchProgressPanel
          stage={
            zipProgress.stage === 'generating'
              ? 'Generating participant certificates...'
              : 'Compressing ZIP archive...'
          }
          completed={zipProgress.completed}
          total={zipProgress.total}
          percent={zipProgress.percent}
        />
      )}

      {/* Student Certificate Access Control Panel */}
      <div
        role="region"
        aria-label="Student Certificate Access control"
        className="navy-card rounded-[var(--radius-card)] p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4 border border-[var(--border-default)]"
      >
        <div className="flex items-start gap-4 min-w-0">
          <span aria-hidden="true" className="navy-icon">
            {certificateAccess.enabled ? (
              <ShieldCheck className="w-5 h-5" />
            ) : (
              <Lock className="w-5 h-5" />
            )}
          </span>
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <h3 className="text-base sm:text-lg font-bold text-[#FFFFFF]">
                Student Certificate Access
              </h3>
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
                  certificateAccess.enabled
                    ? 'bg-[#163C38] text-[#6EE7B7] border-[#2A6F5E]'
                    : 'bg-[#334155] text-[#CBD5E1] border-[#475569]'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`w-1.5 h-1.5 rounded-full ${
                    certificateAccess.enabled ? 'bg-[#34D399]' : 'bg-[#94A3B8]'
                  }`}
                />
                {certificateAccess.enabled ? 'Enabled' : 'Disabled'}
              </span>
            </div>
            <p className="text-sm text-[#B0BDD1]">
              Controls PDF and ZIP downloads for all students.
            </p>
            <p className="text-xs text-[#B0BDD1]">
              Existing certificates, release statuses, and student records remain preserved.
              {certificateAccess.updatedAt && (
                <span className="ml-1.5 font-mono opacity-85">
                  · Updated {new Date(certificateAccess.updatedAt).toLocaleString()}
                </span>
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center justify-between sm:justify-end gap-3.5 shrink-0 pt-2 lg:pt-0 border-t lg:border-t-0 border-[var(--border-subtle)]">
          <div className="text-left lg:text-right">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#B0BDD1]">
              Current Access
            </p>
            <p
              className={`text-sm font-bold ${
                certificateAccess.enabled ? 'text-[#6EE7B7]' : 'text-[#CBD5E1]'
              }`}
            >
              {certificateAccess.enabled ? 'ON · Downloads Active' : 'OFF · Downloads Paused'}
            </p>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={certificateAccess.enabled}
            aria-label="Toggle Student Certificate Access"
            disabled={accessToggleBusy}
            onClick={handleToggleCertificateAccessClick}
            onPointerDown={accessToggleRipple.onPointerDown}
            onKeyDown={accessToggleRipple.onKeyDown}
            className={`inx-liquid-btn relative inline-flex items-center h-9 w-[68px] shrink-0 rounded-full border transition-colors duration-200 cursor-pointer active:scale-[0.97] focus:outline-none focus:ring-2 focus:ring-[#2563EB] disabled:opacity-60 disabled:cursor-not-allowed ${
              certificateAccess.enabled
                ? 'bg-[#16865B] border-[#22C55E]'
                : 'bg-[#475569] border-[#64748B]'
            }`}
          >
            <LiquidRippleLayer ripples={accessToggleRipple.ripples} variant="success" />
            <span className="sr-only">
              {certificateAccess.enabled
                ? 'Disable student certificate access'
                : 'Enable student certificate access'}
            </span>
            <span
              aria-hidden="true"
              className={`inx-switch-knob inline-flex items-center justify-center w-7 h-7 rounded-full bg-[#FFFFFF] text-[#142442] text-[10px] font-extrabold shadow-sm ${
                certificateAccess.enabled ? 'translate-x-[34px]' : 'translate-x-[3px]'
              }`}
            >
              {accessToggleBusy ? (
                <CubeLoader variant="compact" size={12} />
              ) : certificateAccess.enabled ? (
                'ON'
              ) : (
                'OFF'
              )}
            </span>
          </button>
        </div>
      </div>

      {/* Certificate KPIs */}
      <div className="metrics-grid">
        <AdminStatCard
          label="Total Teams"
          value={teams.length}
          sub="Registered expo teams"
          icon={Users}
        />
        <AdminStatCard
          label="Released Teams"
          value={approvedTeams.length}
          sub="Enabled in Student Portal"
          icon={CheckCircle2}
          onClick={() => {
            setSubTab('distribution');
            setStatusFilter('RELEASED');
          }}
        />
        <AdminStatCard
          label="Pending Release"
          value={pendingTeamsCount}
          sub="Withheld until approved"
          icon={Award}
          onClick={() => {
            setSubTab('distribution');
            setStatusFilter('PENDING');
          }}
        />
        <AdminStatCard
          label="Eligible Students"
          value={eligibleStudentsCount}
          sub="Students in released teams"
          icon={Users}
        />
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <TabGroup
          ariaLabel="Certificate management sections"
          activeId={subTab}
          onChange={(id) => setSubTab(id as CertSubTab)}
          tabs={[
            { id: 'distribution', label: `Release & Distribution (${teams.length})` },
            {
              id: 'designer',
              label: isDirty ? 'Template Designer (Unsaved)' : 'Template Designer & Preview',
            },
          ]}
        />
      </div>

      {/* TAB 1: RELEASE & DISTRIBUTION */}
      {subTab === 'distribution' && (
        <div className="space-y-4">
          <AdminFilterBar
            search={query}
            onSearchChange={setQuery}
            searchPlaceholder="Search team name, ID, project, or room..."
            searchAriaLabel="Search teams for certificate distribution"
            resultCount={filteredTeams.length}
            totalCount={teams.length}
            unitLabel="teams"
            hasActiveFilters={hasActiveFilters}
            onResetFilters={resetFilters}
            filters={
              <>
                <select
                  aria-label="Filter certificates by department"
                  value={deptFilter}
                  onChange={(e) => setDeptFilter(e.target.value)}
                  className={selectClass}
                >
                  <option value="ALL">All Departments</option>
                  {departments.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Filter certificates by semester"
                  value={semFilter}
                  onChange={(e) => setSemFilter(e.target.value)}
                  className={selectClass}
                >
                  <option value="ALL">All Semesters</option>
                  {semestersList.map((s) => (
                    <option key={s} value={String(s)}>
                      Sem {s}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Filter certificates by subject"
                  value={subjFilter}
                  onChange={(e) => setSubjFilter(e.target.value)}
                  className={selectClass}
                >
                  <option value="ALL">All Subjects</option>
                  {subjectsList.map((sub) => (
                    <option key={sub} value={sub}>
                      {sub}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Filter certificates by room"
                  value={roomFilter}
                  onChange={(e) => setRoomFilter(e.target.value)}
                  className={selectClass}
                >
                  <option value="ALL">All Rooms</option>
                  {roomsList.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Filter by release status"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as CertStatusFilter)}
                  className={selectClass}
                >
                  <option value="ALL">All Statuses</option>
                  <option value="RELEASED">Released Only</option>
                  <option value="PENDING">Pending Only</option>
                </select>
              </>
            }
          />

          {/* Selection & Bulk Action Controls */}
          <Card padding="sm" className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <Button
                size="sm"
                variant="outline"
                disabled={pagedTeams.length === 0}
                onClick={() => {
                  const next = new Set(selectedIds);
                  pagedTeams.forEach((t) => next.add(t.id));
                  setSelectedIds(next);
                }}
              >
                Select Page ({pagedTeams.length})
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={filteredTeams.length === 0}
                onClick={() => setSelectedIds(new Set(filteredTeams.map((t) => t.id)))}
              >
                Select All Matching ({filteredTeams.length})
              </Button>
              {selectedIds.size > 0 && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setSelectedIds(new Set())}
                >
                  Clear ({selectedIds.size})
                </Button>
              )}
            </div>

            {selectedIds.size > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-[var(--text-muted)] tabular-nums">
                  {selectedTeams.length} team(s) · {selectedStudentsCount} student(s)
                </span>
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => setBulkAction('release')}
                >
                  Release Selected
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setBulkAction('withhold')}
                >
                  Withhold Selected
                </Button>
              </div>
            )}
          </Card>

          {filteredTeams.length === 0 ? (
            <EmptyState
              title="No matching teams"
              description="Reset filters to view certificate release controls for all registered teams."
              actionLabel="Reset Filters"
              onAction={resetFilters}
            />
          ) : (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {pagedTeams.map((t) => {
                  const isSelected = selectedIds.has(t.id);
                  return (
                    <div
                      key={t.id}
                      className={`navy-card p-4 rounded-[var(--radius-md)] border transition-colors flex flex-col justify-between gap-3 ${
                        t.certificateApproved
                          ? 'border-[rgba(255,212,71,0.58)] shadow-[var(--shadow-card)]'
                          : 'border-[var(--border-default)]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <label className="flex items-start gap-2.5 min-w-0 cursor-pointer flex-1">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            aria-label={`Select ${t.teamName}`}
                            onChange={() =>
                              setSelectedIds((prev) => {
                                const next = new Set(prev);
                                if (next.has(t.id)) next.delete(t.id);
                                else next.add(t.id);
                                return next;
                              })
                            }
                            className="mt-1 accent-[var(--accent)] shrink-0"
                          />
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-[var(--text-primary)] truncate">
                              {t.teamName}
                            </p>
                            <p className="type-caption truncate">{t.projectTitle}</p>
                            <p className="text-[11px] font-mono text-[var(--text-subtle)] mt-1 tabular-nums">
                              {t.teamCode} · {t.department}-{t.section}
                              {t.semester ? ` · Sem ${t.semester}` : ''}
                              {t.subjectCode ? ` · ${t.subjectCode}` : ''} ·{' '}
                              {t.roomNo || 'No Room'} · {t.members.length} members
                            </p>
                          </div>
                        </label>

                        <button
                          type="button"
                          disabled={togglingCertId === t.id}
                          aria-pressed={t.certificateApproved}
                          onClick={() => void toggleTeam(t)}
                          className="inline-flex items-center gap-1.5 min-h-[32px] px-2.5 py-1 rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-interactive)] cursor-pointer disabled:opacity-50 shrink-0"
                        >
                          {togglingCertId === t.id ? (
                            <CubeLoader variant="compact" size={14} />
                          ) : t.certificateApproved ? (
                            <CheckSquare className="w-4 h-4 theme-accent-text" aria-hidden="true" />
                          ) : (
                            <Square className="w-4 h-4 text-[var(--text-subtle)]" aria-hidden="true" />
                          )}
                          <span className="text-xs font-medium text-[var(--text-primary)]">
                            {t.certificateApproved ? 'Released' : 'Pending'}
                          </span>
                        </button>
                      </div>

                      {t.members.length > 0 && (
                        <div className="pt-2.5 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="text-[var(--text-subtle)] tabular-nums">
                            {t.presentCount}/{t.members.length} present
                          </span>
                          {t.certificateApproved && (
                            <button
                              type="button"
                              disabled={leaderPdfTeamId === t.id}
                              onClick={() => {
                                if (leaderPdfTeamId) return;
                                setLeaderPdfTeamId(t.id);
                                void downloadStudentCertificatePdf(
                                  t.members[0],
                                  t,
                                  savedSettings ?? settings,
                                )
                                  .then(() => onToast('success', `Generated leader certificate for ${t.teamName}.`))
                                  .catch(() => onToast('error', 'Failed to generate leader certificate PDF.'))
                                  .finally(() => setLeaderPdfTeamId(null));
                              }}
                              className="inline-flex items-center gap-1 text-xs theme-accent-text hover:underline cursor-pointer disabled:opacity-60"
                            >
                              {leaderPdfTeamId === t.id ? (
                                <CubeLoader variant="compact" size={13} label="Generating certificate..." />
                              ) : (
                                <>
                                  <Download className="w-3 h-3" aria-hidden="true" />
                                  Leader PDF
                                </>
                              )}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <AdminPagination
                page={page}
                pageSize={pageSize}
                totalItems={filteredTeams.length}
                onPageChange={setPage}
                onPageSizeChange={setPageSize}
              />
            </>
          )}
        </div>
      )}

      {/* TAB 2: TEMPLATE DESIGNER & LIVE PREVIEW */}
      {subTab === 'designer' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Left Panel: Configuration Form */}
          <form
            onSubmit={handleSaveSettings}
            className="xl:col-span-6 rounded-[var(--radius-lg)] theme-surface p-5 sm:p-6 space-y-5"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="type-card-title">Template Content &amp; Signatories</h3>
                <p className="type-caption mt-0.5">
                  Configure certificate copy, background image, and up to 3 PDF signatories.
                </p>
              </div>
              {isDirty && <Badge variant="warning">Unsaved Changes</Badge>}
            </div>

            {assetError && <Alert variant="error">{assetError}</Alert>}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Club Name">
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={100}
                  value={settings.clubName}
                  onChange={(e) => setSettings({ ...settings, clubName: e.target.value })}
                  className={inputClass}
                />
              </Field>
              <Field label="Event Name">
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={120}
                  value={settings.eventName}
                  onChange={(e) => setSettings({ ...settings, eventName: e.target.value })}
                  className={inputClass}
                />
              </Field>
            </div>

            <Field label="Issuer Subtitle">
              <input
                type="text"
                required
                minLength={2}
                maxLength={160}
                value={settings.issuerLine}
                onChange={(e) => setSettings({ ...settings, issuerLine: e.target.value })}
                className={inputClass}
              />
            </Field>

            <Field label="Certificate Body Text" hint={`${settings.bodyText.length}/400`}>
              <textarea
                rows={3}
                required
                minLength={5}
                maxLength={400}
                value={settings.bodyText}
                onChange={(e) => setSettings({ ...settings, bodyText: e.target.value })}
                className={inputClass}
              />
            </Field>

            {/* Background Image Asset */}
            <div className="p-4 rounded-[var(--radius-md)] theme-canvas-subtle border border-[var(--border-subtle)] space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ImageIcon className="w-4 h-4 theme-accent-text shrink-0" aria-hidden="true" />
                  <span className="text-xs font-semibold text-[var(--text-primary)]">
                    Custom Background Image (Optional)
                  </span>
                </div>
                {settings.backgroundDataUrl && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setSettings({ ...settings, backgroundDataUrl: '' })}
                  >
                    Restore Default Frame
                  </Button>
                )}
              </div>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                aria-label="Upload certificate background image"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (!f) return;
                  const err = validateCertificateImageFile(f, 'background');
                  if (err) {
                    setAssetError(err);
                    onToast('error', err);
                    return;
                  }
                  try {
                    const url = await readFileAsDataUrl(f);
                    setAssetError(null);
                    setSettings({ ...settings, backgroundDataUrl: url });
                  } catch (readErr) {
                    const msg =
                      readErr instanceof Error ? readErr.message : 'Unable to read image.';
                    setAssetError(msg);
                    onToast('error', msg);
                  }
                }}
                className="w-full min-w-0 max-w-full overflow-hidden text-xs text-[var(--text-muted)] file:mr-3 file:py-1.5 file:px-3 file:rounded-[var(--radius-sm)] file:border file:border-[var(--border-subtle)] file:bg-[var(--bg-interactive)] file:text-[var(--text-primary)] cursor-pointer"
              />
              <p className="text-[11px] text-[var(--text-subtle)]">
                PNG, JPG, or WebP up to 2 MB (recommended A4 landscape 1754×1240px).
              </p>
            </div>

            {/* Signatories */}
            <div className="space-y-3 pt-2 border-t border-[var(--border-subtle)]">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h4 className="type-card-title text-sm">
                    Signatories ({Math.min(3, settings.signatories.length)}/3)
                  </h4>
                  <p className="text-[11px] text-[var(--text-subtle)]">
                    Transparent PNG signatures under 550 KB render cleanly on PDFs.
                  </p>
                </div>
                {settings.signatories.length < 3 && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      setSettings({
                        ...settings,
                        signatories: [
                          ...settings.signatories,
                          {
                            id: `sig_${Date.now()}`,
                            name: '',
                            title: 'Coordinator',
                            organization: settings.clubName,
                          },
                        ],
                      })
                    }
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    Add Signatory
                  </Button>
                )}
              </div>

              <div className="space-y-3">
                {settings.signatories.slice(0, 3).map((sig, i) => (
                  <div
                    key={sig.id || i}
                    className="p-4 rounded-[var(--radius-md)] theme-canvas-subtle border border-[var(--border-subtle)] space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-mono uppercase tracking-wider text-[var(--text-subtle)]">
                        Signatory {i + 1}
                      </span>
                      {settings.signatories.length > 1 && (
                        <button
                          type="button"
                          aria-label={`Remove signatory ${i + 1}`}
                          onClick={() =>
                            setSettings({
                              ...settings,
                              signatories: settings.signatories.filter((_, idx) => idx !== i),
                            })
                          }
                          className="text-[var(--status-danger-text)] hover:opacity-80 cursor-pointer p-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>

                    <input
                      className={inputClass}
                      required
                      minLength={2}
                      maxLength={100}
                      placeholder="Full Name"
                      aria-label={`Signatory ${i + 1} name`}
                      value={sig.name}
                      onChange={(e) => updateSig(i, { name: e.target.value })}
                    />

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        className={inputClass}
                        required
                        minLength={2}
                        maxLength={100}
                        placeholder="Title / Designation"
                        aria-label={`Signatory ${i + 1} title`}
                        value={sig.title}
                        onChange={(e) => updateSig(i, { title: e.target.value })}
                      />
                      <input
                        className={inputClass}
                        maxLength={100}
                        placeholder="Organization"
                        aria-label={`Signatory ${i + 1} organization`}
                        value={sig.organization}
                        onChange={(e) => updateSig(i, { organization: e.target.value })}
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        aria-label={`Signatory ${i + 1} signature image`}
                        onChange={async (e) => {
                          const f = e.target.files?.[0];
                          e.target.value = '';
                          if (!f) return;
                          const err = validateCertificateImageFile(f, 'signature');
                          if (err) {
                            setAssetError(err);
                            onToast('error', err);
                            return;
                          }
                          try {
                            const url = await readFileAsDataUrl(f);
                            setAssetError(null);
                            updateSig(i, { signatureDataUrl: url });
                          } catch (readErr) {
                            const msg =
                              readErr instanceof Error ? readErr.message : 'Unable to read signature.';
                            setAssetError(msg);
                            onToast('error', msg);
                          }
                        }}
                        className="w-full min-w-0 max-w-full overflow-hidden text-[11px] text-[var(--text-muted)] file:mr-2 file:py-1 file:px-2 file:rounded-[var(--radius-xs)] file:border file:border-[var(--border-subtle)] file:bg-[var(--bg-interactive)] file:text-[var(--text-primary)] cursor-pointer"
                      />
                      {sig.signatureDataUrl && (
                        <button
                          type="button"
                          onClick={() => updateSig(i, { signatureDataUrl: undefined })}
                          className="text-xs text-[var(--status-danger-text)] hover:underline cursor-pointer"
                        >
                          Remove Signature
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[var(--border-subtle)]">
              <Button
                variant="outline"
                disabled={!isDirty || saving}
                onClick={() => {
                  if (savedSettings) {
                    setSettings(savedSettings);
                    setAssetError(null);
                  }
                }}
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                Reset Unsaved
              </Button>
              <Button type="submit" variant="primary" loading={saving} disabled={!isDirty && !saving}>
                {saving ? 'Saving Template...' : 'Save Template'}
              </Button>
            </div>
          </form>

          {/* Right Panel: Sticky Live Accurate Preview */}
          <Card padding="md" className="xl:col-span-6 xl:sticky xl:top-2">
            <CertificatePreview
              settings={settings}
              sampleTeam={approvedTeams[0] ?? teams[0]}
            />
          </Card>
        </div>
      )}

      {/* Bulk Release / Withhold Confirmation */}
      <ConfirmDialog
        open={Boolean(bulkAction)}
        onClose={() => !bulkBusy && setBulkAction(null)}
        onConfirm={handleBulkConfirm}
        busy={bulkBusy}
        title={
          bulkAction === 'release'
            ? `Release certificates for ${selectedTeams.length} team(s)?`
            : `Withhold certificates for ${selectedTeams.length} team(s)?`
        }
        description={
          bulkAction === 'release'
            ? `This will enable certificate downloads in the Student Portal for ${selectedTeams.length} selected team(s) covering ${selectedStudentsCount} student(s).`
            : `This will withhold certificate access in the Student Portal for ${selectedTeams.length} selected team(s) (${selectedStudentsCount} student(s)).`
        }
        confirmLabel={bulkAction === 'release' ? 'Release Certificates' : 'Withhold Certificates'}
      />

      {/* Disable Global Student Certificate Access Confirmation */}
      <ConfirmDialog
        open={disableAccessConfirmOpen}
        onClose={() => !accessToggleBusy && setDisableAccessConfirmOpen(false)}
        onConfirm={() => void commitCertificateAccess(false)}
        busy={accessToggleBusy}
        title="Disable Student Certificate Access?"
        description="This will immediately pause individual PDF and bulk ZIP downloads across the Student Portal. Existing released certificates, certificate IDs, evaluations, and student records remain preserved."
        confirmLabel="Disable Access"
      />
    </div>
  );
};
