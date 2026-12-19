import { NextResponse } from 'next/server';
import { handle, readJson, HttpError } from '@/lib/errors';
import { requireUser, ADMIN_ROLES } from '@/lib/auth';
import { createScanSession, adminEditApplication, parseApplicationInput, rejectApplication, deleteApplication } from '@/lib/applications';

export const runtime = 'nodejs';

export const POST = handle(async (req, { params }) => {
  const { id, action } = await params;
  const admin = await requireUser(ADMIN_ROLES);
  if (action === 'session') return NextResponse.json({ ok: true, ...(await createScanSession(id, admin.id)) });
  if (action === 'edit') {
    const b = await readJson(req);
    return NextResponse.json({ ok: true, ...(await adminEditApplication(id, admin.id, parseApplicationInput(b), b.expected_version)) });
  }
  if (action === 'reject') { await rejectApplication(id, admin.id); return NextResponse.json({ ok: true }); }
  if (action === 'delete') { await deleteApplication(id, admin.id); return NextResponse.json({ ok: true }); }
  throw new HttpError(404, 'Aksi tidak dikenal');
});
