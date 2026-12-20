import Link from 'next/link';
import { requirePage } from '@/lib/auth';
import { getApplicationByUser } from '@/lib/applications';
import { Shell } from '@/components/shell';
import { UserScanner } from '@/components/flow';

export const dynamic = 'force-dynamic';

export default async function ScanPage() {
  const user = await requirePage('user');
  const app = await getApplicationByUser(user.id);
  return (
    <Shell user={user}>
      <h1>Pindai QR dari admin</h1>
      {!app ? (
        <p className="notice">Isi data permohonan terlebih dahulu. <Link href="/dashboard/application">Isi data permohonan</Link></p>
      ) : app.status === 'rejected' ? (
        <p className="notice bad">Permohonan Anda ditolak. Hubungi admin bila ini keliru.</p>
      ) : (<>
        <p className="lead">Kamera terbuka otomatis. Admin memeriksa data Anda lebih dulu; setelah barcode muncul di layar admin, arahkan kamera ke QR tersebut dan verifikasi selesai.</p>
        <UserScanner initial={{ full_name: app.full_name, phone: app.phone, address: app.address, birth_date: app.birth_date, status: app.status, version: app.version }} />
      </>)}
    </Shell>
  );
}
