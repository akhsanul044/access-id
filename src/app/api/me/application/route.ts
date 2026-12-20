import { NextResponse } from 'next/server';
import { handle, readJson } from '@/lib/errors';
import { requireUser } from '@/lib/auth';
import { getApplicationByUser, parseApplicationInput, upsertApplication } from '@/lib/applications';

export const runtime = 'nodejs';

export const GET = handle(async () => {
  const u = await requireUser(['user']);
  return NextResponse.json({ application: (await getApplicationByUser(u.id)) ?? null });
});

// Buat atau ubah data permohonan sendiri (hanya selama belum dikonfirmasi).
export const PUT = handle(async (req) => {
  const u = await requireUser(['user']);
  const app = await upsertApplication(u.id, parseApplicationInput(await readJson(req)));
  return NextResponse.json({ ok: true, application: app });
});
