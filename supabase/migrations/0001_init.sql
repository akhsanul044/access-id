-- ACCESS ID SYSTEM — skema awal
create extension if not exists pgcrypto;

create table if not exists users (
  id            uuid primary key default gen_random_uuid(),
  full_name     text not null check (length(trim(full_name)) between 2 and 120),
  email         text not null,
  password_hash text not null,
  role          text not null default 'user' check (role in ('user','admin','super_admin')),
  status        text not null default 'pending' check (status in ('pending','verified','approved','rejected')),
  verified_at   timestamptz,
  approved_at   timestamptz,
  created_at    timestamptz not null default now()
);
create unique index if not exists users_email_lower_uq on users (lower(email));

create sequence if not exists identity_seq start 1;

create table if not exists access_cards (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references users(id) on delete restrict,
  identity_id    text not null,
  revision       int  not null default 1,
  status         text not null default 'active' check (status in ('active','revoked')),
  issued_at      timestamptz not null default now(),
  revoked_at     timestamptz,
  pdf_offered_at timestamptz,            -- penanda: PDF sudah ditawarkan untuk diunduh otomatis
  created_at     timestamptz not null default now(),
  unique (identity_id, revision)
);
-- Cegah kartu aktif ganda untuk satu user (lapis pertahanan kedua setelah row lock)
create unique index if not exists access_cards_one_active_per_user on access_cards (user_id) where status = 'active';
create index if not exists access_cards_issued_idx on access_cards (issued_at desc);

create table if not exists card_tokens (
  id         uuid primary key default gen_random_uuid(),
  card_id    uuid not null references access_cards(id) on delete cascade,
  token_hash text not null unique,       -- SHA-256 dari token QR; token asli tidak disimpan
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);

create table if not exists card_files (
  id               uuid primary key default gen_random_uuid(),
  card_id          uuid not null unique references access_cards(id) on delete cascade,
  pdf_path         text not null,
  front_image_path text not null,
  back_image_path  text not null,
  qr_image_path    text not null,
  created_at       timestamptz not null default now()
);

create table if not exists card_notifications (
  id                uuid primary key default gen_random_uuid(),
  recipient_id      uuid not null references users(id) on delete cascade,
  card_id           uuid not null references access_cards(id) on delete cascade,
  notification_type text not null check (notification_type in ('card_issued_user','card_issued_admin','card_revoked')),
  is_read           boolean not null default false,
  created_at        timestamptz not null default now()
);
create index if not exists card_notifications_recipient_idx on card_notifications (recipient_id, is_read, created_at desc);

create table if not exists activity_logs (
  id          bigserial primary key,
  actor_id    uuid references users(id) on delete set null,
  action      text not null,
  entity_type text not null,
  entity_id   text,
  meta        jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);
create index if not exists activity_logs_created_idx on activity_logs (created_at desc);

create table if not exists settings (
  key        text primary key,
  value      text not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id) on delete set null
);
insert into settings (key, value) values ('card_email', 'officialzorcaapro04@gmail.com') on conflict (key) do nothing;

-- Semua akses data lewat backend (koneksi Postgres langsung). RLS dinyalakan TANPA policy,
-- sehingga API publik Supabase (anon/authenticated key) tidak bisa membaca apa pun.
alter table users              enable row level security;
alter table access_cards       enable row level security;
alter table card_tokens        enable row level security;
alter table card_files         enable row level security;
alter table card_notifications enable row level security;
alter table activity_logs      enable row level security;
alter table settings           enable row level security;
