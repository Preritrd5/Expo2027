import React, { useMemo, useState } from 'react';
import { Download, RotateCcw } from 'lucide-react';
import { downloadAttendancePdf, type AttendancePdfRow } from '../../../lib/pdfUtils.ts';
import {
  Badge,
  Button,
  EmptyState,
  SearchInput,
  selectClass,
} from '../../ui/Primitives.tsx';
import { DocumentLoader, SkeletonTable } from '../../ui/loaders/index.ts';

export const AttendanceRecordsSection: React.FC<{
  eventTitle: string;
  rows: AttendancePdfRow[];
  totalEnrolled: number;
  loading: boolean;
  onToast: (type: 'success' | 'error', message: string) => void;
}> = ({ eventTitle, rows, totalEnrolled, loading, onToast }) => {
  const [searchFilter, setSearchFilter] = useState('');
  const [roomFilter, setRoomFilter] = useState('ALL');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [exporting, setExporting] = useState(false);

  const roomOptions = useMemo(
    () => Array.from(new Set(rows.map((r) => r.roomNo).filter(Boolean))).sort(),
    [rows],
  );
  const deptOptions = useMemo(
    () => Array.from(new Set(rows.map((r) => r.department).filter(Boolean))).sort(),
    [rows],
  );

  const hasActiveFilter =
    Boolean(searchFilter.trim()) || roomFilter !== 'ALL' || deptFilter !== 'ALL';

  const filteredRows = useMemo(() => {
    const q = searchFilter.trim().toLowerCase();
    return rows.filter((r) => {
      if (roomFilter !== 'ALL' && r.roomNo !== roomFilter) return false;
      if (deptFilter !== 'ALL' && r.department !== deptFilter) return false;
      if (!q) return true;
      return (
        r.teamName.toLowerCase().includes(q) ||
        r.teamCode.toLowerCase().includes(q) ||
        r.fullName.toLowerCase().includes(q) ||
        r.studentCode.toLowerCase().includes(q) ||
        r.department.toLowerCase().includes(q) ||
        r.section.toLowerCase().includes(q) ||
        r.roomNo.toLowerCase().includes(q) ||
        r.subject.toLowerCase().includes(q)
      );
    });
  }, [rows, searchFilter, roomFilter, deptFilter]);

  const resetFilters = () => {
    setSearchFilter('');
    setRoomFilter('ALL');
    setDeptFilter('ALL');
  };

  const handleExportPdf = async () => {
    if (filteredRows.length === 0 || exporting) return;
    setExporting(true);
    try {
      await downloadAttendancePdf(eventTitle, filteredRows);
      onToast(
        'success',
        hasActiveFilter
          ? `Filtered attendance PDF (${filteredRows.length} record(s)) download initiated.`
          : `Complete attendance PDF (${filteredRows.length} record(s)) download initiated.`,
      );
    } catch {
      onToast('error', 'Could not generate attendance PDF.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="rounded-[var(--radius-lg)] theme-surface overflow-hidden">
      <div className="p-5 border-b border-[var(--border-subtle)] space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="type-section-title">Attendance Records</h2>
            <p className="type-caption mt-0.5 tabular-nums">
              Showing {filteredRows.length} of {rows.length} checked-in ({totalEnrolled} enrolled)
            </p>
          </div>
          <Button
            size="md"
            variant="primary"
            loading={exporting}
            loadingIcon={<DocumentLoader variant="inline" />}
            disabled={filteredRows.length === 0 || exporting}
            onClick={() => void handleExportPdf()}
          >
            {!exporting && <Download className="w-4 h-4" aria-hidden="true" />}
            {exporting
              ? 'Generating PDF...'
              : hasActiveFilter
                ? `Export Filtered PDF (${filteredRows.length})`
                : `Export All Present PDF (${filteredRows.length})`}
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <SearchInput
            value={searchFilter}
            onChange={setSearchFilter}
            placeholder="Search name, USN, team, room…"
            ariaLabel="Search attendance records"
            className="w-full sm:flex-1 sm:min-w-[220px] sm:max-w-sm"
          />

          <select
            value={roomFilter}
            onChange={(e) => setRoomFilter(e.target.value)}
            aria-label="Filter by room"
            className={`${selectClass} sm:w-auto`}
          >
            <option value="ALL">All Rooms</option>
            {roomOptions.map((rm) => (
              <option key={rm} value={rm}>
                Room {rm}
              </option>
            ))}
          </select>

          <select
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            aria-label="Filter by department"
            className={`${selectClass} sm:w-auto`}
          >
            <option value="ALL">All Departments</option>
            {deptOptions.map((dept) => (
              <option key={dept} value={dept}>
                {dept}
              </option>
            ))}
          </select>

          {hasActiveFilter && (
            <Button size="sm" variant="ghost" onClick={resetFilters}>
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              Reset filters
            </Button>
          )}
        </div>
      </div>

      {loading && rows.length === 0 ? (
        <div className="p-5">
          <SkeletonTable
            columns={['Student', 'Team', 'Dept / Class', 'Room', 'Check-in Time']}
            rows={5}
            label="Loading attendance records"
          />
        </div>
      ) : filteredRows.length === 0 ? (
        <div className="p-5">
          <EmptyState
            title={rows.length === 0 ? 'No students checked in yet' : 'No matching attendance records'}
            description={
              rows.length === 0
                ? 'Scan a team QR code or enter a Team ID above to start marking participants present.'
                : 'Try adjusting or clearing your search query and filters.'
            }
            actionLabel={hasActiveFilter ? 'Reset Filters' : undefined}
            onAction={hasActiveFilter ? resetFilters : undefined}
          />
        </div>
      ) : (
        <>
          {/* Desktop Responsive Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-base text-left min-w-[780px]">
              <thead className="table-head">
                <tr>
                  <th className="py-4 px-5 font-semibold">Student</th>
                  <th className="py-4 px-5 font-semibold">Team</th>
                  <th className="py-4 px-5 font-semibold">Dept / Sec</th>
                  <th className="py-4 px-5 font-semibold">Subject / Class</th>
                  <th className="py-4 px-5 font-semibold">Room</th>
                  <th className="py-4 px-5 font-semibold text-right">Check-In Time</th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.map((r) => (
                  <tr
                    key={r.studentId || `${r.teamCode}-${r.studentCode}`}
                    className="table-row"
                  >
                    <td className="py-4 px-5 whitespace-nowrap">
                      <span className="font-semibold text-[var(--text-heading)]">{r.fullName}</span>
                      <span className="block font-mono text-sm text-[var(--text-muted)]">
                        {r.studentCode}
                      </span>
                    </td>
                    <td className="py-4 px-5 whitespace-nowrap">
                      <span className="font-semibold text-[var(--text-heading)]">{r.teamName}</span>
                      <span className="block font-mono text-sm text-[var(--text-muted)]">
                        {r.teamCode}
                      </span>
                    </td>
                    <td className="py-4 px-5 font-mono text-[var(--text-secondary)] whitespace-nowrap">
                      {r.department} · {r.section}
                    </td>
                    <td className="py-4 px-5">
                      <span className="text-[var(--text-primary)]">{r.subject}</span>
                      <span className="block text-sm text-[var(--text-muted)]">
                        {r.className}
                      </span>
                    </td>
                    <td className="py-4 px-5 font-mono whitespace-nowrap">
                      <Badge variant="accent" className="font-mono">
                        {r.roomNo}
                      </Badge>
                    </td>
                    <td className="py-4 px-5 text-right font-mono tabular-nums text-[var(--text-secondary)] whitespace-nowrap">
                      {r.markedAt
                        ? new Date(r.markedAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })
                        : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile Compact Cards (preserves every detail without horizontal scroll) */}
          <div className="md:hidden divide-y divide-[var(--border-subtle)]">
            {filteredRows.map((r) => (
              <div key={r.studentId || `${r.teamCode}-${r.studentCode}`} className="p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[var(--text-primary)] truncate">
                      {r.fullName}
                    </p>
                    <p className="type-mono-id text-[var(--text-muted)]">{r.studentCode}</p>
                  </div>
                  <Badge variant="accent" className="font-mono shrink-0">
                    {r.roomNo}
                  </Badge>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-[var(--text-secondary)]">
                  <span>
                    {r.teamName} <span className="font-mono text-[var(--text-subtle)]">({r.teamCode})</span>
                  </span>
                  <span className="font-mono">
                    {r.department}-{r.section}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[11px] text-[var(--text-subtle)]">
                  <span className="truncate">
                    {r.subject} · {r.className}
                  </span>
                  <span className="font-mono tabular-nums shrink-0 ml-2">
                    {r.markedAt
                      ? new Date(r.markedAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })
                      : '—'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
};
