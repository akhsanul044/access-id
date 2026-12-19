import { NextResponse } from 'next/server';
import { handle, HttpError } from '@/lib/errors';
import { requireUser } from '@/lib/auth';
import { completeByScan } from '@/lib/applications';

export const runtime = 'nodejs';
export const maxDuration = 60;

/** Dipanggil dari HP pemohon setelah memindai QR admin. Token terikat ke akun pemilik permohonan. */
export const POST = handle(async (_req, { params }) => {
  const { token, action } = await params;
  const u = await requireUser(['user']);
  if (action !== 'complete') throw new HttpError(404, 'Aksi tidak dikenal');
  const r = await completeByScan(token, u.id);
  return NextResponse.json({ ok: true, created: r.created, card_id: r.card.id, identity_id: r.card.identity_id });
});
