import crypto from 'node:crypto';

/** 32 karakter tanpa I, O, 0, 1 (mudah tertukar saat dibaca/diketik). 8 karakter ≈ 40 bit. */
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const CODE_LEN = 8;
export const MAX_ATTEMPTS = 5;

export function generateManualCode(): string {
  let s = '';
  for (let i = 0; i < CODE_LEN; i++) s += ALPHABET[crypto.randomInt(ALPHABET.length)];
  return s;
}

/** Tampilan "K7QD-9XMA". */
export const formatManualCode = (c: string) => `${c.slice(0, 4)}-${c.slice(4)}`;

/** Huruf besar/kecil, spasi, dan tanda hubung diabaikan. null bila bukan kode yang mungkin sah. */
export function normalizeManualCode(input: unknown): string | null {
  const s = String(input ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return s.length === CODE_LEN && [...s].every((ch) => ALPHABET.includes(ch)) ? s : null;
}

/** HMAC terikat ke permohonan: kode permohonan lain tidak akan cocok, dan DB tidak menyimpan kode asli. */
export function hashManualCode(applicationId: string, code: string): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) throw new Error('SESSION_SECRET wajib diisi (minimal 32 karakter)');
  return crypto.createHmac('sha256', secret).update(`${applicationId}:${code}`).digest('hex');
}

export function codeMatches(applicationId: string, code: string, storedHash: string): boolean {
  const a = Buffer.from(hashManualCode(applicationId, code), 'hex'), b = Buffer.from(storedHash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
