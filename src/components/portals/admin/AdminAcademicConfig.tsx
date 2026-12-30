import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Building2,
  Edit2,
  GraduationCap,
  Layers,
  Link2,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { apiFetch } from '../../../lib/api.ts';
import { broadcastPortalSync } from '../../../lib/portalSync.ts';
import {
  formatAcademicYearLabel,
  type AcademicDepartment,
  type AcademicOffering,
  type AcademicSubject,
} from '../../../shared/academicConfig.ts';
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  Field,
  Modal,
  inputClass,
  selectClass,
} from '../../ui/Primitives.tsx';
import { SkeletonStatGrid, SkeletonTable } from '../../ui/loaders/index.ts';
import { AdminFilterBar, AdminPageHeader, AdminStatCard } from './AdminShared.tsx';
import type { AdminNavigationHint } from './adminUtils.ts';

interface AcademicOfferingRow extends AcademicOffering {
  departmentName: string;
  teamCount: number;
}

interface AcademicConfigResponse {
  departments: AcademicDepartment[];
  subjects: AcademicSubject[];
  offerings: AcademicOfferingRow[];
  summary: {
    departmentsCount: number;
    activeDepartmentsCount: number;
    academicYearsCount: number;
    semestersCount: number;
    uniqueSubjectsCount: number;
    offeringsCount: number;
    activeOfferingsCount: number;
    ambiguousTeamsCount: number;
  };
}

export const AdminAcademicConfig: React.FC<{
  navigationHint?: AdminNavigationHint | null;
  onClearHint?: () => void;
  onToast: (type: 'success' | 'error', message: string) => void;
}> = ({ onToast }) => {
  const [data, setData] = useState<AcademicConfigResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filters
  const [query, setQuery] = useState('');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [yearFilter, setYearFilter] = useState('ALL');
  const [semFilter, setSemFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'DISABLED'>('ALL');

  // Modals
  const [deptModalOpen, setDeptModalOpen] = useState(false);
  const [deptCode, setDeptCode] = useState('');
  const [deptName, setDeptName] = useState('');
  const [deptBusy, setDeptBusy] = useState(false);

  const [subjModalOpen, setSubjModalOpen] = useState(false);
  const [subjCode, setSubjCode] = useState('');
  const [subjName, setSubjName] = useState('');
  const [subjBusy, setSubjBusy] = useState(false);

  const [editSubjTarget, setEditSubjTarget] = useState<AcademicSubject | null>(null);
  const [editSubjName, setEditSubjName] = useState('');
  const [editSubjBusy, setEditSubjBusy] = useState(false);

  const [assocModalOpen, setAssocModalOpen] = useState(false);
  const [assocDept, setAssocDept] = useState('');
  const [assocSem, setAssocSem] = useState('1');
  const [assocSubj, setAssocSubj] = useState('');
  const [assocBusy, setAssocBusy] = useState(false);

  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AcademicOfferingRow | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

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
      const res = await apiFetch<AcademicConfigResponse>('/api/admin/academic-config', {
        signal: controller.signal,
      });
      if (!controller.signal.aborted) {
        setData(res);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      const msg = err instanceof Error ? err.message : 'Unable to load academic configuration.';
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
    return () => controllerRef.current?.abort();
  }, [load]);

  const filteredOfferings = useMemo(() => {
    if (!data) return [];
    const q = query.trim().toLowerCase();
    return data.offerings.filter((o) => {
      if (deptFilter !== 'ALL' && o.departmentCode !== deptFilter) return false;
      if (yearFilter !== 'ALL' && String(o.academicYear) !== yearFilter) return false;
      if (semFilter !== 'ALL' && String(o.semester) !== semFilter) return false;
      if (statusFilter === 'ACTIVE' && !o.isActive) return false;
      if (statusFilter === 'DISABLED' && o.isActive) return false;
      if (!q) return true;
      return (
        o.departmentCode.toLowerCase().includes(q) ||
        o.departmentName.toLowerCase().includes(q) ||
        o.subjectCode.toLowerCase().includes(q) ||
        (o.subjectName ?? '').toLowerCase().includes(q) ||
        o.id.toLowerCase().includes(q)
      );
    });
  }, [data, query, deptFilter, yearFilter, semFilter, statusFilter]);

  const hasActiveFilters =
    query.trim() !== '' ||
    deptFilter !== 'ALL' ||
    yearFilter !== 'ALL' ||
    semFilter !== 'ALL' ||
    statusFilter !== 'ALL';

  const resetFilters = () => {
    setQuery('');
    setDeptFilter('ALL');
    setYearFilter('ALL');
    setSemFilter('ALL');
    setStatusFilter('ALL');
  };

  const handleAddDepartment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (deptBusy) return;
    setDeptBusy(true);
    try {
      const res = await apiFetch<AcademicConfigResponse>('/api/admin/academic-config/departments', {
        method: 'POST',
        body: JSON.stringify({ code: deptCode, name: deptName }),
      });
      setData(res);
      setDeptModalOpen(false);
      setDeptCode('');
      setDeptName('');
      broadcastPortalSync({ type: 'academic_config_updated', at: Date.now() });
      onToast('success', 'Department added to academic configuration.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to add department.');
    } finally {
      setDeptBusy(false);
    }
  };

  const handleAddSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (subjBusy) return;
    setSubjBusy(true);
    try {
      const res = await apiFetch<AcademicConfigResponse>('/api/admin/academic-config/subjects', {
        method: 'POST',
        body: JSON.stringify({ code: subjCode, name: subjName }),
      });
      setData(res);
      setSubjModalOpen(false);
      setSubjCode('');
      setSubjName('');
      broadcastPortalSync({ type: 'academic_config_updated', at: Date.now() });
      onToast('success', 'Subject added to academic master list.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to add subject.');
    } finally {
      setSubjBusy(false);
    }
  };

  const handleSaveSubjectEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editSubjTarget || editSubjBusy) return;
    setEditSubjBusy(true);
    try {
      const res = await apiFetch<AcademicConfigResponse>(
        `/api/admin/academic-config/subjects/${encodeURIComponent(editSubjTarget.code)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ name: editSubjName }),
        },
      );
      setData(res);
      setEditSubjTarget(null);
      broadcastPortalSync({ type: 'academic_config_updated', at: Date.now() });
      onToast('success', `Updated subject name for ${editSubjTarget.code}.`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to update subject.');
    } finally {
      setEditSubjBusy(false);
    }
  };

  const handleAssociateOffering = async (e: React.FormEvent) => {
    e.preventDefault();
    if (assocBusy || !assocDept || !assocSubj) return;
    setAssocBusy(true);
    try {
      const res = await apiFetch<AcademicConfigResponse>('/api/admin/academic-config/offerings', {
        method: 'POST',
        body: JSON.stringify({
          departmentCode: assocDept,
          semester: Number(assocSem),
          subjectCode: assocSubj,
          isActive: true,
        }),
      });
      setData(res);
      setAssocModalOpen(false);
      broadcastPortalSync({ type: 'academic_config_updated', at: Date.now() });
      onToast('success', `Associated ${assocDept} Semester ${assocSem} — ${assocSubj}.`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to save combination.');
    } finally {
      setAssocBusy(false);
    }
  };

  const handleToggleOffering = async (row: AcademicOfferingRow) => {
    if (togglingId === row.id) return;
    setTogglingId(row.id);
    try {
      const res = await apiFetch<AcademicConfigResponse>(
        `/api/admin/academic-config/offerings/${encodeURIComponent(row.id)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ isActive: !row.isActive }),
        },
      );
      setData(res);
      broadcastPortalSync({ type: 'academic_config_updated', at: Date.now() });
      onToast(
        'success',
        `${row.id} ${!row.isActive ? 'enabled' : 'disabled'}. Existing records remain preserved.`,
      );
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Could not toggle configuration.');
    } finally {
      setTogglingId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleteBusy) return;
    setDeleteBusy(true);
    try {
      const res = await apiFetch<AcademicConfigResponse>(
        `/api/admin/academic-config/offerings/${encodeURIComponent(deleteTarget.id)}`,
        { method: 'DELETE' },
      );
      setData(res);
      setDeleteTarget(null);
      broadcastPortalSync({ type: 'academic_config_updated', at: Date.now() });
      onToast('success', 'Academic combination deleted.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Cannot delete combination.');
    } finally {
      setDeleteBusy(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <SkeletonStatGrid count={4} />
        <SkeletonTable
          columns={['Department', 'Year', 'Semester', 'Subject Code', 'Subject', 'Teams', 'Status', 'Actions']}
          rows={8}
        />
      </div>
    );
  }

  if (loadError || !data) {
    return (
      <Card padding="lg" className="space-y-4">
        <Alert variant="error">{loadError || 'Unable to load academic configuration.'}</Alert>
        <Button variant="secondary" onClick={() => void load()}>
          <RefreshCw className="w-4 h-4" />
          Retry
        </Button>
      </Card>
    );
  }

  const subjectByCode = new Map(data.subjects.map((s) => [s.code.toUpperCase(), s]));
  const availableSemesters = Array.from(new Set(data.offerings.map((o) => o.semester))).sort(
    (a, b) => a - b,
  );

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Academic Configuration"
        description="Centralized Department → Academic Year → Semester → Subject hierarchy used across registrations, rooms, judges, rankings, and certificates."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setDeptModalOpen(true)}
            >
              <Plus className="w-4 h-4" />
              Add Department
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setSubjModalOpen(true)}
            >
              <BookOpen className="w-4 h-4" />
              Add Subject
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                setAssocDept(data.departments[0]?.code ?? '');
                setAssocSubj(data.subjects[0]?.code ?? '');
                setAssocModalOpen(true);
              }}
            >
              <Link2 className="w-4 h-4" />
              Map Dept–Sem–Subject
            </Button>
          </div>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <AdminStatCard
          label="Active Departments"
          value={data.summary.activeDepartmentsCount}
          sub={`${data.summary.academicYearsCount} academic years · Sems ${availableSemesters.join(', ')}`}
          icon={Building2}
        />
        <AdminStatCard
          label="Unique Subjects"
          value={data.summary.uniqueSubjectsCount}
          sub="Shared subjects stay code-locked"
          icon={BookOpen}
        />
        <AdminStatCard
          label="Active Combinations"
          value={data.summary.activeOfferingsCount}
          sub={`${data.summary.offeringsCount} total configured offerings`}
          icon={Layers}
        />
        <AdminStatCard
          label="Legacy Flagged Teams"
          value={data.summary.ambiguousTeamsCount}
          sub="Teams needing academic mapping"
          icon={AlertTriangle}
        />
      </div>

      {data.summary.ambiguousTeamsCount > 0 && (
        <Alert variant="warning">
          <strong>{data.summary.ambiguousTeamsCount} legacy team(s)</strong> currently carry an
          unmapped or placeholder subject (e.g. &ldquo;Project Expo&rdquo;). Edit them under{' '}
          <strong>Teams &amp; QRs</strong> to assign an official Department, Semester, and Subject
          before running automatic room allocation.
        </Alert>
      )}

      <AdminFilterBar
        search={query}
        onSearchChange={setQuery}
        searchPlaceholder="Search department, subject code, subject name, or ID…"
        searchAriaLabel="Search academic combinations"
        resultCount={filteredOfferings.length}
        totalCount={data.offerings.length}
        unitLabel="combinations"
        hasActiveFilters={hasActiveFilters}
        onResetFilters={resetFilters}
        filters={
          <>
            <select
              aria-label="Filter by Department"
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              className={`${selectClass} sm:w-40`}
            >
              <option value="ALL">All Departments</option>
              {data.departments.map((d) => (
                <option key={d.code} value={d.code}>
                  {d.code} — {d.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by Academic Year"
              value={yearFilter}
              onChange={(e) => setYearFilter(e.target.value)}
              className={`${selectClass} sm:w-36`}
            >
              <option value="ALL">All Years</option>
              {[1, 2, 3, 4].map((yr) => (
                <option key={yr} value={String(yr)}>
                  {formatAcademicYearLabel(yr)}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by Semester"
              value={semFilter}
              onChange={(e) => setSemFilter(e.target.value)}
              className={`${selectClass} sm:w-36`}
            >
              <option value="ALL">All Semesters</option>
              {availableSemesters.map((sem) => (
                <option key={sem} value={String(sem)}>
                  Semester {sem}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by Status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'ALL' | 'ACTIVE' | 'DISABLED')}
              className={`${selectClass} sm:w-36`}
            >
              <option value="ALL">All Statuses</option>
              <option value="ACTIVE">Active Only</option>
              <option value="DISABLED">Disabled Only</option>
            </select>
          </>
        }
      />

      {filteredOfferings.length === 0 ? (
        <Card padding="lg">
          <EmptyState
            icon={<GraduationCap className="w-8 h-8" aria-hidden="true" />}
            title="No academic combinations match"
            description="Adjust your department, year, semester, or search filters, or map a new combination."
            actionLabel={hasActiveFilters ? 'Clear Filters' : undefined}
            onAction={hasActiveFilters ? resetFilters : undefined}
          />
        </Card>
      ) : (
        <>
          <Card padding="none" className="hidden md:block overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#344B73] bg-[#1F304D] text-[11px] font-semibold uppercase tracking-wider text-[#B0BDD1]">
                    <th className="py-3.5 px-4">Department</th>
                    <th className="py-3.5 px-4">Year</th>
                    <th className="py-3.5 px-4">Semester</th>
                    <th className="py-3.5 px-4">Subject Code</th>
                    <th className="py-3.5 px-4">Subject</th>
                    <th className="py-3.5 px-4 text-center">Teams</th>
                    <th className="py-3.5 px-4">Status</th>
                    <th className="py-3.5 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#344B73]/60 text-sm">
                  {filteredOfferings.map((row) => {
                    const subj = subjectByCode.get(row.subjectCode.toUpperCase());
                    return (
                      <tr
                        key={row.id}
                        className="hover:bg-[#2F446A]/50 transition-colors"
                      >
                        <td className="py-3.5 px-4">
                          <div className="font-bold text-white">{row.departmentCode}</div>
                          <div className="text-xs text-[#B0BDD1] truncate max-w-[180px]">
                            {row.departmentName}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-[#D0DDEE]">
                          {formatAcademicYearLabel(row.academicYear)}
                        </td>
                        <td className="py-3.5 px-4 text-[#D0DDEE] font-medium">
                          Semester {row.semester}
                        </td>
                        <td className="py-3.5 px-4">
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-md bg-[#1F304D] border border-[#3C5682] font-mono text-xs font-bold text-[#FFD447]">
                            {row.subjectCode}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-white font-medium">
                          {row.subjectName || row.subjectCode}
                        </td>
                        <td className="py-3.5 px-4 text-center font-semibold text-white">
                          {row.teamCount}
                        </td>
                        <td className="py-3.5 px-4">
                          <Badge variant={row.isActive ? 'success' : 'neutral'}>
                            {row.isActive ? 'Active' : 'Disabled'}
                          </Badge>
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <Button
                              size="sm"
                              variant="ghost"
                              title={`Edit ${row.subjectCode} subject name`}
                              onClick={() => {
                                if (subj) {
                                  setEditSubjTarget(subj);
                                  setEditSubjName(subj.name);
                                }
                              }}
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                              Edit Name
                            </Button>
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={togglingId === row.id}
                              onClick={() => void handleToggleOffering(row)}
                            >
                              {row.isActive ? 'Disable' : 'Enable'}
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={row.teamCount > 0}
                              title={
                                row.teamCount > 0
                                  ? `Referenced by ${row.teamCount} team(s) — disable instead`
                                  : 'Remove combination'
                              }
                              onClick={() => setDeleteTarget(row)}
                            >
                              <Trash2 className="w-3.5 h-3.5 text-rose-300" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>

          {/* Mobile Responsive Cards */}
          <div className="grid grid-cols-1 gap-3 md:hidden">
            {filteredOfferings.map((row) => {
              const subj = subjectByCode.get(row.subjectCode.toUpperCase());
              return (
                <Card key={row.id} padding="sm" className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-white text-sm">{row.departmentCode}</span>
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#1F304D] border border-[#3C5682] font-mono text-xs font-bold text-[#FFD447]">
                          {row.subjectCode}
                        </span>
                        <Badge variant={row.isActive ? 'success' : 'neutral'}>
                          {row.isActive ? 'Active' : 'Disabled'}
                        </Badge>
                      </div>
                      <p className="text-sm font-medium text-white break-words">
                        {row.subjectName || row.subjectCode}
                      </p>
                      <p className="text-xs text-[#B0BDD1]">
                        {formatAcademicYearLabel(row.academicYear)} · Semester {row.semester} · {row.teamCount} team{row.teamCount === 1 ? '' : 's'}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#32466A]">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        if (subj) {
                          setEditSubjTarget(subj);
                          setEditSubjName(subj.name);
                        }
                      }}
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                      Edit Name
                    </Button>
                    <div className="flex items-center gap-2">
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={togglingId === row.id}
                        onClick={() => void handleToggleOffering(row)}
                      >
                        {row.isActive ? 'Disable' : 'Enable'}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={row.teamCount > 0}
                        aria-label={`Remove ${row.id}`}
                        onClick={() => setDeleteTarget(row)}
                      >
                        <Trash2 className="w-4 h-4 text-rose-300" />
                      </Button>
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        </>
      )}

      {/* Add Department Modal */}
      <Modal
        open={deptModalOpen}
        onClose={() => setDeptModalOpen(false)}
        title="Add Academic Department"
        subtitle="Department codes stay normalized across registrations, allocations, and rankings."
      >
        <form onSubmit={handleAddDepartment} className="space-y-4">
          <Field label="Department Code">
            <input
              type="text"
              required
              maxLength={16}
              value={deptCode}
              onChange={(e) => setDeptCode(e.target.value.toUpperCase())}
              className={inputClass}
              placeholder="e.g. CSE, AML, EC, DSA"
            />
          </Field>
          <Field label="Department Name">
            <input
              type="text"
              required
              maxLength={120}
              value={deptName}
              onChange={(e) => setDeptName(e.target.value)}
              className={inputClass}
              placeholder="e.g. Computer Science Engineering"
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setDeptModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={deptBusy}>
              {deptBusy ? 'Saving…' : 'Save Department'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Add Subject Modal */}
      <Modal
        open={subjModalOpen}
        onClose={() => setSubjModalOpen(false)}
        title="Add Academic Subject"
        subtitle="Subjects can be shared across multiple departments and semesters."
      >
        <form onSubmit={handleAddSubject} className="space-y-4">
          <Field label="Subject Code">
            <input
              type="text"
              required
              maxLength={20}
              value={subjCode}
              onChange={(e) => setSubjCode(e.target.value.toUpperCase())}
              className={inputClass}
              placeholder="e.g. DBMS, ML, DTI"
            />
          </Field>
          <Field label="Official Subject Name">
            <input
              type="text"
              required
              maxLength={120}
              value={subjName}
              onChange={(e) => setSubjName(e.target.value)}
              className={inputClass}
              placeholder="e.g. Database Management Systems"
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setSubjModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={subjBusy}>
              {subjBusy ? 'Saving…' : 'Save Subject'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Edit Subject Display Name Modal */}
      <Modal
        open={Boolean(editSubjTarget)}
        onClose={() => setEditSubjTarget(null)}
        title={editSubjTarget ? `Rename Subject (${editSubjTarget.code})` : 'Rename Subject'}
        subtitle="Updates display terminology everywhere while preserving the immutable subject code."
      >
        <form onSubmit={handleSaveSubjectEdit} className="space-y-4">
          <Field label="Official Display Name">
            <input
              type="text"
              required
              maxLength={120}
              value={editSubjName}
              onChange={(e) => setEditSubjName(e.target.value)}
              className={inputClass}
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setEditSubjTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" disabled={editSubjBusy}>
              {editSubjBusy ? 'Updating…' : 'Save Name'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Associate Dept + Sem + Subject Modal */}
      <Modal
        open={assocModalOpen}
        onClose={() => setAssocModalOpen(false)}
        title="Associate Subject to Department & Semester"
        subtitle="Creates or reactivates an official Department → Semester → Subject offering."
      >
        <form onSubmit={handleAssociateOffering} className="space-y-4">
          <Field label="Department">
            <select
              value={assocDept}
              onChange={(e) => setAssocDept(e.target.value)}
              className={selectClass}
              required
            >
              {data.departments.map((d) => (
                <option key={d.code} value={d.code}>
                  {d.code} — {d.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Semester">
            <select
              value={assocSem}
              onChange={(e) => setAssocSem(e.target.value)}
              className={selectClass}
              required
            >
              {[1, 2, 3, 4, 5, 6, 7, 8].map((sem) => (
                <option key={sem} value={String(sem)}>
                  Semester {sem} ({formatAcademicYearLabel(Math.ceil(sem / 2))})
                </option>
              ))}
            </select>
          </Field>
          <Field label="Subject">
            <select
              value={assocSubj}
              onChange={(e) => setAssocSubj(e.target.value)}
              className={selectClass}
              required
            >
              {data.subjects.map((s) => (
                <option key={s.code} value={s.code}>
                  {s.code} — {s.name}
                </option>
              ))}
            </select>
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setAssocModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={assocBusy}>
              {assocBusy ? 'Saving…' : 'Associate Offering'}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void handleConfirmDelete()}
        busy={deleteBusy}
        title="Remove Academic Combination?"
        description={
          deleteTarget
            ? `Remove ${deleteTarget.departmentCode} · Semester ${deleteTarget.semester} · ${deleteTarget.subjectCode}? This action is only allowed when zero teams reference this combination.`
            : ''
        }
        confirmLabel="Remove"
      />
    </div>
  );
};
