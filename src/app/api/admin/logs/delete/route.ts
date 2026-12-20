import { NextResponse } from 'next/server';
import { handle, readJson } from '@/lib/errors';
import { requireUser } from '@/lib/auth';
import { deleteLogs } from '@/lib/logs';

export const runtime = 'nodejs';

// Hanya Super Admin. Log penghapusan & log kartu < 90 hari dilindungi.
export const POST = handle(async (req) => {
  const u = await requireUser(['super_admin']);
  return NextResponse.json({ ok: true, ...(await deleteLogs(u.id, await readJson(req))) });
});
