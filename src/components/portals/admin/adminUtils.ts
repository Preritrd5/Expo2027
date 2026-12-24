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
  pendingClaimId?: string;
  leaderInvitationStatus?: InvitationDeliveryStatus;
  leaderInvitationError?: string;
  members: TeamMember[];
  presentCount: number;
  avgScore: number | null;
  evalCount: number;
}

export interface AdminRoom extends Room {
  assignedCount: number;
  teams: Team[];
}

export interface AdminJudge extends Judge {
  evalCount: number;
  accountStatus?: UserAccountStatus;
  pendingClaimId?: string;
}

export interface EvalRow {
  teamId: string;
  teamCode: string;
  teamName: string;
  projectTitle: string;
  department: string;
  section: string;
  roomNo: string;
  evalCount: number;
  avgScore: number;
  maxTotal: number;
  details: Array<{ judgeName: string; totalScore: number; maxTotal: number; comments: string }>;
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
  accountStatus?: UserAccountStatus;
  pendingClaimId?: string;
  createdAt: string;
}

export function getAccountStatusDisplay(
  status?: UserAccountStatus | string,
  disabled?: boolean,
): { label: string; variant: 'success' | 'warning' | 'info' | 'danger' | 'neutral' } {
  if (disabled || status === 'disabled') {
    return { label: 'Disabled', variant: 'danger' };
  }
  if (status === 'pending_approval') {
    return { label: 'Approval Pending', variant: 'info' };
  }
  if (status === 'activated' || status === 'active') {
    return { label: 'Activated', variant: 'success' };
  }
  if (status === 'verification_pending') {
    return { label: 'Verification Pending', variant: 'info' };
  }
  return { label: 'Not Activated', variant: 'warning' };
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
    totalVolunteers: number;
    evaluatedTeams: number;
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
  let rankCounter = 0;
  return rows.map((row) => {
    if (row.evalCount > 0) {
      rankCounter += 1;
      return { ...row, officialRank: rankCounter };
    }
    return { ...row, officialRank: null };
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
