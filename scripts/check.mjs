// npm run doctor — memeriksa konfigurasi dan menyebutkan penyebab bila login/aplikasi gagal.
import './load-env.mjs';
import fs from 'node:fs';
import pg from 'pg';

let problems = 0;
let urlProblems = 0;   // masalah pada DATABASE_URL → koneksi tidak dicoba
const ok = (m) => console.log('  ✓ ' + m);
const bad = (m) => { problems++; console.log('  ✗ ' + m); };
const warn = (m) => console.log('  ! ' + m);
console.log('Pemeriksaan ZORCAA Access ID\n');

// 0. versi proyek (memastikan pembaruan benar-benar sudah disalin)
{
  const ver = (fs.existsSync('src/lib/version.ts') ? fs.readFileSync('src/lib/version.ts', 'utf8').match(/APP_VERSION = '([^']+)'/)?.[1] : null);
  const must = ['src/app/dashboard/scan/page.tsx', 'src/lib/camera.ts', 'src/lib/qr-decode.ts', 'src/app/api/health/route.ts', 'src/lib/manual-code.ts', 'src/lib/qr-native.ts', 'supabase/migrations/0004_manual_code.sql', 'supabase/migrations/0005_stored_files.sql'];
  const miss = must.filter((f) => !fs.existsSync(f));
  if (!ver || miss.length) bad(`Proyek ini BELUM berisi pembaruan terbaru (file hilang: ${miss.join(', ') || 'version.ts'}). Jalankan: node scripts/update-into.mjs "<folder proyek lama>" dari folder zip baru.`);
  else ok(`Versi proyek ${ver} (kamera otomatis ada)`);
}

// 1. berkas & variabel
if (fs.existsSync('.env.local')) ok('.env.local ditemukan');
else if (process.env.DATABASE_URL) warn('.env.local tidak ada (variabel diambil dari lingkungan — wajar di Vercel/CI)');
else bad('.env.local tidak ada → salin dari .env.example (isi rahasia hanya di .env.local)');
const secret = process.env.SESSION_SECRET || '';
secret.length >= 32 ? ok('SESSION_SECRET terisi') : bad('SESSION_SECRET kosong/kurang dari 32 karakter → login akan error');

// 2. DATABASE_URL
const raw = process.env.DATABASE_URL || '';
let url = null;
if (!raw) bad('DATABASE_URL kosong');
else {
  try { url = new URL(raw); } catch { bad('DATABASE_URL bukan URL yang valid (password dengan @ # / harus di-URL-encode, mis. @ → %40)'); }
}
if (url) {
  const h = url.hostname, isLocal = ['localhost', '127.0.0.1'].includes(h);
  const before = problems;
  if (/GANTI|REGION|\bxx\b|\[YOUR|PASSWORD/i.test(raw)) bad('DATABASE_URL masih berisi teks contoh (GANTI-REGION / xx / PASSWORD) → salin host asli dari Supabase (tombol Connect → Transaction pooler) ATAU jalankan: npm run find:host -- "PASSWORD-DATABASE"');
  else if (!url.password && !isLocal) bad('Password di DATABASE_URL kosong. Format: postgres.<ref>:<PASSWORD>@<host>:6543/postgres');
  else ok(`DATABASE_URL terbaca (user ${url.username}, host ${h}, port ${url.port || 5432})`);
  if (h.endsWith('.pooler.supabase.com') && !url.username.startsWith('postgres.')) bad('Untuk pooler, user harus berbentuk postgres.<project-ref>');
  if (/^db\..+\.supabase\.co$/.test(h)) warn('Host "db.<ref>.supabase.co" hanya IPv6 — sering gagal di rumah dan di Vercel. Pakai Transaction pooler.');
  urlProblems = problems - before;
} else urlProblems = 1;

// 3. koneksi
let client = null;
if (url && !urlProblems) {
  const u = new URL(raw); u.searchParams.delete('sslmode');
  const local = ['localhost', '127.0.0.1'].includes(u.hostname);
  client = new pg.Client({ connectionString: u.toString(), ssl: local ? undefined : { rejectUnauthorized: false }, connectionTimeoutMillis: 10000 });
  try { await client.connect(); ok('Terhubung ke database'); }
  catch (e) {
    client = null;
    const m = String(e.message || e), c = e.code || '';
    const why = c === 'ENOTFOUND' || c === 'EAI_AGAIN' ? 'host tidak ditemukan — periksa penulisan host/region, atau tidak ada koneksi internet (coba: npm run find:host -- "PASSWORD-DATABASE")'
      : c === 'ECONNREFUSED' ? 'koneksi ditolak — host/port salah atau database tidak aktif'
      : c === 'ETIMEDOUT' || /timeout/i.test(m) ? 'timeout — jaringan/IPv6 bermasalah atau host salah'
      : c === '28P01' || /password authentication/i.test(m) ? 'password database salah'
      : /Tenant or user not found/i.test(m) ? 'user/project-ref atau region host salah (coba: npm run find:host -- "PASSWORD-DATABASE")'
      : 'lihat pesan di bawah';
    bad(`Gagal terhubung: ${why}\n      (${c || 'error'}: ${m})`);
  }
}

// 4. tabel & akun
if (client) {
  const need = ['users', 'access_cards', 'card_tokens', 'card_files', 'card_notifications', 'activity_logs', 'settings', 'applications', 'application_sessions', 'rate_limits'];
  const have = (await client.query("select table_name from information_schema.tables where table_schema='public'")).rows.map((r) => r.table_name);
  if ((process.env.STORAGE_DRIVER || '') === 'database') need.push('stored_files');
  const missing = need.filter((t) => !have.includes(t));
  if (missing.length) bad(`Tabel belum ada: ${missing.join(', ')}\n      → jalankan "npm run db:migrate", ATAU tempel isi empat berkas di supabase/migrations/ (berurutan) di Supabase SQL Editor lalu Run`);
  else {
    ok('Semua tabel ada');
    const mc = Number((await client.query("select count(*) n from information_schema.columns where table_schema='public' and table_name='application_sessions' and column_name in ('code_hash','attempts')")).rows[0].n);
    mc === 2 ? ok('Migrasi 0004 (kode verifikasi manual) sudah dijalankan') : warn('Migrasi 0004 belum dijalankan: kode verifikasi manual tidak aktif (QR tetap berfungsi). Jalankan "npm run db:migrate" atau tempel supabase/migrations/0004_manual_code.sql di SQL Editor.');
    const roles = (await client.query("select role, count(*)::int n from users where deleted_at is null group by role")).rows;
    const n = (r) => roles.find((x) => x.role === r)?.n ?? 0;
    n('super_admin') ? ok(`Akun Super Admin: ${n('super_admin')}`) : bad('Belum ada akun Super Admin → jalankan "npm run seed:admin"');
    ok(`Akun admin: ${n('admin')}, user: ${n('user')}`);
  }
  await client.end();
}

// 5. penyimpanan
const driver = process.env.STORAGE_DRIVER || (process.env.SUPABASE_URL ? 'supabase' : 'local');
ok(`Penyimpanan file: ${driver}`);
if (driver === 'supabase') {
  const k = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!process.env.SUPABASE_URL) bad('SUPABASE_URL kosong');
  if (!k) bad('SUPABASE_SERVICE_ROLE_KEY kosong');
  else if (/^sb_publishable_|anon/i.test(k)) bad('SUPABASE_SERVICE_ROLE_KEY berisi kunci PUBLISHABLE — pakai kunci rahasia (sb_secret_… atau service_role)');
}
if (process.env.VERCEL && driver !== 'supabase') bad('Di Vercel STORAGE_DRIVER harus "supabase" (disk Vercel tidak permanen)');
console.log(problems ? `\nDitemukan ${problems} masalah. Perbaiki lalu jalankan "npm run doctor" lagi.` : '\nSemua pemeriksaan lolos.');
process.exit(problems ? 1 : 0);
