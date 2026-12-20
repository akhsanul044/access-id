# Aset kartu

Letakkan file asli di sini (diambil saat runtime, ikut terbundel di Vercel):

- `zorca-logo.png`  → logo ZORCAA resmi (dipakai di kartu depan). Jika file ini belum ada, kartu memakai teks "ZORCAA" sebagai cadangan.
- `fonts/`          → IBM Plex Sans (sudah disertakan).
- `card-templates/` → simpan `card-front-reference.png` & `card-back-reference.png` sebagai arsip referensi desain (tidak dipakai kode).

Posisi logo, nama, QR, dan email diatur di `src/lib/card-layout.ts`.
