/**
 * Detektor QR bawaan browser (BarcodeDetector). Di Chrome Android memakai Google ML Kit: jauh lebih tahan terhadap
 * gambar buram/redup dan jauh lebih hemat CPU daripada decoder JavaScript. Tidak tersedia di semua browser → null.
 */
export type NativeQr = { detect(video: HTMLVideoElement): Promise<string | null> };

export async function createNativeQrDetector(win: any): Promise<NativeQr | null> {
  const BD = win?.BarcodeDetector;
  if (typeof BD !== 'function') return null;
  try {
    const formats = await BD.getSupportedFormats?.();
    if (Array.isArray(formats) && !formats.includes('qr_code')) return null;
    const d = new BD({ formats: ['qr_code'] });
    return { async detect(v) { const r = await d.detect(v); return r?.[0]?.rawValue ?? null; } };
  } catch { return null; }
}

/** Fokus otomatis kontinu (bila kamera mendukung) agar QR tidak buram saat HP digerakkan. */
export async function applyContinuousFocus(track: any): Promise<boolean> {
  try {
    const caps = track?.getCapabilities?.();
    if (!caps?.focusMode?.includes?.('continuous')) return false;
    await track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] });
    return true;
  } catch { return false; }
}
