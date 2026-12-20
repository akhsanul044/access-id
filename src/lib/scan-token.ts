/** Mengambil token dari isi QR (URL …/scan/<token>) atau dari token mentah. Mengembalikan null bila bukan token yang sah. */
export function extractScanToken(text: string): string | null {
  const t = String(text ?? '').trim();
  const m = t.match(/\/scan\/([A-Za-z0-9_-]{43})(?:[/?#]|$)/) || t.match(/^([A-Za-z0-9_-]{43})$/);
  return m ? m[1] : null;
}
