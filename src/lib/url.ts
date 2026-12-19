/** URL publik aplikasi (dipakai di QR dan untuk menentukan flag Secure pada cookie). */
export function appUrl() {
  const u = process.env.APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : 'http://localhost:3000');
  return u.replace(/\/+$/, '');
}
