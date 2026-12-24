import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  ClipboardCheck,
  Download,
  MapPin,
  Plus,
  RefreshCw,
  Shuffle,
  Trash2,
  Users,
} from 'lucide-react';
import { apiFetch } from '../../../lib/api.ts';
import { downloadRoomAllocationPdf } from '../../../lib/pdfUtils.ts';
import type { Team } from '../../../shared/types.ts';
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  Field,
  Modal,
  ProgressBar,
  inputClass,
  selectClass,
} from '../../ui/Primitives.tsx';
import {
  DocumentLoader,
  SkeletonCardGrid,
  SkeletonStatGrid,
} from '../../ui/loaders/index.ts';
import { AdminFilterBar, AdminPageHeader, AdminStatCard } from './AdminShared.tsx';
import type { AdminJudge, AdminNavigationHint, AdminRoom } from './adminUtils.ts';

type RoomFilter = 'ALL' | 'AVAILABLE' | 'FULL' | 'EMPTY';

export const AdminRooms: React.FC<{
  navigationHint?: AdminNavigationHint | null;
  onClearHint?: () => void;
  onToast: (type: 'success' | 'error', message: string) => void;
}> = ({ navigationHint, onClearHint, onToast }) => {
  const [rooms, setRooms] = useState<AdminRoom[]>([]);
  const [unassigned, setUnassigned] = useState<Team[]>([]);
  const [judges, setJudges] = useState<AdminJudge[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [query, setQuery] = useState('');
  const [roomFilter, setRoomFilter] = useState<RoomFilter>('ALL');

  const [addOpen, setAddOpen] = useState(false);
  const [confirmRoom, setConfirmRoom] = useState<AdminRoom | null>(null);
  const [roomForm, setRoomForm] = useState({
    roomNo: '',
    building: 'Block C',
    floor: '1st Floor',
    capacity: 4,
  });
  const [addError, setAddError] = useState<string | null>(null);

  const [busyAdd, setBusyAdd] = useState(false);
  const [busyDelete, setBusyDelete] = useState(false);
  const [busyAuto, setBusyAuto] = useState<'department_wise' | 'mixed' | null>(null);
  const [assigningTeamId, setAssigningTeamId] = useState<string | null>(null);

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
      const [rRes, jRes] = await Promise.all([
        apiFetch<{ rooms: AdminRoom[]; unassigned: Team[] }>('/api/admin/rooms', {
          signal: controller.signal,
        }),
        apiFetch<{ judges: AdminJudge[] }>('/api/admin/judges', {
          signal: controller.signal,
        }),
      ]);
      if (!controller.signal.aborted) {
        setRooms(rRes.rooms);
        setUnassigned(rRes.unassigned);
        setJudges(jRes.judges);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      const msg = err instanceof Error ? err.message : 'Unable to load rooms';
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
    if (!navigationHint || navigationHint.tab !== 'rooms') return;
    if (navigationHint.openModal === 'add-room') setAddOpen(true);
    if (navigationHint.filter === 'unassigned') setRoomFilter('AVAILABLE');
    onClearHint?.();
  }, [navigationHint, onClearHint]);

  const judgesByRoom = useMemo(() => {
    const map = new Map<string, AdminJudge[]>();
    for (const j of judges) {
      for (const rNo of j.assignedRooms) {
        const key = rNo.toUpperCase();
        const cur = map.get(key) ?? [];
        cur.push(j);
        map.set(key, cur);
      }
    }
    return map;
  }, [judges]);

  const stats = useMemo(() => {
    const assignedTeams = rooms.reduce((s, r) => s + r.assignedCount, 0);
    const totalCapacity = rooms.reduce((s, r) => s + r.capacity, 0);
    return { assignedTeams, totalCapacity };
  }, [rooms]);

  const filteredRooms = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rooms.filter((r) => {
      if (roomFilter === 'AVAILABLE' && r.assignedCount >= r.capacity) return false;
      if (roomFilter === 'FULL' && r.assignedCount < r.capacity) return false;
      if (roomFilter === 'EMPTY' && r.assignedCount > 0) return false;
      if (!q) return true;
      const roomJudges = judgesByRoom.get(r.roomNo.toUpperCase()) ?? [];
      return (
        r.roomNo.toLowerCase().includes(q) ||
        r.building.toLowerCase().includes(q) ||
        r.floor.toLowerCase().includes(q) ||
        r.teams.some(
          (t) =>
            t.teamName.toLowerCase().includes(q) ||
            t.teamCode.toLowerCase().includes(q) ||
            t.projectTitle.toLowerCase().includes(q),
        ) ||
        roomJudges.some((j) => j.fullName.toLowerCase().includes(q))
      );
    });
  }, [rooms, query, roomFilter, judgesByRoom]);

  const filteredUnassigned = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return unassigned;
    return unassigned.filter(
      (t) =>
        t.teamName.toLowerCase().includes(q) ||
        t.teamCode.toLowerCase().includes(q) ||
        t.department.toLowerCase().includes(q) ||
        t.projectTitle.toLowerCase().includes(q),
    );
  }, [unassigned, query]);

  const hasActiveFilters = query.trim() !== '' || roomFilter !== 'ALL';

  const handleAddRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busyAdd) return;
    const cleanNo = roomForm.roomNo.trim().toUpperCase();
    const cleanBuilding = roomForm.building.trim();
    const cleanFloor = roomForm.floor.trim();
    const cap = Number(roomForm.capacity);

    if (!cleanNo) {
      setAddError('Enter a room number.');
      return;
    }
    if (rooms.some((r) => r.roomNo.toUpperCase() === cleanNo)) {
      setAddError(`Room ${cleanNo} already exists.`);
      return;
    }
    if (!cleanBuilding || !cleanFloor) {
      setAddError('Building and floor are required.');
      return;
    }
    if (!Number.isInteger(cap) || cap < 1 || cap > 60) {
      setAddError('Capacity must be a whole number between 1 and 60.');
      return;
    }

    setBusyAdd(true);
    setAddError(null);
    try {
      await apiFetch('/api/admin/rooms', {
        method: 'POST',
        body: JSON.stringify({
          roomNo: cleanNo,
          building: cleanBuilding,
          floor: cleanFloor,
          capacity: cap,
        }),
      });
      onToast('success', `Room ${cleanNo} added.`);
      setAddOpen(false);
      setRoomForm({ roomNo: '', building: 'Block C', floor: '1st Floor', capacity: 4 });
      await load();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not add room';
      setAddError(msg);
      onToast('error', msg);
    } finally {
      setBusyAdd(false);
    }
  };

  const handleDeleteRoom = async () => {
    if (!confirmRoom || busyDelete) return;
    setBusyDelete(true);
    try {
      await apiFetch(`/api/admin/rooms/${confirmRoom.id}`, { method: 'DELETE' });
      onToast('success', `Room ${confirmRoom.roomNo} removed; its teams are now unassigned.`);
      setConfirmRoom(null);
      await load();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to delete room');
    } finally {
      setBusyDelete(false);
    }
  };

  const handleAssign = async (teamId: string, roomNo: string) => {
    if (assigningTeamId === teamId) return;
    setAssigningTeamId(teamId);
    try {
      await apiFetch('/api/admin/rooms/assign', {
        method: 'POST',
        body: JSON.stringify({ teamId, roomNo }),
      });
      onToast('success', roomNo ? `Assigned to ${roomNo}.` : 'Moved to unassigned.');
      await load();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Could not assign room');
    } finally {
      setAssigningTeamId(null);
    }
  };

  const handleAutoAllocate = async (mode: 'department_wise' | 'mixed') => {
    if (busyAuto) return;
    setBusyAuto(mode);
    try {
      const res = await apiFetch<{ assigned: number; remaining: number }>(
        '/api/admin/rooms/auto-allocate',
        {
          method: 'POST',
          body: JSON.stringify({ mode }),
        },
      );
      onToast(
        'success',
        `Auto-allocated ${res.assigned} team(s)${
          res.remaining ? `, ${res.remaining} left unassigned (capacity full)` : ''
        }.`,
      );
      await load();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Auto-allocation failed');
    } finally {
      setBusyAuto(null);
    }
  };

  const [pdfBusy, setPdfBusy] = useState(false);

  if (loading) {
    return (
      <div className="space-y-6" aria-busy="true" aria-label="Loading rooms">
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
          Retry Rooms
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Rooms & Allocation"
        description="Configure expo halls, monitor room capacity, and assign or balance teams across venues."
        badge={
          <Badge variant={unassigned.length > 0 ? 'warning' : 'success'} className="font-mono">
            {unassigned.length} Unassigned
          </Badge>
        }
        actions={
          <>
            <Button
              size="sm"
              variant="secondary"
              loading={busyAuto === 'department_wise'}
              disabled={unassigned.length === 0 || rooms.length === 0 || Boolean(busyAuto)}
              onClick={() => void handleAutoAllocate('department_wise')}
            >
              <Shuffle className="w-3.5 h-3.5" aria-hidden="true" />
              Auto (Dept-wise)
            </Button>
            <Button
              size="sm"
              variant="secondary"
              loading={busyAuto === 'mixed'}
              disabled={unassigned.length === 0 || rooms.length === 0 || Boolean(busyAuto)}
              onClick={() => void handleAutoAllocate('mixed')}
            >
              <Shuffle className="w-3.5 h-3.5" aria-hidden="true" />
              Auto (Mixed)
            </Button>
            <Button
              size="sm"
              variant="secondary"
              loading={pdfBusy}
              loadingIcon={<DocumentLoader variant="inline" />}
              disabled={rooms.length === 0 || pdfBusy}
              onClick={() => {
                if (pdfBusy) return;
                setPdfBusy(true);
                void downloadRoomAllocationPdf(rooms)
                  .then(() => {
                    onToast('success', 'Room allocation PDF download initiated.');
                  })
                  .catch(() => {
                    onToast('error', 'Failed to generate room allocation PDF.');
                  })
                  .finally(() => setPdfBusy(false));
              }}
            >
              {!pdfBusy && <Download className="w-3.5 h-3.5" aria-hidden="true" />}
              {pdfBusy ? 'Generating PDF...' : 'Schedule PDF'}
            </Button>
            <Button
              size="sm"
              variant="primary"
              onClick={() => {
                setAddError(null);
                setAddOpen(true);
              }}
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              Add Room
            </Button>
          </>
        }
      />

      {/* Room Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <AdminStatCard
          label="Expo Rooms"
          value={rooms.length}
          sub={`${stats.totalCapacity} total team slots`}
          icon={Building2}
        />
        <AdminStatCard
          label="Assigned Teams"
          value={stats.assignedTeams}
          sub="Placed in active halls"
          icon={CheckCircle2}
        />
        <AdminStatCard
          label="Unassigned Teams"
          value={unassigned.length}
          sub="Awaiting room placement"
          icon={Users}
        />
        <AdminStatCard
          label="Remaining Slots"
          value={Math.max(0, stats.totalCapacity - stats.assignedTeams)}
          sub="Available capacity across halls"
          icon={MapPin}
        />
      </div>

      {/* Unassigned Teams Queue */}
      {unassigned.length > 0 && (
        <div
          className="rounded-[var(--radius-lg)] theme-surface p-5 border border-dashed space-y-3"
          style={{ borderColor: 'var(--status-warning-border)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[var(--status-warning-text)]">
                Unassigned Teams Queue ({filteredUnassigned.length})
              </h3>
              <p className="type-caption">
                Select a room with open capacity or use Auto-Allocate above.
              </p>
            </div>
          </div>

          {filteredUnassigned.length === 0 ? (
            <p className="type-caption py-2">No unassigned teams match the search query.</p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {filteredUnassigned.map((t) => (
                <div
                  key={t.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-subtle)]"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[var(--text-primary)] truncate">
                      {t.teamName}
                    </p>
                    <p className="type-mono-id text-[var(--text-muted)] truncate">
                      {t.teamCode} · {t.department}-{t.section}
                    </p>
                  </div>
                  <select
                    value=""
                    disabled={assigningTeamId === t.id}
                    aria-label={`Assign room for ${t.teamName}`}
                    onChange={(e) => e.target.value && void handleAssign(t.id, e.target.value)}
                    className={`${selectClass} min-h-[36px] w-full sm:w-auto px-2.5 py-1.5`}
                  >
                    <option value="">Assign...</option>
                    {rooms.map((r) => {
                      const full = r.assignedCount >= r.capacity;
                      return (
                        <option key={r.id} value={r.roomNo} disabled={full}>
                          {r.roomNo} ({r.assignedCount}/{r.capacity}){full ? ' · Full' : ''}
                        </option>
                      );
                    })}
                  </select>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Search & Filter Bar */}
      <AdminFilterBar
        search={query}
        onSearchChange={setQuery}
        searchPlaceholder="Search room, building, assigned team, or judge..."
        searchAriaLabel="Search rooms"
        resultCount={filteredRooms.length}
        totalCount={rooms.length}
        unitLabel="rooms"
        hasActiveFilters={hasActiveFilters}
        onResetFilters={() => {
          setQuery('');
          setRoomFilter('ALL');
        }}
        filters={
          <select
            aria-label="Filter rooms by availability"
            value={roomFilter}
            onChange={(e) => setRoomFilter(e.target.value as RoomFilter)}
            className={selectClass}
          >
            <option value="ALL">All Rooms</option>
            <option value="AVAILABLE">Has Open Capacity</option>
            <option value="FULL">At Full Capacity</option>
            <option value="EMPTY">Empty Rooms</option>
          </select>
        }
      />

      {rooms.length === 0 ? (
        <EmptyState
          title="No expo rooms added yet"
          description="Create at least one room to start placing project teams and assigning judges."
          actionLabel="Add First Room"
          onAction={() => setAddOpen(true)}
        />
      ) : filteredRooms.length === 0 ? (
        <EmptyState
          title="No rooms match your filters"
          description="Reset your search or room availability filter to view all expo halls."
          actionLabel="Reset Filters"
          onAction={() => {
            setQuery('');
            setRoomFilter('ALL');
          }}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {filteredRooms.map((r) => {
            const roomJudges = judgesByRoom.get(r.roomNo.toUpperCase()) ?? [];
            const isFull = r.assignedCount >= r.capacity;
            return (
              <Card key={r.id} padding="md" className="space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <MapPin className="w-4 h-4 theme-accent-text shrink-0" aria-hidden="true" />
                      <h4 className="text-base font-bold text-[var(--text-primary)] font-mono">
                        {r.roomNo}
                      </h4>
                      <Badge variant={isFull ? 'warning' : 'neutral'} className="tabular-nums font-mono">
                        {r.assignedCount} / {r.capacity}
                      </Badge>
                    </div>
                    <p className="type-caption">
                      {r.building} · {r.floor}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => setConfirmRoom(r)}
                    title={`Delete room ${r.roomNo}`}
                    aria-label={`Delete room ${r.roomNo}`}
                    className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-[var(--radius-sm)] text-[var(--status-danger-text)] hover:bg-[var(--status-danger-bg)] cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>

                <ProgressBar value={r.assignedCount} max={r.capacity} label={`${r.roomNo} capacity`} />

                {/* Assigned Judges Indicator */}
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="inline-flex items-center gap-1 text-[var(--text-subtle)] mr-1">
                    <ClipboardCheck className="w-3.5 h-3.5" aria-hidden="true" />
                    Judges:
                  </span>
                  {roomJudges.length === 0 ? (
                    <Badge variant="warning">None Assigned</Badge>
                  ) : (
                    roomJudges.map((j) => (
                      <Badge key={j.id} variant="info">
                        {j.fullName}
                      </Badge>
                    ))
                  )}
                </div>

                {r.teams.length === 0 ? (
                  <p className="type-caption py-4 text-center border border-dashed border-[var(--border-subtle)] rounded-[var(--radius-sm)]">
                    No teams assigned to this room yet.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {r.teams.map((t) => (
                      <div
                        key={t.id}
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-subtle)]"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[var(--text-primary)] truncate">
                            {t.teamName}
                          </p>
                          <p className="type-caption truncate">
                            {t.teamCode} · {t.department}-{t.section} · {t.projectTitle}
                          </p>
                        </div>
                        <select
                          value={t.roomNo}
                          disabled={assigningTeamId === t.id}
                          aria-label={`Change room for ${t.teamName}`}
                          onChange={(e) => void handleAssign(t.id, e.target.value)}
                          className={`${selectClass} min-h-[36px] w-full sm:w-auto shrink-0 px-2.5 py-1.5`}
                        >
                          <option value="">Unassign</option>
                          {rooms.map((opt) => {
                            const optFull = opt.assignedCount >= opt.capacity && opt.roomNo !== t.roomNo;
                            return (
                              <option key={opt.id} value={opt.roomNo} disabled={optFull}>
                                {opt.roomNo} ({opt.assignedCount}/{opt.capacity})
                                {optFull ? ' · Full' : ''}
                              </option>
                            );
                          })}
                        </select>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      {/* Add Room Modal */}
      <Modal
        open={addOpen}
        onClose={() => !busyAdd && setAddOpen(false)}
        title="Add Expo Room"
        subtitle="Create a new project expo room and set its team capacity."
        maxWidth="max-w-md"
      >
        <form onSubmit={handleAddRoom} className="space-y-4">
          {addError && <Alert variant="error">{addError}</Alert>}
          <Field label="Room Number">
            <input
              type="text"
              required
              maxLength={24}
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
                maxLength={80}
                value={roomForm.building}
                onChange={(e) => setRoomForm({ ...roomForm, building: e.target.value })}
                className={inputClass}
              />
            </Field>
            <Field label="Floor">
              <input
                type="text"
                required
                maxLength={40}
                value={roomForm.floor}
                onChange={(e) => setRoomForm({ ...roomForm, floor: e.target.value })}
                className={inputClass}
              />
            </Field>
          </div>
          <Field label="Team Capacity" hint="1 to 60 teams">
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
          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
            <Button variant="secondary" onClick={() => setAddOpen(false)} disabled={busyAdd}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={busyAdd}>
              {busyAdd ? 'Creating...' : 'Create Room'}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(confirmRoom)}
        onClose={() => setConfirmRoom(null)}
        onConfirm={handleDeleteRoom}
        busy={busyDelete}
        title={`Delete Room ${confirmRoom?.roomNo ?? ''}?`}
        description={
          confirmRoom && confirmRoom.assignedCount > 0
            ? `${confirmRoom.assignedCount} team(s) currently assigned to ${confirmRoom.roomNo} will become unassigned.`
            : `Remove empty room ${confirmRoom?.roomNo ?? ''} from the expo venue list.`
        }
        confirmLabel="Delete Room"
      />
    </div>
  );
};
