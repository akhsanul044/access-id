// Pengganti decodeQrFrame untuk uji komponen: hasilnya dikendalikan oleh tes (tidak ada kamera/gambar nyata).
export function decodeQrFrame() { globalThis.__decodeCalls = (globalThis.__decodeCalls || 0) + 1; return globalThis.__qrResult ? globalThis.__qrResult() : null; }
