import { NextResponse } from 'next/server';
import { handle, HttpError } from '@/lib/errors';
import { requireUser, ADMIN_ROLES } from '@/lib/auth';
import { getAdminApplication } from '@/lib/applications';

export const runtime = 'nodejs';

// Di-poll oleh layar admin untuk menampilkan data & status terkini (termasuk hasil edit pemohon).
export const GET = handle(async (_req, { params }) => {
  await requireUser(ADMIN_ROLES);
  const r = await getAdminApplication((await params).id);
  if (!r) throw new HttpError(404, 'Permohonan tidak ditemukan');
  return NextResponse.json(r, { headers: { 'Cache-Control': 'no-store' } });
});
