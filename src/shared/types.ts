import type { AcademicConfigState } from './academicConfig.ts';

export type {
  AcademicConfigState,
  AcademicDepartment,
  AcademicOffering,
  AcademicSubject,
} from './academicConfig.ts';

export type UserRole = 'admin' | 'student' | 'volunteer' | 'judge';

export const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'Admin',
  student: 'Student',
  volunteer: 'Volunteer',
  judge: 'Judge',
};

export type UserAccountStatus =
  | 'not_activated'
  | 'pending_approval'
  | 'verification_pending'
  | 'activated'
  | 'disabled'
  | 'pending_activation'
  | 'active';
export type InvitationDeliveryStatus =
  | 'pending'
  | 'sent'
  | 'activated'
  | 'failed'
  | 'disabled';

export interface User {
  id: string;
  authUserId?: string;
  authProvider?: 'supabase' | 'legacy_pending' | 'demo';
  migratedToSupabaseAt?: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  authorizedRoles?: UserRole[];
  disabledRoles?: UserRole[];
  fullName: string;
  phone?: string;
  emailVerified?: boolean;
  isDemo?: boolean;
  isActive: boolean;
  accountStatus?: UserAccountStatus;
  invitationStatus?: InvitationDeliveryStatus;
  invitedAt?: string;
  invitationError?: string;
  createdAt: string;
}

export interface AccountClaim {
  id: string;
  email: string;
  fullName: string;
  role: 'student' | 'volunteer' | 'judge';
  registrationId: string;
  teamId?: string;
  userId?: string;
  passwordHash: string;
  usesExistingAccount?: boolean;
  status: 'pending' | 'approved' | 'rejected';
  rejectionReason?: string;
  submittedAt: string;
  reviewedAt?: string;
  reviewedBy?: string;
}

export interface ActivationToken {
  id: string;
  userId: string;
  email: string;
  teamId?: string;
  tokenHash: string;
  kind: 'activation' | 'password_reset';
  expiresAt: string;
  usedAt?: string;
  createdAt: string;
}

export interface VerificationChallenge {
  id: string;
  email: string;
  role: UserRole | 'password_reset';
  purpose: 'signup' | 'password_reset';
  registrationId?: string;
  teamId?: string;
  codeHash: string;
  verifiedTokenHash?: string;
  attempts: number;
  resendCount: number;
  lastSentAt: string;
  expiresAt: string;
  verifiedAt?: string;
  usedAt?: string;
  revokedReason?: string;
  createdAt: string;
}

export interface PublicUserSession {
  id: string;
  sid?: string;
  email: string;
  role: UserRole;
  authorizedRoles?: UserRole[];
  fullName: string;
  phone?: string;
  isDemo: boolean;
  teamId?: string;
  studentId?: string;
  volunteerId?: string;
  judgeId?: string;
  assignedRooms?: string[];
}

export interface ExpoConfig {
  title: string;
  clubName: string;
  tagline: string;
  coordinators: string[];
  eventDate: string;
  venue: string;
  description: string;
}

export interface TeamMember {
  id: string;
  teamId: string;
  studentCode: string; // SRN / USN / Roll No
  userId?: string;
  fullName: string;
  email: string;
  phone: string;
  department: string;
  academicYear?: number;
  semester?: number;
  section: string;
  subject: string;
  subjectCode?: string;
  className: string; // cls
  isLeader: boolean;
  qrToken: string;
  present: boolean;
  markedAt?: string;
  markedBy?: string;
}

export interface Team {
  id: string;
  teamCode: string;
  externalTeamId?: string;
  teamName: string;
  projectTitle: string;
  projectDescription: string;
  department: string;
  academicYear?: number;
  semester?: number;
  section: string;
  subject: string;
  subjectCode?: string;
  academicOfferingId?: string;
  academicConfigRequired?: boolean;
  academicEligible?: boolean;
  academicIssues?: string[];
  className: string; // cls
  roomNo: string; // empty string if unassigned
  leaderId: string;
  qrToken: string;
  certificateApproved: boolean; // Admin ticks this to produce student certificates
  certificateApprovedAt?: string;
  studentAccessDisabled?: boolean;
  isActive?: boolean;
  isSampleData: boolean;
  createdAt: string;
}

export interface Volunteer {
  id: string;
  userId?: string;
  fullName: string;
  studentCode: string; // SRN
  email: string;
  phone: string;
  department: string;
  academicYear?: number;
  semester?: number;
  section: string;
  className: string;
  isActive: boolean;
  createdAt: string;
  updatedAt?: string;
}

export interface Room {
  id: string;
  roomNo: string;
  building: string;
  floor: string;
  capacity: number;
  isActive?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface Judge {
  id: string;
  userId?: string;
  fullName: string;
  email: string;
  phone?: string;
  designation?: string;
  organization: string;
  department?: string;
  expertise?: string;
  specialization: string;
  subjectExpertise?: string[];
  eligibleSemesters?: number[];
  assignedRooms: string[]; // Room numbers under this judge
  assignedTeamIds: string[]; // Specific teams under this judge
  isActive?: boolean;
  avatarUrl?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface EvaluationCriterion {
  id: string;
  name: string;
  description: string;
  maxMarks: number;
  weightage?: number;
  sortOrder: number;
  subjectCode?: string; // omitted/null = global default criterion
  isActive?: boolean;
  configVersion?: number;
}

export interface EvaluationConfig {
  version: number;
  published: boolean;
  allowDecimals: boolean;
  roundName: string;
  publishedAt?: string;
}

export type EvaluationStatus = 'draft' | 'submitted' | 'reopened';

export interface EvaluationCriterionSnapshot {
  id: string;
  name: string;
  description: string;
  maxMarks: number;
  weightage?: number;
  subjectCode?: string;
  sortOrder: number;
}

export interface EvaluationRevision {
  revision: number;
  action: 'submitted' | 'reopened' | 'resubmitted';
  actorEmail: string;
  actorName?: string;
  reason?: string;
  previousScores?: Record<string, number>;
  previousTotal?: number;
  previousMaxTotal?: number;
  scores: Record<string, number>;
  totalScore: number;
  maxTotal: number;
  percentage: number;
  remarks: string;
  suggestions?: string;
  timestamp: string;
}

export interface Evaluation {
  id: string;
  teamId: string;
  judgeId: string;
  subjectCode?: string;
  evaluationRound?: string;
  criteriaVersion?: number;
  criteriaSnapshot?: EvaluationCriterionSnapshot[];
  status?: EvaluationStatus;
  scores: Record<string, number>;
  totalScore: number;
  maxTotal: number;
  percentage?: number;
  weightedUsed?: boolean;
  comments: string;
  suggestions?: string;
  createdAt?: string;
  updatedAt: string;
  submittedAt?: string;
  reopenedAt?: string;
  reopenedBy?: string;
  reopenedReason?: string;
  revisionCount?: number;
  history?: EvaluationRevision[];
}

export interface CertificateSignatory {
  id: string;
  name: string;
  title: string;
  organization: string;
  signatureDataUrl?: string;
}

export interface CertificateTemplateSettings {
  eventName: string;
  clubName: string;
  issuerLine: string;
  bodyText: string;
  primaryColor: string;
  accentColor: string;
  backgroundDataUrl?: string;
  signatories: CertificateSignatory[];
  updatedAt: string;
}

export interface CertificateAccessState {
  enabled: boolean;
  updatedAt?: string;
  updatedBy?: string;
}

export interface ExpoDatabase {
  config: ExpoConfig;
  academicConfig?: AcademicConfigState;
  users: User[];
  volunteers?: Volunteer[];
  accountClaims?: AccountClaim[];
  activationTokens?: ActivationToken[];
  verificationChallenges?: VerificationChallenge[];
  teams: Team[];
  members: TeamMember[];
  rooms: Room[];
  judges: Judge[];
  criteria: EvaluationCriterion[];
  subjectCriteria?: Record<string, EvaluationCriterion[]>;
  evaluations: Evaluation[];
  certificateSettings: CertificateTemplateSettings;
  meta: {
    adminClaimed: boolean;
    version: number;
    evaluationConfig?: EvaluationConfig;
    certificateAccessEnabled?: boolean;
    certificateAccessUpdatedAt?: string;
    certificateAccessUpdatedBy?: string;
  };
}
