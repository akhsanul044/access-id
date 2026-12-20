-- Masa berlaku QR verifikasi (menit), dapat diubah Super Admin di Settings.
insert into settings (key, value) values ('qr_ttl_minutes', '10') on conflict (key) do nothing;
