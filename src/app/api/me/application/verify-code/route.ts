import { NextResponse } from 'next/server';
import { handle, readJson } from '@/lib/errors';
import { requireUser } from '@/lib/auth';
import { rateLimit } from '@/lib/ratelimit';
import { completeByManualCode } from '@/lib/applications';

export const runtime = 'nodejs';
export const maxDuration = 60;

/** Verifikasi dengan kode manual (diketik dari bawah QR admin). Selain batas salah-ketik per kode, dibatasi per akun. */
export const POST = handle(async (req) => {
  const u = await requireUser(['user']);
  await rateLimit(`manualcode:${u.id}`, 12, 600);
  const r = await completeByManualCode((await readJson(req)).code, u.id);
  return NextResponse.json({ ok: true, created: r.created, card_id: r.card.id, identity_id: r.card.identity_id });
});
