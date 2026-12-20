import { NextResponse } from 'next/server';
import { handle, readJson, HttpError } from '@/lib/errors';
import { query } from '@/lib/db';
import { checkPassword, createSession, hashPassword } from '@/lib/auth';
import { rateLimit, clientIp } from '@/lib/ratelimit';

export const runtime = 'nodejs';
// hash bcrypt palsu agar waktu respons tidak membocorkan apakah email terdaftar
let dummy: string | null = null;
const dummyHash = async () => (dummy ??= await hashPassword('tidak-pernah-dipakai'));

export const POST = handle(async (req) => {
  const b = await readJson(req);
  const email = String(b.email ?? '').trim().toLowerCase();
  const ip = clientIp(req);
  await rateLimit(`login:ip:${ip}`, 60, 900);
  await rateLimit(`login:acct:${ip}:${email}`, 8, 900);
  const r = await query<{ id: string; password_hash: string; role: string }>(
    'select id, password_hash, role from users where lower(email) = $1 and deleted_at is null', [email]);
  const ok = await checkPassword(String(b.password ?? ''), r[0]?.password_hash ?? (await dummyHash()));
  if (!r[0] || !ok) throw new HttpError(401, 'Email atau password salah');
  await createSession(r[0].id);
  return NextResponse.json({ ok: true, role: r[0].role });
});
