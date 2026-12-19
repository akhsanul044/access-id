import { query } from './db';

export const DEFAULT_CARD_EMAIL = 'officialzorcaapro04@gmail.com';

export async function getCardEmail(): Promise<string> {
  const r = await query<{ value: string }>("select value from settings where key = 'card_email'");
  return r[0]?.value || DEFAULT_CARD_EMAIL;
}

export async function setCardEmail(email: string, actorId: string) {
  await query(
    `insert into settings (key, value, updated_by) values ('card_email', $1, $2)
     on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = excluded.updated_by`,
    [email, actorId]);
}

export const QR_TTL_DEFAULT = 10;
export const QR_TTL_MIN = 1;
export const QR_TTL_MAX = 30;

export async function getQrTtlMinutes(): Promise<number> {
  const r = await query<{ value: string }>("select value from settings where key = 'qr_ttl_minutes'");
  const n = parseInt(r[0]?.value ?? '', 10);
  return Number.isFinite(n) ? Math.min(QR_TTL_MAX, Math.max(QR_TTL_MIN, n)) : QR_TTL_DEFAULT;
}

export async function setQrTtlMinutes(minutes: number, actorId: string) {
  await query(
    `insert into settings (key, value, updated_by) values ('qr_ttl_minutes', $1, $2)
     on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = excluded.updated_by`,
    [String(minutes), actorId]);
}
