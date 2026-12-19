import Link from 'next/link';
import { AuthForm } from '@/components/client';

export default async function Register({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  return (
    <main className="auth">
      <h1>Daftar Access ID</h1>
      <p className="lead">Buat akun, lalu isi data permohonan. Kartu terbit otomatis setelah admin dan Anda menyelesaikan verifikasi data.</p>
      <AuthForm mode="register" next={next} />
      <p className="hint">Sudah punya akun? <Link href={next ? `/login?next=${encodeURIComponent(next)}` : '/login'}>Masuk</Link></p>
    </main>
  );
}
