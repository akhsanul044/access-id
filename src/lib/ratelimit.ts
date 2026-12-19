import { query } from './db';
import { HttpError } from './errors';

/** Jendela tetap di database (cocok untuk serverless: tanpa state di memori). */
export async function rateLimit(key: string, limit: number, windowSec: number) {
  const r = await query<{ count: number }>(
    `insert into rate_limits (key, window_start, count) values ($1, now(), 1)
     on conflict (key) do update set
       count        = case when rate_limits.window_start < now() - make_interval(secs => $2::int) then 1 else rate_limits.count + 1 end,
       window_start = case when rate_limits.window_start < now() - make_interval(secs => $2::int) then now() else rate_limits.window_start end
     returning count`, [key.slice(0, 250), windowSec]);
  if (Math.random() < 0.01) await query("delete from rate_limits where window_start < now() - interval '1 day'");
  if (r[0].count > limit) throw new HttpError(429, 'Terlalu banyak percobaan. Coba lagi beberapa menit lagi.');
}

export const clientIp = (req: Request) =>
  req.headers.get('x-forwarded-for')?.split(',')[0].trim() || req.headers.get('x-real-ip') || 'unknown';
