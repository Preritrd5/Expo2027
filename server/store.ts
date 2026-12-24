import fs from 'fs';
import os from 'os';
import path from 'path';
import type { ExpoDatabase, PublicUserSession, User, UserRole, Volunteer } from '../src/shared/types.ts';
import { createSeedDatabase } from './seed.ts';
import { generateId, hashPassword } from './auth.ts';

export function getUserRoles(user: User): UserRole[] {
  const disabled = new Set(user.disabledRoles ?? []);
  const combined = new Set<UserRole>([user.role, ...(user.authorizedRoles ?? [])]);
  const active: UserRole[] = [];
  for (const r of combined) {
    if (!disabled.has(r)) active.push(r);
  }
  return active;
}

export function userHasRole(user: User, role: UserRole): boolean {
  if (
    user.isDemo ||
    !user.isActive ||
    user.accountStatus === 'disabled' ||
    user.accountStatus === 'pending_approval' ||
    user.accountStatus === 'pending_activation'
  ) {
    return false;
  }
  if (user.disabledRoles?.includes(role)) return false;
  if (user.role === role) return true;
  return Boolean(user.authorizedRoles?.includes(role));
}

export function ensureDbShape(db: ExpoDatabase): ExpoDatabase {
  if (!Array.isArray(db.activationTokens)) {
    db.activationTokens = [];
  }
  if (!Array.isArray(db.verificationChallenges)) {
    db.verificationChallenges = [];
  }
  if (!Array.isArray(db.volunteers)) {
    db.volunteers = [];
  }
  if (!Array.isArray(db.accountClaims)) {
    db.accountClaims = [];
  }

  let migrated = false;
  for (const u of db.users) {
    if (u.isDemo) continue;
    if (u.role === 'volunteer' || u.authorizedRoles?.includes('volunteer')) {
      const emailLower = u.email.trim().toLowerCase();
      const exists = db.volunteers.some(
        (v) => v.userId === u.id || v.email.toLowerCase() === emailLower,
      );
      if (!exists) {
        const vol: Volunteer = {
          id: generateId('vol'),
          userId: u.id,
          fullName: u.fullName,
          studentCode: `VOL-${u.id.slice(-4).toUpperCase()}`,
          email: emailLower,
          phone: u.phone ?? '',
          department: 'GEN',
          section: 'A',
          className: 'Desk Volunteer',
          isActive: u.isActive && u.accountStatus !== 'disabled',
          createdAt: u.createdAt || new Date().toISOString(),
        };
        db.volunteers.push(vol);
        migrated = true;
      }
    }
  }

  for (const j of db.judges) {
    if (j.isActive === undefined) {
      j.isActive = true;
      migrated = true;
    }
  }

  if (migrated) {
    // Wait until dbState is assigned before saveDb if loading; saveDb guards null
  }

  // Optional environment-configured primary Admin bootstrap (useful on stateless deploys like Vercel)
  const envAdminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const envAdminPassword = process.env.ADMIN_PASSWORD;
  if (envAdminEmail && envAdminPassword && envAdminPassword.length >= 8) {
    const existingAdmin = db.users.find(
      (u) => !u.isDemo && u.role === 'admin' && u.email.toLowerCase() === envAdminEmail,
    );
    if (!existingAdmin) {
      db.users.push({
        id: generateId('usr'),
        email: envAdminEmail,
        passwordHash: hashPassword(envAdminPassword),
        role: 'admin',
        authorizedRoles: ['admin'],
        fullName: process.env.ADMIN_NAME?.trim() || 'Expo Administrator',
        isDemo: false,
        isActive: true,
        accountStatus: 'activated',
        createdAt: new Date().toISOString(),
      });
      db.meta.adminClaimed = true;
    }
  }

  return db;
}

function resolveDataFile(): string {
  const override = process.env.INNOVNEXUS_STORE_PATH?.trim();
  if (override) return path.resolve(override);
  if (process.env.VERCEL || process.env.VERCEL_ENV) {
    return path.join(os.tmpdir(), 'innovnexus-store.json');
  }
  return path.resolve(process.cwd(), 'data', 'innovnexus-store.json');
}

let dbState: ExpoDatabase | null = null;
let loadedPath: string | null = null;

function ensureDirFor(filePath: string): void {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

export function resetDbCacheForTests(): void {
  dbState = null;
  loadedPath = null;
}

export function getDb(): ExpoDatabase {
  const dataFile = resolveDataFile();
  if (dbState && loadedPath === dataFile) return dbState;

  ensureDirFor(dataFile);
  if (fs.existsSync(dataFile)) {
    const raw = fs.readFileSync(dataFile, 'utf8');
    const parsed = JSON.parse(raw) as ExpoDatabase;
    if (!parsed || !Array.isArray(parsed.teams) || parsed.meta?.version !== 2) {
      throw new Error(`Unsupported or damaged Innovnexus store format at ${dataFile}`);
    }
    dbState = ensureDbShape(parsed);
    loadedPath = dataFile;
    return dbState;
  }

  dbState = ensureDbShape(createSeedDatabase());
  loadedPath = dataFile;
  saveDb();
  return dbState;
}

export function saveDb(): void {
  if (!dbState) return;
  const dataFile = resolveDataFile();
  ensureDirFor(dataFile);
  const tmpFile = `${dataFile}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.writeFileSync(tmpFile, JSON.stringify(dbState, null, 2), 'utf8');
    fs.renameSync(tmpFile, dataFile);
    loadedPath = dataFile;
  } catch (err) {
    try {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    } catch {
      // ignore temp cleanup failure
    }
    throw err;
  }
}

export function buildPublicSession(
  userId: string,
  preferredRole?: UserRole,
): PublicUserSession | null {
  const db = getDb();
  const user = db.users.find((u) => u.id === userId);
  if (!user || user.isDemo || !user.isActive || user.accountStatus === 'disabled') return null;

  const activeRoles = getUserRoles(user);
  const role: UserRole =
    preferredRole && activeRoles.includes(preferredRole)
      ? preferredRole
      : activeRoles.includes(user.role)
        ? user.role
        : activeRoles[0] ?? user.role;

  if (!userHasRole(user, role)) return null;

  const emailLower = user.email.toLowerCase();
  const member = db.members.find(
    (m) =>
      m.isLeader &&
      (m.userId === user.id || m.email.toLowerCase() === emailLower),
  );
  const volunteer = (db.volunteers ?? []).find(
    (v) => v.userId === user.id || v.email.toLowerCase() === emailLower,
  );
  const judge = db.judges.find(
    (j) => j.userId === user.id || j.email.toLowerCase() === emailLower,
  );

  return {
    id: user.id,
    email: user.email,
    role,
    authorizedRoles: activeRoles,
    fullName: user.fullName,
    phone: user.phone,
    isDemo: false,
    teamId: member?.teamId,
    studentId: member?.id,
    volunteerId: volunteer?.id,
    judgeId: judge?.id,
    assignedRooms: judge?.assignedRooms,
  };
}
