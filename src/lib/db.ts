import { Pool, PoolClient, QueryResultRow } from 'pg';

const g = globalThis as unknown as { __pgPool?: Pool };

function pool(): Pool {
  if (g.__pgPool) return g.__pgPool;
  const raw = process.env.DATABASE_URL;
  if (!raw) throw new Error('DATABASE_URL belum diatur');
  const url = new URL(raw);
  url.searchParams.delete('sslmode'); // SSL diatur eksplisit di bawah
  const local = ['localhost', '127.0.0.1'].includes(url.hostname) || raw.includes('host=/');
  g.__pgPool = new Pool({
    connectionString: url.toString(),
    max: process.env.VERCEL ? 3 : 10,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,   // host salah/tidak terjangkau → gagal cepat, bukan menggantung
    ssl: local ? undefined : { rejectUnauthorized: false },
  });
  // Pooler (mis. Supabase) memutus koneksi yang menganggur. Tanpa listener ini, event 'error' pada
  // koneksi idle tidak tertangani dan dapat mematikan proses server.
  g.__pgPool.on('error', (e) => console.error('[pg] koneksi idle error:', e.message));
  return g.__pgPool;
}

export async function query<T extends QueryResultRow = any>(text: string, params: unknown[] = []): Promise<T[]> {
  return (await pool().query<T>(text, params)).rows;
}

export async function withTx<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const c = await pool().connect();
  try {
    await c.query('begin');
    const r = await fn(c);
    await c.query('commit');
    return r;
  } catch (e) {
    try { await c.query('rollback'); } catch { /* koneksi sudah putus */ }
    throw e;
  } finally {
    c.release();
  }
}

export async function txQuery<T extends QueryResultRow = any>(c: PoolClient, text: string, params: unknown[] = []): Promise<T[]> {
  return (await c.query<T>(text, params)).rows;
}

export async function logActivity(
  c: PoolClient | null, actorId: string | null, action: string, entityType: string, entityId: string | null, meta: object = {},
) {
  const sql = 'insert into activity_logs (actor_id, action, entity_type, entity_id, meta) values ($1,$2,$3,$4,$5)';
  const p = [actorId, action, entityType, entityId, JSON.stringify(meta)];
  if (c) await c.query(sql, p); else await query(sql, p);
}
