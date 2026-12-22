import fs from 'fs';
import path from 'path';
import type { ExpoDatabase, PublicUserSession } from '../src/shared/types.ts';
import { createSeedDatabase } from './seed.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DATA_FILE = path.join(DATA_DIR, 'innovnexus-store.json');

let dbState: ExpoDatabase | null = null;

function ensureDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

export function getDb(): ExpoDatabase {
  if (dbState) return dbState;
  ensureDir();
  if (fs.existsSync(DATA_FILE)) {
    try {
      const raw = fs.readFileSync(DATA_FILE, 'utf8');
      const parsed = JSON.parse(raw) as ExpoDatabase;
      if (parsed && Array.isArray(parsed.teams) && parsed.meta?.version === 2) {
        dbState = parsed;
        return dbState;
      }
    } catch (err) {
      console.error('Failed to read store, reinitializing Innovnexus seed:', err);
    }
  }
  dbState = createSeedDatabase();
  saveDb();
  return dbState;
}

export function saveDb(): void {
  if (!dbState) return;
  ensureDir();
  const tmpFile = `${DATA_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(dbState, null, 2), 'utf8');
  fs.renameSync(tmpFile, DATA_FILE);
}

export function buildPublicSession(userId: string): PublicUserSession | null {
  const db = getDb();
  const user = db.users.find((u) => u.id === userId);
  if (!user || !user.isActive) return null;

  const member = db.members.find(
    (m) => m.userId === user.id || m.email.toLowerCase() === user.email.toLowerCase(),
  );
  const judge = db.judges.find(
    (j) => j.userId === user.id || j.email.toLowerCase() === user.email.toLowerCase(),
  );

  return {
    id: user.id,
    email: user.email,
    role: user.role,
    fullName: user.fullName,
    phone: user.phone,
    isDemo: Boolean(user.isDemo),
    teamId: member?.teamId,
    studentId: member?.id,
    judgeId: judge?.id,
    assignedRooms: judge?.assignedRooms,
  };
}
