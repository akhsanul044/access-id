// Pengganti decodeQrFrame untuk uji komponen: hasilnya dikendalikan oleh tes (tidak ada kamera/gambar nyata).
export function decodeQrFrame() { return globalThis.__qrResult ? globalThis.__qrResult() : null; }
