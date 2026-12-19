import { NextResponse } from 'next/server';
import { handle, HttpError } from '@/lib/errors';
import { requireUser, isAdmin } from '@/lib/auth';
import { getCardWithFiles, cardFileName } from '@/lib/cards';
import { getFile } from '@/lib/storage';

export const runtime = 'nodejs';

/** Satu-satunya pintu ke file kartu. Pemilik atau admin saja; tidak ada URL publik ke storage. */
export const GET = handle(async (_req, { params }) => {
  const { id, kind } = await params;
  const user = await requireUser();
  const card = await getCardWithFiles(id);
  if (!card) throw new HttpError(404, 'Kartu tidak ditemukan');
  const admin = isAdmin(user);
  if (!admin && card.user_id !== user.id) throw new HttpError(403, 'Tidak punya akses ke kartu ini');

  const base = cardFileName(card.identity_id, card.revision);
  const map: Record<string, { key: string; type: string; name: string; attach: boolean }> = {
    pdf: { key: card.pdf_path, type: 'application/pdf', name: `${base}.pdf`, attach: true },
    qr: { key: card.qr_image_path, type: 'image/png', name: `${base}-qr.png`, attach: true },
    front: { key: card.front_image_path, type: 'image/png', name: `${base}-front.png`, attach: false },
    back: { key: card.back_image_path, type: 'image/png', name: `${base}-back.png`, attach: false },
  };
  const f = map[kind];
  if (!f) throw new HttpError(404, 'Jenis file tidak dikenal');
  if (!admin && f.attach && card.status !== 'active') throw new HttpError(403, 'Kartu sudah dicabut');

  const buf = await getFile(f.key);
  if (!buf) throw new HttpError(404, 'File kartu tidak tersedia');
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      'Content-Type': f.type,
      'Content-Length': String(buf.length),
      'Content-Disposition': `${f.attach ? 'attachment' : 'inline'}; filename="${f.name}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
});
