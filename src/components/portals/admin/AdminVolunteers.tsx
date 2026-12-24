import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  Edit2,
  Eye,
  FileSpreadsheet,
  Mail,
  Phone,
  RefreshCw,
  ScanLine,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
  UserCheck,
  UserPlus,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '../../../lib/api.ts';
import {
  downloadVolunteerImportTemplate,
  exportToExcel,
} from '../../../lib/excelUtils.ts';
import type { AttendancePdfRow } from '../../../lib/pdfUtils.ts';
import type { RawGenericSheetRow, VolunteerImportHeader } from '../../../shared/excelSchemas.ts';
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
import {
  FileSpreadsheetLoader,
  SkeletonCardGrid,
  SkeletonStatGrid,
} from '../../ui/loaders/index.ts';
import { AdminFilterBar, AdminPageHeader, AdminStatCard } from './AdminShared.tsx';
import { DirectoryImportModal } from './DirectoryImportModal.tsx';
import {
  getAccountStatusDisplay,
  type AdminNavigationHint,
  type VolunteerItem,
} from './adminUtils.ts';

type StatusFilter =
  | 'ALL'
  | 'pending_approval'
  | 'activated'
  | 'not_activated'
  | 'disabled';

export const AdminVolunteers: React.FC<{
  navigationHint?: AdminNavigationHint | null;
  onClearHint?: () => void;
  onToast: (type: 'success' | 'error', message: string) => void;
}> = ({ navigationHint, onClearHint, onToast }) => {
  const [volunteers, setVolunteers] = useState<VolunteerItem[]>([]);
  const [attendanceRows, setAttendanceRows] = useState<Array<AttendancePdfRow & { markedBy?: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [query, setQuery] = useState('');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');

  const [addOpen, setAddOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [templateBusy, setTemplateBusy] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);

  const [viewTarget, setViewTarget] = useState<VolunteerItem | null>(null);
  const [editTarget, setEditTarget] = useState<VolunteerItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<VolunteerItem | null>(null);
  const [busyDelete, setBusyDelete] = useState(false);
  const [accessBusyId, setAccessBusyId] = useState<string | null>(null);

  const [formError, setFormError] = useState<string | null>(null);
  const [busySave, setBusySave] = useState(false);

  const [form, setForm] = useState({
    fullName: '',
    srn: '',
    email: '',
    phone: '',
    department: 'CSE',
    semester: '6',
    section: 'A',
  });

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
      const [vRes, aRes] = await Promise.all([
        apiFetch<{ volunteers: VolunteerItem[] }>('/api/admin/volunteers', {
          signal: controller.signal,
        }),
        apiFetch<{ rows: Array<AttendancePdfRow & { markedBy?: string }> }>(
          '/api/volunteer/attendance-list',
          { signal: controller.signal },
        ),
      ]);
      if (!controller.signal.aborted) {
        setVolunteers(vRes.volunteers);
        setAttendanceRows(aRes.rows);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      const msg = err instanceof Error ? err.message : 'Unable to load volunteers';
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
    if (!navigationHint || navigationHint.tab !== 'volunteers') return;
    if (navigationHint.openModal === 'add-volunteer') setAddOpen(true);
    onClearHint?.();
  }, [navigationHint, onClearHint]);

  const checkInsByActor = useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of attendanceRows) {
      const actor = (row.markedBy ?? '').trim().toLowerCase();
      if (!actor) continue;
      counts.set(actor, (counts.get(actor) ?? 0) + 1);
    }
    return counts;
  }, [attendanceRows]);

  const getCheckInCount = (v: VolunteerItem) =>
    (checkInsByActor.get(v.fullName.trim().toLowerCase()) ?? 0) +
    (v.fullName.trim().toLowerCase() !== v.email.trim().toLowerCase()
      ? checkInsByActor.get(v.email.trim().toLowerCase()) ?? 0
      : 0);

  const departments = useMemo(
    () => Array.from(new Set(volunteers.map((v) => v.department).filter(Boolean))).sort(),
    [volunteers],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return volunteers.filter((v) => {
      if (deptFilter !== 'ALL' && v.department !== deptFilter) return false;
      const st = !v.isActive ? 'disabled' : v.accountStatus ?? 'not_activated';
      if (statusFilter !== 'ALL' && st !== statusFilter) return false;
      if (!q) return true;
      return (
        v.fullName.toLowerCase().includes(q) ||
        v.studentCode.toLowerCase().includes(q) ||
        v.email.toLowerCase().includes(q) ||
        v.phone.toLowerCase().includes(q) ||
        v.className.toLowerCase().includes(q)
      );
    });
  }, [volunteers, query, deptFilter, statusFilter]);

  const activatedCount = useMemo(
    () => volunteers.filter((v) => v.isActive && (v.accountStatus === 'activated' || v.accountStatus === 'active')).length,
    [volunteers],
  );
  const disabledCount = useMemo(
    () => volunteers.filter((v) => !v.isActive || v.accountStatus === 'disabled').length,
    [volunteers],
  );

  const openAdd = () => {
    setEditTarget(null);
    setFormError(null);
    setForm({
      fullName: '',
      srn: '',
      email: '',
      phone: '',
      department: 'CSE',
      semester: '6',
      section: 'A',
    });
    setAddOpen(true);
  };

  const openEdit = (v: VolunteerItem) => {
    setEditTarget(v);
    setFormError(null);
    setForm({
      fullName: v.fullName,
      srn: v.studentCode,
      email: v.email,
      phone: v.phone,
      department: v.department,
      semester: String(v.semester ?? 6),
      section: v.section,
    });
    setAddOpen(true);
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busySave) return;
    const cleanName = form.fullName.trim();
    const cleanSrn = form.srn.trim().toUpperCase();
    const cleanEmail = form.email.trim().toLowerCase();
    const cleanPhone = form.phone.trim();
    const semNum = Number(form.semester);

    if (cleanName.length < 2) {
      setFormError('Enter volunteer full name (min 2 characters).');
      return;
    }
    if (cleanSrn.length < 2) {
      setFormError('Enter volunteer SRN / Student ID.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      setFormError('Enter a valid email address.');
      return;
    }
    if (cleanPhone.replace(/\D/g, '').length < 7) {
      setFormError('Enter a valid phone number (at least 7 digits).');
      return;
    }
    if (!Number.isInteger(semNum) || semNum < 1 || semNum > 10) {
      setFormError('Semester must be a whole number from 1 to 10.');
      return;
    }

    setBusySave(true);
    setFormError(null);
    try {
      const payload = {
        fullName: cleanName,
        srn: cleanSrn,
        email: cleanEmail,
        phone: cleanPhone,
        department: form.department.trim().toUpperCase(),
        semester: semNum,
        section: form.section.trim().toUpperCase(),
      };
      if (editTarget) {
        await apiFetch(`/api/admin/volunteers/${editTarget.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        onToast('success', `Updated volunteer registration for ${cleanName}.`);
      } else {
        await apiFetch('/api/admin/volunteers', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        onToast(
          'success',
          `Registered volunteer ${cleanName}. They can now create credentials via Volunteer Sign Up.`,
        );
      }
      setAddOpen(false);
      await load();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save volunteer.';
      setFormError(msg);
      onToast('error', msg);
    } finally {
      setBusySave(false);
    }
  };

  const handleToggleAccess = async (v: VolunteerItem, enabled: boolean) => {
    setAccessBusyId(v.id);
    try {
      await apiFetch(`/api/admin/volunteers/${v.id}/access`, {
        method: 'POST',
        body: JSON.stringify({ enabled }),
      });
      onToast(
        'success',
        enabled
          ? `Restored Volunteer Portal access for ${v.fullName}.`
          : `Disabled Volunteer Portal access for ${v.fullName}.`,
      );
      await load();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Could not update volunteer access.');
    } finally {
      setAccessBusyId(null);
    }
  };

  const handleReviewClaim = async (v: VolunteerItem, action: 'approve' | 'reject') => {
    setAccessBusyId(v.id);
    try {
      await apiFetch('/api/admin/account-claims/review', {
        method: 'POST',
        body: JSON.stringify({
          claimId: v.pendingClaimId,
          registrationId: v.id,
          role: 'volunteer',
          action,
        }),
      });
      onToast(
        'success',
        action === 'approve'
          ? `Approved Volunteer Portal account for ${v.fullName}.`
          : `Rejected account claim for ${v.fullName}.`,
      );
      await load();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Could not review volunteer claim.');
    } finally {
      setAccessBusyId(null);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget || busyDelete) return;
    setBusyDelete(true);
    try {
      await apiFetch(`/api/admin/volunteers/${deleteTarget.id}`, { method: 'DELETE' });
      onToast('success', `Removed volunteer ${deleteTarget.fullName}.`);
      setDeleteTarget(null);
      await load();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Could not remove volunteer.');
    } finally {
      setBusyDelete(false);
    }
  };

  const handleCommitBulk = async (rows: RawGenericSheetRow<VolunteerImportHeader>[]) => {
    try {
      const res = await apiFetch<{ importedVolunteers: number }>('/api/admin/volunteers/bulk-import', {
        method: 'POST',
        body: JSON.stringify({ rows }),
      });
      onToast('success', `Imported ${res.importedVolunteers} volunteer(s).`);
      await load();
      return { ok: true, count: res.importedVolunteers };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Import failed.' };
    }
  };

  const handleExport = async () => {
    if (exportBusy) return;
    setExportBusy(true);
    const source = filtered;
    try {
      await exportToExcel(
        source.map((v) => ({
          FullName: v.fullName,
          SRN: v.studentCode,
          Email: v.email,
          Phone: v.phone,
          Department: v.department,
          Semester: v.semester ?? '',
          Section: v.section,
          Class: v.className,
          AccountStatus: getAccountStatusDisplay(v.accountStatus, !v.isActive).label,
          CheckIns: getCheckInCount(v),
        })),
        'Volunteers',
        'Innovnexus_Volunteers_Registered.xlsx',
      );
      onToast('success', `Exported ${source.length} volunteer record(s).`);
    } catch {
      onToast('error', 'Failed to export volunteer directory.');
    } finally {
      setExportBusy(false);
    }
  };

  const hasFilters = query.trim() !== '' || deptFilter !== 'ALL' || statusFilter !== 'ALL';

  if (loading) {
    return (
      <div className="space-y-6" aria-busy="true" aria-label="Loading volunteers">
        <SkeletonStatGrid count={4} />
        <SkeletonCardGrid count={3} withAvatar />
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="space-y-4">
        <Alert variant="error">{loadError}</Alert>
        <Button variant="secondary" onClick={() => void load()}>
          <RefreshCw className="w-4 h-4" aria-hidden="true" />
          Retry Volunteers
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Volunteer Management"
        description="Pre-register event volunteers individually or via Excel. Registered volunteers claim their account at /volunteer/signup for administrator approval."
        badge={<Badge variant="accent" className="font-mono">{volunteers.length} Registered</Badge>}
        actions={
          <>
            <Button
              size="sm"
              variant="secondary"
              loading={templateBusy}
              loadingIcon={<FileSpreadsheetLoader />}
              disabled={templateBusy}
              onClick={() => {
                setTemplateBusy(true);
                void downloadVolunteerImportTemplate()
                  .catch(() => onToast('error', 'Failed to download volunteer template.'))
                  .finally(() => setTemplateBusy(false));
              }}
            >
              {!templateBusy && <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />}
              Template
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setImportOpen(true)}>
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              Import Excel
            </Button>
            <Button
              size="sm"
              variant="secondary"
              loading={exportBusy}
              disabled={filtered.length === 0 || exportBusy}
              onClick={() => void handleExport()}
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              Export
            </Button>
            <Button size="sm" variant="primary" onClick={openAdd}>
              <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
              Add Volunteer
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <AdminStatCard
          label="Registered Volunteers"
          value={volunteers.length}
          sub="Pre-approved by administrator"
          icon={UserCheck}
        />
        <AdminStatCard
          label="Activated Accounts"
          value={activatedCount}
          sub="Completed self-service Sign Up"
          icon={ShieldCheck}
        />
        <AdminStatCard
          label="Awaiting Sign Up"
          value={Math.max(0, volunteers.length - activatedCount - disabledCount)}
          sub="Not yet activated via OTP"
          icon={Mail}
        />
        <AdminStatCard
          label="Total Check-Ins Logged"
          value={attendanceRows.length}
          sub="Across all desk scans"
          icon={ScanLine}
        />
      </div>

      <AdminFilterBar
        search={query}
        onSearchChange={setQuery}
        searchPlaceholder="Search volunteer name, SRN, email, phone, or class..."
        searchAriaLabel="Search volunteers"
        resultCount={filtered.length}
        totalCount={volunteers.length}
        unitLabel="volunteers"
        hasActiveFilters={hasFilters}
        onResetFilters={() => {
          setQuery('');
          setDeptFilter('ALL');
          setStatusFilter('ALL');
        }}
        filters={
          <>
            <select
              aria-label="Filter volunteers by department"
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
              aria-label="Filter volunteers by account status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
              className={selectClass}
            >
              <option value="ALL">All Statuses</option>
              <option value="pending_approval">Approval Pending</option>
              <option value="activated">Activated</option>
              <option value="not_activated">Not Activated</option>
              <option value="disabled">Disabled</option>
            </select>
          </>
        }
      />

      {filtered.length === 0 ? (
        <EmptyState
          title={volunteers.length === 0 ? 'No volunteers registered yet' : 'No matching volunteers'}
          description={
            volunteers.length === 0
              ? 'Register volunteers manually or import the official Volunteers Excel template.'
              : 'Clear active filters to view all volunteers.'
          }
          actionLabel={volunteers.length === 0 ? 'Add First Volunteer' : 'Reset Filters'}
          onAction={() =>
            volunteers.length === 0
              ? openAdd()
              : (() => {
                  setQuery('');
                  setDeptFilter('ALL');
                  setStatusFilter('ALL');
                })()
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((v) => {
            const count = getCheckInCount(v);
            const statusInfo = getAccountStatusDisplay(v.accountStatus, !v.isActive);
            const busyThis = accessBusyId === v.id;
            return (
              <Card key={v.id} padding="md" className="flex flex-col justify-between gap-3">
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="type-card-title truncate">{v.fullName}</p>
                      <p className="type-mono-id text-[var(--text-muted)] mt-0.5 truncate">
                        {v.studentCode} · {v.className}
                      </p>
                    </div>
                    <Badge variant={statusInfo.variant}>{statusInfo.label}</Badge>
                  </div>

                  <p className="text-xs text-[var(--text-muted)] inline-flex items-center gap-1.5 truncate max-w-full">
                    <Mail className="w-3.5 h-3.5 shrink-0 text-[var(--text-subtle)]" aria-hidden="true" />
                    <span className="truncate">{v.email}</span>
                  </p>
                  <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-subtle)]">
                    <span className="inline-flex items-center gap-1.5 truncate">
                      <Phone className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      {v.phone || 'No phone'}
                    </span>
                    <span className="font-mono tabular-nums text-[var(--text-secondary)] shrink-0">
                      {count} check-in{count === 1 ? '' : 's'}
                    </span>
                  </div>
                </div>

                <div className="pt-2.5 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1.5">
                    <Button size="sm" variant="secondary" onClick={() => setViewTarget(v)}>
                      <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                      View
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => openEdit(v)}>
                      <Edit2 className="w-3.5 h-3.5" aria-hidden="true" />
                      Edit
                    </Button>
                  </div>

                  <div className="flex items-center gap-1 flex-wrap">
                    {(v.pendingClaimId || v.accountStatus === 'pending_approval') && (
                      <>
                        <Button
                          size="sm"
                          variant="primary"
                          loading={busyThis}
                          disabled={busyThis}
                          onClick={() => void handleReviewClaim(v, 'approve')}
                        >
                          <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                          Approve
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          disabled={busyThis}
                          onClick={() => void handleReviewClaim(v, 'reject')}
                        >
                          <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                          Reject
                        </Button>
                      </>
                    )}
                    <Button
                      size="sm"
                      variant={v.isActive ? 'outline' : 'primary'}
                      loading={busyThis}
                      disabled={busyThis}
                      onClick={() => void handleToggleAccess(v, !v.isActive)}
                    >
                      {v.isActive ? (
                        <>
                          <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
                          Disable
                        </>
                      ) : (
                        <>
                          <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                          Enable
                        </>
                      )}
                    </Button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(v)}
                      aria-label={`Remove volunteer ${v.fullName}`}
                      title="Remove volunteer"
                      className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-[var(--radius-sm)] text-[var(--status-danger-text)] hover:bg-[var(--status-danger-bg)] cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Manual Add / Edit Volunteer Modal (NO password field — self-service Sign Up) */}
      <Modal
        open={addOpen}
        onClose={() => !busySave && setAddOpen(false)}
        title={editTarget ? `Edit Volunteer — ${editTarget.fullName}` : 'Register Volunteer'}
        subtitle="Registered volunteers verify their email and create passwords at /volunteer/signup."
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleSubmitForm} className="space-y-4">
          {formError && <Alert variant="error">{formError}</Alert>}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Full Name">
              <input
                type="text"
                required
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                className={inputClass}
                placeholder="Meera Nair"
              />
            </Field>
            <Field label="SRN / Student ID">
              <input
                type="text"
                required
                value={form.srn}
                onChange={(e) => setForm({ ...form, srn: e.target.value })}
                className={inputClass}
                placeholder="PES1UG23CS042"
              />
            </Field>
            <Field label="Email Address">
              <input
                type="email"
                required
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className={inputClass}
                placeholder="volunteer@college.edu"
              />
            </Field>
            <Field label="Phone Number">
              <input
                type="text"
                required
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className={inputClass}
                placeholder="9845011223"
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
            <div className="grid grid-cols-2 gap-2">
              <Field label="Semester">
                <input
                  type="number"
                  min={1}
                  max={10}
                  required
                  value={form.semester}
                  onChange={(e) => setForm({ ...form, semester: e.target.value })}
                  className={inputClass}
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
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
            <Button variant="secondary" onClick={() => setAddOpen(false)} disabled={busySave}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={busySave}>
              {busySave ? 'Saving...' : editTarget ? 'Save Changes' : 'Register Volunteer'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* View Volunteer Modal */}
      <Modal
        open={Boolean(viewTarget)}
        onClose={() => setViewTarget(null)}
        title={viewTarget?.fullName ?? 'Volunteer Details'}
        subtitle={viewTarget ? `${viewTarget.studentCode} · ${viewTarget.className}` : undefined}
        maxWidth="max-w-md"
      >
        {viewTarget && (
          <div className="space-y-3 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-[var(--text-muted)]">Account Activation</span>
              <Badge
                variant={
                  getAccountStatusDisplay(viewTarget.accountStatus, !viewTarget.isActive).variant
                }
              >
                {getAccountStatusDisplay(viewTarget.accountStatus, !viewTarget.isActive).label}
              </Badge>
            </div>
            <div className="p-3.5 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-subtle)] space-y-2">
              <p>
                <span className="text-[var(--text-muted)]">Email:</span>{' '}
                <strong className="text-[var(--text-primary)]">{viewTarget.email}</strong>
              </p>
              <p>
                <span className="text-[var(--text-muted)]">Phone:</span>{' '}
                <strong className="text-[var(--text-primary)]">{viewTarget.phone}</strong>
              </p>
              <p>
                <span className="text-[var(--text-muted)]">Department / Class:</span>{' '}
                <strong className="text-[var(--text-primary)]">{viewTarget.className}</strong>
              </p>
              <p>
                <span className="text-[var(--text-muted)]">Recorded Check-Ins:</span>{' '}
                <strong className="text-[var(--text-primary)] font-mono">
                  {getCheckInCount(viewTarget)}
                </strong>
              </p>
            </div>
          </div>
        )}
      </Modal>

      <DirectoryImportModal
        open={importOpen}
        kind="volunteers"
        onClose={() => setImportOpen(false)}
        existingEmails={volunteers.map((v) => v.email)}
        existingSrns={volunteers.map((v) => v.studentCode)}
        onCommitVolunteers={handleCommitBulk}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        busy={busyDelete}
        title={`Remove volunteer ${deleteTarget?.fullName ?? ''}?`}
        description="Removes the volunteer registration record. Volunteers with recorded check-in attendance cannot be deleted and must be disabled instead."
        confirmLabel="Remove Volunteer"
      />
    </div>
  );
};
