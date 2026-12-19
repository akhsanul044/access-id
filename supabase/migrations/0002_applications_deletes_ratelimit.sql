-- Alur permohonan (QR sesi admin → user → kode konfirmasi → scan admin), fitur hapus, rate limit.

alter table users        add column if not exists deleted_at timestamptz;
alter table access_cards add column if not exists deleted_at timestamptz;

create table if not exists applications (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null unique references users(id) on delete cascade,
  full_name     text not null check (length(trim(full_name)) between 2 and 120),
  phone         text not null,
  address       text not null check (length(trim(address)) between 5 and 300),
  birth_date    date not null,
  status        text not null default 'submitted' check (status in ('submitted','reviewing','confirmed','completed','rejected')),
  version       int  not null default 1,
  submitted_at  timestamptz not null default now(),
  reviewing_at  timestamptz,
  confirmed_at  timestamptz,
  completed_at  timestamptz,
  updated_at    timestamptz not null default now()
);

-- scan_in : QR di layar admin, dipindai pemohon (memuat URL /scan/{token})
-- confirm : kode di layar HP pemohon setelah data dinyatakan sesuai, dipindai admin
create table if not exists application_sessions (
  id             uuid primary key default gen_random_uuid(),
  application_id uuid not null references applications(id) on delete cascade,
  kind           text not null check (kind in ('scan_in','confirm')),
  token_hash     text not null unique,
  created_by     uuid references users(id) on delete set null,
  expires_at     timestamptz not null,
  claimed_at     timestamptz,
  used_at        timestamptz,
  created_at     timestamptz not null default now()
);
create index if not exists application_sessions_app_idx on application_sessions (application_id, kind);

create table if not exists rate_limits (
  key          text primary key,
  window_start timestamptz not null,
  count        int not null
);

alter table applications         enable row level security;
alter table application_sessions enable row level security;
alter table rate_limits          enable row level security;
