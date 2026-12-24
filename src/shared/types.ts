export type UserRole = 'admin' | 'student' | 'volunteer' | 'judge';

export const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'Admin',
  student: 'Student',
  volunteer: 'Volunteer',
  judge: 'Judge',
};

export type UserAccountStatus = 'pending_activation' | 'active' | 'disabled';
export type InvitationDeliveryStatus =
  | 'pending'
  | 'sent'
  | 'activated'
  | 'failed'
  | 'disabled';

export interface User {
  id: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  fullName: string;
  phone?: string;
  isDemo?: boolean;
  isActive: boolean;
  accountStatus?: UserAccountStatus;
  invitationStatus?: InvitationDeliveryStatus;
  invitedAt?: string;
  invitationError?: string;
  createdAt: string;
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

export interface PublicUserSession {
  id: string;
  email: string;
  role: UserRole;
  fullName: string;
  phone?: string;
  isDemo: boolean;
  teamId?: string;
  studentId?: string;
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
  section: string;
  subject: string;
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
  semester?: number;
  section: string;
  subject: string;
  className: string; // cls
  roomNo: string; // empty string if unassigned
  leaderId: string;
  qrToken: string;
  certificateApproved: boolean; // Admin ticks this to produce student certificates
  certificateApprovedAt?: string;
  isSampleData: boolean;
  createdAt: string;
}

export interface Room {
  id: string;
  roomNo: string;
  building: string;
  floor: string;
  capacity: number;
}

export interface Judge {
  id: string;
  userId?: string;
  fullName: string;
  email: string;
  organization: string;
  specialization: string;
  assignedRooms: string[]; // Room numbers under this judge
  assignedTeamIds: string[]; // Specific teams under this judge
  avatarUrl?: string;
}

export interface EvaluationCriterion {
  id: string;
  name: string;
  description: string;
  maxMarks: number;
  sortOrder: number;
}

export interface Evaluation {
  id: string;
  teamId: string;
  judgeId: string;
  scores: Record<string, number>;
  totalScore: number;
  maxTotal: number;
  comments: string;
  updatedAt: string;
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

export interface ExpoDatabase {
  config: ExpoConfig;
  users: User[];
  activationTokens?: ActivationToken[];
  teams: Team[];
  members: TeamMember[];
  rooms: Room[];
  judges: Judge[];
  criteria: EvaluationCriterion[];
  evaluations: Evaluation[];
  certificateSettings: CertificateTemplateSettings;
  meta: {
    adminClaimed: boolean;
    version: number;
  };
}
