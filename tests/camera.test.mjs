// Uji perilaku pemindai kamera user dengan browser tiruan (jsdom) dan kamera tiruan (getUserMedia).
// Komponen asli (src/components/flow.tsx) di-bundle apa adanya; hanya pembaca QR dan router yang diganti stub.
import { test, before, beforeEach, afterEach, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { JSDOM } from 'jsdom';
import * as esbuild from 'esbuild';

// DOM tiruan harus ada SEBELUM react-dom dimuat (React mendeteksi dukungan event 'input' saat modul dimuat).
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://access-id.test/', pretendToBeVisual: true });
const w = dom.window;
for (const k of ['window', 'document', 'HTMLElement', 'Node', 'Event', 'MouseEvent', 'KeyboardEvent', 'getComputedStyle', 'localStorage', 'FormData', 'HTMLInputElement', 'HTMLFormElement'])
  Object.defineProperty(globalThis, k, { value: k === 'window' ? w : k === 'document' ? w.document : w[k], configurable: true, writable: true });
Object.defineProperty(globalThis, 'navigator', { value: w.navigator, configurable: true });
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
w.HTMLMediaElement.prototype.play = () => Promise.resolve();
Object.defineProperty(w.HTMLVideoElement.prototype, 'videoWidth', { get: () => 640, configurable: true });
Object.defineProperty(w.HTMLVideoElement.prototype, 'videoHeight', { get: () => 480, configurable: true });
w.HTMLCanvasElement.prototype.getContext = () => ({ drawImage() {}, getImageData: (x, y, ww, hh) => ({ data: new Uint8ClampedArray(ww * hh * 4) }) });
const React = (await import('react')).default; const { act } = await import('react');
const { createRoot } = await import('react-dom/client');

let mod;
const TOK_A = 'A'.repeat(21) + 'b_-' + '9'.repeat(19), TOK_B = 'B'.repeat(21) + 'c_-' + '8'.repeat(19);
const APP = { full_name: 'Rina Wulandari', phone: '081234567890', address: 'Jl. Melati No. 5, Kediri', birth_date: '1995-04-12', status: 'submitted' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tick = (ms) => act(async () => { await sleep(ms); });
const text = () => document.body.textContent.replace(/\s+/g, ' ');
const button = (label) => [...document.querySelectorAll('button')].find((b) => b.textContent.startsWith(label));
const click = (el) => act(async () => { el.click(); });

before(async () => {
  fs.mkdirSync('.cache', { recursive: true });
  await esbuild.build({
    entryPoints: ['src/components/flow.tsx'], outfile: '.cache/flow.bundle.mjs', bundle: true, format: 'esm', platform: 'node',
    jsx: 'automatic', external: ['react', 'react-dom', 'react/jsx-runtime', 'react-dom/client'], logLevel: 'silent',
    plugins: [{ name: 'stubs', setup(b) {
      b.onResolve({ filter: /^@\/lib\/qr-decode$/ }, () => ({ path: path.resolve('tests/stubs/qr-decode.mjs') }));
      b.onResolve({ filter: /^next\/navigation$/ }, () => ({ path: path.resolve('tests/stubs/next-navigation.mjs') }));
      b.onResolve({ filter: /^@\// }, (a) => {
        const base = path.resolve('src', a.path.slice(2));
        for (const ext of ['.ts', '.tsx']) if (fs.existsSync(base + ext)) return { path: base + ext };
      });
    } }],
  });
  mod = await import(path.resolve('.cache/flow.bundle.mjs') + '?v=' + Date.now());
});

let gum, fetchCalls, appStatus, postResponse, postDelay, verifyResponse, netFail;
beforeEach(() => {
  w.localStorage.clear(); globalThis.__qrResult = null; globalThis.__decodeCalls = 0; globalThis.__caps = {}; globalThis.__applied = []; delete w.BarcodeDetector; globalThis.__pushed = []; appStatus = 'submitted'; postDelay = 0; netFail = false; verifyResponse = () => ({ status: 200, body: { ok: true, created: true, card_id: 'card-m', identity_id: 'ZID000077' } }); postResponse = () => ({ status: 200, body: { ok: true, created: true, card_id: 'card-1', identity_id: 'ZID000009' } });
  Object.defineProperty(w, 'isSecureContext', { value: true, configurable: true, writable: true });
  Object.defineProperty(document, 'hidden', { value: false, configurable: true });
  gum = { calls: [], streams: [], errors: [] };
  Object.defineProperty(w.navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: async (c) => {
    gum.calls.push(c);
    if (gum.errors.length) throw gum.errors.shift();
    const tracks = [{ stopped: false, stop() { this.stopped = true; }, getCapabilities: () => globalThis.__caps, applyConstraints: async (c) => { globalThis.__applied.push(c); } }];
    const s = { getTracks: () => tracks, getVideoTracks: () => tracks, tracks }; gum.streams.push(s); return s;
  } } });
  fetchCalls = [];
  globalThis.fetch = async (url, opts = {}) => {
    url = String(url); const method = opts.method || 'GET'; fetchCalls.push({ url, method, body: opts.body });
    let r = { status: 200, body: {} };
    if (url === '/api/me/application' && method === 'GET') r = { status: 200, body: { application: { ...APP, status: appStatus } } };
    else if (/^\/api\/scan\/.+\/complete$/.test(url)) { if (netFail) throw new TypeError('Failed to fetch'); if (postDelay) await sleep(postDelay); r = postResponse(url); }
    else if (url === '/api/me/application/verify-code') r = verifyResponse(JSON.parse(opts.body));
    else if (url === '/api/me/application' && method === 'PUT') r = { status: 200, body: { ok: true, application: APP } };
    return new Response(JSON.stringify(r.body), { status: r.status, headers: { 'content-type': 'application/json' } });
  };
});

after(() => { w.close(); });   // hentikan timer jsdom agar proses uji bisa berakhir

let mounted = [];
afterEach(async () => { for (const m of mounted) { await act(async () => m.root.unmount()); m.el.remove(); } mounted = []; });
async function mount(Component, props) {
  const el = document.createElement('div'); document.body.appendChild(el); const root = createRoot(el);
  await act(async () => { root.render(React.createElement(Component, props)); });
  const m = { el, root }; mounted.push(m); return m;
}
const mountScanner = (props = {}) => mount(mod.UserScanner, { initial: APP, ...props });
const mountReading = (props = {}) => { appStatus = 'reviewing'; return mount(mod.UserScanner, { initial: { ...APP, status: 'reviewing' }, ...props }); };   // admin sudah membuat barcode → pemindaian aktif
const posts = () => fetchCalls.filter((c) => c.method === 'POST' && c.url.includes('/complete'));

test('kamera terbuka OTOMATIS saat halaman dimuat (tanpa klik), memakai kamera belakang; data pemohon tampil', async () => {
  await mountScanner(); await tick(60);
  assert.equal(gum.calls.length, 1, 'getUserMedia dipanggil sekali tanpa interaksi pengguna');
  assert.equal(gum.calls[0].video.facingMode.ideal, 'environment');
  assert.equal(gum.calls[0].audio, false);
  assert.ok(text().includes('Menunggu admin memeriksa data Anda'));
  for (const s of ['Rina Wulandari', '081234567890', 'Jl. Melati No. 5, Kediri', '1995-04-12', 'Ubah data', 'Balik kamera (belakang)', 'Matikan kamera']) assert.ok(text().includes(s), s);
  assert.ok(document.querySelector('video').srcObject, 'aliran kamera terpasang ke <video>');
});

test('balik kamera depan/belakang: aliran lama dihentikan, aliran baru memakai arah lain, pilihan diingat', async () => {
  await mountScanner(); await tick(60);
  await click(button('Balik kamera')); await tick(60);
  assert.equal(gum.calls.length, 2); assert.equal(gum.calls[1].video.facingMode.ideal, 'user');
  assert.equal(gum.streams[0].tracks[0].stopped, true, 'kamera belakang dimatikan');
  assert.equal(w.localStorage.getItem('zorcaa.camera'), 'user');
  assert.ok(text().includes('Balik kamera (depan)'));
  await click(button('Balik kamera')); await tick(60);
  assert.equal(gum.calls[2].video.facingMode.ideal, 'environment'); assert.equal(gum.streams[1].tracks[0].stopped, true);
  assert.equal(w.localStorage.getItem('zorcaa.camera'), 'environment');
});

test('pilihan kamera terakhir diingat saat halaman dibuka lagi', async () => {
  w.localStorage.setItem('zorcaa.camera', 'user');
  await mountScanner(); await tick(60);
  assert.equal(gum.calls[0].video.facingMode.ideal, 'user');
});

test('perangkat tanpa kamera belakang (laptop): mengulang dengan batasan longgar', async () => {
  gum.errors.push({ name: 'OverconstrainedError' });
  await mountScanner(); await tick(60);
  assert.equal(gum.calls.length, 2); assert.deepEqual(gum.calls[1], { video: true, audio: false });
  assert.ok(document.querySelector('video').srcObject);
});

test('QR terbaca → verifikasi dikirim SEKALI (meski terbaca terus-menerus) → berhasil, kamera dimatikan', async () => {
  globalThis.__qrResult = () => `https://access-id.vercel.app/scan/${TOK_A}`;
  await mountReading(); await tick(900);
  assert.equal(posts().length, 1, 'tidak mengirim ganda');
  assert.equal(posts()[0].url, `/api/scan/${TOK_A}/complete`);
  assert.ok(text().includes('Verifikasi berhasil') && text().includes('ZID000009'));
  assert.equal(gum.streams[0].tracks[0].stopped, true, 'kamera mati setelah berhasil');
});

test('QR milik akun lain/kedaluwarsa → pesan jelas, kamera TETAP menyala, token sama tidak dikirim ulang, QR benar tetap bisa dipindai', async () => {
  postResponse = (url) => url.includes(TOK_A) ? { status: 403, body: { error: 'QR ini bukan untuk akun Anda' } } : { status: 200, body: { ok: true, created: true, card_id: 'c2', identity_id: 'ZID000010' } };
  globalThis.__qrResult = () => `https://x.test/scan/${TOK_A}`;
  await mountReading(); await tick(900);
  assert.ok(text().includes('QR ini bukan untuk akun Anda'));
  assert.equal(posts().length, 1, 'token salah yang sama tidak dikirim berulang');
  assert.equal(gum.streams[0].tracks[0].stopped, false, 'kamera masih menyala');
  globalThis.__qrResult = () => `https://x.test/scan/${TOK_B}`;
  await tick(700);
  assert.equal(posts().length, 2); assert.equal(posts()[1].url, `/api/scan/${TOK_B}/complete`);
  assert.ok(text().includes('ZID000010'));
});

test('izin kamera ditolak → pesan petunjuk + tombol "Buka kamera" yang benar-benar mencoba lagi', async () => {
  gum.errors.push({ name: 'NotAllowedError' });
  await mountScanner(); await tick(60);
  assert.ok(text().includes('Izin kamera ditolak')); assert.equal(gum.calls.length, 1);
  await click(button('Buka kamera')); await tick(60);
  assert.equal(gum.calls.length, 2, 'dicoba ulang');
  assert.ok(!text().includes('Izin kamera ditolak')); assert.ok(document.querySelector('video').srcObject);
});

test('kamera tidak ditemukan / dipakai aplikasi lain → pesan sesuai', async () => {
  gum.errors.push({ name: 'NotFoundError' }); await mountScanner(); await tick(60);
  assert.ok(text().includes('Kamera tidak ditemukan'));
  gum.errors.push({ name: 'NotReadableError' }); await click(button('Buka kamera')); await tick(60);
  assert.ok(text().includes('dipakai aplikasi lain'));
});

test('halaman bukan HTTPS → kamera tidak dicoba, pesan menjelaskan HTTPS', async () => {
  Object.defineProperty(w, 'isSecureContext', { value: false, configurable: true, writable: true });
  await mountScanner(); await tick(60);
  assert.equal(gum.calls.length, 0); assert.ok(text().includes('HTTPS'));
});

test('tab disembunyikan → kamera dimatikan; tab terlihat lagi → menyala lagi', async () => {
  await mountScanner(); await tick(60);
  Object.defineProperty(document, 'hidden', { value: true, configurable: true }); await act(async () => { document.dispatchEvent(new w.Event('visibilitychange')); }); await tick(30);
  assert.equal(gum.streams[0].tracks[0].stopped, true, 'dimatikan saat tab tersembunyi');
  Object.defineProperty(document, 'hidden', { value: false, configurable: true }); await act(async () => { document.dispatchEvent(new w.Event('visibilitychange')); }); await tick(60);
  assert.equal(gum.calls.length, 2); assert.equal(gum.streams[1].tracks[0].stopped, false);
});

test('tidak ada aktivitas melewati batas → kamera dimatikan otomatis dan bisa dibuka lagi', async () => {
  await mountScanner({ idleMs: 250 }); await tick(60);
  assert.equal(gum.streams[0].tracks[0].stopped, false);
  await tick(450);
  assert.equal(gum.streams[0].tracks[0].stopped, true); assert.ok(text().includes('tidak ada aktivitas'));
  await click(button('Buka kamera')); await tick(60);
  assert.equal(gum.calls.length, 2); assert.equal(gum.streams[1].tracks[0].stopped, false);
});

test('status dari server diperbarui otomatis (admin mulai verifikasi → "Barcode siap"); data hasil edit admin ikut tampil', async () => {
  await mountScanner({ pollMs: 100 }); await tick(60);
  assert.ok(text().includes('Menunggu admin'));
  appStatus = 'reviewing'; await tick(260);
  assert.ok(text().includes('Barcode siap. Arahkan kamera'));
  assert.ok(!text().includes('Ubah data'), 'setelah verifikasi dimulai, user tidak bisa mengubah data');
});

test('kolom tempel tautan: token sah dikirim; teks lain ditolak tanpa memanggil server', async () => {
  await mountScanner(); await tick(60);
  const input = document.querySelector('input[aria-label^="Tautan"]');
  const setVal = (v) => act(async () => { Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype, 'value').set.call(input, v); input.dispatchEvent(new w.Event('input', { bubbles: true })); });
  const submit = () => act(async () => { input.form.dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true })); });
  await setVal('halo dunia'); await submit();
  assert.ok(text().includes('Tautan/kode tidak dikenali')); assert.equal(posts().length, 0);
  await setVal(`https://access-id.vercel.app/scan/${TOK_B}`); await submit(); await tick(60);
  assert.equal(posts().length, 1); assert.equal(posts()[0].url, `/api/scan/${TOK_B}/complete`);
});

test('keluar dari halaman → semua aliran kamera dihentikan (lampu kamera mati)', async () => {
  const m = await mountScanner(); await tick(60);
  await act(async () => m.root.unmount()); mounted = []; m.el.remove();
  assert.equal(gum.streams[0].tracks[0].stopped, true);
});

test('form permohonan user: setelah tersimpan langsung dialihkan ke layar pindai; form admin tidak dialihkan', async () => {
  const submitForm = async () => { const f = document.querySelector('form'); await act(async () => { f.dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true })); }); await tick(60); };
  await mount(mod.ApplicationForm, { initial: null, redirectTo: '/dashboard/scan' });
  for (const [n, v] of [['full_name', 'Rina Wulandari'], ['phone', '081234567890'], ['address', 'Jl. Melati 5'], ['birth_date', '1995-04-12']]) document.querySelector(`[name=${n}]`).value = v;
  await submitForm();
  assert.deepEqual(globalThis.__pushed, ['/dashboard/scan']);
  mounted.forEach((m) => m.el.remove()); globalThis.__pushed = [];
  await mount(mod.ApplicationForm, { initial: APP, endpoint: '/api/admin/applications/x/edit', method: 'POST' });
  await submitForm();
  assert.deepEqual(globalThis.__pushed, [], 'admin tetap di halamannya');
});

test('render pertama sama di server dan browser meski pilihan kamera tersimpan "depan" (anti galat hidrasi React #418)', async () => {
  const { renderToString } = await import('react-dom/server');
  w.localStorage.setItem('zorcaa.camera', 'user');
  const html = renderToString(React.createElement(mod.UserScanner, { initial: APP })).replace(/<!-- -->/g, '');
  assert.ok(html.includes('Balik kamera (belakang)'), 'render awal tidak boleh membaca localStorage');
  await mountScanner(); await tick(60);
  assert.equal(gum.calls.length, 1, 'kamera menyala SEKALI, langsung dengan arah tersimpan');
  assert.equal(gum.calls[0].video.facingMode.ideal, 'user');
  assert.ok(text().includes('Balik kamera (depan)'));
});


test('server menjawab galat (500) → TIDAK dikirim ulang otomatis, pesan tetap terbaca, tombol "Coba lagi" mengirim ulang', async () => {
  postResponse = () => ({ status: 503, body: { error: 'Kartu belum bisa diterbitkan karena penyimpanan file di server belum siap.' } });
  globalThis.__qrResult = () => `https://x.test/scan/${TOK_A}`;
  await mountReading(); await tick(700);
  assert.ok(text().includes('penyimpanan file di server belum siap'), 'pesan galat terbaca (tidak tertimpa "Memverifikasi…")');
  await tick(1500);   // kamera masih melihat QR yang sama; sebelumnya dikirim ulang tanpa henti
  assert.equal(posts().length, 1, 'tidak ada kirim-ulang otomatis setelah galat server');
  assert.ok(text().includes('Coba lagi'));
  postResponse = () => ({ status: 200, body: { ok: true, created: true, card_id: 'c9', identity_id: 'ZID000099' } });
  await click(button('Coba lagi')); await tick(100);
  assert.equal(posts().length, 2); assert.ok(text().includes('ZID000099'), 'berhasil setelah diperbaiki');
});

test('selama penerbitan berjalan tampil progres jelas; kamera tidak mengirim permintaan ganda', async () => {
  postDelay = 600; globalThis.__qrResult = () => `https://x.test/scan/${TOK_A}`;
  await mountReading(); await tick(350);
  assert.ok(text().includes('Menerbitkan kartu') && text().includes('Jangan tutup halaman'), 'progres tampil');
  await tick(400); assert.equal(posts().length, 1, 'satu permintaan saja selama masih berjalan');
  await tick(500); assert.ok(text().includes('Verifikasi berhasil'));
});

test('jaringan putus (tanpa jawaban server) → pesan tampil, tanpa tombol "Coba lagi" palsu', async () => {
  netFail = true; globalThis.__qrResult = () => `https://x.test/scan/${TOK_A}`;
  await mountReading(); await tick(600);
  assert.ok(text().includes('Failed to fetch')); assert.ok(!text().includes('Coba lagi'), 'galat jaringan dicoba ulang otomatis setelah jeda, bukan lewat tombol');
});

test('kode manual: diketik huruf kecil/spasi dinormalisasi di server; salah → sisa percobaan; benar → berhasil; kamera tidak terganggu', async () => {
  verifyResponse = (b) => b.code === 'K7QD-9XMA' ? { status: 200, body: { ok: true, created: true, card_id: 'cm', identity_id: 'ZID000055' } } : { status: 400, body: { error: 'Kode salah. Sisa percobaan: 4.' } };
  await mountScanner(); await tick(60);
  const input = document.querySelector('input[aria-label^="Kode verifikasi"]');
  const type = (v) => act(async () => { Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype, 'value').set.call(input, v); input.dispatchEvent(new w.Event('input', { bubbles: true })); });
  const submit = () => act(async () => { input.form.dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true })); });
  await type('aaaa-bbbb'); assert.equal(input.value, 'AAAA-BBBB', 'otomatis huruf besar');
  await submit(); await tick(60);
  assert.ok(text().includes('Kode salah. Sisa percobaan: 4.')); assert.equal(gum.streams[0].tracks[0].stopped, false, 'kamera tetap menyala setelah salah ketik');
  const verifyCalls = () => fetchCalls.filter((c) => c.url === '/api/me/application/verify-code');
  assert.equal(verifyCalls().length, 1); assert.deepEqual(JSON.parse(verifyCalls()[0].body), { code: 'AAAA-BBBB' });
  await type('K7QD-9XMA'); await submit(); await tick(80);
  assert.ok(text().includes('Verifikasi berhasil') && text().includes('ZID000055'));
  assert.equal(gum.streams[0].tracks[0].stopped, true, 'kamera dimatikan setelah berhasil');
});

test('panel kode manual selalu tampil di layar pindai user (bagian "Atau ketik kode verifikasi")', async () => {
  await mountScanner(); await tick(60);
  for (const t of ['Atau ketik kode verifikasi', 'contoh K7QD-9XMA', 'Verifikasi', 'Atau tempel tautan dari admin']) assert.ok(text().includes(t), t);
});


test('status "diajukan" (admin belum membuat barcode): kamera terbuka tetapi TIDAK memindai; begitu barcode siap, mulai memindai dan membaca', async () => {
  globalThis.__qrResult = () => `https://x.test/scan/${TOK_A}`;
  await mountScanner({ pollMs: 100 }); await tick(700);
  assert.equal(gum.calls.length, 1); assert.equal(globalThis.__decodeCalls, 0, 'selama menunggu admin tidak ada pemrosesan bingkai (hemat CPU/baterai)');
  assert.equal(posts().length, 0);
  appStatus = 'reviewing'; await tick(300);   // satu blok act menerapkan pembaruan status dari polling…
  await tick(700);                              // …blok berikutnya memberi waktu pemindai berjalan
  assert.ok(globalThis.__decodeCalls > 0, 'mulai memindai setelah status berubah'); assert.equal(posts().length, 1); assert.equal(posts()[0].url, `/api/scan/${TOK_A}/complete`);
});

test('status basi: bila polling gagal berulang kali, pemindaian tetap berjalan (jangan sampai QR terlewat karena jaringan)', async () => {
  globalThis.__qrResult = () => `https://x.test/scan/${TOK_A}`;
  const realFetch = globalThis.fetch; globalThis.fetch = async (url, o) => { if (String(url) === '/api/me/application' && (o?.method || 'GET') === 'GET') throw new TypeError('Failed to fetch'); return realFetch(url, o); };
  await mountScanner({ pollMs: 80 }); await tick(500); await tick(900);
  assert.ok(globalThis.__decodeCalls > 0 && posts().length === 1, `decode=${globalThis.__decodeCalls}, post=${posts().length}`);
});

test('detektor bawaan browser (BarcodeDetector): dipakai bila ada; decoder JS tidak dijalankan saat detektor langsung menemukan QR', async () => {
  const calls = []; w.BarcodeDetector = class { static async getSupportedFormats() { return ['qr_code', 'ean_13']; } constructor(o) { calls.push(o); } async detect() { return [{ rawValue: `https://x.test/scan/${TOK_B}` }]; } };
  await mountReading(); await tick(700);
  assert.deepEqual(calls[0], { formats: ['qr_code'] }); assert.equal(posts().length, 1); assert.equal(posts()[0].url, `/api/scan/${TOK_B}/complete`);
  assert.equal(globalThis.__decodeCalls, 0, 'decoder JS tidak terpakai (hemat CPU)');
});

test('detektor bawaan tidak menemukan apa pun → decoder JS tetap jadi cadangan (tiap 4 bingkai); detektor yang melempar galat → decoder JS tiap bingkai', async () => {
  w.BarcodeDetector = class { static async getSupportedFormats() { return ['qr_code']; } async detect() { return []; } };
  globalThis.__qrResult = () => `https://x.test/scan/${TOK_A}`;
  await mountReading(); await tick(1700);
  assert.equal(posts().length, 1, 'cadangan decoder JS menemukan QR walau detektor bawaan diam'); assert.ok(globalThis.__decodeCalls >= 1 && globalThis.__decodeCalls <= 3, 'cadangan hanya sesekali: ' + globalThis.__decodeCalls);
  // detektor yang rusak
  for (const m of mounted) { await act(async () => m.root.unmount()); m.el.remove(); } mounted = []; fetchCalls.length = 0; globalThis.__decodeCalls = 0;
  w.BarcodeDetector = class { static async getSupportedFormats() { return ['qr_code']; } async detect() { throw new Error('layanan tidak tersedia'); } };
  await mountReading(); await tick(700);
  assert.equal(posts().length, 1, 'beralih ke decoder JS'); assert.ok(globalThis.__decodeCalls >= 1);
});

test('detektor bawaan tanpa format qr_code / API tidak ada → langsung memakai decoder JS', async () => {
  w.BarcodeDetector = class { static async getSupportedFormats() { return ['ean_13']; } async detect() { return [{ rawValue: 'x' }]; } };
  globalThis.__qrResult = () => `https://x.test/scan/${TOK_A}`;
  await mountReading(); await tick(700);
  assert.equal(posts().length, 1); assert.ok(globalThis.__decodeCalls >= 1);
});

test('fokus kontinu diminta bila kamera mendukung; tidak mengganggu bila tidak didukung', async () => {
  globalThis.__caps = { focusMode: ['manual', 'continuous'] };
  await mountScanner(); await tick(80);
  assert.deepEqual(globalThis.__applied, [{ advanced: [{ focusMode: 'continuous' }] }]);
  for (const m of mounted) { await act(async () => m.root.unmount()); m.el.remove(); } mounted = []; globalThis.__applied = []; globalThis.__caps = {};
  await mountScanner(); await tick(80);
  assert.deepEqual(globalThis.__applied, [], 'tanpa dukungan fokus → tidak diminta'); assert.ok(document.querySelector('video').srcObject, 'kamera tetap menyala');
});
