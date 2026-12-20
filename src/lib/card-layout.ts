/**
 * Semua koordinat kartu ada di sini. Satuan piksel pada 300 DPI (CR80: 85,6 × 54 mm = 1011 × 638 px).
 * Jika posisi harus disamakan persis dengan gambar referensi, ubah angka di file ini saja.
 */
export const CARD = {
  w: 1011,
  h: 638,
  radius: 44,
  mmW: 85.6,
  mmH: 54,
  bg: ['#08080a', '#1b1c1f', '#37393d'] as const,   // charcoal → abu-abu
  text: '#f2f2f1',
  textMuted: '#a9abb0',
  logo: { x: 64, y: 58, maxW: 340, maxH: 84 },
  name: { x: 64, baseline: 548, maxW: 700, size: 58, minSize: 28 },
  qr: { size: 206, panelPad: 14, right: 62, bottom: 92 },  // bottom = jarak panel QR ke tepi bawah (ruang untuk email)
  email: { size: 21, baseline: 590 },
};
