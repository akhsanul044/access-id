import { redirect } from 'next/navigation';
import { currentUser, isAdmin } from '@/lib/auth';
import { Shell } from '@/components/shell';
import { ScanComplete } from '@/components/flow';

export const dynamic = 'force-dynamic';
export const metadata = { robots: { index: false } };

export default async function Scan({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const user = await currentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/scan/${token}`)}`);
  return (
    <Shell user={user}>
      <h1>Verifikasi permohonan</h1>
      {isAdmin(user) ? <p className="notice bad">QR ini untuk pemohon. Masuk dengan akun pemohon di HP-nya.</p> : <ScanComplete token={token} />}
    </Shell>
  );
}
