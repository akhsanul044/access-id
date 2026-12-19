import { NextResponse } from 'next/server';
import { handle, HttpError } from '@/lib/errors';
import { requireUser, ADMIN_ROLES } from '@/lib/auth';
import { deleteUser } from '@/lib/cards';

export const runtime = 'nodejs';

export const POST = handle(async (_req, { params }) => {
  const { id, action } = await params;
  const admin = await requireUser(ADMIN_ROLES);
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(404, 'User tidak ditemukan');
  if (action === 'delete') return NextResponse.json({ ok: true, ...(await deleteUser(id, admin.id)) });
  throw new HttpError(404, 'Aksi tidak dikenal');
});
