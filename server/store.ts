import fs from 'fs';
import path from 'path';
import type { ExpoDatabase, PublicUserSession } from '../src/shared/types.ts';
import { createSeedDatabase } from './seed.ts';

function ensureDbShape(db: ExpoDatabase): ExpoDatabase {
  if (!Array.isArray(db.activationTokens)) {
    db.activationTokens = [];
  }
  return db;
}

function resolveDataFile(): string {
  const override = process.env.INNOVNEXUS_STORE_PATH?.trim();
  if (override) return path.resolve(override);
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

export function buildPublicSession(userId: string): PublicUserSession | null {
  const db = getDb();
  const user = db.users.find((u) => u.id === userId);
  if (!user || !user.isActive) return null;

  const member = db.members.find(
    (m) =>
      m.isLeader &&
      (m.userId === user.id || m.email.toLowerCase() === user.email.toLowerCase()),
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
