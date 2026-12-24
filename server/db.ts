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

export function getPool(): pg.Pool {
  if (poolInstance) return poolInstance;

  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) {
    throw new Error(
      'DATABASE_URL environment variable is required to connect to Supabase PostgreSQL.',
    );
  }

  const isServerless = Boolean(process.env.VERCEL || process.env.VERCEL_ENV);
  poolInstance = new Pool({
    connectionString,
    max: isServerless ? 5 : 10,
    idleTimeoutMillis: 20_000,
    connectionTimeoutMillis: 10_000,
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
