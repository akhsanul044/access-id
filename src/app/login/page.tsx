import Link from 'next/link';
import { AuthForm } from '@/components/client';

export default async function Login({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  return (
    <main className="auth">
      <h1><b>ZORCAA</b> Access ID</h1>
      <p className="lead">Masuk untuk melihat status permohonan dan kartu identitas Anda.</p>
      <AuthForm mode="login" next={next} />
      <p className="hint">Belum punya akun? <Link href={next ? `/register?next=${encodeURIComponent(next)}` : '/register'}>Daftar</Link></p>
    </main>
  );
}
