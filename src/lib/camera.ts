/** Logika murni untuk pemindai kamera (mudah diuji tanpa perangkat kamera). */
export type Facing = 'environment' | 'user';
export const FACING_KEY = 'zorcaa.camera';

export const flipFacing = (f: Facing): Facing => (f === 'environment' ? 'user' : 'environment');

/** Kamera belakang jadi bawaan; pilihan terakhir pengguna diingat. */
export function readFacing(storage?: Pick<Storage, 'getItem'> | null): Facing {
  try { return storage?.getItem(FACING_KEY) === 'user' ? 'user' : 'environment'; } catch { return 'environment'; }
}
export function saveFacing(storage: Pick<Storage, 'setItem'> | null | undefined, f: Facing) {
  try { storage?.setItem(FACING_KEY, f); } catch { /* mode privat: abaikan */ }
}

/** `relaxed` dipakai bila perangkat tidak punya kamera dengan arah yang diminta (mis. laptop). */
export function videoConstraints(facing: Facing, relaxed = false): MediaStreamConstraints {
  return relaxed
    ? { video: true, audio: false }
    : { video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false };
}

export const isConstraintError = (e: any) => e?.name === 'OverconstrainedError' || e?.name === 'ConstraintNotSatisfiedError';

export function cameraErrorMessage(e: any, secure: boolean): string {
  if (!secure) return 'Kamera hanya bisa dibuka lewat HTTPS atau http://localhost. Alamat ini dianggap tidak aman sehingga diblokir browser. Buka lewat alamat HTTPS, atau tempel tautan di bawah.';
  if (!e) return 'Browser ini tidak mendukung akses kamera. Gunakan Chrome/Safari terbaru, atau tempel tautan di bawah.';
  switch (e.name) {
    case 'NotAllowedError': case 'SecurityError': case 'PermissionDeniedError':
      return 'Izin kamera ditolak. Ketuk ikon di address bar → Izin → Kamera → Izinkan, lalu ketuk "Buka kamera".';
    case 'NotFoundError': case 'DevicesNotFoundError':
      return 'Kamera tidak ditemukan di perangkat ini. Tempel tautan di bawah.';
    case 'NotReadableError': case 'TrackStartError': case 'AbortError':
      return 'Kamera sedang dipakai aplikasi lain atau tidak dapat dibaca. Tutup aplikasi yang memakai kamera, lalu ketuk "Buka kamera".';
    default:
      return `Kamera tidak dapat dibuka (${e.name || 'galat'}). Ketuk "Buka kamera" untuk mencoba lagi, atau tempel tautan di bawah.`;
  }
}

/** Token yang sama tidak dikirim berulang selama `cooldownMs` (kamera melihat QR yang sama puluhan kali per detik). */
export function canTryToken(token: string, last: { token: string; at: number } | null, now: number, cooldownMs = 5000): boolean {
  return !(last && last.token === token && now - last.at < cooldownMs);
}

export const scanStatusText = (status: string): string =>
  status === 'submitted' ? 'Menunggu admin memeriksa data Anda. Biarkan kamera tetap terbuka.'
  : status === 'reviewing' ? 'Barcode siap. Arahkan kamera ke QR di layar admin.'
  : status === 'completed' ? 'Verifikasi selesai.'
  : status === 'rejected' ? 'Permohonan ditolak. Hubungi admin.'
  : 'Isi data permohonan terlebih dahulu.';

export const IDLE_MS = 10 * 60 * 1000;
