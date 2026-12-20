// Menguji skrip pembaruan (scripts/update-into.mjs): aman terhadap .git/.env, menghapus sisa versi lama, menolak folder salah.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const SCRIPT = path.resolve('scripts/update-into.mjs');
const sha = (f) => crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex');
const run = (...a) => spawnSync(process.execPath, [SCRIPT, ...a], { encoding: 'utf8' });
const write = (f, c) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, c); };

function oldProject() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'zorcaa-old-'));
  write(`${d}/package.json`, JSON.stringify({ name: 'zorcaa-access-id', version: '0.1' }));
  write(`${d}/.env`, 'DATABASE_URL=rahasia-jangan-disentuh\nSESSION_SECRET=abc\n');
  write(`${d}/.env.local`, 'X=1\n');
  write(`${d}/.git/HEAD`, 'ref: refs/heads/main\n'); write(`${d}/.git/objects/aa/bb`, 'objek');
  write(`${d}/node_modules/pkg/index.js`, 'module.exports=1');
  write(`${d}/src/components/shell.tsx`, '// versi lama: menu hanya Dashboard & My Identity Card');
  write(`${d}/src/lib/sisa-versi-lama.ts`, '// file ini sudah tidak ada di versi baru');
  write(`${d}/src/app/lama/page.tsx`, 'halaman lama');
  return d;
}

test('simulasi (--dry) tidak mengubah apa pun', () => {
  const d = oldProject(); const before = sha(`${d}/src/components/shell.tsx`);
  const r = run(d, '--dry'); assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /SIMULASI/); assert.equal(sha(`${d}/src/components/shell.tsx`), before);
  assert.ok(fs.existsSync(`${d}/src/lib/sisa-versi-lama.ts`)); assert.ok(!fs.existsSync(`${d}/src/lib/camera.ts`));
});

test('pembaruan: file baru masuk, sisa lama dihapus, .git/.env/.env.local/node_modules TIDAK tersentuh', () => {
  const d = oldProject(); const env = sha(`${d}/.env`), envl = sha(`${d}/.env.local`), head = sha(`${d}/.git/HEAD`), obj = sha(`${d}/.git/objects/aa/bb`), nm = sha(`${d}/node_modules/pkg/index.js`);
  const r = run(d); assert.equal(r.status, 0, r.stderr + r.stdout);
  for (const f of ['src/app/dashboard/scan/page.tsx', 'src/lib/camera.ts', 'src/lib/qr-decode.ts', 'src/app/api/health/route.ts', 'src/lib/version.ts', 'package.json', 'backend/README.md'])
    assert.equal(sha(`${d}/${f}`), sha(f), f + ' sama dengan versi baru');
  assert.ok(!fs.existsSync(`${d}/src/lib/sisa-versi-lama.ts`), 'sisa versi lama dihapus');
  assert.ok(!fs.existsSync(`${d}/src/app/lama`), 'folder kosong dibersihkan');
  assert.equal(sha(`${d}/.env`), env, '.env utuh'); assert.equal(sha(`${d}/.env.local`), envl);
  assert.equal(sha(`${d}/.git/HEAD`), head); assert.equal(sha(`${d}/.git/objects/aa/bb`), obj); assert.equal(sha(`${d}/node_modules/pkg/index.js`), nm);
  assert.match(r.stdout, /Semua file kunci/);
  const again = run(d); assert.match(again.stdout, /baru     : 0\n\s+diperbarui: 0\n\s+dihapus \(sisa versi lama\): 0/, 'dijalankan lagi = tidak ada perubahan (idempoten)');
});

test('menolak folder yang bukan proyek ini, dan folder sumber sendiri', () => {
  const other = fs.mkdtempSync(path.join(os.tmpdir(), 'bukan-proyek-')); write(`${other}/package.json`, JSON.stringify({ name: 'proyek-lain' })); write(`${other}/penting.txt`, 'jangan dihapus');
  const r = run(other); assert.notEqual(r.status, 0); assert.match(r.stderr, /bukan folder proyek/); assert.ok(fs.existsSync(`${other}/penting.txt`));
  const self = run(path.resolve('.')); assert.notEqual(self.status, 0);
  assert.notEqual(run(path.join(os.tmpdir(), 'tidak-ada-folder-ini')).status, 0);
  assert.notEqual(run().status, 0);
});
