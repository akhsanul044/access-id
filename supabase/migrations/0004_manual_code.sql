-- Kode verifikasi manual: diketik pemohon bila kamera/QR bermasalah. Hanya HMAC-nya yang disimpan (bukan kodenya).
alter table application_sessions add column if not exists code_hash text;
alter table application_sessions add column if not exists attempts int not null default 0;
