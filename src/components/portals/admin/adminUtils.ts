import type {
  CertificateTemplateSettings,
  EvaluationCriterion,
  ExpoConfig,
  InvitationDeliveryStatus,
  Judge,
  Room,
  Team,
  TeamMember,
  UserAccountStatus,
} from '../../../shared/types.ts';

export type AdminTab =
  | 'overview'
  | 'teams'
  | 'rooms'
  | 'attendance'
  | 'judges'
  | 'certificates'
  | 'volunteers';

export interface AdminNavigationHint {
  tab: AdminTab;
  openModal?: 'add-team' | 'import-excel' | 'add-room' | 'add-judge' | 'add-volunteer';
  filter?: string;
  subTab?: string;
}

export interface AdminTeam extends Team {
  leaderName: string;
  leaderEmail?: string;
  leaderAccountStatus?: UserAccountStatus;
  leaderInvitationStatus?: InvitationDeliveryStatus;
  leaderInvitationError?: string;
  members: TeamMember[];
  presentCount: number;
  avgScore: number | null;
  evalCount: number;
}

export interface AdminRoom extends Room {
  assignedCount: number;
  remainingSlots?: number;
  occupancyPct?: number;
  assignedJudges?: Array<{ id: string; fullName: string; email: string; organization?: string }>;
  assignedVolunteers?: Array<{ id: string; fullName: string; email: string }>;
  teams: Team[];
}

export interface AdminRoomsSummary {
  totalRooms: number;
  totalCapacity: number;
  assignedTeams: number;
  unassignedTeams: number;
  remainingSlots: number;
  occupancyPct: number;
}

export interface AutoAllocationStatus {
  canAllocate: boolean;
  disabledReason: string | null;
}

export interface AdminJudge extends Judge {
  evalCount: number;
  draftCount?: number;
  assignedTeamCount?: number;
  accountStatus?: UserAccountStatus;
}

export interface EvalRevisionEntry {
  revision?: number;
  action?: 'submitted' | 'reopened' | 'resubmitted';
  actorEmail?: string;
  actorName?: string;
  reason?: string;
  scores: Record<string, number>;
  totalScore: number;
  maxTotal: number;
  percentage: number;
  remarks?: string;
  comments?: string;
  suggestions?: string;
  timestamp?: string;
  submittedAt?: string;
  reopenedAt?: string;
  reopenedBy?: string;
  reopenReason?: string;
}

export interface EvalSubmissionDetail {
  evaluationId?: string;
  judgeId?: string;
  judgeName: string;
  judgeEmail?: string;
  status?: string;
  scores?: Record<string, number>;
  totalScore: number;
  maxTotal: number;
  percentage?: number;
  comments: string;
  suggestions?: string;
  submittedAt?: string;
  reopenedAt?: string;
  reopenedBy?: string;
  reopenedReason?: string;
  revisionCount?: number;
  criteriaSnapshot?: Array<{ id: string; name: string; maxMarks: number }>;
  history?: EvalRevisionEntry[];
}

export interface EvalSlotSummary {
  judgeId: string;
  judgeName: string;
  totalScore: number | null;
  maxTotal: number;
  percentage: number | null;
  status: string;
}

export interface EvalRow {
  teamId: string;
  teamCode: string;
  teamName: string;
  projectTitle: string;
  department: string;
  semester?: number;
  section: string;
  subject?: string;
  roomNo: string;
  evalCount: number;
  expectedJudges?: number;
  completedJudges?: number;
  submittedCount?: number;
  draftCount?: number;
  reopenedCount?: number;
  status?: 'UNASSIGNED' | 'NOT_STARTED' | 'PARTIALLY_EVALUATED' | 'COMPLETED';
  judge1Score?: EvalSlotSummary | null;
  judge2Score?: EvalSlotSummary | null;
  finalScore?: number | null;
  isFinalPublished?: boolean;
  hasConflict?: boolean;
  conflictReason?: string | null;
  avgScore: number;
  maxTotal: number;
  avgPercentage?: number;
  officialRank?: number | null;
  details: EvalSubmissionDetail[];
  orphanedDetails?: EvalSubmissionDetail[];
  reopenedDetails?: EvalSubmissionDetail[];
}

export interface AdminEvaluationSubmission {
  evaluationId: string;
  teamId: string;
  teamCode: string;
  teamName: string;
  projectTitle: string;
  department: string;
  roomNo: string;
  judgeId: string;
  judgeName: string;
  judgeEmail?: string;
  status?: string;
  scores: Record<string, number>;
  totalScore: number;
  maxTotal: number;
  percentage: number;
  comments: string;
  suggestions: string;
  submittedAt: string;
  revisionCount: number;
  criteriaSnapshot: Array<{ id: string; name: string; maxMarks: number }>;
  history: NonNullable<EvalSubmissionDetail['history']>;
}

export interface AdminEvaluationsSummary {
  totalJudges: number;
  activeJudges: number;
  assignedJudges: number;
  totalTeams: number;
  teamsRequiringEvaluation: number;
  fullyEvaluatedTeams: number;
  partiallyEvaluatedTeams: number;
  teamsAwaitingEvaluation: number;
  expectedEvaluations: number;
  submittedEvaluations: number;
  savedDrafts: number;
  overallProgressPct: number;
  uncoveredRooms: number;
}

export interface AdminRoomCoverageItem {
  roomId: string;
  roomNo: string;
  building: string;
  floor: string;
  capacity: number;
  department?: string;
  teamsCount: number;
  judgesCount: number;
  coverageStatus?:
    | 'FULLY_COVERED'
    | 'PARTIAL_COVERAGE'
    | 'UNASSIGNED'
    | 'EMPTY_ROOM'
    | 'CONFLICT';
  coverageLabel?: string;
  teams: Array<{ id: string; teamCode: string; teamName: string; projectTitle: string }>;
  assignedJudges: Array<{
    id: string;
    fullName: string;
    email: string;
    organization?: string;
    department?: string;
  }>;
  expectedEvaluations: number;
  submittedEvaluations: number;
  pendingEvaluations: number;
  draftEvaluations?: number;
  progressPct: number;
}

export interface AdminJudgeProgressItem {
  judgeId: string;
  judgeName: string;
  organization: string;
  assignedRooms: string[];
  assignedTeams: number;
  completedEvaluations: number;
  pendingEvaluations: number;
  draftEvaluations: number;
  reopenedEvaluations?: number;
  progressPct: number;
}

export interface RankedEvalRow extends EvalRow {
  officialRank: number | null;
}

export interface VolunteerItem {
  id: string;
  userId?: string;
  fullName: string;
  studentCode: string;
  email: string;
  phone: string;
  department: string;
  semester?: number;
  section: string;
  className: string;
  isActive: boolean;
  checkInCount?: number;
  accountStatus?: UserAccountStatus;
  createdAt: string;
}

export function getAccountStatusDisplay(
  status?: UserAccountStatus | string,
  disabled?: boolean,
): { label: string; variant: 'success' | 'warning' | 'info' | 'danger' | 'neutral' } {
  if (disabled || status === 'disabled') {
    return { label: 'Disabled', variant: 'danger' };
  }
  if (status === 'activated' || status === 'active') {
    return { label: 'Account Created', variant: 'success' };
  }
  return { label: 'Awaiting Sign Up', variant: 'warning' };
}

export interface OverviewPayload {
  config: ExpoConfig;
  stats: {
    totalTeams: number;
    totalStudents: number;
    presentStudents: number;
    absentStudents: number;
    totalRooms: number;
    assignedTeams: number;
    totalJudges: number;
    activeJudges?: number;
    totalVolunteers: number;
    evaluatedTeams: number;
    fullyEvaluatedTeams?: number;
    partiallyEvaluatedTeams?: number;
    occupiedRooms?: number;
    fullyCoveredRooms?: number;
    partiallyCoveredRooms?: number;
    uncoveredRooms?: number;
    expectedEvaluations?: number;
    submittedEvaluations?: number;
    pendingEvaluations?: number;
    evaluationCompletionPct?: number;
    certificatesApproved: number;
  };
  departments: Array<{ department: string; teams: number; students: number; present: number }>;
  roomStats: Array<{ roomNo: string; assigned: number; capacity: number }>;
}

export interface MemberDraft {
  _uid: string;
  studentCode: string;
  fullName: string;
  email: string;
  phone: string;
  isLeader: boolean;
}

export interface AttentionItem {
  id: string;
  title: string;
  description: string;
  count: number;
  severity: 'warning' | 'info';
  actionLabel: string;
  hint: AdminNavigationHint;
}

export function calcRate(part: number, total: number): number {
  if (total <= 0 || part <= 0) return 0;
  return Math.min(100, Math.round((part / total) * 100));
}

export function computeAttentionItems(overview: OverviewPayload): AttentionItem[] {
  const { stats } = overview;
  const items: AttentionItem[] = [];

  if (stats.totalRooms === 0) {
    items.push({
      id: 'setup-rooms',
      title: 'No expo rooms registered',
      description: 'Add rooms manually or import the Rooms Excel template before team placement.',
      count: 0,
      severity: 'warning',
      actionLabel: 'Add Rooms',
      hint: { tab: 'rooms', openModal: 'add-room' },
    });
  }

  if (stats.totalTeams === 0) {
    items.push({
      id: 'setup-teams',
      title: 'No project teams registered yet',
      description: 'Register teams manually or import the Team Registration workbook to begin the expo.',
      count: 0,
      severity: 'warning',
      actionLabel: 'Add Team',
      hint: { tab: 'teams', openModal: 'add-team' },
    });
  }

  if (stats.totalJudges === 0) {
    items.push({
      id: 'setup-judges',
      title: 'No judges assigned yet',
      description: 'Register internal or external judges and assign them to expo rooms.',
      count: 0,
      severity: 'info',
      actionLabel: 'Add Judge',
      hint: { tab: 'judges', openModal: 'add-judge' },
    });
  }

  if (stats.totalVolunteers === 0) {
    items.push({
      id: 'setup-volunteers',
      title: 'No check-in volunteers registered',
      description: 'Add volunteer accounts so the check-in desk can scan participant QR passes.',
      count: 0,
      severity: 'info',
      actionLabel: 'Add Volunteer',
      hint: { tab: 'volunteers', openModal: 'add-volunteer' },
    });
  }

  const unassignedTeams = Math.max(0, stats.totalTeams - stats.assignedTeams);
  if (unassignedTeams > 0) {
    items.push({
      id: 'unassigned-rooms',
      title: 'Teams awaiting room assignment',
      description: 'Assign expo rooms manually or run room auto-allocation.',
      count: unassignedTeams,
      severity: 'warning',
      actionLabel: 'Assign Rooms',
      hint: { tab: 'rooms', filter: 'unassigned' },
    });
  }

  if (stats.absentStudents > 0) {
    items.push({
      id: 'pending-checkin',
      title: 'Participants pending check-in',
      description: 'Students have not yet been marked present at the desk.',
      count: stats.absentStudents,
      severity: 'info',
      actionLabel: 'Review Attendance',
      hint: { tab: 'attendance', subTab: 'pending' },
    });
  }

  const unevaluatedTeams = Math.max(0, stats.totalTeams - stats.evaluatedTeams);
  if (unevaluatedTeams > 0) {
    items.push({
      id: 'pending-evaluations',
      title: 'Teams awaiting evaluation',
      description: 'Ensure judges have room coverage and review scoring progress.',
      count: unevaluatedTeams,
      severity: 'info',
      actionLabel: 'View Progress',
      hint: { tab: 'judges', subTab: 'marks', filter: 'pending' },
    });
  }

  const pendingCerts = Math.max(0, stats.totalTeams - stats.certificatesApproved);
  if (pendingCerts > 0) {
    items.push({
      id: 'pending-certificates',
      title: 'Certificates not yet released',
      description: 'Approve teams when ready to enable student certificate downloads.',
      count: pendingCerts,
      severity: 'info',
      actionLabel: 'Manage Releases',
      hint: { tab: 'certificates', filter: 'pending' },
    });
  }

  return items;
}

export function attachOfficialRanks(rows: EvalRow[]): RankedEvalRow[] {
  const isRankEligible = (r: EvalRow) =>
    r.evalCount > 0 && (r.status === undefined || r.status === 'COMPLETED');

  const sorted = [...rows].sort((a, b) => {
    const aElig = isRankEligible(a);
    const bElig = isRankEligible(b);
    if (bElig && !aElig) return 1;
    if (aElig && !bElig) return -1;
    if (!aElig && !bElig) {
      return b.evalCount - a.evalCount || a.teamCode.localeCompare(b.teamCode);
    }
    const scoreA = a.finalScore ?? a.avgScore;
    const scoreB = b.finalScore ?? b.avgScore;
    const pctA = a.avgPercentage ?? (a.maxTotal > 0 ? (scoreA / a.maxTotal) * 100 : 0);
    const pctB = b.avgPercentage ?? (b.maxTotal > 0 ? (scoreB / b.maxTotal) * 100 : 0);
    if (Math.abs(pctB - pctA) > 0.0001) return pctB - pctA;
    if (Math.abs(scoreB - scoreA) > 0.0001) return scoreB - scoreA;
    if (b.evalCount !== a.evalCount) return b.evalCount - a.evalCount;
    return a.teamCode.localeCompare(b.teamCode);
  });

  let position = 0;
  let lastScoreKey: string | null = null;
  let lastRank = 0;

  return sorted.map((row) => {
    if (!isRankEligible(row)) {
      return { ...row, officialRank: null };
    }
    position += 1;
    const scoreVal = row.finalScore ?? row.avgScore;
    const pct =
      row.avgPercentage ??
      (row.maxTotal > 0 ? Math.round((scoreVal / row.maxTotal) * 10000) / 100 : 0);
    const scoreKey = `${pct.toFixed(2)}:${scoreVal.toFixed(4)}`;
    if (lastScoreKey === scoreKey) {
      return { ...row, officialRank: lastRank };
    }
    lastScoreKey = scoreKey;
    lastRank = position;
    return { ...row, officialRank: lastRank };
  });
}

export interface TeamDraftValidation {
  valid: boolean;
  step1Error?: string;
  step2Error?: string;
  validMembers: Array<Omit<MemberDraft, '_uid'>>;
}

export function validateAdminTeamDraft(
  team: {
    teamName: string;
    projectTitle: string;
    projectDescription: string;
    department: string;
    section: string;
    subject: string;
    className: string;
  },
  members: MemberDraft[],
): TeamDraftValidation {
  const cleanName = team.teamName.trim();
  const cleanTitle = team.projectTitle.trim();
  const cleanDept = team.department.trim();
  const cleanSec = team.section.trim();
  const cleanSubj = team.subject.trim();
  const cleanCls = team.className.trim();

  let step1Error: string | undefined;
  if (cleanName.length < 2 || cleanName.length > 120) {
    step1Error = 'Team name must be between 2 and 120 characters.';
  } else if (cleanTitle.length < 2 || cleanTitle.length > 200) {
    step1Error = 'Project title must be between 2 and 200 characters.';
  } else if (cleanDept.length < 2 || cleanDept.length > 40) {
    step1Error = 'Department must be between 2 and 40 characters.';
  } else if (cleanSec.length < 1 || cleanSec.length > 20) {
    step1Error = 'Section is required (max 20 characters).';
  } else if (cleanSubj.length < 2 || cleanSubj.length > 100) {
    step1Error = 'Subject must be between 2 and 100 characters.';
  } else if (cleanCls.length < 2 || cleanCls.length > 60) {
    step1Error = 'Class must be between 2 and 60 characters.';
  } else if (team.projectDescription.trim().length > 1200) {
    step1Error = 'Project description must be 1,200 characters or fewer.';
  }

  const nonEmptyMembers = members.filter(
    (m) => m.fullName.trim() || m.studentCode.trim() || m.email.trim() || m.phone.trim(),
  );

  let step2Error: string | undefined;
  const validMembers: Array<Omit<MemberDraft, '_uid'>> = [];
  const seenEmails = new Set<string>();
  const seenCodes = new Set<string>();

  if (nonEmptyMembers.length === 0) {
    step2Error = 'Add at least one team member with USN, full name, and email.';
  } else if (nonEmptyMembers.length > 8) {
    step2Error = 'A team can have at most 8 members.';
  } else {
    for (let i = 0; i < nonEmptyMembers.length; i += 1) {
      const m = nonEmptyMembers[i];
      const code = m.studentCode.trim().toUpperCase();
      const name = m.fullName.trim();
      const email = m.email.trim().toLowerCase();
      if (code.length < 2 || name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        step2Error = `Member ${i + 1}: provide a valid USN/ID, full name, and email address.`;
        break;
      }
      if (seenCodes.has(code)) {
        step2Error = `Duplicate student ID (${code}) in team members.`;
        break;
      }
      if (seenEmails.has(email)) {
        step2Error = `Duplicate email (${email}) in team members.`;
        break;
      }
      seenCodes.add(code);
      seenEmails.add(email);
      validMembers.push({
        studentCode: code,
        fullName: name,
        email,
        phone: m.phone.trim(),
        isLeader: m.isLeader,
      });
    }
    if (!step2Error && validMembers.filter((m) => m.isLeader).length !== 1) {
      step2Error = 'Select exactly one designated Team Leader.';
    }
  }

  return {
    valid: !step1Error && !step2Error && validMembers.length > 0,
    step1Error,
    step2Error,
    validMembers,
  };
}

export function validateCertificateImageFile(
  file: File,
  kind: 'background' | 'signature',
): string | null {
  const allowed = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'];
  if (!allowed.includes(file.type.toLowerCase())) {
    return 'Select a PNG, JPG, or WebP image file.';
  }
  const maxBytes = kind === 'background' ? 2_000_000 : 550_000;
  if (file.size > maxBytes) {
    return kind === 'background'
      ? 'Background image must be 2 MB or smaller.'
      : 'Signature image must be 550 KB or smaller.';
  }
  return null;
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.readAsDataURL(file);
  });
}

export function isCertificateSettingsDirty(
  draft: CertificateTemplateSettings | null,
  saved: CertificateTemplateSettings | null,
): boolean {
  if (!draft || !saved) return false;
  return (
    draft.clubName !== saved.clubName ||
    draft.eventName !== saved.eventName ||
    draft.issuerLine !== saved.issuerLine ||
    draft.bodyText !== saved.bodyText ||
    (draft.backgroundDataUrl ?? '') !== (saved.backgroundDataUrl ?? '') ||
    JSON.stringify(draft.signatories) !== JSON.stringify(saved.signatories)
  );
}

export function formatCriteriaSummary(criteria: EvaluationCriterion[]): string {
  if (criteria.length === 0) return 'No evaluation criteria configured.';
  return criteria.map((c) => `${c.name} (${c.maxMarks})`).join(' · ');
}
