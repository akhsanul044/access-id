// npm run find:host -- "PASSWORD-DATABASE"
// Mencari host Transaction pooler Supabase yang benar untuk project Anda dengan mencoba tiap region,
// lalu (bila ada .env.local) memperbarui baris DATABASE_URL. Project-ref diambil dari SUPABASE_URL.
import './load-env.mjs';
import fs from 'node:fs';
import pg from 'pg';

const REGIONS = ['ap-southeast-1', 'ap-southeast-2', 'ap-northeast-1', 'ap-northeast-2', 'ap-south-1', 'us-east-1', 'us-east-2', 'us-west-1',
  'us-west-2', 'ca-central-1', 'eu-west-1', 'eu-west-2', 'eu-west-3', 'eu-central-1', 'eu-central-2', 'eu-north-1', 'sa-east-1'];
const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));

let ref = process.env.SUPABASE_PROJECT_REF || (process.env.SUPABASE_URL || '').match(/^https?:\/\/([a-z0-9]+)\.supabase\.co/i)?.[1];
let password = args[0];
try {
  const u = new URL(process.env.DATABASE_URL || '');
  if (!ref && u.username.startsWith('postgres.')) ref = u.username.slice(9);
  if (!password && u.password) password = decodeURIComponent(u.password);
} catch { /* DATABASE_URL belum valid — wajar, itu yang sedang dicari */ }
if (!ref) { console.error('Project-ref tidak ditemukan. Isi SUPABASE_URL (https://<ref>.supabase.co) di .env.local.'); process.exit(1); }
if (!password) { console.error('Sertakan password database:  npm run find:host -- "PASSWORD-DATABASE-ANDA"'); process.exit(1); }

const port = Number(process.env.FIND_PORT || 6543);
const db = process.env.FIND_DB || 'postgres';   // (FIND_* dipakai untuk pengujian)
const hosts = process.env.FIND_HOSTS ? process.env.FIND_HOSTS.split(',') : ['aws-0', 'aws-1'].flatMap((p) => REGIONS.map((r) => `${p}-${r}.pooler.supabase.com`));

async function tryHost(host) {
  const c = new pg.Client({ host, port, user: `postgres.${ref}`, password, database: db, ssl: { rejectUnauthorized: false }, connectionTimeoutMillis: 8000 });
  try { await c.connect(); await c.query('select 1'); await c.end(); return { host, status: 'ok' }; }
  catch (e) {
    try { await c.end(); } catch { /* sudah putus */ }
    const m = String(e.message || e);
    if (e.code === '28P01' || /password authentication failed/i.test(m)) return { host, status: 'wrongpass' };
    if (/Tenant or user not found/i.test(m)) return { host, status: 'notenant' };
    if (e.code === 'ENOTFOUND' || e.code === 'EAI_AGAIN') return { host, status: 'nohost' };
    return { host, status: 'other', msg: m };
  }
}

console.log(`Mencari host pooler untuk project "${ref}" (${hosts.length} kandidat)…`);
const results = await Promise.all(hosts.map(tryHost));
const ok = results.find((r) => r.status === 'ok');
const wrong = results.filter((r) => r.status === 'wrongpass');

if (ok) {
  const line = `DATABASE_URL=postgresql://postgres.${ref}:${encodeURIComponent(password)}@${ok.host}:${port}/${db}`;
  console.log(`\n✓ Host ditemukan: ${ok.host}\n\n${line}\n`);
  // Tulis ke .env.local bila ada (menimpa .env), jika tidak ke .env; jika keduanya tidak ada, cukup tampilkan.
  const target = ['.env.local', '.env'].find((f) => fs.existsSync(f));
  if (target) {
    const cur = fs.readFileSync(target, 'utf8');
    fs.writeFileSync(target + '.bak', cur);
    fs.writeFileSync(target, /^DATABASE_URL=.*$/m.test(cur) ? cur.replace(/^DATABASE_URL=.*$/m, () => line) : cur.replace(/\s*$/, '\n') + line + '\n');
    console.log(`${target} diperbarui (cadangan: ${target}.bak). Restart "npm run dev" agar berlaku.`);
  } else console.log('Tempel baris di atas ke .env.local, lalu restart "npm run dev".');
  process.exit(0);
}
if (wrong.length) {
  console.log(`\n✗ Host yang cocok: ${wrong.map((r) => r.host).join(', ')} — tetapi PASSWORD ditolak.\n  Periksa password, atau reset di Supabase: Project Settings → Database → Reset database password.`);
  process.exit(2);
}
const other = results.filter((r) => r.status === 'other');
console.log('\n✗ Tidak ada region yang cocok.');
if (results.every((r) => r.status === 'nohost')) console.log('  Semua host tidak dapat dijangkau — periksa koneksi internet/DNS.');
else if (other.length) console.log(`  Contoh galat: ${other[0].host} → ${other[0].msg}`);
console.log('  Salin manual: Supabase → tombol Connect → Transaction pooler → salin string, ganti [YOUR-PASSWORD].');
process.exit(1);
