import React, { useEffect, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { Camera, CameraOff, Upload, Download, CheckCircle2, Search, Users } from 'lucide-react';
import { apiFetch } from '../../lib/api.ts';
import { downloadAttendancePdf, type AttendancePdfRow } from '../../lib/pdfUtils.ts';
import type { Team, TeamMember } from '../../shared/types.ts';
import { buttonPrimary, buttonSecondary, inputClass, SkeletonRows } from '../ui/Primitives.tsx';

interface LoadedTeam {
  team: Team & { leaderName: string };
  members: TeamMember[];
}

export const VolunteerPortal: React.FC<{
  onToast: (type: 'success' | 'error', message: string) => void;
}> = ({ onToast }) => {
  const [manualCode, setManualCode] = useState('');
  const [loaded, setLoaded] = useState<LoadedTeam | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [presentList, setPresentList] = useState<AttendancePdfRow[]>([]);
  const [totalEnrolled, setTotalEnrolled] = useState(0);
  const [eventTitle, setEventTitle] = useState('Innovnexus');
  const [loadingList, setLoadingList] = useState(true);
  const [searchFilter, setSearchFilter] = useState('');

  const [cameraOn, setCameraOn] = useState(false);
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const fileScannerId = 'inx-photo-scanner-tmp';

  const loadList = async () => {
    setLoadingList(true);
    try {
      const res = await apiFetch<{
        eventTitle: string;
        totalEnrolled: number;
        rows: AttendancePdfRow[];
      }>('/api/volunteer/attendance-list');
      setEventTitle(res.eventTitle);
      setTotalEnrolled(res.totalEnrolled);
      setPresentList(res.rows);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to load attendance list');
    } finally {
      setLoadingList(false);
    }
  };

  useEffect(() => {
    void loadList();
    return () => {
      void stopCamera();
    };
  }, []);

  const lookupTeam = async (code: string) => {
    const clean = code.trim();
    if (!clean) return;
    try {
      const res = await apiFetch<LoadedTeam>('/api/volunteer/lookup-team', {
        method: 'POST',
        body: JSON.stringify({ code: clean }),
      });
      setLoaded(res);
      setSelectedIds(new Set(res.members.map((m) => m.id)));
      onToast('success', `Loaded team ${res.team.teamName} (${res.members.length} members).`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Team QR not found');
    }
  };

  const stopCamera = async () => {
    if (scannerRef.current) {
      try {
        await scannerRef.current.stop();
        scannerRef.current.clear();
      } catch {
        // ignore stop errors
      }
      scannerRef.current = null;
    }
    setCameraOn(false);
  };

  const startCamera = () => {
    setCameraOn(true);
    setTimeout(async () => {
      try {
        const instance = new Html5Qrcode('inx-vol-camera');
        scannerRef.current = instance;
        await instance.start(
          { facingMode: 'environment' },
          { fps: 10, qrbox: { width: 220, height: 220 } },
          async (decoded) => {
            await stopCamera();
            await lookupTeam(decoded);
          },
          () => undefined,
        );
      } catch {
        setCameraOn(false);
        onToast('error', 'Camera blocked or unavailable. Use Photo Capture or enter Team ID.');
      }
    }, 80);
  };

  const handlePhotoScan = async (file: File) => {
    try {
      const html5Qr = new Html5Qrcode(fileScannerId);
      const decoded = await html5Qr.scanFile(file, true);
      html5Qr.clear();
      await lookupTeam(decoded);
    } catch {
      onToast('error', 'Could not detect a clear QR code in that photo. Try again closer.');
    }
  };

  const markPresent = async (studentIds: string[], present = true) => {
    if (studentIds.length === 0) return;
    try {
      await apiFetch('/api/volunteer/mark-attendance', {
        method: 'POST',
        body: JSON.stringify({ studentIds, present }),
      });
      onToast('success', present ? `Marked ${studentIds.length} member(s) present.` : 'Updated status.');
      if (loaded) {
        const refreshed = await apiFetch<LoadedTeam>('/api/volunteer/lookup-team', {
          method: 'POST',
          body: JSON.stringify({ code: loaded.team.teamCode }),
        });
        setLoaded(refreshed);
      }
      await loadList();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Could not update attendance');
    }
  };

  const q = searchFilter.trim().toLowerCase();
  const filteredRows = presentList.filter(
    (r) =>
      !q ||
      r.teamName.toLowerCase().includes(q) ||
      r.fullName.toLowerCase().includes(q) ||
      r.department.toLowerCase().includes(q) ||
      r.section.toLowerCase().includes(q) ||
      r.roomNo.toLowerCase().includes(q),
  );

  return (
    <div className="space-y-6">
      <div id={fileScannerId} className="hidden" />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Scanner + Photo Capture */}
        <div className="lg:col-span-5 rounded-xl theme-surface p-6 space-y-4">
          <div>
            <h2 className="text-lg font-semibold text-white">Scan Team QR</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Use live camera, capture a photo of the QR code, or type the Team ID.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => (cameraOn ? void stopCamera() : startCamera())}
              className={`${cameraOn ? buttonSecondary : buttonPrimary} text-xs py-2 px-3`}
            >
              {cameraOn ? <CameraOff className="w-4 h-4" /> : <Camera className="w-4 h-4" />}
              {cameraOn ? 'Stop Camera' : 'Open Camera'}
            </button>

            <label className={`${buttonSecondary} text-xs py-2 px-3 cursor-pointer`}>
              <Upload className="w-4 h-4" />
              Take / Upload QR Photo
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handlePhotoScan(f);
                  e.target.value = '';
                }}
              />
            </label>
          </div>

          {cameraOn && (
            <div className="rounded-lg overflow-hidden bg-black/50 border border-white/[0.1]">
              <div id="inx-vol-camera" className="w-full" />
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void lookupTeam(manualCode);
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              placeholder="Enter Team ID (e.g. INX-101)"
              className={`${inputClass} text-xs font-mono uppercase`}
            />
            <button type="submit" className={`${buttonPrimary} text-xs py-2 px-3`}>
              Find
            </button>
          </form>

          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
            <span>Quick demo codes:</span>
            {['INX-101', 'INX-102', 'INX-104'].map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => {
                  setManualCode(c);
                  void lookupTeam(c);
                }}
                className="font-mono theme-accent-text hover:underline cursor-pointer"
              >
                {c}
              </button>
            ))}
          </div>
        </div>

        {/* Loaded Team Teammates Checklist */}
        <div className="lg:col-span-7 rounded-xl theme-surface p-6">
          {!loaded ? (
            <div className="h-full min-h-[200px] flex flex-col items-center justify-center text-center">
              <Users className="w-8 h-8 text-slate-500 mb-2" />
              <p className="text-sm font-medium text-white">Scan a team QR to view all teammates</p>
              <p className="text-xs text-slate-400 mt-1">
                All members will appear here so you can mark attendance individually or all at once.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-white/[0.08]">
                <div>
                  <p className="text-xs font-mono theme-accent-text">
                    {loaded.team.teamCode} · Room {loaded.team.roomNo || 'Pending'}
                  </p>
                  <h3 className="text-xl font-semibold text-white">{loaded.team.teamName}</h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {loaded.team.department} · Sec {loaded.team.section} · {loaded.team.subject} · {loaded.team.className}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void markPresent(loaded.members.map((m) => m.id), true)}
                  className={`${buttonPrimary} text-xs py-2 px-3`}
                >
                  <CheckCircle2 className="w-4 h-4" />
                  Mark All Present
                </button>
              </div>

              <div className="space-y-2">
                {loaded.members.map((m) => {
                  const checked = selectedIds.has(m.id);
                  return (
                    <div
                      key={m.id}
                      className="rounded-lg bg-black/25 border border-white/[0.08] px-4 py-3 flex items-center justify-between gap-3"
                    >
                      <label className="flex items-center gap-3 cursor-pointer min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setSelectedIds((prev) => {
                              const next = new Set(prev);
                              if (next.has(m.id)) next.delete(m.id);
                              else next.add(m.id);
                              return next;
                            })
                          }
                          className="accent-sky-400 w-4 h-4"
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-white truncate">
                            {m.fullName} {m.isLeader ? <span className="text-xs theme-accent-text ml-1">Leader</span> : null}
                          </p>
                          <p className="text-xs font-mono text-slate-400">{m.studentCode}</p>
                        </div>
                      </label>
                      <button
                        type="button"
                        onClick={() => void markPresent([m.id], !m.present)}
                        className={`px-3 py-1 rounded-md text-xs font-medium cursor-pointer ${
                          m.present
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                            : 'bg-white/[0.06] text-slate-300 hover:bg-white/[0.12]'
                        }`}
                      >
                        {m.present ? 'Present' : 'Mark Present'}
                      </button>
                    </div>
                  );
                })}
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={selectedIds.size === 0}
                  onClick={() => void markPresent(Array.from(selectedIds), true)}
                  className={`${buttonSecondary} text-xs py-1.5 px-3`}
                >
                  Mark Selected Present ({selectedIds.size})
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Marked Present Table + Clean PDF Export */}
      <div className="rounded-xl theme-surface overflow-hidden">
        <div className="p-5 border-b border-white/[0.08] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold text-white">
              Marked Present List ({presentList.length} / {totalEnrolled})
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Includes team name, section, department, subject, class, and room number.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchFilter}
                onChange={(e) => setSearchFilter(e.target.value)}
                placeholder="Filter list..."
                className={`${inputClass} pl-8 py-1.5 text-xs w-44`}
              />
            </div>
            <button
              type="button"
              onClick={() => downloadAttendancePdf(eventTitle, filteredRows)}
              disabled={filteredRows.length === 0}
              className={`${buttonPrimary} text-xs py-1.5 px-3`}
            >
              <Download className="w-3.5 h-3.5" />
              Download PDF
            </button>
          </div>
        </div>

        {loadingList ? (
          <div className="p-4"><SkeletonRows count={5} /></div>
        ) : filteredRows.length === 0 ? (
          <p className="p-8 text-center text-sm text-slate-400">No students marked present yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-black/25 border-b border-white/[0.08] text-slate-400">
                <tr>
                  <th className="py-2.5 px-4 font-medium">Team Name</th>
                  <th className="py-2.5 px-4 font-medium">Student</th>
                  <th className="py-2.5 px-4 font-medium">Dept</th>
                  <th className="py-2.5 px-4 font-medium">Sec</th>
                  <th className="py-2.5 px-4 font-medium">Subject</th>
                  <th className="py-2.5 px-4 font-medium">Class</th>
                  <th className="py-2.5 px-4 font-medium">Room No</th>
                  <th className="py-2.5 px-4 font-medium text-right">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {filteredRows.map((r) => (
                  <tr key={`${r.teamCode}-${r.studentCode}`} className="hover:bg-white/[0.02]">
                    <td className="py-2.5 px-4 font-medium text-white whitespace-nowrap">
                      {r.teamName} <span className="font-mono text-slate-500 text-[11px]">{r.teamCode}</span>
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <span className="text-slate-100">{r.fullName}</span>
                      <span className="block font-mono text-[11px] text-slate-500">{r.studentCode}</span>
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-300">{r.department}</td>
                    <td className="py-2.5 px-4 font-mono text-slate-300">{r.section}</td>
                    <td className="py-2.5 px-4 text-slate-300">{r.subject}</td>
                    <td className="py-2.5 px-4 text-slate-300 whitespace-nowrap">{r.className}</td>
                    <td className="py-2.5 px-4 font-mono theme-accent-text whitespace-nowrap">{r.roomNo}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-400 whitespace-nowrap">
                      {r.markedAt ? new Date(r.markedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
