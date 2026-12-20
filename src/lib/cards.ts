import crypto from 'node:crypto';
import type { PoolClient } from 'pg';
import { query, withTx, txQuery, logActivity } from './db';
import { HttpError } from './errors';
import { putFile, removeFiles } from './storage';
import { renderFront, renderBack, renderQrPng, buildPdf } from './card-render';
import { getCardEmail } from './settings';
import { appUrl } from './url';

export type CardRow = {
  id: string; user_id: string; identity_id: string; revision: number; status: 'active' | 'revoked';
  issued_at: string; revoked_at: string | null; pdf_offered_at: string | null;
};
type UserRow = { id: string; full_name: string; role: string; status: string };

/** Kegagalan saat menerbitkan kartu, dengan tahap yang jelas (render gambar / penyimpanan file). */
export class IssueError extends Error {
  constructor(public stage: 'render' | 'storage', public original: unknown) { super(`${stage}: ${String((original as Error)?.message ?? original)}`); }
}

/** Buang kunci/token dari pesan galat sebelum disimpan ke log atau ditampilkan. */
export const scrub = (m: string) => m.replace(/sb_[a-z]+_[A-Za-z0-9_-]+|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[disembunyikan]').slice(0, 160);

/**
 * Ubah galat teknis jadi pesan yang aman & berguna untuk pemohon, dan catat penyebabnya di activity_logs
 * (terbaca Super Admin di menu Logs). Galat lain dilempar apa adanya.
 */
export async function explainIssueFailure(e: unknown, actorId: string, applicationId: string | null): Promise<unknown> {
  if (e instanceof HttpError) return e;
  const msg = String((e as any)?.message ?? e), code = (e as any)?.code;
  let out: HttpError | null = null, stage = '';
  if (e instanceof IssueError) {
    stage = e.stage;
    out = e.stage === 'storage'
      ? new HttpError(503, 'Kartu belum bisa diterbitkan karena penyimpanan file di server belum siap. Data Anda aman. Beri tahu admin, lalu coba lagi setelah diperbaiki.')
      : new HttpError(500, 'Kartu belum bisa diterbitkan karena gambar kartu gagal dibuat di server. Data Anda aman. Beri tahu admin.');
  } else if (['ETIMEDOUT', 'ECONNRESET', 'ECONNREFUSED', '57P01', '53300', '08006', '08001', '08003'].includes(code) || /timeout|terminated|too many (clients|connections)|EMAXCONN/i.test(msg)) {
    stage = 'database';
    out = new HttpError(503, 'Database sedang lambat atau tidak tersedia. Data Anda aman; coba lagi sebentar lagi.');
  }
  if (!out) {   // penyebab lain: tetap dicatat agar bisa dilacak di menu Logs, dan pesan ke pemohon tidak buram
    stage = 'unknown';
    out = new HttpError(500, 'Kartu belum bisa diterbitkan karena ada kesalahan di server. Data Anda aman. Beri tahu admin — penyebabnya tercatat di menu Logs.');
  }
  try { await logActivity(null, actorId, 'card.issue_failed', 'application', applicationId, { stage, reason: scrub(msg) }); } catch { /* log gagal: jangan menutupi galat asli */ }
  console.error('[penerbitan kartu gagal]', stage, scrub(msg));
  return out;
}

export const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');

export { appUrl };

export const cardFileName = (identityId: string, revision: number) =>
  `ACCESS-ID-${identityId}${revision > 1 ? `-R${revision}` : ''}`;

/**
 * Menerbitkan kartu di dalam transaksi `c`. File diunggah ke storage selama transaksi berjalan;
 * key yang sudah terunggah dicatat di `uploaded` agar pemanggil bisa membersihkannya bila transaksi gagal.
 */
async function issueCardTx(
  c: PoolClient, user: UserRow, actorId: string, uploaded: string[],
  opts: { identityId?: string; revision?: number } = {},
): Promise<CardRow> {
  const identityId = opts.identityId ?? (await txQuery<{ id: string }>(c,
    "select 'ZID' || lpad(nextval('identity_seq')::text, 6, '0') as id"))[0].id;
  const revision = opts.revision ?? 1;

  const card = (await txQuery<CardRow>(c,
    'insert into access_cards (user_id, identity_id, revision) values ($1,$2,$3) returning *',
    [user.id, identityId, revision]))[0];

  const token = crypto.randomBytes(32).toString('base64url');
  await txQuery(c, 'insert into card_tokens (card_id, token_hash) values ($1,$2)', [card.id, sha256(token)]);

  const qrUrl = `${appUrl()}/verify/${token}`;       // QR hanya berisi token acak — tanpa biodata
  const email = await getCardEmail();
  const base = cardFileName(identityId, revision);
  let front: Buffer, back: Buffer, qr: Buffer, pdf: Buffer;
  try {
    [front, back, qr] = await Promise.all([renderFront(user.full_name), renderBack(qrUrl, email), renderQrPng(qrUrl)]);
    pdf = await buildPdf(front, back, base);
  } catch (e) { throw new IssueError('render', e); }

  const keys = {
    pdf: `generated-cards/${base}.pdf`,
    front: `generated-cards/images/${base}-front.png`,
    back: `generated-cards/images/${base}-back.png`,
    qr: `qr-codes/generated/${base}-qr.png`,
  };
  for (const [k, buf, type] of [
    [keys.pdf, pdf, 'application/pdf'], [keys.front, front, 'image/png'],
    [keys.back, back, 'image/png'], [keys.qr, qr, 'image/png'],
  ] as const) {
    uploaded.push(k);
    try { await putFile(k, buf, type); } catch (e) { throw new IssueError('storage', e); }
  }

  await txQuery(c,
    'insert into card_files (card_id, pdf_path, front_image_path, back_image_path, qr_image_path) values ($1,$2,$3,$4,$5)',
    [card.id, keys.pdf, keys.front, keys.back, keys.qr]);

  await txQuery(c, "insert into card_notifications (recipient_id, card_id, notification_type) values ($1,$2,'card_issued_user')", [user.id, card.id]);
  await txQuery(c,
    `insert into card_notifications (recipient_id, card_id, notification_type)
     select id, $1, 'card_issued_admin' from users where role in ('admin','super_admin')`, [card.id]);
  await logActivity(c, actorId, 'card.issued', 'card', card.id, { identity_id: identityId, revision, user_id: user.id });
  return card;
}

async function revokeCardTx(c: PoolClient, cardId: string, actorId: string, reason: string) {
  await txQuery(c, "update access_cards set status='revoked', revoked_at=now() where id=$1", [cardId]);
  await txQuery(c, 'update card_tokens set revoked_at = now() where card_id=$1 and revoked_at is null', [cardId]);
  await txQuery(c, "insert into card_notifications (recipient_id, card_id, notification_type) select user_id, id, 'card_revoked' from access_cards where id=$1", [cardId]);
  await logActivity(c, actorId, 'card.revoked', 'card', cardId, { reason });
}

/**
 * Setujui user + terbitkan kartu di dalam transaksi `c` milik pemanggil.
 * Idempotent: user yang sudah approved dan punya kartu aktif mengembalikan kartu itu (created: false).
 */
export async function approveUserTx(c: PoolClient, userId: string, actorId: string, uploaded: string[]) {
  const u = (await txQuery<UserRow>(c, 'select id, full_name, role, status from users where id=$1 and deleted_at is null for update', [userId]))[0];
  if (!u || u.role !== 'user') throw new HttpError(404, 'User tidak ditemukan');
  if (u.status === 'approved') {
    const existing = (await txQuery<CardRow>(c, "select * from access_cards where user_id=$1 and status='active'", [u.id]))[0];
    if (existing) return { card: existing, created: false };
  }
  if (u.status !== 'verified') throw new HttpError(409, 'Permohonan belum dikonfirmasi oleh pemohon');
  const card = await issueCardTx(c, u, actorId, uploaded);
  await txQuery(c, "update users set status='approved', approved_at=now() where id=$1", [u.id]);
  await logActivity(c, actorId, 'user.approved', 'user', u.id);
  return { card, created: true };
}

export async function revokeCard(cardId: string, actorId: string) {
  return withTx(async (c) => {
    const card = (await txQuery<CardRow>(c, 'select * from access_cards where id=$1 for update', [cardId]))[0];
    if (!card) throw new HttpError(404, 'Kartu tidak ditemukan');
    if (card.status === 'revoked') return { changed: false };
    await revokeCardTx(c, cardId, actorId, 'admin_revoke');
    return { changed: true };
  });
}

/** Reissue: cabut kartu aktif (jika ada) lalu terbitkan revisi baru dengan Identity ID yang sama. */
export async function reissueCard(cardId: string, actorId: string) {
  const uploaded: string[] = [];
  try {
    return await withTx(async (c) => {
      const old = (await txQuery<CardRow>(c, 'select * from access_cards where id=$1', [cardId]))[0];
      if (!old) throw new HttpError(404, 'Kartu tidak ditemukan');
      const u = (await txQuery<UserRow>(c, 'select id, full_name, role, status from users where id=$1 and deleted_at is null for update', [old.user_id]))[0];
      if (!u || u.status !== 'approved') throw new HttpError(409, 'User tidak berstatus approved');
      const active = (await txQuery<CardRow>(c, "select * from access_cards where user_id=$1 and status='active' for update", [u.id]))[0];
      if (active) await revokeCardTx(c, active.id, actorId, 'reissue');
      const rev = (await txQuery<{ m: number }>(c, 'select max(revision) as m from access_cards where identity_id=$1', [old.identity_id]))[0].m;
      const card = await issueCardTx(c, u, actorId, uploaded, { identityId: old.identity_id, revision: rev + 1 });
      await logActivity(c, actorId, 'card.reissued', 'card', card.id, { previous_card_id: old.id });
      return card;
    });
  } catch (e) {
    await removeFiles(uploaded);
    throw e;
  }
}

/** Validasi QR (publik). Hanya token yang cocok DAN belum dicabut DAN kartu aktif yang valid. */
export async function verifyToken(token: string) {
  if (!/^[A-Za-z0-9_-]{20,80}$/.test(token)) return { valid: false as const, reason: 'invalid' };
  const r = await query<any>(
    `select c.identity_id, c.status, c.issued_at, u.full_name, t.revoked_at as token_revoked
       from card_tokens t join access_cards c on c.id = t.card_id join users u on u.id = c.user_id
      where t.token_hash = $1`, [sha256(token)]);
  if (!r[0]) return { valid: false as const, reason: 'not_found' };
  if (r[0].status !== 'active' || r[0].token_revoked) return { valid: false as const, reason: 'revoked', identity_id: r[0].identity_id };
  return { valid: true as const, identity_id: r[0].identity_id, holder: r[0].full_name, issued_at: r[0].issued_at };
}

export async function getCardWithFiles(cardId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(cardId)) return null;
  const r = await query<any>(
    `select c.*, f.pdf_path, f.front_image_path, f.back_image_path, f.qr_image_path, u.full_name, u.email
       from access_cards c join card_files f on f.card_id = c.id join users u on u.id = c.user_id where c.id = $1`, [cardId]);
  return r[0] ?? null;
}

/** Kartu terbaru milik user (aktif didahulukan). */
export async function latestCardFor(userId: string) {
  const r = await query<any>(
    `select c.* from access_cards c where c.user_id=$1 and c.deleted_at is null
      order by (c.status='active') desc, c.issued_at desc limit 1`, [userId]);
  return r[0] as CardRow | undefined;
}

/** Klaim atomik "auto-download sekali": hanya satu request yang akan mendapat kartu. */
export async function claimAutoDownload(userId: string) {
  const r = await query<{ id: string }>(
    `update access_cards set pdf_offered_at = now()
      where id = (select id from access_cards where user_id=$1 and status='active' and pdf_offered_at is null
                   order by issued_at desc limit 1 for update skip locked)
      returning id`, [userId]);
  return r[0]?.id ?? null;
}

const esc = (s: string) => s.replace(/[\\%_]/g, (m) => '\\' + m);

export async function listCards(p: { q?: string; status?: string; sort?: string; page: number; pageSize: number }) {
  const q = p.q?.trim() ? `%${esc(p.q.trim())}%` : null;
  const status = p.status === 'active' || p.status === 'revoked' ? p.status : null;
  const dir = p.sort === 'asc' ? 'asc' : 'desc';
  const where = `c.deleted_at is null and ($1::text is null or c.status = $1)
     and ($2::text is null or u.full_name ilike $2 or u.email ilike $2 or c.identity_id ilike $2)`;
  const total = Number((await query<{ n: string }>(
    `select count(*) n from access_cards c join users u on u.id=c.user_id where ${where}`, [status, q]))[0].n);
  const rows = await query<any>(
    `select c.id, c.identity_id, c.revision, c.status, c.issued_at, u.full_name, u.email
       from access_cards c join users u on u.id=c.user_id where ${where}
      order by c.issued_at ${dir}, c.id limit $3 offset $4`,
    [status, q, p.pageSize, (p.page - 1) * p.pageSize]);
  return { rows, total };
}

export async function cardStats() {
  const r = (await query<any>(
    `select count(*)::int total,
            count(*) filter (where status='active')::int active,
            count(*) filter (where status='revoked')::int disabled,
            count(*) filter (where issued_at > now() - interval '7 days')::int recent
       from access_cards where deleted_at is null`))[0];
  return r as { total: number; active: number; disabled: number; recent: number };
}

/** Hapus kartu: hanya yang sudah dicabut. Baris kartu & token dipertahankan (QR lama tetap tampil "dicabut"); file dihapus. */
export async function deleteCard(cardId: string, actorId: string) {
  const keys = await withTx(async (c) => {
    const card = (await txQuery<CardRow & { deleted_at: string | null }>(c, 'select * from access_cards where id=$1 for update', [cardId]))[0];
    if (!card || card.deleted_at) throw new HttpError(404, 'Kartu tidak ditemukan');
    if (card.status !== 'revoked') throw new HttpError(409, 'Cabut kartu terlebih dahulu sebelum menghapus');
    const f = (await txQuery<any>(c, 'delete from card_files where card_id=$1 returning *', [cardId]))[0];
    await txQuery(c, 'update access_cards set deleted_at = now() where id=$1', [cardId]);
    await logActivity(c, actorId, 'card.deleted', 'card', cardId, { identity_id: card.identity_id, revision: card.revision });
    return f ? [f.pdf_path, f.front_image_path, f.back_image_path, f.qr_image_path] : [];
  });
  await removeFiles(keys);   // setelah commit; jika gagal hanya menyisakan file yatim, bukan data rusak
}

/**
 * Hapus user. Tanpa riwayat kartu → hapus permanen. Pernah punya kartu → data pribadi dianonimkan
 * (kartu lama tetap ada sebagai jejak, sudah dicabut). Kartu aktif harus dicabut dulu.
 */
export async function deleteUser(userId: string, actorId: string) {
  return withTx(async (c) => {
    const u = (await txQuery<UserRow>(c, "select id, full_name, role, status from users where id=$1 and deleted_at is null for update", [userId]))[0];
    if (!u || u.role !== 'user') throw new HttpError(404, 'User tidak ditemukan');
    const cards = await txQuery<{ id: string; status: string }>(c, 'select id, status from access_cards where user_id=$1 for update', [userId]);
    if (cards.some((k) => k.status === 'active')) throw new HttpError(409, 'Cabut kartu aktif user ini terlebih dahulu');
    if (!cards.length) {
      await txQuery(c, 'delete from users where id=$1', [userId]);
      await logActivity(c, actorId, 'user.deleted', 'user', userId, { mode: 'hard' });
      return { mode: 'hard' as const };
    }
    await txQuery(c, 'delete from applications where user_id=$1', [userId]);
    await txQuery(c,
      `update users set full_name='Pengguna dihapus', email='deleted-' || id || '@deleted.invalid',
              password_hash='!' || encode(gen_random_bytes(24),'hex'), status='rejected', deleted_at=now() where id=$1`, [userId]);
    await logActivity(c, actorId, 'user.deleted', 'user', userId, { mode: 'anonymized' });
    return { mode: 'anonymized' as const };
  });
}
