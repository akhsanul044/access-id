import { NextResponse } from 'next/server';
import { handle, HttpError } from '@/lib/errors';
import { requireUser, ADMIN_ROLES } from '@/lib/auth';
import { revokeCard, reissueCard, deleteCard } from '@/lib/cards';

export const runtime = 'nodejs';
export const maxDuration = 60;

export const POST = handle(async (_req, { params }) => {
  const { id, action } = await params;
  const admin = await requireUser(ADMIN_ROLES);
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(404, 'Kartu tidak ditemukan');
  if (action === 'revoke') return NextResponse.json({ ok: true, ...(await revokeCard(id, admin.id)) });
  if (action === 'reissue') { const c = await reissueCard(id, admin.id); return NextResponse.json({ ok: true, card_id: c.id, identity_id: c.identity_id, revision: c.revision }); }
  if (action === 'delete') { await deleteCard(id, admin.id); return NextResponse.json({ ok: true }); }
  throw new HttpError(404, 'Aksi tidak dikenal');
});
