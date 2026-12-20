import { NextResponse } from 'next/server';
import { handle } from '@/lib/errors';
import { requireUser, ADMIN_ROLES } from '@/lib/auth';
import { query } from '@/lib/db';
import { appUrl } from '@/lib/url';
import { checkStorage } from '@/lib/storage';
import { selfTestRender } from '@/lib/card-render';
import { manualCodeSupported, resetManualCodeCache } from '@/lib/applications';
import { APP_VERSION, FEATURES } from '@/lib/version';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const REQUIRED_TABLES = ['users', 'access_cards', 'card_tokens', 'card_files', 'card_notifications', 'activity_logs', 'settings', 'applications', 'application_sessions', 'rate_limits'];

/**
 * GET /api/health            → publik: versi & fitur yang sedang berjalan (untuk memastikan deploy benar-benar terbaru).
 * GET /api/health?details=1  → khusus admin: cek database, tabel, SESSION_SECRET, APP_URL, dan penyimpanan kartu.
 */
export const GET = handle(async (req) => {
  const headers = { 'Cache-Control': 'no-store' };
  const base = { ok: true, app: 'zorcaa-access-id', version: APP_VERSION, features: FEATURES };
  if (!new URL(req.url).searchParams.has('details')) return NextResponse.json(base, { headers });
  await requireUser(ADMIN_ROLES);

  const checks: Record<string, unknown> = {};
  try {
    const lat: number[] = [];
    for (let i = 0; i < 3; i++) { const t = Date.now(); await query('select 1'); lat.push(Date.now() - t); }
    checks.db_latency_ms = { median: lat.sort((a, b) => a - b)[1], hint: lat[1] > 150 ? 'Jarak fungsi↔database jauh: penerbitan kartu bisa memakan 10–20 detik. Pilih region fungsi Vercel yang dekat dengan region Supabase.' : undefined };
    const have = (await query<{ table_name: string }>("select table_name from information_schema.tables where table_schema='public'")).map((r) => r.table_name);
    const need = process.env.STORAGE_DRIVER === 'database' ? [...REQUIRED_TABLES, 'stored_files'] : REQUIRED_TABLES;
    const missing = need.filter((t) => !have.includes(t));
    checks.database = { ok: true, missing_tables: missing, ...(missing.length ? { hint: 'Jalankan migrasi di supabase/migrations/ lewat SQL Editor' } : {}) };
  } catch (e) { checks.database = { ok: false, error: String((e as Error).message).slice(0, 120) }; }
  checks.session_secret = { ok: (process.env.SESSION_SECRET || '').length >= 32 };
  const url = appUrl();
  checks.app_url = { value: url, https: url.startsWith('https://'), hint: url.includes('localhost') && process.env.VERCEL ? 'Di Vercel APP_URL harus berupa domain https Anda' : undefined };
  checks.storage = await checkStorage();
  checks.render = await selfTestRender();
  resetManualCodeCache(); checks.manual_code = { ok: await manualCodeSupported(), hint: 'Jika false: jalankan supabase/migrations/0004_manual_code.sql di SQL Editor (kode manual tidak aktif, QR tetap berfungsi).' };
  checks.runtime = { node: process.version, vercel: !!process.env.VERCEL, env: process.env.NODE_ENV };
  const ready = (checks.database as any).ok && !(checks.database as any).missing_tables.length && (checks.session_secret as any).ok && (checks.storage as any).ok && (checks.render as any).ok;
  return NextResponse.json({ ...base, ready, checks }, { headers });
});
