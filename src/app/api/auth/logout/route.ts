import { NextResponse } from 'next/server';
import { handle } from '@/lib/errors';
import { destroySession } from '@/lib/auth';

export const runtime = 'nodejs';
export const POST = handle(async () => { await destroySession(); return NextResponse.json({ ok: true }); });
