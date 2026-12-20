import { NextRequest, NextResponse } from 'next/server';

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

/** Petunjuk perbaikan dalam bahasa Indonesia untuk galat konfigurasi yang umum. Hanya ditampilkan saat pengembangan. */
function hintFor(e: any): string | null {
  const msg = String(e?.message ?? e), code = e?.code;
  if (/SESSION_SECRET/.test(msg)) return 'SESSION_SECRET belum diisi (minimal 32 karakter) di .env.local. Isi, lalu restart npm run dev.';
  if (/DATABASE_URL belum diatur/.test(msg)) return 'DATABASE_URL belum diisi di .env.local. Isi, lalu restart npm run dev.';
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return 'Host database tidak ditemukan — host di DATABASE_URL salah atau masih contoh. Jalankan: npm run find:host -- "PASSWORD-DATABASE"';
  if (code === 'ECONNREFUSED') return 'Koneksi database ditolak (host/port salah).';
  if (code === 'ETIMEDOUT' || /timeout/i.test(msg)) return 'Database tidak merespons (timeout). Periksa host/port dan koneksi internet, lalu jalankan: npm run doctor';
  if (code === '28P01' || /password authentication failed/i.test(msg)) return 'Password database salah. Periksa password di DATABASE_URL (karakter khusus harus di-URL-encode, mis. @ menjadi %40).';
  if (/Tenant or user not found/i.test(msg)) return 'User/project-ref atau region host pooler salah. Jalankan: npm run find:host -- "PASSWORD-DATABASE"';
  if (code === '42P01') return 'Tabel belum ada. Jalankan \"npm run db:migrate\", atau tempel empat berkas di supabase/migrations/ (berurutan) di Supabase SQL Editor lalu Run.';
  return null;
}

type Ctx = { params: Promise<Record<string, string>> };
type Handler = (req: NextRequest, ctx: Ctx) => Promise<Response>;

/** Pembungkus route handler: JSON error seragam + pemeriksaan Origin untuk request yang mengubah data. */
export function handle(fn: Handler): Handler {
  return async (req, ctx) => {
    try {
      if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
        const origin = req.headers.get('origin');
        if (origin && new URL(origin).host !== req.headers.get('host')) throw new HttpError(403, 'Origin tidak diizinkan');
      }
      return await fn(req, ctx);
    } catch (e) {
      if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
      console.error(e);
      // Saat pengembangan, sertakan penyebab agar mudah diperbaiki. Di produksi tidak pernah dibocorkan.
      const raw = String((e as Error)?.message ?? e).slice(0, 200), hint = hintFor(e);
      const detail = process.env.NODE_ENV !== 'production' ? { detail: hint ? `${hint} [${raw}]` : raw } : {};
      return NextResponse.json({ error: 'Terjadi kesalahan pada server', ...detail }, { status: 500 });
    }
  };
}

export async function readJson(req: NextRequest): Promise<any> {
  try { return await req.json(); } catch { throw new HttpError(400, 'Body JSON tidak valid'); }
}
