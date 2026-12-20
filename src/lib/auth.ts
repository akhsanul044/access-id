import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { SignJWT, jwtVerify } from 'jose';
import bcrypt from 'bcryptjs';
import { query } from './db';
import { HttpError } from './errors';
import { appUrl } from './url';

export type Role = 'user' | 'admin' | 'super_admin';
export type User = {
  id: string; full_name: string; email: string; role: Role;
  status: 'pending' | 'verified' | 'approved' | 'rejected'; created_at: string;
};

const COOKIE = 'zsid';
const MAX_AGE = 60 * 60 * 24 * 7;

function key() {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new Error('SESSION_SECRET wajib diisi (minimal 32 karakter)');
  return new TextEncoder().encode(s);
}

export const hashPassword = (p: string) => bcrypt.hash(p, 12);
export const checkPassword = (p: string, h: string) => bcrypt.compare(p, h);
export const isAdmin = (u: { role: Role }) => u.role === 'admin' || u.role === 'super_admin';

export async function createSession(userId: string) {
  const token = await new SignJWT({}).setProtectedHeader({ alg: 'HS256' }).setSubject(userId)
    .setIssuedAt().setExpirationTime(`${MAX_AGE}s`).sign(key());
  (await cookies()).set(COOKIE, token, {
    httpOnly: true, sameSite: 'lax', secure: appUrl().startsWith('https://'), path: '/', maxAge: MAX_AGE,
  });
}

export async function destroySession() { (await cookies()).delete(COOKIE); }

/** Peran & status selalu dibaca ulang dari database, bukan dipercaya dari token. */
export async function currentUser(): Promise<User | null> {
  const t = (await cookies()).get(COOKIE)?.value;
  if (!t) return null;
  try {
    const { payload } = await jwtVerify(t, key(), { algorithms: ['HS256'] });
    const rows = await query<User>(
      'select id, full_name, email, role, status, created_at from users where id = $1 and deleted_at is null', [payload.sub]);
    return rows[0] ?? null;
  } catch { return null; }
}

/** Untuk route API: lempar 401/403. */
export async function requireUser(roles?: Role[]): Promise<User> {
  const u = await currentUser();
  if (!u) throw new HttpError(401, 'Silakan login terlebih dahulu');
  if (roles && !roles.includes(u.role)) throw new HttpError(403, 'Tidak punya akses');
  return u;
}

/** Untuk halaman: redirect. */
export async function requirePage(kind: 'user' | 'admin' | 'super_admin'): Promise<User> {
  const u = await currentUser();
  if (!u) redirect('/login');
  if (kind === 'user' && isAdmin(u)) redirect('/admin');
  if (kind === 'admin' && !isAdmin(u)) redirect('/dashboard');
  if (kind === 'super_admin' && u.role !== 'super_admin') redirect('/admin');
  return u;
}

export const ADMIN_ROLES: Role[] = ['admin', 'super_admin'];
