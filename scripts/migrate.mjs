import './load-env.mjs';
import pg from 'pg';
import fs from 'node:fs';
import path from 'node:path';

const raw = process.env.DATABASE_URL;
if (!raw) { console.error('DATABASE_URL belum diatur'); process.exit(1); }
const u = new URL(raw); u.searchParams.delete('sslmode');
const local = ['localhost', '127.0.0.1'].includes(u.hostname) || raw.includes('host=/');
const client = new pg.Client({ connectionString: u.toString(), ssl: local ? undefined : { rejectUnauthorized: false } });
await client.connect();
await client.query('create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())');
// Tabel di schema public terpapar lewat API Supabase; RLS tanpa policy = tidak ada akses publik.
await client.query('alter table schema_migrations enable row level security');
const dir = path.resolve('supabase/migrations');
for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
  const done = await client.query('select 1 from schema_migrations where name=$1', [f]);
  if (done.rowCount) { console.log('skip  ', f); continue; }
  await client.query('begin');
  try {
    await client.query(fs.readFileSync(path.join(dir, f), 'utf8'));
    await client.query('insert into schema_migrations(name) values ($1)', [f]);
    await client.query('commit');
    console.log('applied', f);
  } catch (e) { await client.query('rollback'); console.error('gagal', f, e.message); process.exit(1); }
}
await client.end();
