import { NextResponse } from 'next/server';
import { handle } from '@/lib/errors';
import { requireUser } from '@/lib/auth';
import { claimAutoDownload } from '@/lib/cards';

export const runtime = 'nodejs';

/** Dipanggil dashboard saat dimuat. Mengembalikan download:true tepat satu kali per kartu. */
export const POST = handle(async () => {
  const u = await requireUser(['user']);
  const id = await claimAutoDownload(u.id);
  return NextResponse.json(id ? { download: true, url: `/api/cards/${id}/pdf` } : { download: false });
});
