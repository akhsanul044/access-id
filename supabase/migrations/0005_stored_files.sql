-- Penyimpanan berkas kartu di database (STORAGE_DRIVER=database): alternatif tanpa Supabase Storage.
-- Satu kartu ≈ 0,5–1 MB (PDF + 2 gambar + QR). Cocok untuk skala kecil–menengah; untuk volume besar pakai Supabase Storage.
create table if not exists stored_files (
  key          text primary key,
  content_type text not null,
  data         bytea not null,
  size         int  not null,
  created_at   timestamptz not null default now()
);
alter table stored_files enable row level security;
