import './load-env.mjs';
import pg from 'pg';
import bcrypt from 'bcryptjs';

const { DATABASE_URL, SEED_ADMIN_EMAIL: email, SEED_ADMIN_PASSWORD: pass, SEED_ADMIN_NAME: name = 'Super Admin' } = process.env;
if (!DATABASE_URL || !email || !pass) { console.error('Isi DATABASE_URL, SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD'); process.exit(1); }
if (pass.length < 10) { console.error('SEED_ADMIN_PASSWORD minimal 10 karakter'); process.exit(1); }
const u = new URL(DATABASE_URL); u.searchParams.delete('sslmode');
const local = ['localhost', '127.0.0.1'].includes(u.hostname) || DATABASE_URL.includes('host=/');
const client = new pg.Client({ connectionString: u.toString(), ssl: local ? undefined : { rejectUnauthorized: false } });
await client.connect();
const hash = await bcrypt.hash(pass, 12);
await client.query(
  `insert into users (full_name, email, password_hash, role, status, verified_at, approved_at)
   values ($1, lower($2), $3, 'super_admin', 'approved', now(), now())
   on conflict ((lower(email))) do update set role='super_admin', password_hash=excluded.password_hash`,
  [name, email, hash],
);
console.log('Super Admin siap:', email.toLowerCase());
await client.end();
