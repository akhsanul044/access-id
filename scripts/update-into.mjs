// Menyalin versi proyek ini KE folder proyek lama Anda, dengan aman:
//   node scripts/update-into.mjs "D:\path\ke\folder-proyek-lama" [--dry]
// - File baru/berubah disalin; file lama yang sudah tidak ada di versi ini dihapus (agar tidak ada sisa versi lama).
// - TIDAK menyentuh: .git, .env, .env.local, node_modules, .next, .vercel (rahasia dan riwayat Git Anda aman).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const dry = args.includes('--dry');
const targetArg = args.find((a) => !a.startsWith('--'));
if (!targetArg) { console.error('Pemakaian: node scripts/update-into.mjs "<folder proyek lama>" [--dry]'); process.exit(1); }
const DST = path.resolve(targetArg);

if (DST === SRC) { console.error('Folder tujuan sama dengan folder sumber. Isi dengan folder proyek LAMA Anda.'); process.exit(1); }
const pj = path.join(DST, 'package.json');
if (!fs.existsSync(pj) || JSON.parse(fs.readFileSync(pj, 'utf8')).name !== 'zorcaa-access-id') {
  console.error(`"${DST}" bukan folder proyek zorcaa-access-id (package.json tidak cocok). Dibatalkan agar tidak menimpa folder yang salah.`); process.exit(1);
}

const PROTECTED = new Set(['.git', '.env', '.env.local', '.env.bak', '.env.local.bak', 'node_modules', '.next', '.vercel', '.cache']);
const isProtected = (rel) => { const top = rel.split(path.sep)[0]; return PROTECTED.has(top) || /^\.env\..*\.local$/.test(top); };
const walk = (root) => { const out = []; (function rec(dir) { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const full = path.join(dir, e.name), rel = path.relative(root, full); if (isProtected(rel)) continue; if (e.isDirectory()) rec(full); else out.push(rel); } })(root); return out; };
const hash = (f) => crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex');

const srcFiles = walk(SRC), dstFiles = walk(DST), srcSet = new Set(srcFiles);
const added = [], updated = [], removed = dstFiles.filter((f) => !srcSet.has(f));
for (const rel of srcFiles) {
  const to = path.join(DST, rel);
  if (!fs.existsSync(to)) added.push(rel); else if (hash(path.join(SRC, rel)) !== hash(to)) updated.push(rel);
}
console.log(`${dry ? '[SIMULASI] ' : ''}Sumber : ${SRC}\n${dry ? '[SIMULASI] ' : ''}Tujuan : ${DST}\n`);
console.log(`  baru     : ${added.length}\n  diperbarui: ${updated.length}\n  dihapus (sisa versi lama): ${removed.length}\n  tidak berubah: ${srcFiles.length - added.length - updated.length}`);
for (const [label, list] of [['BARU', added], ['DIHAPUS', removed]]) if (list.length) { console.log(`\n${label}:`); list.slice(0, 40).forEach((f) => console.log('   ' + f)); if (list.length > 40) console.log(`   … +${list.length - 40} lagi`); }
if (dry) { console.log('\nSimulasi saja — tidak ada yang diubah. Jalankan tanpa --dry untuk menerapkan.'); process.exit(0); }

for (const rel of [...added, ...updated]) { const to = path.join(DST, rel); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(path.join(SRC, rel), to); }
for (const rel of removed) fs.rmSync(path.join(DST, rel), { force: true });
for (const rel of removed) { let d = path.dirname(path.join(DST, rel)); while (d !== DST && fs.existsSync(d) && fs.readdirSync(d).length === 0) { fs.rmdirSync(d); d = path.dirname(d); } }

const must = ['src/app/dashboard/scan/page.tsx', 'src/lib/camera.ts', 'src/lib/qr-decode.ts', 'src/app/api/health/route.ts', 'src/lib/version.ts', 'src/lib/manual-code.ts', 'src/lib/qr-native.ts', 'supabase/migrations/0004_manual_code.sql', 'supabase/migrations/0005_stored_files.sql'];
const missing = must.filter((f) => !fs.existsSync(path.join(DST, f)));
console.log(missing.length ? `\n✗ MASIH ADA YANG HILANG: ${missing.join(', ')}` : '\n✓ Semua file kunci (kamera otomatis, health, versi) sudah ada di folder tujuan.');
console.log('\nLangkah berikutnya, di folder tujuan:\n  npm install\n  npm run doctor\n  git add -A\n  git commit -m "pembaruan kamera otomatis"\n  git push');
process.exit(missing.length ? 1 : 0);
