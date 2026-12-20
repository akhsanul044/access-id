import Link from 'next/link';
import { requirePage } from '@/lib/auth';
import { getApplicationByUser } from '@/lib/applications';
import { Shell, StatusPill } from '@/components/shell';
import { ApplicationForm } from '@/components/flow';

export const dynamic = 'force-dynamic';
const L: [string, string][] = [['full_name', 'Nama lengkap'], ['phone', 'Telepon'], ['address', 'Alamat'], ['birth_date', 'Tanggal lahir']];

export default async function MyApplication() {
  const user = await requirePage('user');
  const app = await getApplicationByUser(user.id);
  const editable = !app || app.status === 'submitted';
  const locked = user.status === 'rejected' || user.status === 'approved';
  return (
    <Shell user={user}>
      <h1>Data Permohonan</h1>
      {app && <p><StatusPill status={app.status} /></p>}
      {editable && !locked && (<>
        <p className="lead">{app ? 'Anda dapat memperbaiki data sampai admin memulai verifikasi.' : 'Isi data dengan benar. Admin akan memeriksanya bersama Anda secara langsung.'}</p>
        <section className="panel"><ApplicationForm initial={app ?? null} label={app ? 'Simpan perubahan' : 'Kirim permohonan'} redirectTo="/dashboard/scan" /></section>
      </>)}
      {app && !editable && (
        <section className="panel"><dl className="facts stack">{L.map(([k, l]) => <div key={k}><dt>{l}</dt><dd>{(app as any)[k]}</dd></div>)}</dl></section>
      )}
      {app?.status === 'reviewing' && <p className="notice">Admin sedang memverifikasi data Anda. Perubahan data kini dilakukan oleh admin. Pindai barcode di layar admin dengan kamera HP.</p>}
      {app && (app.status === 'submitted' || app.status === 'reviewing') && <p className="row"><Link className="btn primary" href="/dashboard/scan">Pindai QR dari admin</Link></p>}
      {app?.status === 'completed' && <p className="notice ok-box">Permohonan selesai. <Link href="/dashboard/card">Buka My Identity Card</Link></p>}
      {app?.status === 'rejected' && <p className="notice bad">Permohonan ditolak. Hubungi admin.</p>}
    </Shell>
  );
}
