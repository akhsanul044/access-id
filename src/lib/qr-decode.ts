import jsQR from 'jsqr';

/** Rata-rata kotak k×k pada luminans (dipisah horizontal/vertikal), hasil abu-abu RGBA. */
function boxBlur(data: Uint8ClampedArray, w: number, h: number, k: number): Uint8ClampedArray {
  const g = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) g[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
  const t = new Float32Array(w * h), out = new Uint8ClampedArray(data.length), r = (k - 1) / 2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0, n = 0;
    for (let d = -r; d <= r; d++) { const xx = x + d; if (xx >= 0 && xx < w) { s += g[y * w + xx]; n++; } }
    t[y * w + x] = s / n;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0, n = 0;
    for (let d = -r; d <= r; d++) { const yy = y + d; if (yy >= 0 && yy < h) { s += t[yy * w + x]; n++; } }
    const v = s / n, i = (y * w + x) * 4;
    out[i] = out[i + 1] = out[i + 2] = v; out[i + 3] = 255;
  }
  return out;
}

/**
 * Membaca QR dari satu bingkai kamera. jsQR gagal total pada bingkai berisik (webcam redup), jadi bingkai yang
 * gagal dibaca disaring dengan blur 3×3 lalu 5×5 dan dicoba lagi. Bingkai bersih tidak membayar biaya tambahan.
 */
export function decodeQrFrame(data: Uint8ClampedArray, w: number, h: number): string | null {
  const opts = { inversionAttempts: 'dontInvert' as const };
  const direct = jsQR(data, w, h, opts);
  if (direct) return direct.data;
  for (const k of [3, 5]) {
    const r = jsQR(boxBlur(data, w, h, k), w, h, opts);
    if (r) return r.data;
  }
  return null;
}
