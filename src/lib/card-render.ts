import path from 'node:path';
import fs from 'node:fs';
import { createCanvas, GlobalFonts, loadImage, SKRSContext2D } from '@napi-rs/canvas';
import QRCode from 'qrcode';
import { PDFDocument } from 'pdf-lib';
import { CARD } from './card-layout';

const FAMILY = 'IBM Plex Sans';
const MEDIUM = 'IBM Plex Sans Medium';   // GlobalFonts mendaftarkan tiap bobot sebagai family sendiri
const SEMIBOLD = 'IBM Plex Sans SemiBold';
let fontsReady = false;
function ensureFonts() {
  if (fontsReady) return;
  const dir = path.join(process.cwd(), 'assets', 'fonts');
  for (const w of [400, 500, 600]) GlobalFonts.registerFromPath(path.join(dir, `ibm-plex-sans-latin-${w}-normal.woff`), FAMILY);
  fontsReady = true;
}

function roundedPath(ctx: SKRSContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Kanvas kosong bersudut membulat dengan latar hitam→charcoal. Sudut luar transparan. */
function baseCard() {
  ensureFonts();
  const canvas = createCanvas(CARD.w, CARD.h);
  const ctx = canvas.getContext('2d');
  roundedPath(ctx, 0, 0, CARD.w, CARD.h, CARD.radius);
  ctx.save();
  ctx.clip();
  const g = ctx.createLinearGradient(0, 0, CARD.w, CARD.h);
  g.addColorStop(0, CARD.bg[0]); g.addColorStop(0.55, CARD.bg[1]); g.addColorStop(1, CARD.bg[2]);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, CARD.w, CARD.h);
  ctx.restore();
  roundedPath(ctx, 1, 1, CARD.w - 2, CARD.h - 2, CARD.radius - 1);
  ctx.strokeStyle = 'rgba(255,255,255,0.07)';
  ctx.lineWidth = 2;
  ctx.stroke();
  return { canvas, ctx };
}

function findLogo(): string | null {
  const dir = path.join(process.cwd(), 'assets');
  for (const f of ['zorca-logo.png', 'zorcaa-logo.png']) {
    const p = path.join(dir, f);
    if (fs.existsSync(p)) return p;
  }
  return null;
}

async function drawLogo(ctx: SKRSContext2D) {
  const L = CARD.logo;
  const file = findLogo();
  if (file) {
    const img = await loadImage(file);
    const s = Math.min(L.maxW / img.width, L.maxH / img.height);
    ctx.drawImage(img, L.x, L.y, img.width * s, img.height * s);
    return;
  }
  // Fallback hanya jika file logo asli belum diletakkan di assets/zorca-logo.png
  ctx.fillStyle = CARD.text;
  ctx.font = `54px "${SEMIBOLD}"`;
  ctx.textBaseline = 'top';
  ctx.fillText('ZORCAA', L.x, L.y);
}

export async function renderFront(fullName: string): Promise<Buffer> {
  const { canvas, ctx } = baseCard();
  await drawLogo(ctx);
  const N = CARD.name;
  let size = N.size;
  ctx.font = `${size}px "${MEDIUM}"`;
  while (ctx.measureText(fullName).width > N.maxW && size > N.minSize) {
    size -= 2;
    ctx.font = `${size}px "${MEDIUM}"`;
  }
  ctx.fillStyle = CARD.text;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(fullName, N.x, N.baseline, N.maxW);
  return canvas.toBuffer('image/png');
}

/** PNG QR untuk dicetak/diunduh terpisah (latar putih, quiet zone standar). */
export async function renderQrPng(url: string): Promise<Buffer> {
  return QRCode.toBuffer(url, { errorCorrectionLevel: 'M', margin: 4, width: 800, color: { dark: '#000000', light: '#ffffff' } });
}

export async function renderBack(qrUrl: string, email: string): Promise<Buffer> {
  const { canvas, ctx } = baseCard();
  const Q = CARD.qr;
  const panel = Q.size + Q.panelPad * 2;
  const px = CARD.w - Q.right - panel;
  const py = CARD.h - Q.bottom - panel;
  // Panel putih menjaga kontras QR (pemindai membaca modul gelap di atas latar terang).
  roundedPath(ctx, px, py, panel, panel, 18);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  const qr = await loadImage(await QRCode.toBuffer(qrUrl, { errorCorrectionLevel: 'M', margin: 0, width: Q.size * 2 }));
  ctx.drawImage(qr, px + Q.panelPad, py + Q.panelPad, Q.size, Q.size);

  ctx.fillStyle = CARD.textMuted;
  ctx.font = `${CARD.email.size}px "${FAMILY}"`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(email, px + panel, CARD.email.baseline);
  return canvas.toBuffer('image/png');
}

/** PDF 2 halaman (depan, belakang), ukuran halaman tepat CR80. */
export async function buildPdf(front: Buffer, back: Buffer, title: string): Promise<Buffer> {
  const pt = (mm: number) => (mm / 25.4) * 72;
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  doc.setCreator('ZORCAA Access ID');
  for (const png of [front, back]) {
    const page = doc.addPage([pt(CARD.mmW), pt(CARD.mmH)]);
    const img = await doc.embedPng(png);
    page.drawImage(img, { x: 0, y: 0, width: page.getWidth(), height: page.getHeight() });
  }
  return Buffer.from(await doc.save());
}

/** Uji nyata untuk /api/health: membuat gambar kartu kecil (memuat mesin gambar native + font). */
export async function selfTestRender(): Promise<{ ok: boolean; ms: number; detail?: string }> {
  const t0 = Date.now();
  try { const png = await renderFront('Uji Render'); return { ok: png.length > 1000, ms: Date.now() - t0 }; }
  catch (e) { return { ok: false, ms: Date.now() - t0, detail: String((e as Error).message).slice(0, 160) }; }
}
