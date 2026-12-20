// Acceptance test end-to-end: server Next.js produksi sungguhan + Postgres + storage lokal.
// Jalankan: npm run build && DATABASE_URL=... npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import pg from 'pg';
import { PDFDocument } from 'pdf-lib';
import { PNG } from 'pngjs';
import jsQR from 'jsqr';
import { startMockSupabase } from './stubs/mock-supabase.mjs';

const DB = process.env.DATABASE_URL;
const UPLOADS = '/tmp/zorcaa-uploads-test';
const PORT = 3100, BASE = `http://localhost:${PORT}`;
const ENV = { ...process.env, SESSION_SECRET: 'e2e-secret-e2e-secret-e2e-secret-1234567', APP_URL: BASE, STORAGE_DRIVER: 'local', UPLOADS_DIR: UPLOADS, PORT: String(PORT) };
const ADMIN = { email: 'root@zorcaa.test', password: 'super-secret-pass-1' };
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
let db, servers = [];

class Client {
  jar = new Map();
  constructor(base = BASE) { this.base = base; }
  async req(path, { method = 'GET', body, headers = {} } = {}) {
    const cookie = [...this.jar].map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await fetch(this.base + path, {
      method, redirect: 'manual',
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined,
    });
    for (const c of res.headers.getSetCookie()) { const [kv] = c.split(';'); const i = kv.indexOf('='); kv.slice(i + 1) ? this.jar.set(kv.slice(0, i), kv.slice(i + 1)) : this.jar.delete(kv.slice(0, i)); }
    return res;
  }
  async json(path, opt) { const r = await this.req(path, opt); return { status: r.status, body: await r.json().catch(() => null) }; }
  post(path, body) { return this.json(path, { method: 'POST', body: body ?? {} }); }
  async buf(path) { const r = await this.req(path); return { r, buf: Buffer.from(await r.arrayBuffer()) }; }
  async html(path) { const r = await this.req(path); return { status: r.status, text: (await r.text()).replace(/<!-- -->/g, '') }; }  // React SSR menyisipkan <!-- --> di antara teks
}

function startServer(port, env = {}) {
  const p = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', String(port)], { env: { ...ENV, ...env, PORT: String(port) }, stdio: 'pipe' });
  servers.push(p);
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('server tidak siap')), 60000);
    p.stdout.on('data', (d) => { if (/Ready in/.test(String(d))) { clearTimeout(t); resolve(p); } });
    p.on('exit', (c) => reject(new Error('server berhenti ' + c)));
  });
}
const stop = (p) => new Promise((r) => { p.removeAllListeners('exit'); p.once('exit', r); p.kill('SIGTERM'); });

before(async () => {
  db = new pg.Client({ connectionString: DB }); await db.connect();
  await db.query('drop schema public cascade; create schema public;');
  fs.rmSync(UPLOADS, { recursive: true, force: true });
  execFileSync('node', ['scripts/migrate.mjs'], { env: ENV, stdio: 'pipe' });
  execFileSync('node', ['scripts/seed-admin.mjs'], { env: { ...ENV, SEED_ADMIN_EMAIL: ADMIN.email, SEED_ADMIN_PASSWORD: ADMIN.password }, stdio: 'pipe' });
  await startServer(PORT);
});
after(async () => { for (const s of servers) s.kill('SIGKILL'); await db?.end(); });

const S = {}; // state bersama antar test (berurutan)
const alice = new Client(), budi = new Client(), admin = new Client(), anon = new Client();
const readPng = (buf) => PNG.sync.read(buf);
const decodeQr = (buf) => { const p = readPng(buf); return jsQR(new Uint8ClampedArray(p.data), p.width, p.height); };
const decodeDataUrl = (u) => decodeQr(Buffer.from(u.split(',')[1], 'base64'));
const APP = (name) => ({ full_name: name, phone: '081234567890', address: 'Jl. Melati No. 5, Kediri', birth_date: '1995-04-12' });
const tokenFrom = (url) => url.split('/scan/')[1];
const userId = async (email) => (await db.query('select id from users where email=$1', [email])).rows[0].id;
async function register(c, name, email) { const r = await c.post('/api/auth/register', { full_name: name, email, password: 'password-' + name.split(' ')[0].toLowerCase() }); assert.equal(r.status, 201); return userId(email); }
const sessionUrl = (id) => `/api/admin/applications/${id}/session`;
const editUrl = (id) => `/api/admin/applications/${id}/edit`;
const scan = (c, token) => c.post(`/api/scan/${token}/complete`);
async function openSession(userC, adminC, name) {   // user isi data → admin (data sudah benar) → barcode
  const put = await userC.json('/api/me/application', { method: 'PUT', body: APP(name) });
  assert.equal(put.status, 200);
  const appId = put.body.application.id;
  const s = await adminC.post(sessionUrl(appId)); assert.equal(s.status, 200);
  return { appId, token: tokenFrom(s.body.url) };
}

test('1. user berhasil mendaftar (+ duplikat, validasi, cek Origin)', async () => {
  S.aliceId = await register(alice, 'Alice Pratama', 'alice@example.com');
  S.budiId = await register(budi, 'Budi Santoso', 'budi@example.com');
  assert.equal((await anon.post('/api/auth/register', { full_name: 'X', email: 'ALICE@example.com', password: 'password-alice' })).status, 400);
  assert.equal((await anon.post('/api/auth/register', { full_name: 'Alice Dua', email: 'ALICE@example.com', password: 'password-alice' })).status, 409);
  assert.equal((await anon.post('/api/auth/register', { full_name: 'Pendek Pass', email: 'p@example.com', password: 'short' })).status, 400);
  const r = await anon.req('/api/auth/login', { method: 'POST', body: { email: 'alice@example.com', password: 'password-alice' }, headers: { Origin: 'http://evil.example' } });
  assert.equal(r.status, 403, 'request lintas-origin harus ditolak');
  assert.equal((await anon.post('/api/auth/login', { email: 'alice@example.com', password: 'salah' })).status, 401);
});

test('2. admin login; user biasa/anonim tidak bisa memakai endpoint admin; admin biasa bisa meninjau', async () => {
  const r = await admin.post('/api/auth/login', ADMIN);
  assert.equal(r.status, 200); assert.equal(r.body.role, 'super_admin');
  const fake = '00000000-0000-4000-8000-000000000000';
  for (const p of ['session', 'edit', 'reject', 'delete']) {
    assert.equal((await alice.post(`/api/admin/applications/${fake}/${p}`)).status, 403, p);
    assert.equal((await anon.post(`/api/admin/applications/${fake}/${p}`)).status, 401, p);
  }
  assert.equal((await alice.post(`/api/admin/users/${S.budiId}/delete`)).status, 403);
  assert.equal((await alice.post('/api/admin/logs/delete', { id: 1 })).status, 403);
  await db.query("insert into users (full_name,email,password_hash,role,status) values ('Admin Biasa','adm@x.test',$1,'admin','approved')", [(await import('bcryptjs')).default.hashSync('adminpass-123', 4)]);
  S.adm = new Client(); assert.equal((await S.adm.post('/api/auth/login', { email: 'adm@x.test', password: 'adminpass-123' })).status, 200);
  assert.equal((await S.adm.html('/admin/applications')).status, 200);
});

test('3. data permohonan: validasi, pembuatan, hanya untuk user (admin ditolak)', async () => {
  assert.equal((await alice.json('/api/me/application', { method: 'PUT', body: { ...APP('Alice Pratama'), phone: 'abc' } })).status, 400);
  assert.equal((await alice.json('/api/me/application', { method: 'PUT', body: { ...APP('Alice Pratama'), birth_date: '2999-01-01' } })).status, 400);
  assert.equal((await alice.json('/api/me/application', { method: 'PUT', body: { ...APP('Alice Pratama'), birth_date: '1995-02-31' } })).status, 400);
  assert.equal((await anon.json('/api/me/application', { method: 'PUT', body: APP('X Y') })).status, 401);
  assert.equal((await admin.json('/api/me/application', { method: 'PUT', body: APP('Admin Coba') })).status, 403);
  const r = await alice.json('/api/me/application', { method: 'PUT', body: APP('Alice Pratama') });
  assert.equal(r.status, 200); assert.equal(r.body.application.status, 'submitted'); assert.equal(r.body.application.version, 1);
  S.appId = r.body.application.id;
  assert.equal((await alice.json('/api/me/application')).body.application.phone, '081234567890');
  assert.equal((await alice.json('/api/me/application', { method: 'PUT', body: APP('Alice Pratama') })).body.application.version, 1, 'tanpa perubahan → versi tetap');
});

test('4. admin mengubah data permohonan: validasi, versi (anti tabrakan), user melihat hasilnya, log tanpa isi data', async () => {
  assert.equal((await alice.post(editUrl(S.appId), { ...APP('Alice Pratama'), expected_version: 1 })).status, 403);
  assert.equal((await anon.post(editUrl(S.appId), { ...APP('Alice Pratama'), expected_version: 1 })).status, 401);
  assert.equal((await admin.post(editUrl(S.appId), { ...APP('Alice Pratama'), phone: 'abc', expected_version: 1 })).status, 400);
  assert.equal((await admin.post(editUrl(S.appId), { ...APP('Alice Pratama'), expected_version: 99 })).status, 409, 'versi basi ditolak');
  const r = await admin.post(editUrl(S.appId), { ...APP('Alice Pratama Sari'), address: 'Jl. Kenanga No. 9, Kediri', expected_version: 1 });
  assert.equal(r.status, 200); assert.equal(r.body.application.version, 2); assert.equal(r.body.qr_invalidated, false);
  assert.equal((await alice.json('/api/me/application')).body.application.full_name, 'Alice Pratama Sari');
  assert.equal((await admin.post(editUrl(S.appId), { ...APP('Alice Pratama Sari'), address: 'Jl. Kenanga No. 9, Kediri', expected_version: 2 })).body.application.version, 2, 'tanpa perubahan → versi tetap');
  assert.equal((await S.adm.post(editUrl(S.appId), { ...APP('Alice Pratama Sari'), address: 'Jl. Kenanga No. 9, Kediri', expected_version: 2 })).status, 200, 'admin biasa juga boleh');
  const log = (await db.query("select meta from activity_logs where action='application.updated' and meta->>'by'='admin' order by id limit 1")).rows[0].meta;
  assert.deepEqual(log.fields.sort(), ['address', 'full_name']); assert.ok(!JSON.stringify(log).includes('Kenanga'));
  const h = await admin.html(`/admin/applications/${S.appId}`);
  assert.ok(h.text.includes('Tanyakan data ini langsung') && h.text.includes('Data sesuai — buat barcode'));
});

test('5. "Data sesuai — buat barcode": QR terbaca scanner, hanya hash tersimpan, status → barcode aktif, user tak bisa edit lagi', async () => {
  const s = await admin.post(sessionUrl(S.appId));
  assert.equal(s.status, 200); assert.equal(s.body.ttl_minutes, 10);
  assert.match(s.body.url, /^http:\/\/localhost:3100\/scan\/[A-Za-z0-9_-]{43}$/);
  assert.equal(decodeDataUrl(s.body.qr_data_url)?.data, s.body.url, 'QR di layar admin = URL scan');
  S.scan1 = tokenFrom(s.body.url);
  assert.equal((await db.query("select token_hash from application_sessions where kind='scan_in' and used_at is null")).rows[0].token_hash, sha(S.scan1));
  assert.ok(!JSON.stringify((await db.query('select * from application_sessions')).rows).includes(S.scan1), 'token asli tidak ada di DB');
  assert.equal((await db.query('select status from applications where id=$1', [S.appId])).rows[0].status, 'reviewing');
  assert.equal((await alice.json('/api/me/application', { method: 'PUT', body: APP('Alice Diubah Sendiri') })).status, 409, 'setelah verifikasi dimulai hanya admin yang mengubah');
  const d = (await admin.json(`/api/admin/applications/${S.appId}`)).body; assert.ok(d.scan.expires_at && d.application.status === 'reviewing');
  assert.equal((await scan(admin, S.scan1)).status, 403, 'admin tidak bisa memindai atas nama user');
  assert.ok((await alice.html('/dashboard/application')).text.includes('Admin sedang memverifikasi'));
});

test('6. data diubah saat barcode aktif → QR lama dibatalkan; "Buat QR baru" (reload) mengganti QR sebelumnya', async () => {
  const e = await admin.post(editUrl(S.appId), { ...APP('Alice Pratama Sari'), address: 'Jl. Kenanga No. 9, Kediri', phone: '081234567899', expected_version: 2 });
  assert.equal(e.status, 200); assert.equal(e.body.qr_invalidated, true); assert.equal(e.body.application.status, 'submitted');
  assert.equal((await scan(alice, S.scan1)).status, 410, 'QR dari data lama tidak boleh dipakai');
  assert.equal((await db.query('select status from applications where id=$1', [S.appId])).rows[0].status, 'submitted');
  const s2 = await admin.post(sessionUrl(S.appId)); S.scan2 = tokenFrom(s2.body.url);
  const s3 = await admin.post(sessionUrl(S.appId)); S.scan = tokenFrom(s3.body.url);   // reload
  assert.notEqual(S.scan2, S.scan);
  const r = await scan(alice, S.scan2); assert.equal(r.status, 410); assert.match(r.body.error, /Buat QR baru/);
  assert.equal((await db.query("select count(*)::int n from application_sessions where used_at is null")).rows[0].n, 1, 'hanya satu QR aktif');
});

test('7. QR hanya berlaku untuk pemilik permohonan; anonim ditolak; token ngawur 404; halaman scan minta login', async () => {
  assert.equal((await scan(budi, S.scan)).status, 403);
  assert.equal((await scan(anon, S.scan)).status, 401);
  assert.equal((await scan(alice, 'A'.repeat(43))).status, 404);
  assert.equal((await scan(alice, 'pendek')).status, 404);
  const r = await anon.req(`/scan/${S.scan}`);
  assert.equal(r.status, 307); assert.match(r.headers.get('location'), /\/login\?next=%2Fscan%2F/);
  assert.equal((await alice.html(`/scan/${S.scan}`)).status, 200, 'membuka halaman tidak menyelesaikan apa pun (hanya POST yang menyelesaikan)');
  assert.equal((await db.query('select status from applications where id=$1', [S.appId])).rows[0].status, 'reviewing');
  assert.equal((await db.query('select count(*)::int n from access_cards')).rows[0].n, 0);
});

test('8. QR gagal/kedaluwarsa → ditolak dengan pesan jelas; admin bisa buat baru; masa berlaku diatur Super Admin', async () => {
  await db.query("update application_sessions set expires_at = now() - interval '1 minute' where used_at is null");
  const ex = await scan(alice, S.scan); assert.equal(ex.status, 410); assert.match(ex.body.error, /kedaluwarsa/);
  assert.equal((await db.query('select status from applications where id=$1', [S.appId])).rows[0].status, 'reviewing', 'status tidak rusak');
  assert.equal((await S.adm.post('/api/admin/settings', { qr_ttl_minutes: 3 })).status, 403, 'hanya Super Admin');
  for (const bad of [0, 31, 'abc', 2.5]) assert.equal((await admin.post('/api/admin/settings', { qr_ttl_minutes: bad })).status, 400, String(bad));
  assert.equal((await admin.post('/api/admin/settings', { qr_ttl_minutes: 3 })).status, 200);
  assert.equal((await S.adm.json('/api/admin/settings')).body.qr_ttl_minutes, 3);
  const s3 = await admin.post(sessionUrl(S.appId)); assert.equal(s3.body.ttl_minutes, 3);
  const secs = Number((await db.query("select extract(epoch from expires_at - created_at) s from application_sessions where used_at is null")).rows[0].s);
  assert.ok(secs >= 179 && secs <= 181, 'TTL 3 menit, dapat: ' + secs);
  assert.equal((await admin.post('/api/admin/settings', { qr_ttl_minutes: 10 })).status, 200);
  const s4 = await admin.post(sessionUrl(S.appId)); assert.equal(s4.body.ttl_minutes, 10);
  S.scan = tokenFrom(s4.body.url);
  assert.equal((await scan(alice, tokenFrom(s3.body.url))).status, 410, 'QR 3 menit sudah digantikan');
});

test('9. user memindai QR → verifikasi selesai & kartu terbit; scan 5x serentak → tepat 1 kartu; nama = hasil edit admin', async () => {
  const rs = await Promise.all(Array.from({ length: 5 }, () => scan(alice, S.scan)));
  assert.ok(rs.every((r) => r.status === 200), JSON.stringify(rs.map((r) => r.body)));
  assert.equal(rs.filter((r) => r.body.created).length, 1, 'hanya satu yang menerbitkan');
  assert.equal(new Set(rs.map((r) => r.body.card_id)).size, 1);
  S.card = rs[0].body; assert.equal(S.card.identity_id, 'ZID000001');
  assert.equal((await scan(alice, S.scan)).body.created, false, 'scan ulang idempotent');
  for (const t of ['access_cards', 'card_files', 'card_tokens']) assert.equal((await db.query(`select count(*)::int n from ${t}`)).rows[0].n, 1, t);
  assert.deepEqual((await db.query('select status, full_name from users where id=$1', [S.aliceId])).rows[0], { status: 'approved', full_name: 'Alice Pratama Sari' });
  assert.equal((await db.query('select status from applications where id=$1', [S.appId])).rows[0].status, 'completed');
  const d = (await admin.json(`/api/admin/applications/${S.appId}`)).body; assert.equal(d.application.status, 'completed'); assert.equal(d.card.identity_id, 'ZID000001');
  assert.equal((await admin.post(sessionUrl(S.appId))).status, 409, 'permohonan selesai tidak bisa dibuatkan QR lagi');
  assert.equal((await admin.post(editUrl(S.appId), { ...APP('Lain'), expected_version: d.application.version })).status, 409, 'selesai → terkunci');
});

test('10. selesaikan Budi lewat alur yang sama (kartu ke-2 = ZID000002)', async () => {
  const f = await openSession(budi, admin, 'Budi Santoso');
  const r = await scan(budi, f.token);
  assert.equal(r.status, 200); S.budiCard = r.body; assert.equal(r.body.identity_id, 'ZID000002');
});

test('11. QR baru menggantikan QR lama; QR kedaluwarsa ditolak', async () => {
  const c = new Client(), id = await register(c, 'Gita Lestari', 'gita@example.com');
  const put = await c.json('/api/me/application', { method: 'PUT', body: APP('Gita Lestari') });
  const appId = put.body.application.id;
  const t1 = tokenFrom((await admin.post(sessionUrl(appId))).body.url);
  const t2 = tokenFrom((await admin.post(sessionUrl(appId))).body.url);
  assert.equal((await scan(c, t1)).status, 410, 'QR lama diganti');
  await db.query("update application_sessions set expires_at = now() - interval '1 second' where token_hash=$1", [sha(t2)]);
  assert.equal((await scan(c, t2)).status, 410, 'QR kedaluwarsa');
  S.gita = { c, id, appId };
});

test('12. file kartu: struktur penyimpanan, PDF 2 halaman CR80, nama file benar', async () => {
  for (const f of ['generated-cards/ACCESS-ID-ZID000001.pdf', 'generated-cards/images/ACCESS-ID-ZID000001-front.png',
    'generated-cards/images/ACCESS-ID-ZID000001-back.png', 'qr-codes/generated/ACCESS-ID-ZID000001-qr.png'])
    assert.ok(fs.existsSync(`${UPLOADS}/${f}`), f);
  const { r, buf } = await alice.buf(`/api/cards/${S.card.card_id}/pdf`);
  assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'application/pdf');
  assert.match(r.headers.get('content-disposition'), /attachment; filename="ACCESS-ID-ZID000001\.pdf"/);
  const pdf = await PDFDocument.load(buf);
  assert.equal(pdf.getPageCount(), 2);
  for (const p of pdf.getPages()) { assert.ok(Math.abs(p.getWidth() - 85.6 / 25.4 * 72) < 0.1); assert.ok(Math.abs(p.getHeight() - 54 / 25.4 * 72) < 0.1); }
  S.pdf = buf;
});

test('13. kartu depan/belakang 1011×638, sudut transparan; QR kartu terbaca, berisi URL+token saja, tersimpan sebagai hash', async () => {
  for (const k of ['front', 'back']) {
    const { r, buf } = await alice.buf(`/api/cards/${S.card.card_id}/${k}`);
    assert.equal(r.status, 200); const p = readPng(buf);
    assert.equal(p.width, 1011); assert.equal(p.height, 638); assert.equal(p.data[3], 0);
    assert.ok(p.data[(60 * 1011 + 400) * 4] < 70); S[k] = buf;
  }
  fs.writeFileSync('/tmp/card-front.png', S.front); fs.writeFileSync('/tmp/card-back.png', S.back);
  const q = decodeQr(S.back); assert.ok(q);
  const m = q.data.match(/^http:\/\/localhost:3100\/verify\/([A-Za-z0-9_-]{43})$/); assert.ok(m, q.data);
  S.token = m[1];
  assert.equal(decodeQr((await alice.buf(`/api/cards/${S.card.card_id}/qr`)).buf)?.data, q.data);
  assert.equal((await db.query('select token_hash from card_tokens where card_id=$1', [S.card.card_id])).rows[0].token_hash, sha(S.token));
  assert.ok(!JSON.stringify((await db.query('select * from card_tokens, card_files, access_cards')).rows).includes(S.token));
  assert.ok(!/alice|sari/i.test(q.data));
});

test('14. user: notifikasi + auto-download tepat sekali; unduh ulang; halaman My Identity Card', async () => {
  assert.ok((await alice.html('/dashboard')).text.includes('Kartu identitas Anda telah diterbitkan'));
  assert.deepEqual((await alice.post('/api/me/card/auto-download')).body, { download: true, url: `/api/cards/${S.card.card_id}/pdf` });
  assert.deepEqual((await alice.post('/api/me/card/auto-download')).body, { download: false });
  assert.ok((await alice.buf(`/api/cards/${S.card.card_id}/pdf`)).buf.equals(S.pdf));
  const h = await alice.html('/dashboard/card');
  for (const s of ['Card Front Preview', 'Card Back Preview', 'ZID000001', 'Card Status', 'Issued Date', 'Download PDF', 'Download QR Code']) assert.ok(h.text.includes(s), s);
});

test('15. admin: notifikasi "New Identity Card Issued", statistik, lalu hilang setelah dibaca', async () => {
  const h = await admin.html('/admin');
  for (const s of ['New Identity Card Issued', 'Alice Pratama Sari', 'ZID000001', 'Total Cards', 'Active Cards', 'Disabled Cards', 'Recently Issued Cards']) assert.ok(h.text.includes(s), s);
  assert.equal((await admin.post('/api/notifications/read')).status, 200);
  assert.ok(!(await admin.html('/admin')).text.includes('New Identity Card Issued'));
});

test('16. Card Management: daftar, cari, filter, urut, paginasi, preview, unduh', async () => {
  for (let n = 1; n <= 11; n++) {
    const u = (await db.query("insert into users (full_name,email,password_hash,status) values ($1,$2,'x','approved') returning id", [`Dummy ${n}`, `d${n}@x.test`])).rows[0].id;
    await db.query("insert into access_cards (user_id, identity_id, status, issued_at) values ($1,$2,$3, now() - ($4 || ' days')::interval)", [u, `ZDM${String(n).padStart(3, '0')}`, n % 4 === 0 ? 'revoked' : 'active', String(n)]);
  }
  const p1 = await admin.html('/admin/cards');
  assert.ok(p1.text.includes('Halaman 1 dari 2') && p1.text.includes('13 kartu'), p1.text.match(/Halaman[^<]{0,60}/)?.[0]);
  assert.ok(['View Card', 'Download PDF', 'Revoke Card', 'Reissue Card'].every((s) => p1.text.includes(s)));
  assert.ok((await admin.html('/admin/cards?page=2')).text.includes('Halaman 2 dari 2'));
  const s1 = await admin.html('/admin/cards?q=alice'); assert.ok(s1.text.includes('Alice Pratama Sari') && !s1.text.includes('Dummy 1') && s1.text.includes('1 kartu'));
  assert.ok((await admin.html('/admin/cards?status=revoked')).text.includes('2 kartu'));
  assert.ok((await admin.html('/admin/cards?q=%25')).text.includes('Tidak ada kartu yang cocok'));
  const asc = await admin.html('/admin/cards?sort=asc'), desc = await admin.html('/admin/cards?sort=desc');
  assert.ok(desc.text.indexOf('ZID000001') < desc.text.indexOf('ZDM001'));
  assert.ok(asc.text.includes('ZDM011') && !asc.text.includes('ZID000001') && asc.text.indexOf('ZDM011') < asc.text.indexOf('ZDM010'));
  assert.ok((await admin.html(`/admin/cards/${S.card.card_id}`)).text.includes(`/api/cards/${S.card.card_id}/front`));
  assert.ok((await admin.buf(`/api/cards/${S.card.card_id}/pdf`)).buf.equals(S.pdf));
  assert.equal((await admin.html('/admin/cards/not-a-uuid')).status, 404);
});

test('17. kartu & permohonan tetap tersimpan setelah backend di-restart', async () => {
  await stop(servers.pop()); await startServer(PORT);
  alice.jar.clear(); await alice.post('/api/auth/login', { email: 'alice@example.com', password: 'password-alice' });
  admin.jar.clear(); await admin.post('/api/auth/login', ADMIN);
  const { r, buf } = await alice.buf(`/api/cards/${S.card.card_id}/pdf`);
  assert.equal(r.status, 200); assert.ok(buf.equals(S.pdf));
  assert.equal((await alice.post('/api/me/card/auto-download')).body.download, false);
  assert.equal((await alice.json('/api/me/application')).body.application.status, 'completed');
});

test('18. akses: user tak bisa buka kartu orang lain; anonim 401; tak ada URL file publik', async () => {
  for (const k of ['pdf', 'front', 'back', 'qr']) {
    assert.equal((await alice.req(`/api/cards/${S.budiCard.card_id}/${k}`)).status, 403, `alice→budi ${k}`);
    assert.equal((await budi.req(`/api/cards/${S.card.card_id}/${k}`)).status, 403, `budi→alice ${k}`);
    assert.equal((await anon.req(`/api/cards/${S.card.card_id}/${k}`)).status, 401, `anon ${k}`);
  }
  assert.equal((await budi.req(`/api/cards/${S.budiCard.card_id}/pdf`)).status, 200);
  assert.equal((await alice.req('/admin')).status, 307); assert.equal((await alice.req('/admin/users')).status, 307); assert.equal((await anon.req('/dashboard')).status, 307);
  for (const p of ['/uploads/generated-cards/ACCESS-ID-ZID000001.pdf', '/backend/uploads/generated-cards/ACCESS-ID-ZID000001.pdf', '/generated-cards/ACCESS-ID-ZID000001.pdf'])
    assert.equal((await admin.req(p)).status, 404, p);
});

test('19. QR kartu dapat divalidasi (publik) tanpa membocorkan email', async () => {
  const r = await anon.json(`/api/verify/${S.token}`);
  assert.equal(r.status, 200); assert.equal(r.body.valid, true); assert.equal(r.body.identity_id, 'ZID000001'); assert.equal(r.body.holder, 'Alice Pratama Sari');
  assert.ok(!JSON.stringify(r.body).includes('@'));
  assert.equal((await anon.json('/api/verify/' + 'A'.repeat(43))).body.reason, 'not_found');
  assert.ok((await anon.html(`/verify/${S.token}`)).text.includes('Kartu valid'));
});

test('20. kartu dapat dinonaktifkan: QR mati, user tak bisa unduh, admin tetap bisa, idempotent', async () => {
  assert.equal((await alice.post(`/api/admin/cards/${S.card.card_id}/revoke`)).status, 403);
  const r = await admin.post(`/api/admin/cards/${S.card.card_id}/revoke`); assert.equal(r.body.changed, true);
  assert.equal((await admin.post(`/api/admin/cards/${S.card.card_id}/revoke`)).body.changed, false);
  const v = await anon.json(`/api/verify/${S.token}`); assert.equal(v.status, 404); assert.equal(v.body.reason, 'revoked');
  assert.equal((await alice.req(`/api/cards/${S.card.card_id}/pdf`)).status, 403);
  assert.equal((await alice.req(`/api/cards/${S.card.card_id}/front`)).status, 200);
  assert.equal((await admin.req(`/api/cards/${S.card.card_id}/pdf`)).status, 200);
  assert.ok((await alice.html('/dashboard')).text.includes('Kartu Anda telah dicabut'));
});

test('21. Reissue: ID sama, revisi baru, QR lama mati, QR baru valid, auto-download sekali lagi; serentak tetap 1 aktif', async () => {
  const r = await admin.post(`/api/admin/cards/${S.card.card_id}/reissue`);
  assert.equal(r.status, 200); assert.equal(r.body.identity_id, 'ZID000001'); assert.equal(r.body.revision, 2); S.card2 = r.body;
  const { r: pr, buf } = await alice.buf(`/api/cards/${S.card2.card_id}/pdf`);
  assert.match(pr.headers.get('content-disposition'), /ACCESS-ID-ZID000001-R2\.pdf/); assert.ok(!buf.equals(S.pdf));
  const t2 = decodeQr((await alice.buf(`/api/cards/${S.card2.card_id}/back`)).buf).data.split('/verify/')[1];
  assert.equal((await anon.json(`/api/verify/${t2}`)).body.valid, true); assert.equal((await anon.json(`/api/verify/${S.token}`)).body.valid, false);
  assert.equal((await alice.post('/api/me/card/auto-download')).body.download, true);
  assert.equal((await alice.post('/api/me/card/auto-download')).body.download, false);
  const again = await Promise.all([1, 2, 3].map(() => admin.post(`/api/admin/cards/${S.card2.card_id}/reissue`)));
  assert.ok(again.every((x) => x.status === 200));
  assert.equal((await db.query("select count(*)::int n from access_cards where user_id=$1 and status='active'", [S.aliceId])).rows[0].n, 1);
});

test('22. email kartu hanya bisa diubah Super Admin; kartu baru memakai email baru', async () => {
  assert.equal((await alice.post('/api/admin/settings', { card_email: 'x@y.test' })).status, 403);
  assert.equal((await S.adm.post('/api/admin/settings', { card_email: 'x@y.test' })).status, 403);
  assert.equal((await admin.post('/api/admin/settings', { card_email: 'not-an-email' })).status, 400);
  assert.equal((await admin.post('/api/admin/settings', { card_email: 'baru@zorcaa.test' })).status, 200);
  assert.ok((await S.adm.html('/admin/settings')).status === 307);
  const cur = (await db.query("select id from access_cards where user_id=$1 and status='active'", [S.aliceId])).rows[0].id;
  const before = (await alice.buf(`/api/cards/${cur}/back`)).buf;
  const rr = await admin.post(`/api/admin/cards/${cur}/reissue`);
  const after = (await alice.buf(`/api/cards/${rr.body.card_id}/back`)).buf;
  assert.ok(!before.equals(after));
  const r = readPng(after); let bright = 0; for (let y = 560; y < 600; y++) for (let x = 600; x < 960; x++) if (r.data[(y * 1011 + x) * 4] > 120) bright++;
  assert.ok(bright > 150); fs.writeFileSync('/tmp/card-back-newemail.png', after);
});

test('23. atomisitas: storage gagal saat user memindai → rollback total, QR tetap bisa dipakai ulang setelah server pulih', async () => {
  const c = new Client(), id = await register(c, 'Carol Dewi', 'carol@example.com');
  const f = await openSession(c, admin, 'Carol Dewi');
  await startServer(3101, { UPLOADS_DIR: '/dev/null/tidak-bisa' });
  const c2 = new Client('http://localhost:3101'); assert.equal((await c2.post('/api/auth/login', { email: 'carol@example.com', password: 'password-carol' })).status, 200);
  const failed = await scan(c2, f.token);
  assert.equal(failed.status, 503, 'galat penyimpanan dijelaskan (bukan "kesalahan pada server" yang buram)'); assert.match(failed.body.error, /penyimpanan file di server belum siap/);
  assert.equal((await db.query("select meta from activity_logs where action='card.issue_failed' order by id desc limit 1")).rows[0].meta.stage, 'storage', 'penyebab tercatat di log untuk Super Admin');
  assert.equal((await db.query('select count(*)::int n from access_cards where user_id=$1', [id])).rows[0].n, 0);
  assert.deepEqual((await db.query("select a.status, u.status ustatus, (select used_at is null from application_sessions where application_id=a.id and token_hash=$2) unused from applications a join users u on u.id=a.user_id where a.id=$1", [f.appId, sha(f.token)])).rows[0], { status: 'reviewing', ustatus: 'pending', unused: true });
  assert.equal((await db.query('select count(*)::int n from card_tokens t left join access_cards k on k.id=t.card_id where k.id is null')).rows[0].n, 0);
  servers[servers.length - 1].kill('SIGKILL'); servers.pop();
  const ok = await scan(c, f.token);
  assert.equal(ok.status, 200); assert.equal(ok.body.created, true);
});

test('24. hapus kartu: hanya yang dicabut; file di storage hilang; QR lama tetap "dicabut"; tercatat di log', async () => {
  const active = (await db.query("select id from access_cards where user_id=$1 and status='active'", [S.aliceId])).rows[0].id;
  assert.equal((await admin.post(`/api/admin/cards/${active}/delete`)).status, 409, 'kartu aktif tidak boleh dihapus');
  assert.equal((await alice.post(`/api/admin/cards/${S.card.card_id}/delete`)).status, 403);
  const files = (await db.query('select * from card_files where card_id=$1', [S.card.card_id])).rows[0];
  const paths = [files.pdf_path, files.front_image_path, files.back_image_path, files.qr_image_path];
  assert.ok(paths.every((p) => fs.existsSync(`${UPLOADS}/${p}`)));
  const before = (await admin.html('/admin/cards')).text.match(/(\d+) kartu/)[1];
  assert.equal((await admin.post(`/api/admin/cards/${S.card.card_id}/delete`)).status, 200);
  assert.ok(paths.every((p) => !fs.existsSync(`${UPLOADS}/${p}`)), 'file terhapus');
  assert.equal((await admin.req(`/api/cards/${S.card.card_id}/pdf`)).status, 404);
  assert.equal((await admin.post(`/api/admin/cards/${S.card.card_id}/delete`)).status, 404, 'hapus ganda');
  assert.equal(Number((await admin.html('/admin/cards')).text.match(/(\d+) kartu/)[1]), before - 1);
  assert.equal((await anon.json(`/api/verify/${S.token}`)).body.reason, 'revoked');
  assert.ok((await db.query("select 1 from activity_logs where action='card.deleted'")).rowCount > 0);
  assert.ok(fs.existsSync(`${UPLOADS}/${(await db.query("select pdf_path from card_files cf join access_cards c on c.id=cf.card_id where c.status='active' and c.user_id=$1", [S.aliceId])).rows[0].pdf_path}`), 'kartu aktif tidak tersentuh');
});

test('25. hapus permohonan: yang selesai ditolak; yang belum → user kembali pending & bisa mengajukan ulang; tolak permohonan', async () => {
  assert.equal((await admin.post(`/api/admin/applications/${S.appId}/delete`)).status, 409, 'permohonan selesai tidak bisa dihapus');
  assert.equal((await admin.post(`/api/admin/applications/${S.appId}/reject`)).status, 409);
  // Gita: hapus saat belum selesai
  assert.equal((await admin.post(`/api/admin/applications/${S.gita.appId}/delete`)).status, 200);
  assert.equal((await db.query('select count(*)::int n from applications where id=$1', [S.gita.appId])).rows[0].n, 0);
  assert.equal((await db.query('select count(*)::int n from application_sessions where application_id=$1', [S.gita.appId])).rows[0].n, 0, 'sesi ikut terhapus');
  assert.equal((await S.gita.c.json('/api/me/application', { method: 'PUT', body: APP('Gita Lestari') })).status, 200, 'bisa ajukan ulang');
  // Fani: tolak → tidak bisa edit; hapus → kembali pending
  const c = new Client(), id = await register(c, 'Fani Putri', 'fani@example.com');
  const appId = (await c.json('/api/me/application', { method: 'PUT', body: APP('Fani Putri') })).body.application.id;
  assert.equal((await admin.post(`/api/admin/applications/${appId}/reject`)).status, 200);
  assert.equal((await db.query('select status from users where id=$1', [id])).rows[0].status, 'rejected');
  assert.equal((await c.json('/api/me/application', { method: 'PUT', body: APP('Fani Baru') })).status, 403);
  assert.equal((await admin.post(`/api/admin/applications/${appId}/session`)).status, 409);
  assert.equal((await admin.post(`/api/admin/applications/${appId}/delete`)).status, 200);
  assert.equal((await db.query('select status from users where id=$1', [id])).rows[0].status, 'pending');
});

test('26. hapus user: kartu aktif ditolak; tanpa kartu → hapus permanen; pernah punya kartu → dianonimkan & sesi mati', async () => {
  assert.equal((await admin.post(`/api/admin/users/${S.budiId}/delete`)).status, 409, 'kartu aktif harus dicabut dulu');
  const c = new Client(), id = await register(c, 'Dodi Hartono', 'dodi@example.com');
  assert.deepEqual((await admin.post(`/api/admin/users/${id}/delete`)).body, { ok: true, mode: 'hard' });
  assert.equal((await db.query('select count(*)::int n from users where id=$1', [id])).rows[0].n, 0);
  assert.equal((await c.json('/api/me/application')).status, 401, 'sesi user terhapus tidak berlaku');
  assert.equal((await anon.post('/api/auth/login', { email: 'dodi@example.com', password: 'password-dodi' })).status, 401);
  assert.equal((await admin.post(`/api/admin/users/${id}/delete`)).status, 404);
  assert.equal((await admin.post(`/api/admin/users/${S.adm ? (await userId('adm@x.test')) : id}/delete`)).status, 404, 'admin tidak bisa dihapus lewat endpoint user');
  // Budi: cabut lalu hapus → anonim
  const bt = decodeQr((await budi.buf(`/api/cards/${S.budiCard.card_id}/back`)).buf).data.split('/verify/')[1];
  await admin.post(`/api/admin/cards/${S.budiCard.card_id}/revoke`);
  assert.deepEqual((await admin.post(`/api/admin/users/${S.budiId}/delete`)).body, { ok: true, mode: 'anonymized' });
  const u = (await db.query('select full_name, email, status, deleted_at from users where id=$1', [S.budiId])).rows[0];
  assert.equal(u.full_name, 'Pengguna dihapus'); assert.match(u.email, /^deleted-.*@deleted\.invalid$/); assert.ok(u.deleted_at);
  assert.equal((await db.query('select count(*)::int n from applications where user_id=$1', [S.budiId])).rows[0].n, 0);
  assert.equal((await budi.json('/api/me/application')).status, 401);
  assert.equal((await anon.post('/api/auth/login', { email: 'budi@example.com', password: 'password-budi' })).status, 401);
  assert.equal((await anon.json(`/api/verify/${bt}`)).body.reason, 'revoked');
  assert.ok(!(await admin.html('/admin/users')).text.includes('budi@example.com'));
  assert.equal((await anon.post('/api/auth/register', { full_name: 'Budi Baru', email: 'budi@example.com', password: 'password-budi2' })).status, 201, 'email bekas bisa dipakai lagi');
});

test('27. halaman admin baru dapat dibuka (Applications, Users, Logs) dan memuat kontrol utama', async () => {
  const a = await admin.html('/admin/applications'); assert.ok(a.status === 200 && a.text.includes('Applications') && a.text.includes('Alice Pratama Sari'));
  assert.ok((await admin.html('/admin/applications?status=completed')).text.includes('Alice Pratama Sari'));
  const u = await admin.html('/admin/users?q=alice'); assert.ok(u.text.includes('alice@example.com') && u.text.includes('Delete'));
  const l = await admin.html('/admin/logs'); assert.ok(l.text.includes('Activity Logs') && l.text.includes('Hapus log sebelum tanggal') && l.text.includes('Dilindungi'));
  assert.equal((await S.adm.req('/admin/logs')).status, 307, 'Logs hanya Super Admin');
  const d = await alice.html('/dashboard/application'); assert.equal(d.status, 200);
  assert.equal((await admin.html(`/admin/applications/${S.appId}`)).status, 200);
});

test('28. activity log mencatat seluruh alur (tanpa isi data pribadi)', async () => {
  const acts = (await db.query('select action, count(*)::int n from activity_logs group by action')).rows.reduce((m, r) => ({ ...m, [r.action]: r.n }), {});
  for (const a of ['user.registered', 'application.submitted', 'application.updated', 'application.session_created', 
    'application.completed', 'application.rejected', 'application.deleted', 'user.approved', 'user.deleted', 'card.issued', 'card.revoked', 'card.reissued', 'card.deleted', 'settings.card_email', 'settings.qr_ttl'])
    assert.ok(acts[a] > 0, 'log hilang: ' + a);
  assert.ok(!JSON.stringify((await db.query('select meta from activity_logs')).rows).includes('Melati'), 'alamat tidak boleh ada di log');
});

test('29. hapus log: hanya Super Admin; per baris atau per tanggal; log kartu <90 hari & catatan penghapusan dilindungi', async () => {
  assert.equal((await S.adm.post('/api/admin/logs/delete', { id: 1 })).status, 403);
  assert.equal((await admin.post('/api/admin/logs/delete', {})).status, 400);
  assert.equal((await admin.post('/api/admin/logs/delete', { id: 'abc' })).status, 400);
  assert.equal((await admin.post('/api/admin/logs/delete', { before: 'bukan-tanggal' })).status, 400);
  assert.equal((await admin.post('/api/admin/logs/delete', { before: new Date(Date.now() + 864e5).toISOString() })).status, 400);
  const reg = (await db.query("select id from activity_logs where action='user.registered' order by id limit 1")).rows[0].id;
  assert.deepEqual((await admin.post('/api/admin/logs/delete', { id: reg })).body, { ok: true, deleted: 1, skipped_protected: 0 });
  const prot = (await db.query("select id from activity_logs where action='card.issued' order by id limit 1")).rows[0].id;
  assert.deepEqual((await admin.post('/api/admin/logs/delete', { id: prot })).body, { ok: true, deleted: 0, skipped_protected: 1 }, 'log kartu baru dilindungi');
  const audit = (await db.query("select id from activity_logs where action='logs.deleted' order by id limit 1")).rows[0];
  assert.equal((await admin.post('/api/admin/logs/delete', { id: audit.id })).body.deleted, 0, 'catatan penghapusan tidak bisa dihapus');
  await db.query("update activity_logs set created_at = now() - interval '200 days' where action = 'card.issued' and id = $1", [prot]);   // sudah >90 hari → boleh
  assert.equal((await admin.post('/api/admin/logs/delete', { id: prot })).body.deleted, 1);
  const r = await admin.post('/api/admin/logs/delete', { before: new Date().toISOString() });
  assert.equal(r.status, 200); assert.ok(r.body.deleted > 5 && r.body.skipped_protected > 0);
  const left = (await db.query('select distinct action from activity_logs')).rows.map((x) => x.action);
  assert.ok(left.includes('logs.deleted') && left.includes('card.issued') && left.includes('card.revoked'), left.join());
  assert.ok(!left.includes('application.submitted') && !left.includes('user.approved'));
  const last = (await db.query("select meta from activity_logs where action='logs.deleted' order by id desc limit 1")).rows[0].meta;
  assert.equal(last.deleted, r.body.deleted);
});

test('30. rate limit: login (per IP+akun) dan registrasi (per IP) dibatasi → 429', async () => {
  const ip = { 'X-Forwarded-For': '198.51.100.7' };
  const codes = [];
  for (let i = 0; i < 10; i++) codes.push((await anon.req('/api/auth/login', { method: 'POST', body: { email: 'alice@example.com', password: 'salah-' + i }, headers: ip })).status);
  assert.deepEqual(codes, [401, 401, 401, 401, 401, 401, 401, 401, 429, 429]);
  assert.equal((await anon.req('/api/auth/login', { method: 'POST', body: { email: 'alice@example.com', password: 'password-alice' }, headers: { 'X-Forwarded-For': '198.51.100.8' } })).status, 200, 'IP lain tidak terdampak');
  const reg = [];
  for (let i = 0; i < 22; i++) reg.push((await anon.req('/api/auth/register', { method: 'POST', body: { full_name: 'X', email: 'bad', password: 'x' }, headers: { 'X-Forwarded-For': '198.51.100.9' } })).status);
  assert.equal(reg.filter((s) => s === 400).length, 20); assert.equal(reg.filter((s) => s === 429).length, 2);
});

test('31. header keamanan terpasang (anti-clickjacking, CSP, kamera hanya origin sendiri)', async () => {
  const r = await anon.req('/login');
  assert.equal(r.headers.get('x-frame-options'), 'DENY'); assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.match(r.headers.get('content-security-policy'), /frame-ancestors 'none'/); assert.match(r.headers.get('permissions-policy'), /camera=\(self\)/);
  assert.match(r.headers.get('strict-transport-security'), /max-age/);
});

test('32. constraint DB: satu kartu aktif per user, foreign key, RLS aktif di semua tabel', async () => {
  await assert.rejects(db.query("insert into access_cards (user_id, identity_id, revision) values ($1,'ZZZ',1)", [S.aliceId]), /one_active_per_user/);
  await assert.rejects(db.query("insert into card_tokens (card_id, token_hash) values (gen_random_uuid(),'x')"), /foreign key/);
  await assert.rejects(db.query("insert into application_sessions (application_id, kind, token_hash, expires_at) values (gen_random_uuid(),'scan_in','x',now())"), /foreign key/);
  await assert.rejects(db.query("insert into applications (user_id, full_name, phone, address, birth_date) values (gen_random_uuid(),'Ab','1','alamat panjang','2000-01-01')"), /foreign key/);
  const rls = (await db.query("select relname from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and not relrowsecurity")).rows;
  assert.deepEqual(rls, []);
});

test('33. tema: hanya hitam/abu-abu gelap (tidak mengikuti mode terang OS)', async () => {
  const html = (await anon.html('/login')).text;
  const href = html.match(/href="(\/_next\/static\/[^"]+\.css)"/)[1];
  const css = await (await fetch(BASE + href)).text();
  assert.ok(css.includes('color-scheme:dark'), 'color-scheme dark');
  assert.ok(!css.includes('prefers-color-scheme'), 'tidak ada varian terang berbasis preferensi OS');
  assert.ok(/--fog:#121316/.test(css) && /--paper:#1b1c1f/.test(css), 'palet charcoal');
});

test('34. cookie sesi: HttpOnly + SameSite, dan TIDAK Secure bila APP_URL http (Safari menolak Secure di http://localhost)', async () => {
  const r = await anon.req('/api/auth/login', { method: 'POST', body: ADMIN, headers: { 'X-Forwarded-For': '198.51.100.50' } });
  assert.equal(r.status, 200);
  const c = r.headers.getSetCookie().find((x) => x.startsWith('zsid='));
  assert.match(c, /HttpOnly/i); assert.match(c, /SameSite=lax/i); assert.ok(!/;\s*Secure/i.test(c), c);
});

test('35. halaman "Scan QR" user menyesuaikan status: kamera otomatis saat menunggu; selesai/belum mengisi/ditolak ditangani; hanya untuk user', async () => {
  const g = await S.gita.c.html('/dashboard/scan');   // Gita: permohonan "diajukan"
  assert.equal(g.status, 200);
  for (const t of ['Pindai QR dari admin', 'Data permohonan Anda', 'Menunggu admin memeriksa data', 'Gita Lestari', '081234567890', 'Ubah data', 'Kamera pemindai', 'Balik kamera', 'tempel tautan', 'Kamera terbuka otomatis'])
    assert.ok(g.text.includes(t), t);
  assert.ok((await alice.html('/dashboard/scan')).text.includes('Verifikasi selesai'), 'sudah selesai → tanpa kamera');
  const hana = new Client(); await register(hana, 'Hana Sari', 'hana@example.com');
  const h = await hana.html('/dashboard/scan'); assert.ok(h.text.includes('Isi data permohonan terlebih dahulu') && !h.text.includes('Kamera pemindai'), 'belum isi data → arahkan mengisi');
  assert.equal((await admin.req('/dashboard/scan')).status, 307, 'admin dialihkan');
  assert.equal((await anon.req('/dashboard/scan')).status, 307, 'anonim dialihkan');
  assert.ok((await alice.html('/dashboard')).text.includes('Scan QR'));
  const form = await S.gita.c.html('/dashboard/application'); assert.equal(form.status, 200);
});

test('36. pembacaan token dari isi QR: URL (http/https/IP LAN), token mentah; menolak yang lain', async (t) => {
  let extractScanToken;
  try { ({ extractScanToken } = await import('../src/lib/scan-token.ts')); } catch { return t.skip('Node ini tidak menjalankan TypeScript langsung (butuh Node ≥ 22.18)'); }
  const tok = 'A'.repeat(21) + 'b_-' + '9'.repeat(19);   // 43 karakter
  assert.equal(tok.length, 43);
  for (const text of [`http://localhost:3000/scan/${tok}`, `https://id.zorcaa.com/scan/${tok}`, `http://192.168.1.5:3000/scan/${tok}?x=1`, `  ${tok}  `, `/scan/${tok}#a`])
    assert.equal(extractScanToken(text), tok, text);
  for (const text of ['', 'halo', `http://x/scan/${tok}zzz`, `http://x/scan/${'A'.repeat(42)}`, `http://x/verify/${tok}`, 'ZORCAA-CONFIRM:' + tok.slice(0, 10)])
    assert.equal(extractScanToken(text), null, text);
});

test('37. QR terbaca dari bingkai kamera buruk (kecil, redup, berisik) memakai kode pemindai produk — token tetap agar deterministik', async (t) => {
  let decodeQrFrame;
  try { ({ decodeQrFrame } = await import('../src/lib/qr-decode.ts')); } catch { return t.skip('Node ini tidak menjalankan TypeScript langsung (butuh Node ≥ 22.18)'); }
  const { default: QRCode } = await import('qrcode');
  // Bingkai: QR di kotak putih (seperti .qrbox, padding ≈5%) di atas latar abu-abu, layar redup, noise acak (seed tetap).
  const frame = (src, size, noise, seed) => {
    const W = 640, H = 480, out = new Uint8ClampedArray(W * H * 4); let r = seed;
    const rnd = () => (r = (Math.imul(r, 1664525) + 1013904223) >>> 0) / 4294967296;
    const P = Math.round(size * 0.053), box = size + 2 * P;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let v = 110;
      if (x >= 200 && x < 200 + box && y >= 90 && y < 90 + box) {
        v = 255; const qx = x - 200 - P, qy = y - 90 - P;
        if (qx >= 0 && qx < size && qy >= 0 && qy < size) {
          let acc = 0;
          for (const dx of [0.25, 0.75]) for (const dy of [0.25, 0.75]) acc += src.data[(Math.min(src.height - 1, Math.floor((qy + dy) * src.height / size)) * src.width + Math.min(src.width - 1, Math.floor((qx + dx) * src.width / size))) * 4];
          v = acc / 4;
        }
        v = 40 + v * (150 / 255);
      }
      v = Math.max(0, Math.min(255, v + (rnd() - 0.5) * 2 * noise));
      const i = (y * W + x) * 4; out[i] = out[i + 1] = out[i + 2] = v; out[i + 3] = 255;
    }
    return out;
  };
  // 1) QR asli dari aplikasi (sesi admin untuk Gita), bingkai bersih.
  const appId = (await db.query('select id from applications where user_id=$1', [S.gita.id])).rows[0].id;
  const live = await admin.post(sessionUrl(appId)); assert.equal(live.status, 200);
  const liveSrc = PNG.sync.read(Buffer.from(live.body.qr_data_url.split(',')[1], 'base64'));
  assert.equal(decodeQrFrame(frame(liveSrc, 260, 10, 1), 640, 480), live.body.url, 'QR asli aplikasi terbaca');
  // 2) Token tetap (deterministik), pembuat QR sama dengan aplikasi (ECC M, margin 2, lebar 360).
  //    Wilayah uji = wilayah yang terukur andal 100% pada 40 token acak: ≥200px sampai noise 30; 160px sampai noise 20.
  const failed = []; let n = 0;
  for (let i = 0; i < 6; i++) {
    const url = `https://access-id.vercel.app/scan/${crypto.createHash('sha256').update('fixture-' + i).digest('base64url')}`;
    const src = PNG.sync.read(await QRCode.toBuffer(url, { errorCorrectionLevel: 'M', margin: 2, width: 360 }));
    for (const [size, noises] of [[260, [10, 20, 30]], [200, [10, 20, 30]], [160, [10, 20]]]) for (const noise of noises) {
      n++; if (decodeQrFrame(frame(src, size, noise, i + 1), 640, 480) !== url) failed.push(`fixture${i}/${size}px/noise${noise}`);
    }
  }
  assert.deepEqual(failed, [], `dari ${n} bingkai, gagal: ` + failed.join(', '));
  assert.equal(decodeQrFrame(new Uint8ClampedArray(640 * 480 * 4).fill(110), 640, 480), null, 'bingkai tanpa QR → null (tidak salah baca)');
});

test('38. /api/health publik hanya menampilkan versi & fitur (tanpa rahasia/konfigurasi)', async () => {
  const r = await new Client().json('/api/health');   // klien baru: benar-benar tanpa sesi (klien `anon` lama sudah dipakai login oleh tes sebelumnya)
  assert.equal(r.status, 200); assert.equal(r.body.ok, true);
  assert.match(r.body.version, /^\d{4}\.\d{2}\.\d{2}-/); assert.ok(r.body.features.includes('kamera-otomatis-user'));
  assert.equal(r.body.checks, undefined, 'detail tidak ditampilkan ke publik');
  assert.ok(!JSON.stringify(r.body).match(/DATABASE_URL|SESSION_SECRET|postgres(ql)?:\/\/|supabase\.co|sb_(secret|publishable)|SERVICE_ROLE/i), 'tanpa nama variabel rahasia/alamat koneksi');
});

test('39. /api/health?details=1 hanya admin; memeriksa database, tabel, SESSION_SECRET, APP_URL, dan penyimpanan (uji tulis nyata)', async () => {
  assert.equal((await new Client().json('/api/health?details=1')).status, 401);
  assert.equal((await alice.json('/api/health?details=1')).status, 403);
  const r = await admin.json('/api/health?details=1');
  assert.equal(r.status, 200); assert.equal(r.body.ready, true, JSON.stringify(r.body.checks));
  const c = r.body.checks;
  assert.equal(c.database.ok, true); assert.deepEqual(c.database.missing_tables, []);
  assert.equal(c.session_secret.ok, true); assert.equal(c.storage.ok, true); assert.equal(c.storage.driver, 'local');
  assert.equal(c.render.ok, true, 'render kartu nyata (mesin gambar + font) berfungsi'); assert.equal(typeof c.db_latency_ms.median, 'number'); assert.equal(c.manual_code.ok, true);
  assert.equal(c.app_url.value, 'http://localhost:3100');
  assert.ok(!JSON.stringify(r.body).includes(ENV.SESSION_SECRET), 'rahasia tidak pernah ikut tampil');
  assert.deepEqual(fs.readdirSync(`${UPLOADS}/healthcheck`), [], 'berkas uji dibersihkan');
});


// ====================== KODE VERIFIKASI MANUAL & DIAGNOSIS PENERBITAN ======================
const REG_IP = (n) => `203.0.113.${n}`;
async function registerIp(c, name, email, ip) {
  const r = await c.req('/api/auth/register', { method: 'POST', body: { full_name: name, email, password: 'password-' + name.split(' ')[0].toLowerCase() }, headers: { 'X-Forwarded-For': ip } });
  assert.equal(r.status, 201); return userId(email);
}
async function applicantWithSession(name, email, ip) {   // pemohon mengirim data → admin "buat barcode" (menghasilkan QR + kode manual)
  const c = new Client(); const id = await registerIp(c, name, email, ip);
  const appId = (await c.json('/api/me/application', { method: 'PUT', body: APP(name) })).body.application.id;
  const s = await admin.post(sessionUrl(appId)); assert.equal(s.status, 200);
  return { c, id, appId, code: s.body.manual_code, token: tokenFrom(s.body.url), body: s.body };
}
const verifyCode = (c, code) => c.post('/api/me/application/verify-code', { code });

test('40. admin menekan "buat barcode" → muncul KODE MANUAL berformat jelas; DB hanya menyimpan HMAC-nya', async () => {
  S.indra = await applicantWithSession('Indra Kusuma', 'indra@example.com', REG_IP(11));
  assert.match(S.indra.code, /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/, 'format XXXX-XXXX tanpa huruf/angka yang mudah tertukar (I O 0 1)');
  const row = (await db.query('select code_hash, attempts from application_sessions where used_at is null and application_id=$1', [S.indra.appId])).rows[0];
  assert.match(row.code_hash, /^[0-9a-f]{64}$/); assert.equal(row.attempts, 0);
  const raw = S.indra.code.replace('-', '');
  assert.ok(!JSON.stringify((await db.query('select * from application_sessions')).rows).includes(raw), 'kode asli tidak ada di DB');
  assert.ok(!JSON.stringify((await db.query('select meta from activity_logs')).rows).includes(raw), 'kode asli tidak ada di log');
  const pg = await admin.html(`/admin/applications/${S.indra.appId}`);
  assert.ok(pg.text.includes('Verifikasi dengan barcode') && pg.text.includes('Buat QR baru'), 'halaman admin: setelah barcode dibuat, tombol berganti "Buat QR baru"');
});

test('41. user mengetik kode (huruf kecil/spasi/tanpa tanda hubung diterima) → verifikasi selesai & kartu terbit; salah ketik tersimpan walau permintaan gagal; idempoten', async () => {
  const { c, code, appId } = S.indra;
  const wrong = await verifyCode(c, 'AAAA-BBBB'); assert.equal(wrong.status, 400); assert.match(wrong.body.error, /Sisa percobaan: 4/);
  assert.equal((await db.query('select attempts from application_sessions where used_at is null and application_id=$1', [appId])).rows[0].attempts, 1, 'hitungan salah-ketik tersimpan (commit) walau responsnya galat');
  assert.equal((await verifyCode(c, 'abc')).status, 400, 'format salah ditolak tanpa menyentuh hitungan');
  assert.equal((await db.query('select attempts from application_sessions where used_at is null and application_id=$1', [appId])).rows[0].attempts, 1);
  const ok = await verifyCode(c, '  ' + code.toLowerCase().replace('-', '  ') + ' ');
  assert.equal(ok.status, 200); assert.equal(ok.body.created, true); assert.match(ok.body.identity_id, /^ZID\d{6}$/);
  assert.deepEqual((await db.query('select a.status, u.status ustatus from applications a join users u on u.id=a.user_id where a.id=$1', [appId])).rows[0], { status: 'completed', ustatus: 'approved' });
  const again = await verifyCode(c, code); assert.equal(again.status, 200); assert.equal(again.body.created, false); assert.equal(again.body.card_id, ok.body.card_id, 'ulang = kartu yang sama');
  assert.equal((await db.query("select count(*)::int n from access_cards where user_id=$1", [S.indra.id])).rows[0].n, 1);
  assert.equal((await c.buf(`/api/cards/${ok.body.card_id}/pdf`)).r.status, 200, 'pemilik dapat mengunduh PDF');
  assert.equal((await scan(c, S.indra.token)).body.created, false, 'QR dari sesi yang sama sesudahnya idempoten juga');
});

test('42. 5× salah ketik → kode HANGUS; kode benar sesudahnya ditolak; "Buat QR baru" memberi kode baru yang berfungsi', async () => {
  const j = await applicantWithSession('Joko Widodo', 'joko@example.com', REG_IP(12));
  for (let i = 1; i <= 4; i++) { const r = await verifyCode(j.c, 'ZZZZ-ZZZZ'); assert.equal(r.status, 400); assert.match(r.body.error, new RegExp(`Sisa percobaan: ${5 - i}`)); }
  const fifth = await verifyCode(j.c, 'ZZZZ-ZZZZ'); assert.equal(fifth.status, 429); assert.match(fifth.body.error, /dihanguskan/);
  assert.ok((await db.query('select used_at from application_sessions where application_id=$1 order by created_at desc limit 1', [j.appId])).rows[0].used_at, 'sesi dihanguskan');
  const late = await verifyCode(j.c, j.code); assert.equal(late.status, 410, 'kode yang benar pun tidak berlaku lagi'); assert.match(late.body.error, /Tidak ada kode aktif/);
  assert.equal((await scan(j.c, j.token)).status, 410, 'QR dari sesi yang sama ikut hangus');
  const s2 = await admin.post(sessionUrl(j.appId)); assert.notEqual(s2.body.manual_code, j.code);
  assert.equal((await verifyCode(j.c, j.code)).status, 400, 'kode lama ≠ kode baru');
  const ok = await verifyCode(j.c, s2.body.manual_code); assert.equal(ok.status, 200); assert.equal(ok.body.created, true);
  assert.equal((await db.query("select count(*)::int n from activity_logs where action='application.code_failed'")).rows[0].n >= 6, true, 'salah ketik tercatat di log');
});

test('43. kode terikat ke pemohonnya; kedaluwarsa ditolak; hanya user yang sudah mengirim permohonan', async () => {
  const kiki = await applicantWithSession('Kiki Amelia', 'kiki@example.com', REG_IP(13));
  const lala = await applicantWithSession('Lala Permata', 'lala@example.com', REG_IP(14));
  const cross = await verifyCode(kiki.c, lala.code); assert.equal(cross.status, 400, 'kode milik orang lain ditolak');
  assert.equal((await db.query('select attempts from application_sessions where used_at is null and application_id=$1', [lala.appId])).rows[0].attempts, 0, 'sesi Lala tidak terdampak');
  await db.query("update application_sessions set expires_at = now() - interval '1 minute' where used_at is null and application_id=$1", [kiki.appId]);
  const ex = await verifyCode(kiki.c, kiki.code); assert.equal(ex.status, 410); assert.match(ex.body.error, /kedaluwarsa/);
  const s2 = await admin.post(sessionUrl(kiki.appId)); assert.equal((await verifyCode(kiki.c, s2.body.manual_code)).status, 200);
  assert.equal((await verifyCode(admin, lala.code)).status, 403, 'admin tidak bisa memakai jalur user');
  assert.equal((await verifyCode(new Client(), lala.code)).status, 401);
  const mira = new Client(); await registerIp(mira, 'Mira Sari', 'mira@example.com', REG_IP(15));
  assert.equal((await verifyCode(mira, lala.code)).status, 404, 'belum mengirim permohonan');
  const pending = new Client(); await registerIp(pending, 'Nia Putri', 'nia@example.com', REG_IP(16)); await pending.json('/api/me/application', { method: 'PUT', body: APP('Nia Putri') });
  const early = await verifyCode(pending, 'ABCD-EFGH'); assert.equal(early.status, 409); assert.match(early.body.error, /belum menampilkan barcode/);
  assert.equal((await lala.c.post('/api/me/application/verify-code', { code: '' })).status, 400);
});

test('44. pembantu kode manual: alfabet tanpa karakter ambigu, acak merata & unik, normalisasi, HMAC terikat permohonan', async (t) => {
  let m; try { m = await import('../src/lib/manual-code.ts'); } catch { return t.skip('Node ini tidak menjalankan TypeScript langsung (butuh Node ≥ 22.18)'); }
  process.env.SESSION_SECRET = ENV.SESSION_SECRET;
  const codes = Array.from({ length: 3000 }, () => m.generateManualCode());
  assert.ok(codes.every((x) => /^[A-HJ-NP-Z2-9]{8}$/.test(x))); assert.ok(new Set(codes).size > 2995, 'hampir tidak ada tabrakan (40 bit)');
  const freq = {}; for (const ch of codes.join('')) freq[ch] = (freq[ch] || 0) + 1; const v = Object.values(freq);
  assert.equal(v.length, 32); assert.ok(Math.min(...v) > 500 && Math.max(...v) < 1000, 'sebaran karakter merata (tanpa bias)');
  assert.equal(m.normalizeManualCode(' k7qd - 9xma '), 'K7QD9XMA'); assert.equal(m.formatManualCode('K7QD9XMA'), 'K7QD-9XMA');
  for (const bad of ['', 'K7QD', 'K7QD-9XMAA', 'K7QD-9XM0', 'K7QD-9XMI', 'K7QD-9XMO', 'K7QD-9XM1', null, undefined, 12345678]) assert.equal(m.normalizeManualCode(bad), null, String(bad));
  const h = m.hashManualCode('app-1', 'K7QD9XMA');
  assert.ok(m.codeMatches('app-1', 'K7QD9XMA', h)); assert.ok(!m.codeMatches('app-2', 'K7QD9XMA', h), 'terikat ke permohonan'); assert.ok(!m.codeMatches('app-1', 'K7QD9XMB', h));
});

test('45. SERVER BELUM MENJALANKAN MIGRASI 0004: QR tetap berfungsi penuh, kode manual nonaktif dengan pesan jelas (tidak merusak alur lama)', async () => {
  const DB7 = DB.replace(/\/[^/?]+(\?.*)?$/, '/accessid7');
  await db.query('drop database if exists accessid7'); await db.query('create database accessid7');
  const c7 = new pg.Client({ connectionString: DB7 }); await c7.connect();
  for (const f of fs.readdirSync('supabase/migrations').filter((x) => /^000[123]_/.test(x)).sort()) await c7.query(fs.readFileSync(`supabase/migrations/${f}`, 'utf8'));
  await c7.end();
  execFileSync('node', ['scripts/seed-admin.mjs'], { env: { ...ENV, DATABASE_URL: DB7, SEED_ADMIN_EMAIL: ADMIN.email, SEED_ADMIN_PASSWORD: ADMIN.password }, stdio: 'pipe' });
  await startServer(3101, { DATABASE_URL: DB7 });
  const B = 'http://localhost:3101'; const adm = new Client(B), usr = new Client(B);
  assert.equal((await adm.post('/api/auth/login', ADMIN)).status, 200);
  assert.equal((await usr.req('/api/auth/register', { method: 'POST', body: { full_name: 'Oka Pratama', email: 'oka@example.com', password: 'password-oka' }, headers: { 'X-Forwarded-For': REG_IP(17) } })).status, 201);   // user ada di DB7, bukan DB utama
  const appId = (await usr.json('/api/me/application', { method: 'PUT', body: APP('Oka Pratama') })).body.application.id;
  const s = await adm.post(sessionUrl(appId)); assert.equal(s.status, 200, 'admin tetap bisa membuat barcode'); assert.equal(s.body.manual_code, null);
  const vc = await verifyCode(usr, 'ABCD-EFGH'); assert.equal(vc.status, 503); assert.match(vc.body.error, /migrasi database 0004/);
  const ok = await usr.post(`/api/scan/${tokenFrom(s.body.url)}/complete`); assert.equal(ok.status, 200); assert.equal(ok.body.created, true, 'verifikasi QR berhasil tanpa 0004');
  const h = await adm.json('/api/health?details=1'); assert.equal(h.body.checks.manual_code.ok, false); assert.match(h.body.checks.manual_code.hint, /0004_manual_code\.sql/); assert.equal(h.body.ready, true, 'tidak menghalangi penerbitan kartu');
  servers[servers.length - 1].kill('SIGKILL'); servers.pop();
});

test('46. penyimpanan Supabase MENOLAK (kunci publishable): pesan jelas ke user, rollback total, penyebab di log (tanpa membocorkan kunci), pulih setelah diperbaiki; /api/health menunjuk kuncinya', async () => {
  const mock = startMockSupabase(3998, 'deny');
  await startServer(3102, { STORAGE_DRIVER: 'supabase', SUPABASE_URL: 'http://127.0.0.1:3998', SUPABASE_SERVICE_ROLE_KEY: 'sb_publishable_FAKEKEY1234567890', SUPABASE_BUCKET: 'bkt' });
  const dina = await applicantWithSession('Dina Maharani', 'dina@example.com', REG_IP(18));
  const bad = new Client('http://localhost:3102');
  assert.equal((await bad.req('/api/auth/login', { method: 'POST', body: { email: 'dina@example.com', password: 'password-dina' }, headers: { 'X-Forwarded-For': REG_IP(18) } })).status, 200);
  for (let i = 0; i < 2; i++) {
    const r = await bad.post(`/api/scan/${dina.token}/complete`);
    assert.equal(r.status, 503); assert.match(r.body.error, /penyimpanan file di server belum siap/); assert.ok(!JSON.stringify(r.body).includes('FAKEKEY'));
  }
  assert.equal((await db.query('select count(*)::int n from access_cards where user_id=$1', [dina.id])).rows[0].n, 0, 'tidak ada kartu setengah jadi');
  assert.equal((await db.query('select count(*)::int n from card_tokens t left join access_cards k on k.id=t.card_id where k.id is null')).rows[0].n, 0);
  assert.deepEqual((await db.query("select a.status, (select used_at is null from application_sessions where application_id=a.id and token_hash=$2) unused from applications a where a.id=$1", [dina.appId, sha(dina.token)])).rows[0], { status: 'reviewing', unused: true }, 'QR tetap berlaku untuk dicoba lagi');
  const log = (await db.query("select meta from activity_logs where action='card.issue_failed' order by id desc limit 1")).rows[0].meta;
  assert.equal(log.stage, 'storage'); assert.ok(log.reason.length > 0 && !JSON.stringify(log).includes('FAKEKEY'), 'alasan tercatat tanpa kunci');
  const adm = new Client('http://localhost:3102'); await adm.post('/api/auth/login', ADMIN);
  const h = await adm.json('/api/health?details=1');
  assert.equal(h.body.ready, false); assert.equal(h.body.checks.storage.ok, false); assert.match(h.body.checks.storage.key_type, /publishable/);
  assert.match(h.body.checks.storage.hint, /kunci RAHASIA/i, 'petunjuk perbaikan yang spesifik untuk admin');
  servers[servers.length - 1].kill('SIGKILL'); servers.pop(); mock.server.close();
  const ok = await scan(dina.c, dina.token); assert.equal(ok.status, 200); assert.equal(ok.body.created, true, 'setelah konfigurasi diperbaiki, QR yang sama langsung berhasil');
});

test('47. driver Supabase Storage berfungsi end-to-end terhadap server yang mengikuti protokol (bucket, unggah 4 berkas, unduh PDF, hapus berkas)', async () => {
  const mock = startMockSupabase(3999, 'accept');
  await startServer(3103, { STORAGE_DRIVER: 'supabase', SUPABASE_URL: 'http://127.0.0.1:3999', SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_FAKEKEY1234567890', SUPABASE_BUCKET: 'bkt' });
  const eko = await applicantWithSession('Eko Prasetyo', 'eko@example.com', REG_IP(19));
  const B = 'http://localhost:3103'; const u = new Client(B), a = new Client(B);
  await u.req('/api/auth/login', { method: 'POST', body: { email: 'eko@example.com', password: 'password-eko' }, headers: { 'X-Forwarded-For': REG_IP(19) } });
  await a.post('/api/auth/login', ADMIN);
  const done = await u.post(`/api/scan/${eko.token}/complete`); assert.equal(done.status, 200, JSON.stringify(done.body)); assert.equal(done.body.created, true);
  const keys = [...mock.store.keys()]; assert.equal(keys.length, 4, keys.join(', '));
  for (const re of [/^bkt\/generated-cards\/ACCESS-ID-ZID\d{6}\.pdf$/, /^bkt\/generated-cards\/images\/.*-front\.png$/, /^bkt\/generated-cards\/images\/.*-back\.png$/, /^bkt\/qr-codes\/generated\/.*-qr\.png$/]) assert.ok(keys.some((k) => re.test(k)), String(re));
  const pdf = await u.buf(`/api/cards/${done.body.card_id}/pdf`); assert.equal(pdf.r.status, 200); assert.equal(pdf.buf.subarray(0, 4).toString(), '%PDF');
  assert.equal((await (await PDFDocument.load(pdf.buf)).getPageCount()), 2);
  const h = await a.json('/api/health?details=1'); assert.equal(h.body.ready, true, JSON.stringify(h.body.checks)); assert.equal(h.body.checks.storage.key_type, 'secret');
  assert.equal([...mock.store.keys()].filter((k) => k.includes('healthcheck')).length, 0, 'berkas uji health dibersihkan');
  await a.post(`/api/admin/cards/${done.body.card_id}/revoke`);
  assert.equal((await a.post(`/api/admin/cards/${done.body.card_id}/delete`)).status, 200);
  assert.equal(mock.store.size, 0, 'hapus kartu menghapus 4 berkas di Supabase Storage');
  assert.ok(mock.hits.some((x) => x.startsWith('GET /bucket/bkt')) && mock.hits.some((x) => x.startsWith('DELETE /object/bkt')));
  servers[servers.length - 1].kill('SIGKILL'); servers.pop(); mock.server.close();
});


test('48. kegagalan TAK TERDUGA saat menerbitkan kartu: rollback total, pesan jelas, penyebab tercatat di Logs (disamarkan), dan pulih begitu masalahnya hilang', async () => {
  const p = await applicantWithSession('Pandu Adi', 'pandu@example.com', REG_IP(20));
  await db.query('alter table card_notifications rename to card_notifications_x');   // meniru kerusakan skema di tengah penerbitan
  let r1, r2;
  try { r1 = await scan(p.c, p.token); r2 = await verifyCode(p.c, p.code); }
  finally { await db.query('alter table card_notifications_x rename to card_notifications'); }
  for (const r of [r1, r2]) { assert.equal(r.status, 500); assert.match(r.body.error, /ada kesalahan di server.*tercatat di menu Logs/); }
  assert.equal((await db.query('select count(*)::int n from access_cards where user_id=$1', [p.id])).rows[0].n, 0, 'tidak ada kartu setengah jadi');
  assert.deepEqual((await db.query("select a.status, u.status ustatus, (select used_at is null from application_sessions where application_id=a.id and token_hash=$2) unused from applications a join users u on u.id=a.user_id where a.id=$1", [p.appId, sha(p.token)])).rows[0], { status: 'reviewing', ustatus: 'pending', unused: true }, 'status & QR utuh untuk dicoba lagi');
  const log = (await db.query("select meta from activity_logs where action='card.issue_failed' order by id desc limit 1")).rows[0].meta;
  assert.equal(log.stage, 'unknown'); assert.match(log.reason, /card_notifications/, 'alasan teknis tercatat untuk admin');
  const ok = await scan(p.c, p.token); assert.equal(ok.status, 200); assert.equal(ok.body.created, true, 'pulih tanpa perlu membuat QR baru');
  const lg = (await admin.html('/admin/logs')).text; assert.ok(lg.includes('card.issue_failed') && lg.includes('card_notifications'), 'terlihat di halaman Logs Super Admin, beserta alasannya (tidak terpotong)');
});


test('49. STORAGE_DRIVER=database: kartu terbit TANPA Supabase Storage; berkas di Postgres; bertahan setelah restart; gagal di tengah → tidak ada berkas yatim; hapus kartu membersihkan', async () => {
  await startServer(3104, { STORAGE_DRIVER: 'database' });
  const fa = await applicantWithSession('Fajar Nugroho', 'fajar@example.com', REG_IP(21));
  const B = 'http://localhost:3104'; const u = new Client(B), a = new Client(B);
  await u.req('/api/auth/login', { method: 'POST', body: { email: 'fajar@example.com', password: 'password-fajar' }, headers: { 'X-Forwarded-For': REG_IP(21) } }); await a.post('/api/auth/login', ADMIN);
  const done = await u.post(`/api/scan/${fa.token}/complete`); assert.equal(done.status, 200, JSON.stringify(done.body)); assert.equal(done.body.created, true);
  const rows = (await db.query('select key, size, content_type from stored_files where key like $1 order by key', [`%${done.body.identity_id}%`])).rows;
  assert.equal(rows.length, 4, rows.map((r) => r.key).join(', ')); assert.ok(rows.every((r) => r.size > 1000), 'berkas berisi data nyata');
  assert.deepEqual(rows.map((r) => r.content_type).sort(), ['application/pdf', 'image/png', 'image/png', 'image/png']);
  const pdf = await u.buf(`/api/cards/${done.body.card_id}/pdf`); assert.equal(pdf.r.status, 200); assert.equal(pdf.buf.subarray(0, 4).toString(), '%PDF'); assert.equal((await PDFDocument.load(pdf.buf)).getPageCount(), 2);
  assert.equal(decodeQr((await u.buf(`/api/cards/${done.body.card_id}/back`)).buf)?.data.includes('/verify/'), true, 'QR di kartu dari penyimpanan database terbaca');
  const h = await a.json('/api/health?details=1'); assert.equal(h.body.ready, true, JSON.stringify(h.body.checks)); assert.equal(h.body.checks.storage.driver, 'database');
  assert.equal((await db.query("select count(*)::int n from stored_files where key like 'healthcheck/%'")).rows[0].n, 0, 'berkas uji health dibersihkan');
  // bertahan setelah restart server
  servers[servers.length - 1].kill('SIGKILL'); servers.pop(); await startServer(3104, { STORAGE_DRIVER: 'database' });
  const again = await u.buf(`/api/cards/${done.body.card_id}/pdf`); assert.equal(again.r.status, 200); assert.ok(again.buf.equals(pdf.buf), 'berkas identik setelah restart');
  // gagal di tengah penerbitan (setelah berkas ditulis) → berkas dibersihkan, lalu pulih
  const gu = await applicantWithSession('Gunawan Setiadi', 'gunawan@example.com', REG_IP(22)); const g = new Client(B);
  await g.req('/api/auth/login', { method: 'POST', body: { email: 'gunawan@example.com', password: 'password-gunawan' }, headers: { 'X-Forwarded-For': REG_IP(22) } });
  const before = (await db.query('select count(*)::int n from stored_files')).rows[0].n;
  await db.query('alter table card_notifications rename to card_notifications_x');
  let bad; try { bad = await g.post(`/api/scan/${gu.token}/complete`); } finally { await db.query('alter table card_notifications_x rename to card_notifications'); }
  assert.equal(bad.status, 500); assert.equal((await db.query('select count(*)::int n from stored_files')).rows[0].n, before, 'tidak ada berkas yatim di tabel stored_files');
  const ok = await g.post(`/api/scan/${gu.token}/complete`); assert.equal(ok.status, 200); assert.equal(ok.body.created, true);
  // hapus kartu → berkasnya ikut terhapus
  await a.post(`/api/admin/cards/${done.body.card_id}/revoke`); assert.equal((await a.post(`/api/admin/cards/${done.body.card_id}/delete`)).status, 200);
  assert.equal((await db.query('select count(*)::int n from stored_files where key like $1', [`%${done.body.identity_id}%`])).rows[0].n, 0);
  servers[servers.length - 1].kill('SIGKILL'); servers.pop();
});

test('50. STORAGE_DRIVER=database tetapi migrasi 0005 belum dijalankan: pesan jelas ke user, petunjuk tepat untuk admin (bukan kebuntuan)', async () => {
  const DB7 = DB.replace(/\/[^/?]+(\?.*)?$/, '/accessid7');   // dibuat di tes 45: hanya migrasi 0001–0003
  await startServer(3101, { DATABASE_URL: DB7, STORAGE_DRIVER: 'database' });
  const B = 'http://localhost:3101'; const adm = new Client(B), usr = new Client(B);
  assert.equal((await adm.post('/api/auth/login', ADMIN)).status, 200);
  assert.equal((await usr.req('/api/auth/register', { method: 'POST', body: { full_name: 'Putri Ayu', email: 'putri@example.com', password: 'password-putri' }, headers: { 'X-Forwarded-For': REG_IP(23) } })).status, 201);
  const appId = (await usr.json('/api/me/application', { method: 'PUT', body: APP('Putri Ayu') })).body.application.id;
  const sess = await adm.post(sessionUrl(appId)); assert.equal(sess.status, 200);
  const r = await usr.post(`/api/scan/${tokenFrom(sess.body.url)}/complete`); assert.equal(r.status, 503); assert.match(r.body.error, /penyimpanan file di server belum siap/);
  const h = await adm.json('/api/health?details=1'); assert.equal(h.body.ready, false); assert.equal(h.body.checks.storage.ok, false);
  assert.match(h.body.checks.storage.hint, /0005_stored_files\.sql/); assert.ok(h.body.checks.database.missing_tables.includes('stored_files'));
  servers[servers.length - 1].kill('SIGKILL'); servers.pop();
});
