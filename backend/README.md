# Di mana "backend"-nya?

Folder `backend/` di proyek ini **sengaja hampir kosong**: ia hanya tempat penyimpanan file kartu saat
`STORAGE_DRIVER=local` (percobaan di komputer sendiri), yaitu `backend/uploads/`.

Backend sebenarnya adalah bagian dari Next.js dan ada di:

| Fungsi | Lokasi |
|---|---|
| Endpoint API (login, daftar, permohonan, scan, kartu, admin, log) | `src/app/api/**` |
| Logika inti (permohonan, penerbitan kartu, QR, PDF, penyimpanan, keamanan) | `src/lib/**` |
| Skema database (Supabase/Postgres) | `supabase/migrations/*.sql` |
| Cek versi & kesehatan server | `GET /api/health` |

Di produksi (Vercel + Supabase), file kartu disimpan di **Supabase Storage**, bukan di folder ini.
