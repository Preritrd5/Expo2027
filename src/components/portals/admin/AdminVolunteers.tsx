import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Eye, EyeOff, Mail, Phone, RefreshCw, ScanLine, UserCheck, UserPlus } from 'lucide-react';
import { apiFetch } from '../../../lib/api.ts';
import type { AttendancePdfRow } from '../../../lib/pdfUtils.ts';
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Modal,
  inputClass,
} from '../../ui/Primitives.tsx';
import { SkeletonCardGrid, SkeletonStatGrid } from '../../ui/loaders/index.ts';
import { AdminFilterBar, AdminPageHeader, AdminStatCard } from './AdminShared.tsx';
import type { AdminNavigationHint, VolunteerItem } from './adminUtils.ts';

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

  const [addOpen, setAddOpen] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [busyAdd, setBusyAdd] = useState(false);

  const [form, setForm] = useState({
    fullName: '',
    email: '',
    phone: '',
    password: '',
    confirmPassword: '',
  });

  const controllerRef = useRef<AbortController | null>(null);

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
      onToast('error', msg);
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, [onToast]);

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

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return volunteers;
    return volunteers.filter(
      (v) =>
        v.fullName.toLowerCase().includes(q) ||
        v.email.toLowerCase().includes(q) ||
        v.phone.toLowerCase().includes(q),
    );
  }, [volunteers, query]);

  const demoCount = useMemo(() => volunteers.filter((v) => v.isDemo).length, [volunteers]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busyAdd) return;
    const cleanName = form.fullName.trim();
    const cleanEmail = form.email.trim().toLowerCase();
    if (cleanName.length < 2) {
      setAddError('Enter volunteer full name (min 2 characters).');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setAddError('Enter a valid email address.');
      return;
    }
    if (volunteers.some((v) => v.email.toLowerCase() === cleanEmail)) {
      setAddError('An account with this email already exists.');
      return;
    }
    if (form.password.length < 6) {
      setAddError('Password must be at least 6 characters.');
      return;
    }
    if (form.password !== form.confirmPassword) {
      setAddError('Passwords do not match.');
      return;
    }

    setBusyAdd(true);
    setAddError(null);
    try {
      await apiFetch('/api/admin/volunteers', {
        method: 'POST',
        body: JSON.stringify({
          fullName: cleanName,
          email: cleanEmail,
          phone: form.phone.trim(),
          password: form.password,
        }),
      });
      onToast('success', `Volunteer account created for ${cleanName}.`);
      setAddOpen(false);
      setShowPassword(false);
      setForm({ fullName: '', email: '', phone: '', password: '', confirmPassword: '' });
      await load();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not add volunteer';
      setAddError(msg);
      onToast('error', msg);
    } finally {
      setBusyAdd(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6" aria-busy="true" aria-label="Loading volunteer accounts">
        <SkeletonStatGrid count={3} columnsClass="grid-cols-1 sm:grid-cols-3" />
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
        title="Volunteer Desk Accounts"
        description="Volunteers operate the QR scanner, manual lookup, check-in desk attendance, and PDF attendance export."
        badge={<Badge variant="accent" className="font-mono">{volunteers.length} Accounts</Badge>}
        actions={
          <Button
            size="sm"
            variant="primary"
            onClick={() => {
              setAddError(null);
              setAddOpen(true);
            }}
          >
            <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
            Add Volunteer
          </Button>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3.5">
        <AdminStatCard
          label="Volunteer Accounts"
          value={volunteers.length}
          sub={`${volunteers.length - demoCount} standard · ${demoCount} sample`}
          icon={UserCheck}
        />
        <AdminStatCard
          label="Active Check-Ins Recorded"
          value={attendanceRows.length}
          sub="Total present students logged"
          icon={ScanLine}
        />
        <AdminStatCard
          label="Standard Accounts"
          value={volunteers.length - demoCount}
          sub="Dedicated non-demo logins"
          icon={UserCheck}
        />
      </div>

      <AdminFilterBar
        search={query}
        onSearchChange={setQuery}
        searchPlaceholder="Search volunteer name, email, or phone..."
        searchAriaLabel="Search volunteers"
        resultCount={filtered.length}
        totalCount={volunteers.length}
        unitLabel="volunteers"
        hasActiveFilters={query.trim() !== ''}
        onResetFilters={() => setQuery('')}
      />

      {filtered.length === 0 ? (
        <EmptyState
          title={volunteers.length === 0 ? 'No volunteer accounts yet' : 'No matching volunteers'}
          description={
            volunteers.length === 0
              ? 'Create a volunteer desk account to enable QR check-in operations.'
              : 'Clear your search query to view all volunteer accounts.'
          }
          actionLabel={volunteers.length === 0 ? 'Add First Volunteer' : 'Reset Search'}
          onAction={() => (volunteers.length === 0 ? setAddOpen(true) : setQuery(''))}
        />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((v) => {
            const count = getCheckInCount(v);
            return (
              <Card key={v.id} padding="md" className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="type-card-title truncate">{v.fullName}</p>
                    <p className="text-xs text-[var(--text-muted)] inline-flex items-center gap-1.5 mt-1 truncate max-w-full">
                      <Mail className="w-3.5 h-3.5 shrink-0 text-[var(--text-subtle)]" aria-hidden="true" />
                      <span className="truncate">{v.email}</span>
                    </p>
                  </div>
                  <Badge variant={v.isDemo ? 'warning' : 'neutral'}>
                    {v.isDemo ? 'Sample' : 'Active'}
                  </Badge>
                </div>

                <div className="pt-2.5 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2 text-xs text-[var(--text-subtle)]">
                  <span className="inline-flex items-center gap-1.5 truncate">
                    <Phone className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    {v.phone || 'No phone'}
                  </span>
                  <span className="font-mono tabular-nums text-[var(--text-secondary)] shrink-0">
                    {count} check-in{count === 1 ? '' : 's'}
                  </span>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Modal
        open={addOpen}
        onClose={() => !busyAdd && setAddOpen(false)}
        title="Add Volunteer Account"
        subtitle="Create login credentials for a check-in desk volunteer."
        maxWidth="max-w-md"
      >
        <form onSubmit={handleAdd} className="space-y-4">
          {addError && <Alert variant="error">{addError}</Alert>}
          <Field label="Full Name">
            <input
              type="text"
              required
              minLength={2}
              value={form.fullName}
              onChange={(e) => setForm({ ...form, fullName: e.target.value })}
              className={inputClass}
              placeholder="e.g. Meera Nair"
            />
          </Field>
          <Field label="Email Address">
            <input
              type="email"
              required
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              className={inputClass}
              placeholder="volunteer@campus.edu"
            />
          </Field>
          <Field label="Phone" hint="Optional">
            <input
              type="text"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              className={inputClass}
              placeholder="+91 98450 00000"
            />
          </Field>
          <Field label="Password" hint="Min 6 characters">
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                required
                minLength={6}
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                className={`${inputClass} pr-10`}
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                {showPassword ? (
                  <EyeOff className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <Eye className="w-4 h-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </Field>
          <Field label="Confirm Password">
            <input
              type={showPassword ? 'text' : 'password'}
              required
              minLength={6}
              value={form.confirmPassword}
              onChange={(e) => setForm({ ...form, confirmPassword: e.target.value })}
              className={inputClass}
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
            <Button variant="secondary" onClick={() => setAddOpen(false)} disabled={busyAdd}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={busyAdd}>
              {busyAdd ? 'Creating...' : 'Create Account'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
