export type UserRole = 'admin' | 'student' | 'volunteer' | 'judge';

export type ThemeId = 'midnight' | 'emerald' | 'aurora' | 'amber';

export interface ThemeOption {
  id: ThemeId;
  name: string;
  swatch: string;
  canvas: string;
  accentHex: number;
  secondaryHex: number;
}

export const THEME_OPTIONS: ThemeOption[] = [
  { id: 'midnight', name: 'Midnight Sky', swatch: '#38BDF8', canvas: '#060B16', accentHex: 0x38bdf8, secondaryHex: 0x2563eb },
  { id: 'emerald', name: 'Obsidian Emerald', swatch: '#34D399', canvas: '#05110F', accentHex: 0x34d399, secondaryHex: 0x0d9488 },
  { id: 'aurora', name: 'Indigo Aurora', swatch: '#A78BFA', canvas: '#080714', accentHex: 0xa78bfa, secondaryHex: 0x6366f1 },
  { id: 'amber', name: 'Solar Graphite', swatch: '#FBBF24', canvas: '#0F0B07', accentHex: 0xfbbf24, secondaryHex: 0xea580c },
];

export const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'Admin',
  student: 'Student',
  volunteer: 'Volunteer',
  judge: 'Judge',
};

export interface User {
  id: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  fullName: string;
  phone?: string;
  isDemo?: boolean;
  isActive: boolean;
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
  studentCode: string; // USN / Roll No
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
  teamName: string;
  projectTitle: string;
  projectDescription: string;
  department: string;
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
