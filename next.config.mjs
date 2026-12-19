// Mode dev: Next 16 memblokir file JS bila halaman dibuka dari alamat selain localhost (mis. HP lewat IP LAN).
// Host dari APP_URL diizinkan otomatis agar uji dari HP berfungsi. Tidak berpengaruh di produksi.
const appHost = (() => { try { return new URL(process.env.APP_URL || '').hostname; } catch { return ''; } })();
const devOrigins = appHost && !['localhost', '127.0.0.1'].includes(appHost) ? [appHost] : [];

/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: ['@napi-rs/canvas', 'pg'],
  // Font & logo dibaca saat runtime oleh fungsi serverless Vercel — harus ikut dibundel.
  outputFileTracingIncludes: { '/api/**/*': ['./assets/**/*'] },
  poweredByHeader: false,
  allowedDevOrigins: devOrigins,
  agentRules: false,                       // jangan membuat AGENTS.md di folder proyek
  experimental: { agentUpgrade: false },
  async headers() {
    const prod = process.env.NODE_ENV === 'production';
    return [{
      source: '/:path*',
      headers: [
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=()' },
        ...(prod ? [
          { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
          { key: 'Content-Security-Policy', value: "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'" },
        ] : []),
      ],
    }];
  },
};
export default nextConfig;
