import pg from 'pg';

const { Pool } = pg;

let poolInstance: pg.Pool | null = null;

function isLocalConnection(connectionString: string): boolean {
  return (
    connectionString.includes('localhost') ||
    connectionString.includes('127.0.0.1') ||
    connectionString.includes('::1')
  );
}

function resolveConnectionString(raw: string, isServerless: boolean): string {
  // On serverless environments (Vercel), prefer Supabase Transaction Pooler (port 6543)
  // when a Supabase session pooler URI (port 5432) is supplied so concurrent invocations
  // do not exhaust session pooler's low max-client limit (EMAXCONNSESSION).
  if (isServerless && /\.pooler\.supabase\.com:5432\b/i.test(raw)) {
    return raw.replace(/(\.pooler\.supabase\.com):5432\b/i, '$1:6543');
  }
  return raw;
}

function cleanEnv(raw?: string): string {
  let val = (raw ?? '').trim();
  while (
    val.length >= 2 &&
    ((val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'")))
  ) {
    val = val.slice(1, -1).trim();
  }
  return val;
}

export function getPool(): pg.Pool {
  if (poolInstance) return poolInstance;

  const rawConnectionString =
    cleanEnv(process.env.DATABASE_URL) ||
    cleanEnv(process.env.POSTGRES_PRISMA_URL) ||
    cleanEnv(process.env.POSTGRES_URL);
  if (!rawConnectionString) {
    throw new Error(
      'DATABASE_URL environment variable is required to connect to Supabase PostgreSQL.',
    );
  }

  const isServerless = Boolean(process.env.VERCEL || process.env.VERCEL_ENV);
  const connectionString = resolveConnectionString(rawConnectionString, isServerless);

  poolInstance = new Pool({
    connectionString,
    max: isServerless ? 1 : 4,
    idleTimeoutMillis: isServerless ? 5_000 : 15_000,
    connectionTimeoutMillis: 10_000,
    statement_timeout: 12_000,
    keepAlive: true,
    keepAliveInitialDelayMillis: 10_000,
    allowExitOnIdle: isServerless,
    ssl: isLocalConnection(connectionString) ? undefined : { rejectUnauthorized: false },
  });

  poolInstance.on('error', (err) => {
    console.error('[pg pool error]', err.message);
  });

  return poolInstance;
}

export async function closePool(): Promise<void> {
  if (!poolInstance) return;
  const p = poolInstance;
  poolInstance = null;
  await p.end();
}
