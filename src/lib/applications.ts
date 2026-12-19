import crypto from 'node:crypto';
import QRCode from 'qrcode';
import type { PoolClient } from 'pg';
import { query, withTx, txQuery, logActivity } from './db';
import { HttpError } from './errors';
import { sha256, appUrl, approveUserTx, explainIssueFailure, type CardRow } from './cards';
import { CODE_LEN, MAX_ATTEMPTS, codeMatches, formatManualCode, generateManualCode, hashManualCode, normalizeManualCode } from './manual-code';
import { removeFiles } from './storage';
import { getQrTtlMinutes } from './settings';

export type AppStatus = 'submitted' | 'reviewing' | 'confirmed' | 'completed' | 'rejected';
export type AppRow = {
  id: string; user_id: string; full_name: string; phone: string; address: string; birth_date: string;
  status: AppStatus; version: number; submitted_at: string; reviewing_at: string | null;
  confirmed_at: string | null; completed_at: string | null; updated_at: string;
};
export const APP_COLS = `id, user_id, full_name, phone, address, to_char(birth_date,'YYYY-MM-DD') as birth_date,
  status, version, submitted_at, reviewing_at, confirmed_at, completed_at, updated_at`;

const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
const USER_EDITABLE: AppStatus[] = ['submitted'];               // pemohon hanya bisa mengubah sebelum admin memulai verifikasi
const ADMIN_EDITABLE: AppStatus[] = ['submitted', 'reviewing']; // admin bisa mengubah selama belum selesai

const qrDataUrl = (text: string) => QRCode.toDataURL(text, { errorCorrectionLevel: 'M', margin: 2, width: 360 });

export function parseApplicationInput(b: any) {
  const full_name = String(b?.full_name ?? '').trim().replace(/\s+/g, ' ');
  const phone = String(b?.phone ?? '').trim();
  const address = String(b?.address ?? '').trim().replace(/\s+/g, ' ');
  const birth_date = String(b?.birth_date ?? '').trim();
  if (full_name.length < 2 || full_name.length > 120) throw new HttpError(400, 'Nama lengkap harus 2–120 karakter');
  if (!/^\+?[0-9][0-9 ()-]{6,18}[0-9]$/.test(phone)) throw new HttpError(400, 'Nomor telepon tidak valid');
  if (address.length < 5 || address.length > 300) throw new HttpError(400, 'Alamat harus 5–300 karakter');
  const d = new Date(birth_date + 'T00:00:00Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birth_date) || isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== birth_date
    || d.getTime() > Date.now() || d.getUTCFullYear() < 1900) throw new HttpError(400, 'Tanggal lahir tidak valid');
  return { full_name, phone, address, birth_date };
}

/** Urutan kunci selalu: user → permohonan, agar tidak terjadi deadlock antar alur. */
async function lockAppAndUser(c: PoolClient, appId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(appId)) throw new HttpError(404, 'Permohonan tidak ditemukan');
  const a0 = (await txQuery<{ user_id: string }>(c, 'select user_id from applications where id=$1', [appId]))[0];
  if (!a0) throw new HttpError(404, 'Permohonan tidak ditemukan');
  const user = (await txQuery<{ id: string; full_name: string; status: string }>(c,
    'select id, full_name, status from users where id=$1 and deleted_at is null for update', [a0.user_id]))[0];
  const app = (await txQuery<AppRow>(c, `select ${APP_COLS} from applications where id=$1 for update`, [appId]))[0];
  if (!user || !app) throw new HttpError(404, 'Permohonan tidak ditemukan');
  return { user, app };
}

export const getApplicationByUser = async (userId: string) =>
  (await query<AppRow>(`select ${APP_COLS} from applications where user_id=$1`, [userId]))[0];

export async function upsertApplication(userId: string, input: ReturnType<typeof parseApplicationInput>) {
  return withTx(async (c) => {
    const u = (await txQuery<{ status: string }>(c, 'select status from users where id=$1 and deleted_at is null for update', [userId]))[0];
    if (!u) throw new HttpError(404, 'User tidak ditemukan');
    if (u.status === 'rejected') throw new HttpError(403, 'Permohonan Anda ditolak. Hubungi admin.');
    if (u.status === 'approved') throw new HttpError(409, 'Akun sudah disetujui');
    const cur = (await txQuery<AppRow>(c, `select ${APP_COLS} from applications where user_id=$1 for update`, [userId]))[0];
    if (!cur) {
      const r = (await txQuery<AppRow>(c,
        `insert into applications (user_id, full_name, phone, address, birth_date) values ($1,$2,$3,$4,$5) returning ${APP_COLS}`,
        [userId, input.full_name, input.phone, input.address, input.birth_date]))[0];
      await logActivity(c, userId, 'application.submitted', 'application', r.id);
      return r;
    }
    if (!USER_EDITABLE.includes(cur.status)) throw new HttpError(409, 'Data sedang/sudah diverifikasi admin. Perubahan hanya bisa dilakukan oleh admin.');
    const fields = (Object.keys(input) as (keyof typeof input)[]).filter((k) => String(cur[k]) !== input[k]);
    if (!fields.length) return cur;
    const r = (await txQuery<AppRow>(c,
      `update applications set full_name=$2, phone=$3, address=$4, birth_date=$5, version=version+1, updated_at=now()
        where id=$1 returning ${APP_COLS}`,
      [cur.id, input.full_name, input.phone, input.address, input.birth_date]))[0];
    await logActivity(c, userId, 'application.updated', 'application', r.id, { fields, version: r.version }); // nama kolom saja, bukan isinya
    return r;
  });
}

/** Admin mengubah data permohonan (setelah menanyakan langsung ke pemohon). QR yang sedang aktif dibatalkan. */
export async function adminEditApplication(appId: string, adminId: string, input: ReturnType<typeof parseApplicationInput>, expectedVersion?: unknown) {
  return withTx(async (c) => {
    const { app } = await lockAppAndUser(c, appId);
    if (!ADMIN_EDITABLE.includes(app.status)) throw new HttpError(409, 'Permohonan sudah selesai atau ditolak dan tidak dapat diubah');
    if (expectedVersion !== undefined && Number(expectedVersion) !== app.version)
      throw new HttpError(409, 'Data baru saja berubah. Muat ulang halaman lalu coba lagi.');
    const fields = (Object.keys(input) as (keyof typeof input)[]).filter((k) => String(app[k]) !== input[k]);
    if (!fields.length) return { application: app, qr_invalidated: false };
    const r = (await txQuery<AppRow>(c,
      `update applications set full_name=$2, phone=$3, address=$4, birth_date=$5, version=version+1, updated_at=now()
        where id=$1 returning ${APP_COLS}`,
      [appId, input.full_name, input.phone, input.address, input.birth_date]))[0];
    // QR lama dibuat dari data sebelum diubah → batalkan; admin membuat QR baru setelah data sesuai.
    const killed = await txQuery(c, "update application_sessions set used_at=now() where application_id=$1 and kind='scan_in' and used_at is null returning id", [appId]);
    if (app.status === 'reviewing') await txQuery(c, "update applications set status='submitted', reviewing_at=null where id=$1", [appId]);
    await logActivity(c, adminId, 'application.updated', 'application', appId, { fields, version: r.version, by: 'admin' }); // nama kolom saja
    return { application: { ...r, status: 'submitted' as AppStatus }, qr_invalidated: killed.length > 0 };
  });
}

/**
 * Admin menyatakan data sudah sesuai → buat QR sekali pakai (hanya hash yang disimpan).
 * Memanggil lagi = "Buat QR baru": QR sebelumnya langsung tidak berlaku. Masa berlaku diatur di Settings.
 */
let manualCodeOk = false, manualCodeCheckedAt = 0;
/** Apakah migrasi 0004 (kolom code_hash/attempts) sudah dijalankan? Bila belum, alur QR tetap berjalan tanpa kode manual. */
export async function manualCodeSupported(): Promise<boolean> {
  if (manualCodeOk) return true;
  if (Date.now() - manualCodeCheckedAt < 30_000) return false;
  manualCodeCheckedAt = Date.now();
  const r = await query<{ n: string }>("select count(*) n from information_schema.columns where table_schema='public' and table_name='application_sessions' and column_name in ('code_hash','attempts')");
  manualCodeOk = Number(r[0].n) === 2;
  return manualCodeOk;
}
/** Hanya untuk pengujian: paksa pemeriksaan ulang skema. */
export function resetManualCodeCache() { manualCodeOk = false; manualCodeCheckedAt = 0; }

export async function createScanSession(appId: string, adminId: string) {
  const ttl = await getQrTtlMinutes();
  const withCode = await manualCodeSupported();
  return withTx(async (c) => {
    const { app } = await lockAppAndUser(c, appId);
    if (!ADMIN_EDITABLE.includes(app.status)) throw new HttpError(409, `Permohonan berstatus "${app.status}"`);
    await txQuery(c, "update application_sessions set used_at=now() where application_id=$1 and kind='scan_in' and used_at is null", [appId]);
    const token = crypto.randomBytes(32).toString('base64url');
    const code = withCode ? generateManualCode() : null;   // kode ketik-manual, berlaku sama dengan QR; DB hanya menyimpan HMAC-nya
    const s = (await txQuery<{ expires_at: string }>(c, code
      ? `insert into application_sessions (application_id, kind, token_hash, code_hash, created_by, expires_at)
         values ($1,'scan_in',$2,$5,$3, now() + make_interval(mins => $4)) returning expires_at`
      : `insert into application_sessions (application_id, kind, token_hash, created_by, expires_at)
         values ($1,'scan_in',$2,$3, now() + make_interval(mins => $4)) returning expires_at`,
      code ? [appId, sha256(token), adminId, ttl, hashManualCode(appId, code)] : [appId, sha256(token), adminId, ttl]))[0];
    if (app.status === 'submitted') await txQuery(c, "update applications set status='reviewing', reviewing_at=now() where id=$1", [appId]);
    await logActivity(c, adminId, 'application.session_created', 'application', appId, { ttl_minutes: ttl, version: app.version, manual_code: !!code });
    const url = `${appUrl()}/scan/${token}`;
    return { url, expires_at: s.expires_at, ttl_minutes: ttl, qr_data_url: await qrDataUrl(url), manual_code: code ? formatManualCode(code) : null };
  });
}

/** Bagian akhir yang SAMA untuk verifikasi lewat QR maupun kode manual: kunci sesi, selesaikan permohonan, terbitkan kartu. */
async function finishVerificationTx(c: PoolClient, app: AppRow, user: { id: string }, sessionId: string, uploaded: string[]) {
  await txQuery(c, 'update application_sessions set used_at=now() where id=$1', [sessionId]);
  await txQuery(c, "update applications set status='completed', completed_at=now() where id=$1", [app.id]);
  await txQuery(c, "update users set full_name=$2, status='verified', verified_at=now() where id=$1", [user.id, app.full_name]); // nama di kartu = nama terverifikasi
  const r = await approveUserTx(c, user.id, user.id, uploaded);
  await logActivity(c, user.id, 'application.completed', 'application', app.id, { card_id: r.card.id, version: app.version });
  return r;
}

/**
 * Pemohon memindai QR admin → verifikasi selesai dan kartu terbit, dalam SATU transaksi.
 * Token terikat ke akun pemilik; memindai ulang token yang sama setelah selesai mengembalikan kartu yang sama.
 */
export async function completeByScan(token: string, userId: string) {
  if (!TOKEN_RE.test(token)) throw new HttpError(404, 'QR tidak dikenali');
  const uploaded: string[] = []; let appId: string | null = null;
  try {
    return await withTx(async (c) => {
      const s0 = (await txQuery<{ application_id: string }>(c, "select application_id from application_sessions where token_hash=$1 and kind='scan_in'", [sha256(token)]))[0];
      if (!s0) throw new HttpError(404, 'QR tidak dikenali');
      appId = s0.application_id;
      const { app, user } = await lockAppAndUser(c, s0.application_id);
      if (user.id !== userId) throw new HttpError(403, 'QR ini bukan untuk akun Anda');
      const s = (await txQuery<{ id: string; used_at: string | null; expired: boolean }>(c,
        'select id, used_at, expires_at < now() as expired from application_sessions where token_hash=$1 for update', [sha256(token)]))[0];
      if (app.status === 'completed' && s.used_at) {
        const card = (await txQuery<CardRow>(c, "select * from access_cards where user_id=$1 and status='active' and deleted_at is null", [user.id]))[0];
        if (card) return { card, created: false };
      }
      if (s.used_at) throw new HttpError(410, 'QR sudah tidak berlaku. Minta admin menekan "Buat QR baru".');
      if (s.expired) throw new HttpError(410, 'QR kedaluwarsa. Minta admin menekan "Buat QR baru".');
      if (app.status !== 'reviewing') throw new HttpError(409, 'Permohonan tidak dalam tahap verifikasi');
      return finishVerificationTx(c, app, user, s.id, uploaded);
    });
  } catch (e) {
    await removeFiles(uploaded);
    throw await explainIssueFailure(e, userId, appId);
  }
}

/**
 * Verifikasi lewat KODE MANUAL (diketik dari bawah QR di layar admin) bila kamera/QR bermasalah.
 * Aman: terikat ke akun pemohon, berlaku sama dengan QR, sekali pakai, dan dibatasi MAX_ATTEMPTS salah ketik
 * (setelah itu kode hangus dan admin harus menekan "Buat QR baru").
 */
export async function completeByManualCode(rawCode: unknown, userId: string) {
  const code = normalizeManualCode(rawCode);
  if (!code) throw new HttpError(400, `Kode terdiri dari ${CODE_LEN} huruf/angka, contoh K7QD-9XMA.`);
  if (!(await manualCodeSupported())) throw new HttpError(503, 'Kode manual belum aktif di server (migrasi database 0004 belum dijalankan). Gunakan pemindaian QR.');
  const uploaded: string[] = []; let appId: string | null = null; const fail: { e: HttpError | null } = { e: null };
  try {
    const result = await withTx(async (c) => {
      const a = (await txQuery<{ id: string }>(c, 'select id from applications where user_id=$1', [userId]))[0];
      if (!a) throw new HttpError(404, 'Anda belum mengirim permohonan.');
      appId = a.id;
      const { app, user } = await lockAppAndUser(c, a.id);
      if (app.status === 'completed') {
        const card = (await txQuery<CardRow>(c, "select * from access_cards where user_id=$1 and status='active' and deleted_at is null", [user.id]))[0];
        if (card) return { card, created: false };
      }
      if (app.status !== 'reviewing') throw new HttpError(409, 'Admin belum menampilkan barcode untuk permohonan Anda.');
      const s = (await txQuery<{ id: string; code_hash: string | null; attempts: number; expired: boolean }>(c,
        `select id, code_hash, attempts, expires_at < now() as expired from application_sessions
          where application_id=$1 and kind='scan_in' and used_at is null order by created_at desc limit 1 for update`, [app.id]))[0];
      if (!s || !s.code_hash) { fail.e = new HttpError(410, 'Tidak ada kode aktif. Minta admin menekan "Buat QR baru".'); return null; }
      if (s.expired) { fail.e = new HttpError(410, 'Kode kedaluwarsa. Minta admin menekan "Buat QR baru".'); return null; }
      if (!codeMatches(app.id, code, s.code_hash)) {
        const n = s.attempts + 1, dead = n >= MAX_ATTEMPTS;
        await txQuery(c, `update application_sessions set attempts=$2${dead ? ', used_at=now()' : ''} where id=$1`, [s.id, n]);
        await logActivity(c, userId, 'application.code_failed', 'application', app.id, { attempts: n, locked: dead });
        fail.e = dead ? new HttpError(429, 'Terlalu banyak kode salah. Kode dihanguskan — minta admin menekan "Buat QR baru".')
                      : new HttpError(400, `Kode salah. Sisa percobaan: ${MAX_ATTEMPTS - n}.`);
        return null;                                   // commit: hitungan salah-ketik HARUS tersimpan
      }
      return finishVerificationTx(c, app, user, s.id, uploaded);
    });
    if (fail.e) throw fail.e;
    return result!;
  } catch (e) {
    await removeFiles(uploaded);
    throw await explainIssueFailure(e, userId, appId);
  }
}

export async function rejectApplication(appId: string, adminId: string) {
  return withTx(async (c) => {
    const { app, user } = await lockAppAndUser(c, appId);
    if (app.status === 'completed' || app.status === 'rejected') throw new HttpError(409, `Permohonan sudah ${app.status}`);
    await txQuery(c, "update applications set status='rejected' where id=$1", [appId]);
    await txQuery(c, "update users set status='rejected' where id=$1", [user.id]);
    await txQuery(c, 'update application_sessions set used_at=now() where application_id=$1 and used_at is null', [appId]);
    await logActivity(c, adminId, 'application.rejected', 'application', appId);
  });
}

/** Hapus permohonan yang belum selesai; user kembali ke "pending" dan bisa mengajukan ulang. */
export async function deleteApplication(appId: string, adminId: string) {
  return withTx(async (c) => {
    const { app, user } = await lockAppAndUser(c, appId);
    if (app.status === 'completed') throw new HttpError(409, 'Permohonan yang sudah selesai tidak dapat dihapus');
    await txQuery(c, 'delete from applications where id=$1', [appId]);
    if (user.status === 'verified' || user.status === 'rejected') await txQuery(c, "update users set status='pending' where id=$1", [user.id]);
    await logActivity(c, adminId, 'application.deleted', 'application', appId, { status: app.status });
  });
}

export async function getAdminApplication(appId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(appId)) return null;
  const a = (await query<AppRow & { email: string }>(
    `select a.id, a.user_id, a.full_name, a.phone, a.address, to_char(a.birth_date,'YYYY-MM-DD') as birth_date, a.status, a.version,
            a.submitted_at, a.reviewing_at, a.confirmed_at, a.completed_at, a.updated_at, u.email
       from applications a join users u on u.id=a.user_id where a.id=$1`, [appId]))[0];
  if (!a) return null;
  const scan = (await query<any>(
    `select expires_at from application_sessions
      where application_id=$1 and kind='scan_in' and used_at is null and expires_at > now() order by created_at desc limit 1`, [appId]))[0] ?? null;
  const card = a.status === 'completed'
    ? (await query<any>("select id, identity_id from access_cards where user_id=$1 and deleted_at is null order by issued_at desc limit 1", [a.user_id]))[0] ?? null
    : null;
  return { application: a, scan, card };
}

export async function listApplications(p: { status?: string; page: number; pageSize: number }) {
  const st = ['submitted', 'reviewing', 'confirmed', 'completed', 'rejected'].includes(p.status ?? '') ? p.status! : null;
  const total = Number((await query<{ n: string }>('select count(*) n from applications where ($1::text is null or status=$1)', [st]))[0].n);
  const rows = await query<any>(
    `select a.id, a.full_name, a.status, a.updated_at, u.email from applications a join users u on u.id=a.user_id
      where ($1::text is null or a.status=$1)
      order by (a.status in ('confirmed','reviewing','submitted')) desc, a.updated_at desc limit $2 offset $3`,
    [st, p.pageSize, (p.page - 1) * p.pageSize]);
  return { rows, total };
}

const esc = (s: string) => s.replace(/[\\%_]/g, (m) => '\\' + m);
export async function listUsers(p: { q?: string; page: number; pageSize: number }) {
  const q = p.q?.trim() ? `%${esc(p.q.trim())}%` : null;
  const where = "u.role='user' and u.deleted_at is null and ($1::text is null or u.full_name ilike $1 or u.email ilike $1)";
  const total = Number((await query<{ n: string }>(`select count(*) n from users u where ${where}`, [q]))[0].n);
  const rows = await query<any>(
    `select u.id, u.full_name, u.email, u.status, u.created_at, a.id app_id, a.status app_status, c.identity_id, c.status card_status
       from users u left join applications a on a.user_id = u.id
       left join lateral (select identity_id, status from access_cards where user_id=u.id and deleted_at is null
                           order by (status='active') desc, issued_at desc limit 1) c on true
      where ${where} order by u.created_at desc limit $2 offset $3`, [q, p.pageSize, (p.page - 1) * p.pageSize]);
  return { rows, total };
}
