import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  ShieldAlert,
  Shuffle,
  Users,
} from 'lucide-react';
import type { AutoAssignJudgesPreview } from '../../../../server/services/judgeAllocationService.ts';
import {
  Alert,
  Badge,
  Button,
  Modal,
  SearchInput,
  selectClass,
  selectCompactClass,
} from '../../ui/Primitives.tsx';
import { CubeLoader } from '../../ui/loaders/index.ts';

export type JudgeAutoPreviewData = AutoAssignJudgesPreview;

export function normalizeJudgeAutoPreview(raw: unknown): JudgeAutoPreviewData {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Server returned an invalid judge allocation preview response.');
  }
  const obj = raw as Record<string, unknown>;
  const s = (obj.summary && typeof obj.summary === 'object' ? obj.summary : {}) as Record<
    string,
    unknown
  >;

  const rows = Array.isArray(obj.rows) ? obj.rows : [];
  const shortageWarnings = Array.isArray(obj.shortageWarnings)
    ? obj.shortageWarnings.map((w) => String(w))
    : [];
  const departmentShortages = Array.isArray(obj.departmentShortages)
    ? obj.departmentShortages
    : [];
  const ambiguousRooms = Array.isArray(obj.ambiguousRooms) ? obj.ambiguousRooms : [];
  const multiRoomFlags = Array.isArray(obj.multiRoomFlags) ? obj.multiRoomFlags : [];
  const judgeWorkloads = Array.isArray(obj.judgeWorkloads) ? obj.judgeWorkloads : [];
  const eligibleJudges = Array.isArray(obj.eligibleJudges) ? obj.eligibleJudges : [];

  return {
    emptyMessage: typeof obj.emptyMessage === 'string' ? obj.emptyMessage : null,
    allowCrossDepartment: Boolean(obj.allowCrossDepartment),
    canCommitCrossDepartment: Boolean(obj.canCommitCrossDepartment),
    summary: {
      totalRegisteredJudges: Number(s.totalRegisteredJudges ?? 0),
      availableActiveJudges: Number(s.availableActiveJudges ?? 0),
      occupiedRooms: Number(s.occupiedRooms ?? 0),
      emptyRooms: Number(s.emptyRooms ?? 0),
      requiredJudgeAssignments: Number(s.requiredJudgeAssignments ?? 0),
      existingAssignments: Number(s.existingAssignments ?? 0),
      proposedNewAssignments: Number(s.proposedNewAssignments ?? 0),
      fullyCoveredRooms: Number(s.fullyCoveredRooms ?? 0),
      partiallyCoveredRooms: Number(s.partiallyCoveredRooms ?? 0),
      roomsWithoutJudges: Number(s.roomsWithoutJudges ?? 0),
      conflictRooms: Number(s.conflictRooms ?? 0),
      departmentShortagesCount: Number(s.departmentShortagesCount ?? departmentShortages.length),
      multiRoomAssignmentCount: Number(s.multiRoomAssignmentCount ?? multiRoomFlags.length),
    },
    shortageWarnings,
    departmentShortages,
    ambiguousRooms,
    multiRoomFlags,
    rows,
    judgeWorkloads,
    eligibleJudges,
  };
}

function coverageBadge(status: JudgeAutoPreviewData['rows'][number]['coverageStatus']) {
  if (status === 'FULLY_COVERED') {
    return <Badge variant="success">Fully Covered (2/2)</Badge>;
  }
  if (status === 'PARTIAL_COVERAGE') {
    return <Badge variant="warning">Partial Coverage (1/2)</Badge>;
  }
  if (status === 'UNASSIGNED') {
    return <Badge variant="danger">Unassigned (0/2)</Badge>;
  }
  if (status === 'CONFLICT') {
    return <Badge variant="danger">Assignment Conflict</Badge>;
  }
  return <Badge variant="neutral">Empty Room · Not Required</Badge>;
}

export interface AutoAssignJudgesModalProps {
  open: boolean;
  preview: JudgeAutoPreviewData | null;
  loading: boolean;
  committing: boolean;
  error: string | null;
  overrides: Record<string, string[]>;
  onChangeOverrides: (next: Record<string, string[]>) => void;
  onToggleCrossDepartment: (next: boolean) => void;
  onRegenerate: () => void;
  onConfirm: () => void;
  onClose: () => void;
}

export const AutoAssignJudgesModal: React.FC<AutoAssignJudgesModalProps> = ({
  open,
  preview,
  loading,
  committing,
  error,
  overrides,
  onChangeOverrides,
  onToggleCrossDepartment,
  onRegenerate,
  onConfirm,
  onClose,
}) => {
  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');

  const departments = useMemo(() => {
    if (!preview) return [];
    return Array.from(
      new Set(
        preview.rows
          .filter((r) => r.teamsCount > 0 && r.department && r.department !== '—')
          .map((r) => r.department),
      ),
    ).sort();
  }, [preview]);

  const filteredRows = useMemo(() => {
    if (!preview) return [];
    const q = search.trim().toLowerCase();
    return preview.rows.filter((r) => {
      if (deptFilter !== 'ALL' && r.department !== deptFilter) return false;
      if (statusFilter !== 'ALL' && r.coverageStatus !== statusFilter) return false;
      if (!q) return true;
      const judgeNames = [
        r.judge1?.fullName ?? '',
        r.judge2?.fullName ?? '',
        ...r.extraJudges.map((j) => j.fullName),
      ]
        .join(' ')
        .toLowerCase();
      return (
        r.roomNo.toLowerCase().includes(q) ||
        r.department.toLowerCase().includes(q) ||
        (r.subjectCode ?? '').toLowerCase().includes(q) ||
        (r.subjectName ?? '').toLowerCase().includes(q) ||
        judgeNames.includes(q)
      );
    });
  }, [preview, search, deptFilter, statusFilter]);

  const totalNetNewAssignments = useMemo(() => {
    if (!preview) return 0;
    return preview.rows.reduce((sum, row) => {
      if (row.teamsCount === 0 || row.coverageStatus === 'CONFLICT') return sum;
      const existingSet = new Set(row.existingJudgeIds);
      const effectiveIds = overrides[row.roomNo] ?? row.proposedJudgeIds;
      const added = effectiveIds.filter((id) => id && !existingSet.has(id));
      return sum + added.length;
    }, 0);
  }, [preview, overrides]);

  const handleSelectSlotJudge = (
    row: JudgeAutoPreviewData['rows'][number],
    slotIndex: 0 | 1,
    nextJudgeId: string,
  ) => {
    const existingSet = new Set(row.existingJudgeIds);
    const currentPair = [...(overrides[row.roomNo] ?? row.proposedJudgeIds)];
    const slot0 = currentPair[0] ?? '';
    const slot1 = currentPair[1] ?? '';

    const updated = slotIndex === 0 ? [nextJudgeId, slot1] : [slot0, nextJudgeId];
    // Preserve existing judges & remove empty/duplicate slots
    const deduped: string[] = [];
    for (const jid of [...row.existingJudgeIds, ...updated]) {
      if (!jid) continue;
      if (existingSet.has(jid) && !deduped.includes(jid)) {
        deduped.push(jid);
      } else if (!deduped.includes(jid) && deduped.length < 2) {
        deduped.push(jid);
      }
    }
    onChangeOverrides({
      ...overrides,
      [row.roomNo]: deduped,
    });
  };

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!committing) onClose();
      }}
      title="Auto Assign Judges"
      subtitle="Strict 2-judge panel per occupied room · Department-matched · Preserves existing assignments and evaluations"
      maxWidth="max-w-5xl"
    >
      {loading && !preview ? (
        <div className="py-10 flex justify-center">
          <CubeLoader variant="section" message="Calculating judge allocation preview..." />
        </div>
      ) : (
        <div className="space-y-4">
          {error && <Alert variant="error">{error}</Alert>}

          {preview?.emptyMessage && (
            <Alert
              variant={
                preview.emptyMessage.startsWith('All occupied rooms')
                  ? 'success'
                  : 'warning'
              }
            >
              {preview.emptyMessage}
            </Alert>
          )}

          {preview && (
            <>
              {/* 10 Summary Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 text-xs">
                <div className="p-2.5 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-default)]">
                  <p className="text-[var(--text-muted)]">Registered Judges</p>
                  <p className="font-mono font-bold text-base text-[var(--text-heading)] mt-0.5">
                    {preview.summary.totalRegisteredJudges}
                  </p>
                </div>
                <div className="p-2.5 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-default)]">
                  <p className="text-[var(--text-muted)]">Active Judges</p>
                  <p className="font-mono font-bold text-base text-[var(--text-heading)] mt-0.5">
                    {preview.summary.availableActiveJudges}
                  </p>
                </div>
                <div className="p-2.5 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-default)]">
                  <p className="text-[var(--text-muted)]">Occupied Rooms</p>
                  <p className="font-mono font-bold text-base text-[var(--text-heading)] mt-0.5">
                    {preview.summary.occupiedRooms}
                  </p>
                </div>
                <div className="p-2.5 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-default)]">
                  <p className="text-[var(--text-muted)]">Required Slots (2/Room)</p>
                  <p className="font-mono font-bold text-base text-[var(--text-heading)] mt-0.5">
                    {preview.summary.requiredJudgeAssignments}
                  </p>
                </div>
                <div className="p-2.5 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-default)]">
                  <p className="text-[var(--text-muted)]">Existing Assignments</p>
                  <p className="font-mono font-bold text-base text-[var(--text-heading)] mt-0.5">
                    {preview.summary.existingAssignments}
                  </p>
                </div>
                <div className="p-2.5 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-default)]">
                  <p className="text-[var(--text-muted)]">Proposed New</p>
                  <p className="font-mono font-bold text-base text-[var(--status-success-text)] mt-0.5">
                    +{totalNetNewAssignments}
                  </p>
                </div>
                <div className="p-2.5 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-default)]">
                  <p className="text-[var(--text-muted)]">Fully Covered (2/2)</p>
                  <p className="font-mono font-bold text-base text-[var(--status-success-text)] mt-0.5">
                    {preview.summary.fullyCoveredRooms}
                  </p>
                </div>
                <div className="p-2.5 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-default)]">
                  <p className="text-[var(--text-muted)]">Partially Covered (1/2)</p>
                  <p className="font-mono font-bold text-base text-[var(--status-warning-text)] mt-0.5">
                    {preview.summary.partiallyCoveredRooms}
                  </p>
                </div>
                <div className="p-2.5 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-default)]">
                  <p className="text-[var(--text-muted)]">Rooms Without Judges</p>
                  <p className="font-mono font-bold text-base text-[var(--status-danger-text)] mt-0.5">
                    {preview.summary.roomsWithoutJudges}
                  </p>
                </div>
                <div className="p-2.5 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-default)]">
                  <p className="text-[var(--text-muted)]">Dept Shortages</p>
                  <p className="font-mono font-bold text-base text-[var(--status-warning-text)] mt-0.5">
                    {preview.summary.departmentShortagesCount}
                  </p>
                </div>
              </div>

              {/* Warnings & Cross-Department Explicit Consent */}
              {(preview.shortageWarnings.length > 0 ||
                preview.multiRoomFlags.length > 0 ||
                preview.canCommitCrossDepartment) && (
                <div className="space-y-2">
                  {preview.shortageWarnings.length > 0 && (
                    <Alert variant="warning">
                      <div className="space-y-1 text-xs">
                        <p className="font-semibold flex items-center gap-1.5">
                          <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                          Department Coverage &amp; Manual Review Notices
                        </p>
                        <ul className="list-disc pl-5 space-y-0.5">
                          {preview.shortageWarnings.map((w) => (
                            <li key={w}>{w}</li>
                          ))}
                        </ul>
                      </div>
                    </Alert>
                  )}

                  {(preview.canCommitCrossDepartment || preview.allowCrossDepartment) && (
                    <label className="flex items-start gap-2.5 p-3 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-default)] text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={preview.allowCrossDepartment}
                        disabled={loading || committing}
                        onChange={(e) => onToggleCrossDepartment(e.target.checked)}
                        className="mt-0.5 accent-[var(--accent)]"
                      />
                      <span>
                        <strong className="text-[var(--text-heading)] block">
                          Approve cross-department assignments where same-department judges are insufficient
                        </strong>
                        <span className="text-[var(--text-muted)]">
                          When unchecked, unrelated department judges are never assigned silently.
                        </span>
                      </span>
                    </label>
                  )}

                  {preview.multiRoomFlags.length > 0 && (
                    <Alert variant="info">
                      <div className="text-xs space-y-0.5">
                        <p className="font-semibold flex items-center gap-1.5">
                          <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
                          Multi-Room Workload Flag ({preview.multiRoomFlags.length} judge(s))
                        </p>
                        <p>
                          No concurrent room-time schedule is configured; multi-room assignments are flagged for physical availability review:{' '}
                          {preview.multiRoomFlags
                            .slice(0, 5)
                            .map((f) => `${f.judgeName} (${f.rooms.join(', ')})`)
                            .join('; ')}
                          {preview.multiRoomFlags.length > 5
                            ? ` +${preview.multiRoomFlags.length - 5} more`
                            : ''}
                        </p>
                      </div>
                    </Alert>
                  )}
                </div>
              )}

              {/* Search & Filters */}
              <div className="flex flex-wrap items-center gap-2.5">
                <SearchInput
                  value={search}
                  onChange={setSearch}
                  placeholder="Filter room, department, or judge..."
                  ariaLabel="Filter preview table"
                  className="flex-1 min-w-[200px]"
                />
                <select
                  aria-label="Filter preview by department"
                  value={deptFilter}
                  onChange={(e) => setDeptFilter(e.target.value)}
                  className={`${selectClass} sm:w-auto`}
                >
                  <option value="ALL">All Departments</option>
                  {departments.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Filter preview by coverage status"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className={`${selectClass} sm:w-auto`}
                >
                  <option value="ALL">All Coverage Statuses</option>
                  <option value="FULLY_COVERED">Fully Covered (2/2)</option>
                  <option value="PARTIAL_COVERAGE">Partial Coverage (1/2)</option>
                  <option value="UNASSIGNED">Unassigned (0/2)</option>
                  <option value="CONFLICT">Assignment Conflict</option>
                  <option value="EMPTY_ROOM">Empty Room</option>
                </select>
              </div>

              {/* Preview Proposal Table */}
              <div className="max-h-72 overflow-auto rounded-[var(--radius-sm)] border border-[var(--border-default)]">
                <table className="w-full text-xs text-left min-w-[740px]">
                  <thead className="sticky top-0 border-b border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] text-[var(--text-muted)]">
                    <tr>
                      <th className="py-2.5 px-3">Room Number</th>
                      <th className="py-2.5 px-3">Dept · Sem · Subject</th>
                      <th className="py-2.5 px-3 text-right">Teams</th>
                      <th className="py-2.5 px-3">Judge 1</th>
                      <th className="py-2.5 px-3">Judge 2</th>
                      <th className="py-2.5 px-3">Coverage Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-default)]">
                    {filteredRows.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-6 text-center text-[var(--text-muted)]">
                          No rooms match the selected preview filters.
                        </td>
                      </tr>
                    ) : (
                      filteredRows.map((row) => {
                        const existingSet = new Set(row.existingJudgeIds);
                        const effectiveIds = overrides[row.roomNo] ?? row.proposedJudgeIds;
                        const slot0Id = effectiveIds[0] ?? '';
                        const slot1Id = effectiveIds[1] ?? '';

                        const renderJudgeCell = (slotIdx: 0 | 1, selectedId: string, otherId: string) => {
                          if (row.teamsCount === 0) {
                            return <span className="text-[var(--text-muted)]">—</span>;
                          }
                          if (row.coverageStatus === 'CONFLICT') {
                            const jObj = slotIdx === 0 ? row.judge1 : row.judge2;
                            return jObj ? (
                              <span className="font-medium text-[var(--text-heading)]">
                                {jObj.fullName}
                              </span>
                            ) : (
                              <span>—</span>
                            );
                          }
                          if (selectedId && existingSet.has(selectedId)) {
                            const existingJudge =
                              (row.judge1?.id === selectedId ? row.judge1 : null) ??
                              (row.judge2?.id === selectedId ? row.judge2 : null);
                            return (
                              <div className="flex items-center gap-1.5">
                                <CheckCircle2
                                  className="w-3.5 h-3.5 text-[var(--status-success-text)] shrink-0"
                                  aria-hidden="true"
                                />
                                <span className="font-medium text-[var(--text-heading)]">
                                  {existingJudge?.fullName ?? 'Existing Judge'}
                                </span>
                                <Badge variant="neutral">Existing</Badge>
                              </div>
                            );
                          }
                          return (
                            <select
                              aria-label={`Select Judge ${slotIdx + 1} for room ${row.roomNo}`}
                              value={selectedId}
                              disabled={loading || committing}
                              onChange={(e) =>
                                handleSelectSlotJudge(row, slotIdx, e.target.value)
                              }
                              className={`${selectCompactClass} w-full max-w-[210px]`}
                            >
                              <option value="">Unassigned</option>
                              {preview.eligibleJudges
                                .filter((j) => j.id !== otherId)
                                .map((j) => (
                                  <option key={j.id} value={j.id}>
                                    {j.fullName} ({j.department || 'Panel'} · {j.assignedTeamsCount}t)
                                  </option>
                                ))}
                            </select>
                          );
                        };

                        const effectiveStatus =
                          row.teamsCount === 0
                            ? 'EMPTY_ROOM'
                            : row.coverageStatus === 'CONFLICT'
                              ? 'CONFLICT'
                              : effectiveIds.length >= 2
                                ? 'FULLY_COVERED'
                                : effectiveIds.length === 1
                                  ? 'PARTIAL_COVERAGE'
                                  : 'UNASSIGNED';

                        return (
                          <tr key={row.roomId}>
                            <td className="py-2.5 px-3 font-mono font-semibold text-[var(--text-heading)] whitespace-nowrap">
                              {row.roomNo}
                              <p className="font-sans font-normal text-[11px] text-[var(--text-muted)]">
                                {row.building}
                              </p>
                            </td>
                            <td className="py-2.5 px-3">
                              {row.department !== '—' ? (
                                <div className="space-y-0.5">
                                  <Badge variant={row.ambiguousDepartment ? 'warning' : 'info'}>
                                    {row.department}
                                    {row.semester ? ` · Sem ${row.semester}` : ''}
                                    {row.subjectCode ? ` · ${row.subjectCode}` : ''}
                                  </Badge>
                                  {row.subjectName && row.subjectName !== row.subjectCode && (
                                    <p className="text-[10px] text-[var(--text-muted)] truncate max-w-[160px]">
                                      {row.subjectName}
                                    </p>
                                  )}
                                </div>
                              ) : (
                                <span className="text-[var(--text-muted)]">—</span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-semibold">
                              {row.teamsCount}
                            </td>
                            <td className="py-2.5 px-3">
                              {renderJudgeCell(0, slot0Id, slot1Id)}
                            </td>
                            <td className="py-2.5 px-3">
                              {renderJudgeCell(1, slot1Id, slot0Id)}
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              {coverageBadge(effectiveStatus)}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {/* Judge Workload Summary */}
              {preview.judgeWorkloads.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-[var(--text-heading)] flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 theme-accent-text" aria-hidden="true" />
                    Judge Workload Summary ({preview.judgeWorkloads.length} active)
                  </p>
                  <div className="flex flex-wrap gap-2 max-h-28 overflow-y-auto p-0.5">
                    {preview.judgeWorkloads.map((jw) => (
                      <div
                        key={jw.judgeId}
                        className="px-2.5 py-1.5 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-default)] text-xs flex items-center gap-2"
                      >
                        <span className="font-medium text-[var(--text-heading)]">
                          {jw.fullName}
                        </span>
                        <span className="text-[var(--text-muted)]">({jw.department})</span>
                        <span className="font-mono text-[var(--text-secondary)]">
                          {jw.projectedRoomsCount} room(s) · {jw.assignedTeamsCount} team(s)
                        </span>
                        {jw.isMultiRoom && <Badge variant="warning">Multi-Room</Badge>}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}

          {/* Footer Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[var(--border-subtle)]">
            <Button
              variant="outline"
              size="sm"
              loading={loading}
              disabled={loading || committing}
              onClick={onRegenerate}
            >
              {!loading && <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />}
              Regenerate Preview
            </Button>

            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                disabled={committing}
                onClick={onClose}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                loading={committing}
                disabled={loading || committing || !preview || totalNetNewAssignments === 0}
                onClick={onConfirm}
              >
                {!committing && <Shuffle className="w-3.5 h-3.5" aria-hidden="true" />}
                Confirm Assignment ({totalNetNewAssignments})
              </Button>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
};
