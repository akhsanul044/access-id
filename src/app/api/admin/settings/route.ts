import { NextResponse } from 'next/server';
import { handle, readJson, HttpError } from '@/lib/errors';
import { requireUser } from '@/lib/auth';
import { setCardEmail, getCardEmail, getQrTtlMinutes, setQrTtlMinutes, QR_TTL_MIN, QR_TTL_MAX } from '@/lib/settings';
import { logActivity } from '@/lib/db';

export const runtime = 'nodejs';

export const GET = handle(async () => {
  await requireUser(['admin', 'super_admin']);
  return NextResponse.json({ card_email: await getCardEmail(), qr_ttl_minutes: await getQrTtlMinutes() });
});

// Hanya Super Admin. Email berlaku untuk kartu yang diterbitkan setelahnya; TTL berlaku untuk QR yang dibuat setelahnya.
export const POST = handle(async (req) => {
  const u = await requireUser(['super_admin']);
  const b = await readJson(req);
  if (b.card_email === undefined && b.qr_ttl_minutes === undefined) throw new HttpError(400, 'Tidak ada pengaturan yang dikirim');
  if (b.card_email !== undefined) {
    const email = String(b.card_email).trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 80) throw new HttpError(400, 'Format email tidak valid');
    await setCardEmail(email, u.id);
    await logActivity(null, u.id, 'settings.card_email', 'settings', 'card_email', { email });
  }
  if (b.qr_ttl_minutes !== undefined) {
    const n = Number(b.qr_ttl_minutes);
    if (!Number.isInteger(n) || n < QR_TTL_MIN || n > QR_TTL_MAX) throw new HttpError(400, `Masa berlaku QR harus bilangan bulat ${QR_TTL_MIN}–${QR_TTL_MAX} menit`);
    await setQrTtlMinutes(n, u.id);
    await logActivity(null, u.id, 'settings.qr_ttl', 'settings', 'qr_ttl_minutes', { minutes: n });
  }
  return NextResponse.json({ ok: true });
});
