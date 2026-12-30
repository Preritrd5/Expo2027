import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { Html5Qrcode } from 'html5-qrcode';
import {
  Camera,
  CameraOff,
  CheckCircle2,
  Clock,
  Flashlight,
  FlashlightOff,
  RefreshCw,
  Search,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { apiFetch } from '../../lib/api.ts';
import type { AttendancePdfRow } from '../../lib/pdfUtils.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import type { Room, Team, TeamMember } from '../../shared/types.ts';
import {
  Alert,
  AnimatedNumber,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  ProgressBar,
  inputClass,
} from '../ui/Primitives.tsx';
import {
  BouncingDots,
  DottedLoader,
  RefreshIndicator,
  RippleLoader,
  SkeletonCardGrid,
} from '../ui/loaders/index.ts';
import { subscribePortalSync } from '../../lib/portalSync.ts';
import { calcAttendancePercentage, getInitials, usePortalFocusSync } from './portalUtils.ts';
import { AttendanceRecordsSection } from './volunteer/AttendanceRecordsSection.tsx';

interface LoadedTeam {
  matchedBy?: 'team' | 'student';
  matchedStudentId?: string | null;
  matchingTeams?: Array<{
    teamId: string;
    teamCode: string;
    teamName: string;
    department: string;
    semester?: number;
    subjectCode?: string;
    subject: string;
    roomNo: string;
  }>;
  team: Team & { leaderName: string; room?: Room | null };
  members: TeamMember[];
}

type ScannerState =
  | 'idle'
  | 'requesting'
  | 'initializing'
  | 'active'
  | 'detected'
  | 'unrecognized'
  | 'denied'
  | 'unavailable'
  | 'error';

const SCANNER_STATUS_COPY: Record<
  ScannerState,
  { label: string; variant: 'neutral' | 'info' | 'accent' | 'success' | 'warning' | 'danger' }
> = {
  idle: { label: 'Camera inactive', variant: 'neutral' },
  requesting: { label: 'Requesting camera permission…', variant: 'info' },
  initializing: { label: 'Initializing camera…', variant: 'info' },
  active: { label: 'Scanning active', variant: 'accent' },
  detected: { label: 'QR detected — looking up team…', variant: 'success' },
  unrecognized: { label: 'QR code unrecognized', variant: 'warning' },
  denied: { label: 'Camera permission denied', variant: 'danger' },
  unavailable: { label: 'Camera unavailable', variant: 'warning' },
  error: { label: 'Camera initialization failed', variant: 'danger' },
};

export const VolunteerPortal: React.FC<{
  onToast: (type: 'success' | 'error', message: string) => void;
}> = ({ onToast }) => {
  const { user } = useAuth();

  const [manualCode, setManualCode] = useState('');
  const [lookupBusy, setLookupBusy] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<LoadedTeam | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const [presentList, setPresentList] = useState<AttendancePdfRow[]>([]);
  const [totalEnrolled, setTotalEnrolled] = useState(0);
  const [eventTitle, setEventTitle] = useState('Project Expo 2027');
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState<string | null>(null);

  const [scannerState, setScannerState] = useState<ScannerState>('idle');
  const [availableCameras, setAvailableCameras] = useState<Array<{ id: string; label: string }>>([]);
  const [activeCameraIndex, setActiveCameraIndex] = useState(0);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [scanFeedback, setScanFeedback] = useState<{
    variant: 'success' | 'warning' | 'error';
    title: string;
    detail: string;
  } | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [marking, setMarking] = useState(false);
  const [markingTargetId, setMarkingTargetId] = useState<string | null>(null);
  const [revertTarget, setRevertTarget] = useState<TeamMember | null>(null);

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const cameraSessionRef = useRef(0);
  const lastDecodedRef = useRef<{ token: string; at: number } | null>(null);
  const lookupEpochRef = useRef(0);
  const listControllerRef = useRef<AbortController | null>(null);
  const fileScannerId = 'inx-photo-scanner-tmp';
  const onToastRef = useRef(onToast);
  onToastRef.current = onToast;

  const cameraOpen =
    scannerState === 'requesting' ||
    scannerState === 'initializing' ||
    scannerState === 'active' ||
    scannerState === 'detected';

  const loadList = useCallback(async (opts?: { silent?: boolean }) => {
    listControllerRef.current?.abort();
    const controller = new AbortController();
    listControllerRef.current = controller;

    if (!opts?.silent) {
      setLoadingList(true);
      setListError(null);
    }
    try {
      const res = await apiFetch<{
        eventTitle: string;
        totalEnrolled: number;
        rows: AttendancePdfRow[];
      }>('/api/volunteer/attendance-list', { signal: controller.signal });
      if (controller.signal.aborted) return;
      setEventTitle(res.eventTitle);
      setTotalEnrolled(res.totalEnrolled);
      setPresentList(res.rows);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      const msg = err instanceof Error ? err.message : 'Failed to load attendance list.';
      if (!opts?.silent) {
        setListError(msg);
        onToastRef.current('error', msg);
      }
    } finally {
      if (!controller.signal.aborted && !opts?.silent) {
        setLoadingList(false);
      }
    }
  }, []);

  const stopCamera = useCallback(async (nextState: ScannerState = 'idle') => {
    cameraSessionRef.current += 1;
    setTorchOn(false);
    setTorchSupported(false);
    const instance = scannerRef.current;
    scannerRef.current = null;
    if (instance) {
      try {
        await instance.stop();
      } catch {
        // ignore stop errors when not running
      }
      try {
        instance.clear();
      } catch {
        // ignore clear errors
      }
    }
    setScannerState(nextState);
  }, []);

  useEffect(() => {
    void loadList();
    return () => {
      listControllerRef.current?.abort();
      void stopCamera('idle');
    };
  }, [loadList, stopCamera]);

  usePortalFocusSync(() => void loadList({ silent: true }), !cameraOpen && !marking && !photoBusy);

  const loadedTeamCodeRef = useRef<string | null>(null);
  loadedTeamCodeRef.current = loaded?.team.teamCode ?? null;

  useEffect(() => {
    return subscribePortalSync((ev) => {
      if (ev.type !== 'rooms_updated') return;
      void loadList({ silent: true });
      const activeTeamCode = loadedTeamCodeRef.current;
      if (activeTeamCode && !cameraOpen && !marking && !photoBusy) {
        void apiFetch<LoadedTeam>('/api/volunteer/lookup-team', {
          method: 'POST',
          body: JSON.stringify({ code: activeTeamCode }),
        })
          .then((fresh) => setLoaded(fresh))
          .catch(() => undefined);
      }
    });
  }, [cameraOpen, loadList, marking, photoBusy]);

  const lookupTeam = async (rawCode: string, fromCamera = false) => {
    const clean = rawCode.trim();
    if (!clean) {
      setLookupError('Enter a Team ID or scan a QR code.');
      return;
    }
    if (lookupBusy) return;

    const epoch = ++lookupEpochRef.current;
    setLookupBusy(true);
    setLookupError(null);
    setScanFeedback(null);
    try {
      const res = await apiFetch<LoadedTeam>('/api/volunteer/lookup-team', {
        method: 'POST',
        body: JSON.stringify({ code: clean }),
      });
      if (epoch !== lookupEpochRef.current) return;
      setLoaded(res);
      const matchedMember =
        res.matchedBy === 'student' && res.matchedStudentId
          ? res.members.find((m) => m.id === res.matchedStudentId) ?? null
          : null;
      const allPresent = res.members.length > 0 && res.members.every((m) => m.present);

      if (matchedMember) {
        setSelectedIds(!matchedMember.present ? new Set([matchedMember.id]) : new Set());
        if (matchedMember.present) {
          setScanFeedback({
            variant: 'warning',
            title: 'Already Checked In',
            detail: `${matchedMember.fullName} (${matchedMember.studentCode}) is already marked present for ${res.team.teamName}.`,
          });
        }
      } else {
        setSelectedIds(new Set(res.members.filter((m) => !m.present).map((m) => m.id)));
        if (allPresent) {
          setScanFeedback({
            variant: 'warning',
            title: 'Already Checked In',
            detail: `All ${res.members.length} member(s) in ${res.team.teamName} are already marked present.`,
          });
        }
      }
      if (fromCamera) {
        setScannerState('idle');
      }
      onToast('success', `Loaded team ${res.team.teamName} (${res.members.length} members).`);
    } catch (err) {
      if (epoch !== lookupEpochRef.current) return;
      const msg = err instanceof Error ? err.message : 'No team matched this QR code or ID.';
      setLookupError(msg);
      const status = (err as { status?: number })?.status;
      setScanFeedback({
        variant: 'error',
        title:
          status === 403
            ? 'Unauthorized QR'
            : status === 0 || status === 408
              ? 'Network Failure'
              : 'Invalid QR / ID',
        detail: msg,
      });
      if (fromCamera) {
        setScannerState('unrecognized');
      }
      onToast('error', msg);
    } finally {
      if (epoch === lookupEpochRef.current) {
        setLookupBusy(false);
      }
    }
  };

  const startCamera = async (forcedCameraIndex?: number) => {
    if (cameraOpen && forcedCameraIndex === undefined) return;
    if (cameraOpen && forcedCameraIndex !== undefined) {
      await stopCamera('idle');
    }
    const session = ++cameraSessionRef.current;
    setLookupError(null);
    setScanFeedback(null);
    setScannerState('requesting');

    // Wait a tick for #inx-vol-camera mount
    await new Promise((resolve) => window.setTimeout(resolve, 60));
    if (session !== cameraSessionRef.current) return;

    setScannerState('initializing');
    try {
      const html5QrModule = await import('html5-qrcode');
      const Html5QrcodeCtor = html5QrModule.Html5Qrcode;
      if (session !== cameraSessionRef.current) return;

      let cameraConfig: string | { facingMode: string } = { facingMode: 'environment' };
      try {
        const cams = await Html5QrcodeCtor.getCameras();
        if (cams.length > 0 && session === cameraSessionRef.current) {
          // Prioritize rear/back camera on initial open
          const rearIdx = cams.findIndex((c) => /back|rear|environment/i.test(c.label));
          const sorted =
            rearIdx > 0
              ? [cams[rearIdx], ...cams.filter((_, idx) => idx !== rearIdx)]
              : cams;
          setAvailableCameras(sorted.map((c) => ({ id: c.id, label: c.label })));
          const chosenIdx =
            forcedCameraIndex !== undefined
              ? forcedCameraIndex % sorted.length
              : 0;
          setActiveCameraIndex(chosenIdx);
          cameraConfig = sorted[chosenIdx].id;
        }
      } catch {
        // fallback cleanly to facingMode: environment
      }

      const instance = new Html5QrcodeCtor('inx-vol-camera');
      if (session !== cameraSessionRef.current) {
        instance.clear();
        return;
      }
      scannerRef.current = instance;

      await instance.start(
        cameraConfig,
        {
          fps: 10,
          aspectRatio: 1,
          qrbox: (viewfinderWidth, viewfinderHeight) => {
            const edge = Math.max(
              160,
              Math.floor(Math.min(viewfinderWidth, viewfinderHeight) * 0.72),
            );
            return { width: edge, height: edge };
          },
        },
        async (decoded) => {
          if (session !== cameraSessionRef.current) return;
          const now = Date.now();
          if (
            lastDecodedRef.current &&
            lastDecodedRef.current.token === decoded.trim() &&
            now - lastDecodedRef.current.at < 5000
          ) {
            return;
          }
          lastDecodedRef.current = { token: decoded.trim(), at: now };
          setScannerState('detected');
          await stopCamera('detected');
          await lookupTeam(decoded, true);
        },
        () => undefined,
      );

      if (session !== cameraSessionRef.current) {
        await stopCamera('idle');
        return;
      }
      try {
        const caps = (
          instance as unknown as {
            getRunningTrackCameraCapabilities?: () => {
              torchFeature?: () => { isSupported?: () => boolean };
            };
          }
        ).getRunningTrackCameraCapabilities?.();
        const hasTorch = Boolean(caps?.torchFeature?.()?.isSupported?.());
        setTorchSupported(hasTorch);
      } catch {
        setTorchSupported(false);
      }
      setScannerState('active');
    } catch (err) {
      if (session !== cameraSessionRef.current) return;
      scannerRef.current = null;
      const errStr = err instanceof Error ? err.message : String(err);
      if (/NotAllowedError|Permission/i.test(errStr)) {
        setScannerState('denied');
        onToast('error', 'Camera permission denied. Use Upload QR Image or enter Team ID.');
      } else if (/NotFoundError|DevicesNotFound/i.test(errStr)) {
        setScannerState('unavailable');
        onToast('error', 'No camera detected. Use Upload QR Image or enter Team ID.');
      } else {
        setScannerState('error');
        onToast('error', 'Camera unavailable. Use Upload QR Image or enter Team ID.');
      }
    }
  };

  const toggleTorch = async () => {
    const instance = scannerRef.current as unknown as {
      applyVideoConstraints?: (c: MediaTrackConstraints) => Promise<void>;
    } | null;
    if (!instance?.applyVideoConstraints || !torchSupported) return;
    const next = !torchOn;
    try {
      await instance.applyVideoConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
      onToast('error', 'Flashlight control is unavailable on this device.');
    }
  };

  const handlePhotoScan = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      setLookupError('Select a valid image file (PNG, JPG, or WebP).');
      onToast('error', 'Unsupported file format. Please select an image file.');
      return;
    }
    if (file.size === 0) {
      setLookupError('Selected image file is empty.');
      onToast('error', 'Selected image file is empty.');
      return;
    }
    if (photoBusy || lookupBusy) return;
    setPhotoBusy(true);
    setLookupError(null);

    let html5Qr: Html5Qrcode | null = null;
    try {
      const { Html5Qrcode: Html5QrcodeCtor } = await import('html5-qrcode');
      html5Qr = new Html5QrcodeCtor(fileScannerId);
      const decoded = await html5Qr.scanFile(file, false);
      html5Qr.clear();
      html5Qr = null;
      await lookupTeam(decoded);
    } catch {
      if (html5Qr) {
        try {
          html5Qr.clear();
        } catch {
          // ignore
        }
      }
      setLookupError('Could not detect a readable QR code in that image. Try a clearer photo or enter the Team ID.');
      onToast('error', 'Could not detect a QR code in that image.');
    } finally {
      setPhotoBusy(false);
    }
  };

  const markAttendance = async (studentIds: string[], present: boolean, singleId?: string) => {
    if (studentIds.length === 0 || marking) return;
    setMarking(true);
    setMarkingTargetId(singleId ?? null);
    try {
      await apiFetch('/api/volunteer/mark-attendance', {
        method: 'POST',
        body: JSON.stringify({ studentIds, present }),
      });
      if (present && loaded) {
        const markedNames = loaded.members
          .filter((m) => studentIds.includes(m.id))
          .map((m) => `${m.fullName} (${m.studentCode})`);
        setScanFeedback({
          variant: 'success',
          title: 'Successful Check-In',
          detail: `${markedNames.join(', ')} · ${loaded.team.teamName} · Room ${loaded.team.roomNo || 'Pending'}`,
        });
      }
      onToast(
        'success',
        present
          ? `Marked ${studentIds.length} member(s) present.`
          : 'Reverted attendance to absent.',
      );
      if (loaded) {
        const refreshed = await apiFetch<LoadedTeam>('/api/volunteer/lookup-team', {
          method: 'POST',
          body: JSON.stringify({ code: loaded.team.teamCode }),
        });
        setLoaded(refreshed);
        setSelectedIds(new Set(refreshed.members.filter((m) => !m.present).map((m) => m.id)));
      }
      await loadList();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not update attendance.';
      setScanFeedback({
        variant: 'error',
        title: 'Attendance Recording Failed',
        detail: msg,
      });
      onToast('error', msg);
    } finally {
      setMarking(false);
      setMarkingTargetId(null);
      setRevertTarget(null);
    }
  };

  const pendingCount = Math.max(0, totalEnrolled - presentList.length);
  const attendancePct = calcAttendancePercentage(presentList.length, totalEnrolled);
  const scannerBadge = SCANNER_STATUS_COPY[scannerState];

  const loadedPresentCount = loaded ? loaded.members.filter((m) => m.present).length : 0;
  const loadedPendingCount = loaded ? loaded.members.length - loadedPresentCount : 0;

  return (
    <div className="space-y-7">
      <div id={fileScannerId} className="hidden" />

      {/* 01. Workspace Intro */}
      <div id="vol-overview" className="scroll-mt-24 flex flex-wrap items-start justify-between gap-3">
        <div className="flex-1 min-w-[min(100%,280px)]">
          <h1 className="type-page-title">Attendance Workspace</h1>
          <p className="type-body-sm mt-1">Verify participants and manage expo attendance.</p>
        </div>
        <Button size="sm" variant="secondary" onClick={() => void loadList()} disabled={loadingList}>
          <RefreshIndicator active={loadingList} />
          {loadingList && presentList.length > 0 ? 'Updating...' : 'Refresh List'}
        </Button>
      </div>

      {/* 02. Attendance Overview Strip */}
      <div className="metrics-grid">
        <Card padding="sm" className="h-full flex flex-col justify-between gap-2">
          <p className="type-caption">Total Enrolled</p>
          <div className="mt-auto space-y-1">
            <p className="type-stat text-3xl">
              <AnimatedNumber value={totalEnrolled} durationMs={320} />
            </p>
            <p className="text-sm text-[var(--text-muted)]">Registered students</p>
          </div>
        </Card>

        <Card padding="sm" className="h-full flex flex-col justify-between gap-2">
          <p className="type-caption">Checked In</p>
          <div className="mt-auto space-y-1">
            <p className="type-stat text-3xl theme-accent-text">
              <AnimatedNumber value={presentList.length} durationMs={320} />
            </p>
            <p className="text-sm text-[var(--text-muted)]">Marked present</p>
          </div>
        </Card>

        <Card padding="sm" className="h-full flex flex-col justify-between gap-2">
          <p className="type-caption">Pending Check-In</p>
          <div className="mt-auto space-y-1">
            <p className="type-stat text-3xl">
              <AnimatedNumber value={pendingCount} durationMs={320} />
            </p>
            <p className="text-sm text-[var(--text-muted)]">Awaiting arrival</p>
          </div>
        </Card>

        <Card padding="sm" className="h-full flex flex-col justify-between gap-2.5">
          <div className="flex items-baseline justify-between gap-2">
            <p className="type-caption">Attendance Rate</p>
            <p className="type-stat text-2xl">
              <AnimatedNumber value={attendancePct} suffix="%" durationMs={320} />
            </p>
          </div>
          <div className="mt-auto pt-1">
            <ProgressBar value={presentList.length} max={totalEnrolled} label="Attendance progress" />
          </div>
        </Card>
      </div>

      {listError && (
        <Alert variant="error">
          <div className="flex items-center justify-between gap-3">
            <span>{listError}</span>
            <Button size="sm" variant="secondary" onClick={() => void loadList()}>
              Retry
            </Button>
          </div>
        </Alert>
      )}

      {/* 03. QR Scanner + Manual Lookup  &  04. Identified Team Checklist */}
      <div id="vol-scanner" className="scroll-mt-24 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Scanner & Lookup Card */}
        <Card padding="md" className="lg:col-span-5 space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="type-section-title">Check-In Scanner</h2>
              <p className="type-caption mt-0.5">
                Scan via camera, upload a QR photo, or enter a Team / Student ID.
              </p>
            </div>
            <Badge variant={scannerBadge.variant}>{scannerBadge.label}</Badge>
          </div>

          {/* Primary Camera + Image Scan Actions */}
          <div className="grid grid-cols-1 min-[380px]:grid-cols-2 sm:flex sm:flex-wrap gap-2">
            <Button
              size="sm"
              variant={cameraOpen ? 'danger' : 'primary'}
              onClick={() => (cameraOpen ? void stopCamera('idle') : void startCamera())}
              className="min-[380px]:col-span-2 sm:col-span-1"
            >
              {cameraOpen ? (
                <CameraOff className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Camera className="w-4 h-4" aria-hidden="true" />
              )}
              {cameraOpen ? 'Stop Camera' : 'Open Camera'}
            </Button>

            {cameraOpen && availableCameras.length > 1 && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => void startCamera(activeCameraIndex + 1)}
              >
                <RefreshCw className="w-4 h-4" aria-hidden="true" />
                Switch Camera
              </Button>
            )}

            {cameraOpen && torchSupported && (
              <Button
                size="sm"
                variant={torchOn ? 'gold' : 'secondary'}
                onClick={() => void toggleTorch()}
              >
                {torchOn ? (
                  <FlashlightOff className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <Flashlight className="w-4 h-4" aria-hidden="true" />
                )}
                {torchOn ? 'Light Off' : 'Flashlight'}
              </Button>
            )}

            <label className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[42px] px-3 py-1.5 text-xs font-medium rounded-[var(--radius-sm)] bg-[var(--bg-interactive)] text-[var(--text-primary)] hover:bg-[var(--bg-interactive-hover)] border border-[var(--border-subtle)] hover:border-[var(--border-default)] transition-colors cursor-pointer whitespace-nowrap">
              <Camera className="w-4 h-4" aria-hidden="true" />
              Take Photo
              <input
                type="file"
                accept="image/*"
                capture="environment"
                disabled={photoBusy || lookupBusy}
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handlePhotoScan(f);
                  e.target.value = '';
                }}
              />
            </label>

            <label className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[42px] px-3 py-1.5 text-xs font-medium rounded-[var(--radius-sm)] bg-[var(--bg-interactive)] text-[var(--text-primary)] hover:bg-[var(--bg-interactive-hover)] border border-[var(--border-subtle)] hover:border-[var(--border-default)] transition-colors cursor-pointer whitespace-nowrap">
              <Upload className="w-4 h-4" aria-hidden="true" />
              {photoBusy ? 'Scanning…' : 'Upload QR Image'}
              <input
                type="file"
                accept="image/*"
                disabled={photoBusy || lookupBusy}
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handlePhotoScan(f);
                  e.target.value = '';
                }}
              />
            </label>
          </div>

          {scanFeedback && (
            <Alert variant={scanFeedback.variant}>
              <strong className="block font-semibold">{scanFeedback.title}</strong>
              <span className="text-sm">{scanFeedback.detail}</span>
            </Alert>
          )}

          {/* Camera Viewfinder */}
          {cameraOpen && (
            <div className="space-y-2">
              <div className="relative rounded-[var(--radius-md)] overflow-hidden bg-[var(--bg-input)] border border-[var(--border-default)] aspect-square sm:aspect-[4/3] max-h-[340px] w-full">
                <div id="inx-vol-camera" className="w-full h-full" />
                {(scannerState === 'requesting' || scannerState === 'initializing') && (
                  <div className="absolute inset-0 z-20 flex items-center justify-center bg-[var(--bg-input)]/95">
                    <RippleLoader
                      label={
                        scannerState === 'requesting'
                          ? 'Requesting camera permission...'
                          : 'Initializing camera...'
                      }
                      onCancel={() => void stopCamera('idle')}
                    />
                  </div>
                )}
                {/* Subtle corner framing indicators outside QR box */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-2 flex flex-col justify-between"
                >
                  <div className="flex justify-between">
                    <span className="w-4 h-4 border-t-2 border-l-2 border-[var(--accent)] rounded-tl-xs" />
                    <span className="w-4 h-4 border-t-2 border-r-2 border-[var(--accent)] rounded-tr-xs" />
                  </div>
                  <div className="flex justify-between">
                    <span className="w-4 h-4 border-b-2 border-l-2 border-[var(--accent)] rounded-bl-xs" />
                    <span className="w-4 h-4 border-b-2 border-r-2 border-[var(--accent)] rounded-br-xs" />
                  </div>
                </div>
              </div>
              <p className="text-[11px] text-[var(--text-subtle)]">
                Point your rear camera at a Team or Student QR pass. Camera stops automatically after
                detection.
              </p>
            </div>
          )}

          {photoBusy && (
            <div className="py-1">
              <BouncingDots label="Reading QR code..." className="theme-accent-text font-medium" />
            </div>
          )}

          {/* Manual Team / Student Lookup */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void lookupTeam(manualCode);
            }}
            className="space-y-2 pt-2 border-t border-[var(--border-subtle)]"
          >
            <label htmlFor="vol-manual-lookup" className="type-label block">
              Manual Team / Student Lookup
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1 min-w-0">
                <Search
                  className="w-4 h-4 text-[var(--text-subtle)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="vol-manual-lookup"
                  type="text"
                  value={manualCode}
                  onChange={(e) => {
                    setManualCode(e.target.value);
                    if (lookupError) setLookupError(null);
                  }}
                  placeholder="Team ID (e.g. INX-101) or USN"
                  className={`${inputClass} pl-9 ${manualCode ? 'pr-8' : ''} text-sm sm:text-[15px] font-mono`}
                />
                {manualCode && (
                  <button
                    type="button"
                    aria-label="Clear lookup input"
                    onClick={() => {
                      setManualCode('');
                      setLookupError(null);
                    }}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-[var(--radius-xs)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
              <Button
                type="submit"
                size="md"
                variant="primary"
                loading={lookupBusy}
                loadingIcon={<BouncingDots />}
                disabled={lookupBusy}
                className="w-full sm:w-auto"
              >
                {lookupBusy ? 'Finding' : 'Find'}
              </Button>
            </div>
          </form>

          {lookupError && <Alert variant="error">{lookupError}</Alert>}
        </Card>

        {/* Identified Team & Attendance Controls */}
        <Card padding="md" className="lg:col-span-7">
          {lookupBusy ? (
            <div className="space-y-3">
              <BouncingDots label="Identifying team and retrieving participants..." className="theme-accent-text font-medium" />
              <SkeletonCardGrid count={1} columnsClass="grid-cols-1" withAvatar />
            </div>
          ) : !loaded ? (
            <div className="min-h-[240px] flex flex-col items-center justify-center text-center py-8 px-4 space-y-2">
              <Users className="w-8 h-8 text-[var(--text-subtle)]" aria-hidden="true" />
              <p className="text-sm font-medium text-[var(--text-primary)]">
                No team loaded yet
              </p>
              <p className="type-caption max-w-sm">
                Scan a team or student QR pass, upload a QR photo, or enter a Team ID to review
                members and record attendance.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Team Header */}
              <div className="flex flex-wrap items-start justify-between gap-3 pb-3.5 border-b border-[var(--border-subtle)]">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="accent" className="font-mono">
                      {loaded.team.teamCode}
                    </Badge>
                    <Badge variant="neutral" className="font-mono">
                      Room {loaded.team.roomNo || 'Pending'}
                      {loaded.team.room
                        ? ` · ${loaded.team.room.building}, ${loaded.team.room.floor}`
                        : ''}
                    </Badge>
                    <Badge variant="success" className="font-mono tabular-nums">
                      {loadedPresentCount}/{loaded.members.length} Present
                    </Badge>
                  </div>
                  <h3 className="text-lg sm:text-xl font-bold text-[var(--text-primary)] break-words">
                    {loaded.team.teamName}
                  </h3>
                  <p className="text-xs font-medium text-[var(--text-secondary)]">
                    {loaded.team.projectTitle}
                  </p>
                  <p className="type-caption">
                    Leader: {loaded.team.leaderName || '—'} · {loaded.team.department}
                    {loaded.team.semester ? ` · Sem ${loaded.team.semester}` : ''} · Sec{' '}
                    {loaded.team.section} ·{' '}
                    {loaded.team.subjectCode
                      ? `${loaded.team.subjectCode} (${loaded.team.subject})`
                      : loaded.team.subject}{' '}
                    · {loaded.team.className}
                  </p>
                  {loaded.matchingTeams && loaded.matchingTeams.length > 1 && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <span className="text-[11px] font-semibold text-[var(--text-muted)]">
                        Student enrolled in {loaded.matchingTeams.length} subjects:
                      </span>
                      {loaded.matchingTeams.map((mt) => (
                        <button
                          key={mt.teamId}
                          type="button"
                          onClick={() => void lookupTeam(mt.teamCode)}
                          className={`px-2 py-0.5 rounded text-[11px] font-semibold border cursor-pointer ${
                            mt.teamId === loaded.team.id
                              ? 'bg-[#2563EB] text-[#FFFFFF] border-[#60A5FA]'
                              : 'theme-canvas-subtle text-[var(--text-secondary)] border-[var(--border-default)]'
                          }`}
                        >
                          {mt.subjectCode || mt.subject} ({mt.teamCode})
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setLoaded(null);
                      setSelectedIds(new Set());
                      setLookupError(null);
                      setScanFeedback(null);
                      void startCamera();
                    }}
                  >
                    <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                    Scan Next
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setLoaded(null);
                      setSelectedIds(new Set());
                      setLookupError(null);
                      setScanFeedback(null);
                    }}
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                    Clear
                  </Button>
                </div>
              </div>

              {/* Bulk Selection Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <button
                    type="button"
                    disabled={marking}
                    onClick={() => setSelectedIds(new Set(loaded.members.map((m) => m.id)))}
                    className="theme-accent-text hover:underline cursor-pointer disabled:opacity-50"
                  >
                    Select All ({loaded.members.length})
                  </button>
                  <span className="text-[var(--text-subtle)]" aria-hidden="true">
                    ·
                  </span>
                  <button
                    type="button"
                    disabled={marking || selectedIds.size === 0}
                    onClick={() => setSelectedIds(new Set())}
                    className="text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:underline cursor-pointer disabled:opacity-50"
                  >
                    Clear Selection
                  </button>
                  <span className="text-[var(--text-subtle)] tabular-nums">
                    ({selectedIds.size} selected · {loadedPendingCount} pending)
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={marking && !markingTargetId}
                    loadingIcon={<DottedLoader size={14} />}
                    disabled={selectedIds.size === 0 || marking}
                    onClick={() => void markAttendance(Array.from(selectedIds), true)}
                  >
                    {marking && !markingTargetId
                      ? `Marking ${selectedIds.size}...`
                      : `Mark Selected Present (${selectedIds.size})`}
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    loading={marking && !markingTargetId}
                    loadingIcon={<DottedLoader size={14} />}
                    disabled={marking || loadedPendingCount === 0}
                    onClick={() =>
                      void markAttendance(
                        loaded.members.filter((m) => !m.present).map((m) => m.id),
                        true,
                      )
                    }
                  >
                    {!(marking && !markingTargetId) && (
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    {marking && !markingTargetId
                      ? 'Updating attendance...'
                      : loadedPendingCount === 0
                        ? 'All Present'
                        : `Mark All Pending (${loadedPendingCount})`}
                  </Button>
                </div>
              </div>

              {/* Member Checklist */}
              <div className="space-y-2">
                {loaded.members.map((m) => {
                  const checked = selectedIds.has(m.id);
                  const isUpdatingThis = markingTargetId === m.id;
                  return (
                    <div
                      key={m.id}
                      className="rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-subtle)] px-3.5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <label className="flex items-center gap-3 cursor-pointer min-w-0 flex-1">
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={marking}
                          aria-label={`Select ${m.fullName}`}
                          onChange={() =>
                            setSelectedIds((prev) => {
                              const next = new Set(prev);
                              if (next.has(m.id)) next.delete(m.id);
                              else next.add(m.id);
                              return next;
                            })
                          }
                          className="w-4 h-4 rounded accent-[var(--accent)] cursor-pointer shrink-0"
                        />
                        <span
                          aria-hidden="true"
                          className="w-8 h-8 rounded-[var(--radius-xs)] theme-accent-soft border flex items-center justify-center font-mono text-[11px] font-semibold shrink-0"
                        >
                          {getInitials(m.fullName)}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="text-sm font-medium text-[var(--text-primary)] truncate">
                              {m.fullName}
                            </p>
                            {m.isLeader && <Badge variant="accent">Leader</Badge>}
                            {loaded.matchedStudentId === m.id && (
                              <Badge variant="info">Scanned Pass</Badge>
                            )}
                          </div>
                          <p className="type-mono-id text-[var(--text-muted)]">{m.studentCode}</p>
                        </div>
                      </label>

                      <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2 shrink-0">
                        <Badge variant={m.present ? 'success' : 'neutral'}>
                          {isUpdatingThis ? (
                            <DottedLoader size={12} label="Updating..." />
                          ) : m.present ? (
                            <>
                              <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                              Present
                            </>
                          ) : (
                            <>
                              <Clock className="w-3 h-3" aria-hidden="true" />
                              Pending
                            </>
                          )}
                        </Badge>

                        {m.present ? (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={marking}
                            onClick={() => setRevertTarget(m)}
                          >
                            Revert
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="primary"
                            loading={isUpdatingThis}
                            loadingIcon={<DottedLoader size={14} />}
                            disabled={marking}
                            onClick={() => void markAttendance([m.id], true, m.id)}
                          >
                            {isUpdatingThis ? 'Marking...' : 'Mark Present'}
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </Card>
      </div>

      {/* 05. Attendance Records & Export */}
      <div id="vol-records" className="scroll-mt-24">
        <AttendanceRecordsSection
          eventTitle={eventTitle}
          rows={presentList}
          totalEnrolled={totalEnrolled}
          loading={loadingList}
          onToast={onToast}
        />
      </div>

      {/* Attendance Reversal Confirmation */}
      <ConfirmDialog
        open={Boolean(revertTarget)}
        onClose={() => setRevertTarget(null)}
        onConfirm={() => {
          if (revertTarget) void markAttendance([revertTarget.id], false, revertTarget.id);
        }}
        title={`Revert Attendance for ${revertTarget?.fullName ?? ''}?`}
        description="This will remove their check-in status and mark them absent."
        confirmLabel="Revert to Absent"
        busy={marking}
      />
    </div>
  );
};
