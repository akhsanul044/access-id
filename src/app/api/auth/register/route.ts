import { NextResponse } from 'next/server';
import { handle, readJson, HttpError } from '@/lib/errors';
import { query, logActivity } from '@/lib/db';
import { hashPassword, createSession } from '@/lib/auth';
import { rateLimit, clientIp } from '@/lib/ratelimit';

export const runtime = 'nodejs';

export const POST = handle(async (req) => {
  await rateLimit(`register:ip:${clientIp(req)}`, 20, 3600);
  const b = await readJson(req);
  const name = String(b.full_name ?? '').trim().replace(/\s+/g, ' ');
  const email = String(b.email ?? '').trim().toLowerCase();
  const password = String(b.password ?? '');
  if (name.length < 2 || name.length > 120) throw new HttpError(400, 'Nama lengkap harus 2–120 karakter');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) throw new HttpError(400, 'Format email tidak valid');
  if (password.length < 8 || password.length > 128) throw new HttpError(400, 'Password harus 8–128 karakter');
  try {
    const r = await query<{ id: string }>(
      "insert into users (full_name, email, password_hash) values ($1,$2,$3) returning id",
      [name, email, await hashPassword(password)]);
    await logActivity(null, r[0].id, 'user.registered', 'user', r[0].id);
    await createSession(r[0].id);
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (e: any) {
    if (e?.code === '23505') throw new HttpError(409, 'Email sudah terdaftar');
    throw e;
  }
});
