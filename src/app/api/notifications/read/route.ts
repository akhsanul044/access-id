import { NextResponse } from 'next/server';
import { handle } from '@/lib/errors';
import { requireUser } from '@/lib/auth';
import { query } from '@/lib/db';

export const runtime = 'nodejs';

export const POST = handle(async () => {
  const u = await requireUser();
  await query('update card_notifications set is_read = true where recipient_id = $1 and is_read = false', [u.id]);
  return NextResponse.json({ ok: true });
});
