# ZORCAA Access ID

Kartu identitas digital otomatis dengan verifikasi tatap muka lewat QR.

## Alur permohonan (tatap muka)
1. User mendaftar, lalu mengisi **data permohonan** (nama, telepon, alamat, tanggal lahir) dan menekan *Kirim permohonan*.
2. **Kamera user langsung terbuka otomatis** (layar *Scan QR*) — tidak menunggu admin. Kamera belakang jadi bawaan; ada tombol **Balik kamera** (depan/belakang). Layar menampilkan data yang dikirim dan statusnya, dan diperbarui otomatis.
3. Admin membuka permohonan dan **menanyakan data itu langsung**. Jika ada yang salah, **admin mengubahnya di layar admin** lalu menyimpan (perubahan langsung terlihat di layar user).
4. Jika data sudah benar, admin menekan **Data sesuai — buat barcode** → muncul QR (sekali pakai, hanya hash yang disimpan).
5. Kamera user yang sudah siap **langsung membaca QR itu** → verifikasi selesai dan **kartu terbit otomatis** (Identity ID, QR kartu, PDF, notifikasi). User mengunduh PDF otomatis sekali.

**Kode verifikasi manual:** di bawah QR admin tertulis kode 8 karakter (mis. `K7QD-9XMA`). Bila kamera/QR bermasalah, user mengetiknya di kolom **Atau ketik kode verifikasi** pada layar *Scan QR*. Kode berlaku sama dengan QR (masa berlaku Settings), sekali pakai, hanya sah untuk akun pemohon itu, dan **hangus setelah 5× salah ketik** (admin menekan *Buat QR baru*). DB hanya menyimpan HMAC-nya. Butuh migrasi `supabase/migrations/0004_manual_code.sql` (tanpa migrasi itu QR tetap berfungsi penuh; kode manual nonaktif dan admin diberi tahu).

Jika QR gagal atau habis waktu: admin menekan **Buat QR baru** (reload) — QR lama langsung tidak berlaku. Mengubah data saat QR aktif juga membatalkan QR itu. **Masa berlaku QR diatur Super Admin di Settings** (1–30 menit, bawaan 10). QR milik akun lain atau kedaluwarsa tidak menghentikan kamera: muncul pesan, lalu pemindaian lanjut.

**Pemindai:** memakai detektor QR bawaan browser (`BarcodeDetector`; di Chrome Android memakai Google ML Kit — jauh lebih tahan buram/redup) bila tersedia, dengan decoder JavaScript sebagai cadangan, plus fokus kamera kontinu. **Selama admin belum membuat barcode, kamera tetap terbuka tetapi tidak membaca bingkai** (CPU/baterai hemat; diukur 0,3% beban); pemindaian aktif otomatis saat status berubah.

**Kamera di dalam halaman** butuh **HTTPS** (atau `http://localhost`) dan izin kamera dari browser. Kamera mati otomatis bila tab disembunyikan atau 10 menit tanpa aktivitas (tombol *Buka kamera* menyalakan lagi). Bila kamera tidak tersedia, ada kolom **tempel tautan** dan alternatif memindai dengan aplikasi Kamera bawaan HP.

Stack: Next.js 16 (App Router, Turbopack) di **Vercel**, **Supabase** (Postgres + Storage privat), `pg` untuk transaksi, `@napi-rs/canvas` + `pdf-lib` + `qrcode` untuk kartu.

## Deploy

### 1. Supabase
1. Buat project. Catat password database.
2. **Project Settings → Database → Connection string → Transaction pooler** (port 6543) → ini `DATABASE_URL`.
3. **Project Settings → API** → salin `Project URL` (`SUPABASE_URL`) dan `service_role` key (`SUPABASE_SERVICE_ROLE_KEY`). Key ini rahasia, hanya untuk server.
4. Jalankan skema (empat file di `supabase/migrations/`), dari komputer Anda:
   ```bash
   npm install
   DATABASE_URL='postgresql://…:6543/postgres' npm run db:migrate
   ```
   (atau tempel isi `supabase/migrations/0001_init.sql` ke **SQL Editor**).
5. Bucket Storage `access-id` (privat) dibuat otomatis saat kartu pertama terbit.

### 2. Super Admin pertama
```bash
DATABASE_URL='…' SEED_ADMIN_EMAIL='anda@email.com' SEED_ADMIN_PASSWORD='min-10-karakter' npm run seed:admin
```

### 3. Vercel
1. Push proyek ke GitHub, **Import** di Vercel (framework terdeteksi Next.js).
2. Environment Variables (Production):

| Nama | Nilai |
|---|---|
| `DATABASE_URL` | connection string pooler Supabase |
| `SESSION_SECRET` | `openssl rand -base64 48` |
| `APP_URL` | domain final, mis. `https://id.zorcaa.com` |
| `STORAGE_DRIVER` | `supabase` |
| `SUPABASE_URL` | URL project |
| `SUPABASE_SERVICE_ROLE_KEY` | service_role key |
| `SUPABASE_BUCKET` | `access-id` |

3. Deploy. **Atur `APP_URL` ke domain final sebelum menerbitkan kartu pertama** — URL ini tertanam di dalam QR.

## Cara menguji alur scan
Alur ini butuh dua peran (admin dan user). Cookie login hanya satu per browser, jadi **pakai dua sesi terpisah**.

**A. Satu laptop, tanpa HP** (paling mudah)
1. Browser biasa → login `admin@gmail.com` → *Applications* → buka permohonan user → **Data sesuai — buat barcode** → klik **Salin tautan**.
2. Jendela **Incognito** (atau browser lain) → `http://localhost:3000/login` → login `user@gmail.com`. Bila belum, isi data di menu *Permohonan* dan kirim lebih dulu (sebelum langkah 1).
3. Menu **Scan QR** → tempel tautan di kolom "tempel tautan" → **Proses**. Selesai: kartu terbit; admin melihat statusnya berubah otomatis.

**B. Laptop + HP di Wi-Fi yang sama**
1. Cari IP Wi-Fi laptop: PowerShell `ipconfig` → *IPv4 Address* adapter Wi-Fi (mis. `192.168.1.23`). Abaikan IP `100.x.x.x` (VPN/Tailscale).
2. Di `.env` ubah `APP_URL=http://192.168.1.23:3000`, lalu **restart** `npm run dev` (atau `npm run build` + `npm start`). Host dari `APP_URL` otomatis diizinkan di mode dev, jadi HP bisa memuat halaman. Izinkan Node.js di Windows Firewall (jaringan *Private*) bila ditanya.
   Baris `Network: http://100.x.x.x:3000` yang dicetak Next hanya menampilkan satu antarmuka jaringan (sering VPN/Tailscale). Server mendengar di **semua** antarmuka, jadi alamat Wi-Fi Anda (`192.168.…`) tetap benar.
3. Admin tetap dibuka di laptop (`http://localhost:3000`). QR yang tampil sekarang berisi alamat `192.168.1.23`, sehingga HP bisa membukanya.
4. HP: pindai QR dengan **aplikasi Kamera bawaan** → buka tautan → login sebagai user → verifikasi selesai.
   Kamera *di dalam halaman* (tombol "Buka kamera") tidak bisa dipakai lewat `http://IP-LAN`: browser mewajibkan HTTPS atau `localhost`. Itu normal; di Vercel (HTTPS) semuanya berfungsi.

**C. Webcam laptop / kamera HP di halaman** — kamera terbuka otomatis di *Scan QR* (di `http://localhost:3000` atau HTTPS). Webcam tidak bisa membaca layar laptop yang sama; tampilkan QR admin di perangkat lain (mis. HP/monitor kedua).

**Tips memindai:** buat QR admin memenuhi sekitar sepertiga bingkai kamera. QR di atas ±200 px pada bingkai terbaca andal walau kamera redup/berisik; di bawah ±140 px mulai goyah.

## Bila penerbitan kartu gagal ("Terjadi kesalahan…", atau "Memverifikasi…" lama)
Penerbitan kartu (membuat gambar + PDF, mengunggah 4 berkas, menulis ke database) berjalan di server. Setiap kegagalannya **tercatat** dan pesan ke user menyebut tahapnya:
- **"penyimpanan file di server belum siap"** → penyimpanan Supabase menolak. Hampir selalu `SUPABASE_SERVICE_ROLE_KEY` salah (harus kunci rahasia `sb_secret_…`, bukan `sb_publishable_…`) atau bucket bermasalah.
- **"gambar kartu gagal dibuat"** → mesin gambar/font di server.
- **"Database sedang lambat atau tidak tersedia"** → koneksi database.
- **"ada kesalahan di server"** → penyebab lain; alasan teknisnya (kunci disamarkan) ada di menu **Logs** (Super Admin), aksi `card.issue_failed`.

Cek kesiapan server: login admin → `https://<domain-anda>/api/health?details=1` (database, tabel, penyimpanan dengan uji tulis nyata, render kartu, latensi database, kode manual). `"ready": true` berarti kartu dapat diterbitkan.
**Lambat (10–20 detik)?** Itu jarak fungsi Vercel ↔ database Supabase (≈30 query per penerbitan). Samakan **Function Region** Vercel (Project Settings → Functions) dengan region Supabase Anda (mis. Singapore `sin1` untuk `ap-southeast-1`); `db_latency_ms.median` di `/api/health` sebaiknya < 100.

Halaman user tidak lagi mengirim ulang otomatis bila server menjawab galat: pesan tetap terbaca dan tersedia tombol **Coba lagi**.

### Penyimpanan file kartu — pilih salah satu
- **`STORAGE_DRIVER=supabase`** (Supabase Storage): butuh `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (kunci RAHASIA `sb_secret_…`/service_role), `SUPABASE_BUCKET`.
- **`STORAGE_DRIVER=database`** (bawaan alternatif, tanpa layanan tambahan): berkas disimpan di tabel `stored_files` pada database yang sama. Cocok untuk skala kecil–menengah (≈0,5–1 MB per kartu). Butuh migrasi 0005 (di bawah). Paling mudah bila konfigurasi Supabase Storage bermasalah; variabel `SUPABASE_*` tidak diperlukan.
- `STORAGE_DRIVER=local`: folder `backend/uploads/` (hanya untuk uji di komputer sendiri).

### Migrasi database 0005 (hanya untuk `STORAGE_DRIVER=database`)
```sql
create table if not exists stored_files (
  key text primary key, content_type text not null, data bytea not null,
  size int not null, created_at timestamptz not null default now()
);
alter table stored_files enable row level security;
```

### Migrasi database 0004 (Supabase → SQL Editor → New query → Run; aman diulang)
```sql
alter table application_sessions add column if not exists code_hash text;
alter table application_sessions add column if not exists attempts int not null default 0;
```

## Memperbarui proyek lama Anda (BACA INI)
Masalah paling umum: zip baru diekstrak, tetapi **folder proyek yang di-commit/di-deploy tetap yang lama**. Gunakan skrip ini agar pembaruan pasti masuk ke folder proyek Anda tanpa menyentuh `.git` dan `.env`:

```powershell
# 1) ekstrak zip baru ke folder sementara, masuk ke folder access-id di dalamnya
cd "D:\...\zip-baru\access-id"
# 2) simulasi dulu (tidak mengubah apa pun)
node scripts/update-into.mjs "D:\BELAJAR CODING\zorcaa-access-id\access-id" --dry
# 3) terapkan
node scripts/update-into.mjs "D:\BELAJAR CODING\zorcaa-access-id\access-id"
# 4) di FOLDER PROYEK LAMA:
cd "D:\BELAJAR CODING\zorcaa-access-id\access-id"
npm install
npm run doctor        # baris pertama harus: ✓ Versi proyek 2026.12.17-pindai-native
npm run build         # harus sukses sebelum push
git add -A
git commit -m "pembaruan kamera otomatis"
git push
```
Setelah Vercel selesai (status *Ready*), **pastikan yang berjalan memang versi baru**: buka `https://<domain-anda>/api/health` — harus menampilkan `"version":"2026.12.17-pindai-native"` dan fitur `kamera-otomatis-user`. Bila versinya lama atau 404, deploy belum memakai kode baru (cek tab *Deployments* di Vercel: bila ada deploy gagal, Vercel tetap menyajikan versi lama).
Untuk cek konfigurasi server (database, tabel, `SESSION_SECRET`, `APP_URL`, dan **penyimpanan kartu dengan uji tulis nyata**), login sebagai admin lalu buka `https://<domain-anda>/api/health?details=1` — `"ready": true` berarti kartu dapat diterbitkan.

Variabel di Vercel (Environment Variables): `DATABASE_URL`, `SESSION_SECRET`, `APP_URL=https://<domain-anda>`, `STORAGE_DRIVER=supabase`, `SUPABASE_URL`, **`SUPABASE_SERVICE_ROLE_KEY` = kunci RAHASIA (`sb_secret_…`), bukan `sb_publishable_…`**, `SUPABASE_BUCKET`.
Menu user yang benar setelah update: **Dashboard · Permohonan · Scan QR · My Identity Card**.

## Pertama kali di Windows (PowerShell)
```powershell
npm install                       # hasilnya 0 kerentanan; JANGAN menjalankan "npm audit fix --force"
copy .env.example .env.local      # lalu isi rahasia di .env.local (atau .env)
npm run find:host -- 'PASSWORD-DATABASE'   # pakai tanda KUTIP TUNGGAL; "..." akan menafsirkan $ di PowerShell
npm run db:migrate                # membuat tabel (atau tempel 3 berkas supabase/migrations/ di SQL Editor, berurutan)
npm run seed:admin                # membuat/ mengganti password akun Super Admin dari SEED_ADMIN_* di .env
npm run doctor                    # semua baris harus ✓
npm run dev
```
Alamat: `http://localhost:3000/login` dan `/register` (perhatikan ejaan).

## Tidak bisa login? ("Terjadi kesalahan pada server")
Pesan itu berarti server gagal memakai database (bukan password salah — itu akan tampil "Email atau password salah").
0. **Host database belum diketahui/salah?** Jalankan `npm run find:host -- "PASSWORD-DATABASE"` — ia mencoba semua region Supabase untuk project di `SUPABASE_URL`, lalu menulis `DATABASE_URL` yang benar ke `.env.local` (cadangan: `.env.local.bak`).
1. Jalankan **`npm run doctor`** — ia memeriksa `.env.local`, `DATABASE_URL`, koneksi, tabel, dan akun admin, lalu menyebut penyebabnya.
2. Setelah mengubah `.env.local`, **hentikan lalu jalankan ulang `npm run dev`** (Next hanya membaca env saat start).
3. Saat `npm run dev`, penyebab error (host salah, password salah, tabel belum ada, `SESSION_SECRET` kosong) ikut tampil di bawah form login dan di terminal. Di produksi pesan itu tidak pernah ditampilkan.

**Jalur tanpa terminal (Supabase SQL Editor):** buka SQL Editor → New query → tempel isi `supabase/migrations/0001_init.sql`, lalu `0002_…`, `0003_…`, `0004_…` (satu per satu, berurutan) → Run. Aman dijalankan berulang. Akun admin dibuat dengan `npm run seed:admin`.

**Cek database cepat (SQL Editor):**
```sql
select table_name from information_schema.tables where table_schema = 'public' order by 1;
select email, role, status from users order by role, email;
select status, count(*) from applications group by 1;
```

Belum ada halaman ganti password. Untuk mengganti password admin: ubah `SEED_ADMIN_PASSWORD` di `.env`, lalu `npm run seed:admin`.

## Lokal
```bash
cp .env.example .env.local   # Windows: copy .env.example .env.local (salinan tampak: env.example). Isi RAHASIA hanya di .env.local   # isi DATABASE_URL & SESSION_SECRET; STORAGE_DRIVER=local → file di backend/uploads/
npm run db:migrate && npm run seed:admin && npm run dev
```

## Pengujian
`npm run build`, lalu `DATABASE_URL=postgresql://… npm test` (memakai database kosong — **menghapus schema public**, jangan arahkan ke database produksi). Pengujian: end-to-end (18 poin acceptance test, alur permohonan, fitur hapus, log, rate limit, tema, keterbacaan QR) + 15 uji perilaku kamera dengan browser tiruan (kamera otomatis, balik kamera, izin ditolak, tab tersembunyi, tidak aktif, QR salah akun).

## Keputusan desain yang perlu Anda ketahui
- **Penyimpanan**: Vercel tidak punya disk permanen, jadi produksi memakai Supabase Storage (bucket privat). Folder `backend/uploads/` dipakai hanya pada `STORAGE_DRIVER=local`. File tidak pernah punya URL publik; semua lewat `/api/cards/[id]/[pdf|front|back|qr]` yang memeriksa pemilik/role.
- **Status kartu**: `active` / `revoked` (ditampilkan sebagai "Disabled").
- **Reissue**: mencabut kartu aktif lalu menerbitkan revisi baru dengan Identity ID yang sama (`ACCESS-ID-ZID000001-R2.pdf`), token QR baru.
- **User dengan kartu dicabut**: masih bisa melihat preview, tidak bisa mengunduh PDF/QR; admin tetap bisa.
- **Halaman verifikasi QR** (`/verify/{token}`, publik) menampilkan nama pemegang, Identity ID, dan tanggal terbit — data yang memang tercetak di kartu.
- **Fitur hapus**
  - *Kartu*: hanya yang sudah dicabut; file PDF/gambar dihapus dari storage, QR lama tetap tampil "dicabut".
  - *User*: tanpa riwayat kartu → hapus permanen; pernah punya kartu → data pribadi dianonimkan. Kartu aktif harus dicabut dulu.
  - *Permohonan*: yang belum selesai bisa dihapus (user bisa mengajukan ulang); yang selesai tidak bisa.
  - *Log* (hanya Super Admin): per baris atau per tanggal. Log kartu < 90 hari dan catatan "logs.deleted" dilindungi; setiap penghapusan meninggalkan catatan permanen.
- **Keamanan**: rate limit login (8 percobaan/15 menit per IP+akun; 60 per IP) dan registrasi (20/jam per IP) di database; header keamanan (CSP, HSTS, X-Frame-Options); kamera hanya untuk origin sendiri.
- **Belum ada**: reset password via email, notifikasi email, 2FA admin, masa berlaku kartu, upload logo lewat UI, 
- **Tampilan**: satu tema gelap (hitam & abu-abu charcoal, sama dengan kartu); tidak mengikuti mode terang OS.
- **Halaman admin tidak dapat menampilkan ulang gambar QR** setelah di-refresh (hanya hash yang tersimpan) — tekan *Buat QR baru*.
