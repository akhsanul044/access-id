import { NextResponse } from 'next/server';
import { handle } from '@/lib/errors';
import { verifyToken } from '@/lib/cards';

export const runtime = 'nodejs';

export const GET = handle(async (_req, { params }) => {
  const { token } = await params;
  const r = await verifyToken(token);
  return NextResponse.json(r, { status: r.valid ? 200 : 404, headers: { 'Cache-Control': 'no-store' } });
});
