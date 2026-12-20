import fs from 'node:fs/promises';
import path from 'node:path';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { query } from './db';

/**
 * Tiga driver (STORAGE_DRIVER):
 *  - local    : folder backend/uploads (dev / server sendiri) — sesuai spesifikasi
 *  - supabase : Supabase Storage, bucket PRIVATE (wajib di Vercel; filesystem Vercel tidak permanen)
 *  - database : tabel `stored_files` di Postgres yang sama (tanpa layanan tambahan; migrasi 0005)
 * File tidak pernah disajikan langsung; selalu lewat endpoint backend yang memeriksa hak akses.
 */
const driver = () => process.env.STORAGE_DRIVER || (process.env.SUPABASE_URL ? 'supabase' : 'local');
const bucket = () => process.env.SUPABASE_BUCKET || 'access-id';
// turbopackIgnore: ini folder DATA saat runtime (kartu yang diterbitkan), bukan file sumber — jangan ikut dibundel.
const root = () => path.resolve(/*turbopackIgnore: true*/ process.env.UPLOADS_DIR || './backend/uploads');

let sb: SupabaseClient | null = null;
let bucketReady = false;
async function supa() {
  if (!sb) {
    const url = process.env.SUPABASE_URL, k = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !k) throw new Error('SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY belum diatur');
    sb = createClient(url, k, { auth: { persistSession: false } });
  }
  if (!bucketReady) {
    const { data } = await sb.storage.getBucket(bucket());
    if (!data) {
      const { error } = await sb.storage.createBucket(bucket(), { public: false });
      if (error && !/already exists/i.test(error.message)) throw error;
    }
    bucketReady = true;
  }
  return sb;
}

function safeLocal(key: string) {
  const p = path.resolve(root(), key);
  if (!p.startsWith(root() + path.sep)) throw new Error('Path tidak valid');
  return p;
}

export async function putFile(key: string, data: Buffer, contentType: string) {
  if (driver() === 'database') {
    await query('insert into stored_files (key, content_type, data, size) values ($1,$2,$3,$4)', [key, contentType, data, data.length]);
    return;
  }
  if (driver() === 'local') {
    const p = safeLocal(key);
    await fs.mkdir(path.dirname(p), { recursive: true });
    await fs.writeFile(p, data);
    return;
  }
  const { error } = await (await supa()).storage.from(bucket()).upload(key, data, { contentType, upsert: false });
  if (error) throw new Error('Upload gagal: ' + error.message);
}

export async function getFile(key: string): Promise<Buffer | null> {
  if (driver() === 'database') {
    const r = await query<{ data: Buffer }>('select data from stored_files where key = $1', [key]);
    return r[0]?.data ?? null;
  }
  if (driver() === 'local') {
    try { return await fs.readFile(/*turbopackIgnore: true*/ safeLocal(key)); } catch { return null; }
  }
  const { data, error } = await (await supa()).storage.from(bucket()).download(key);
  if (error || !data) return null;
  return Buffer.from(await data.arrayBuffer());
}

export async function removeFiles(keys: string[]) {
  if (!keys.length) return;
  try {
    if (driver() === 'database') await query('delete from stored_files where key = any($1::text[])', [keys]);
    else if (driver() === 'local') await Promise.all(keys.map((k) => fs.rm(safeLocal(k), { force: true })));
    else await (await supa()).storage.from(bucket()).remove(keys);
  } catch (e) { console.error('removeFiles gagal', e); }
}

/** Pemeriksaan nyata (tulis lalu hapus berkas kecil) agar masalah penyimpanan ketahuan SEBELUM kartu diterbitkan. */
export async function checkStorage(): Promise<{ driver: string; ok: boolean; key_type?: string; detail?: string; hint?: string }> {
  const d = driver();
  const key = `healthcheck/${Date.now()}-${Math.random().toString(36).slice(2)}.txt`;
  if (d === 'local' || d === 'database') {
    try { await putFile(key, Buffer.from('ok'), 'text/plain'); await removeFiles([key]); return { driver: d, ok: true }; }
    catch (e) {
      const m = String((e as Error).message);
      return { driver: d, ok: false, detail: m.slice(0, 160), hint: d === 'database' && /stored_files/.test(m) ? 'Jalankan supabase/migrations/0005_stored_files.sql di SQL Editor.' : undefined };
    }
  }
  const k = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  let key_type = 'kosong';
  if (k.startsWith('sb_secret_')) key_type = 'secret';
  else if (k.startsWith('sb_publishable_')) key_type = 'publishable (SALAH — pakai sb_secret_… / service_role)';
  else if (k.split('.').length === 3) {
    try { const role = JSON.parse(Buffer.from(k.split('.')[1], 'base64url').toString()).role; key_type = role === 'service_role' ? 'service_role' : `${role} (SALAH — pakai service_role)`; } catch { key_type = 'tidak dikenali'; }
  } else if (k) key_type = 'tidak dikenali';
  try { await putFile(key, Buffer.from('ok'), 'text/plain'); await removeFiles([key]); return { driver: d, ok: true, key_type }; }
  catch (e) {
    const m = String((e as Error).message ?? e);
    const hint = /row-level security|unauthorized|not authorized|403|permission/i.test(m) ? 'Kunci ditolak: isi SUPABASE_SERVICE_ROLE_KEY dengan kunci RAHASIA (sb_secret_… atau service_role), bukan publishable/anon. Atau pakai STORAGE_DRIVER=database.'
      : /invalid (api )?key|jwt|apikey/i.test(m) ? 'Kunci tidak valid/terpotong: salin ulang utuh dari Supabase → Project Settings → API Keys.'
      : /fetch failed|ENOTFOUND|ECONNREFUSED|invalid url|failed to parse/i.test(m) ? 'SUPABASE_URL salah/tidak terjangkau. Bentuk yang benar: https://<project-ref>.supabase.co'
      : /bucket/i.test(m) ? 'Bucket tidak ada dan tidak dapat dibuat otomatis: buat bucket privat bernama sama dengan SUPABASE_BUCKET di Supabase → Storage.'
      : undefined;
    return { driver: d, ok: false, key_type, detail: m.slice(0, 160), hint };
  }
}
