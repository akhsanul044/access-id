import Link from 'next/link';
import { isAdmin, type User } from '@/lib/auth';
import { LogoutButton } from './client';

export function Shell({ user, children, wide }: { user: User; children: React.ReactNode; wide?: boolean }) {
  const admin = isAdmin(user);
  return (
    <>
      <header className="top">
        <div className="top-in">
          <Link href={admin ? '/admin' : '/dashboard'} className="brand"><b>ZORCAA</b> Access ID</Link>
          <nav aria-label="Navigasi utama">
            {admin ? (<>
              <Link href="/admin">Dashboard</Link>
              <Link href="/admin/applications">Applications</Link>
              <Link href="/admin/users">Users</Link>
              <Link href="/admin/cards">Card Management</Link>
              {user.role === 'super_admin' && <><Link href="/admin/logs">Logs</Link><Link href="/admin/settings">Settings</Link></>}
            </>) : (<>
              <Link href="/dashboard">Dashboard</Link>
              <Link href="/dashboard/application">Permohonan</Link>
              <Link href="/dashboard/scan">Scan QR</Link>
              <Link href="/dashboard/card">My Identity Card</Link>
            </>)}
          </nav>
          <div className="who"><span>{user.full_name}</span><LogoutButton /></div>
        </div>
      </header>
      <main className={wide ? 'page wide' : 'page'}>{children}</main>
    </>
  );
}

export function StatusPill({ status }: { status: string }) {
  const label: Record<string, string> = { active: 'Active', revoked: 'Disabled', pending: 'Belum mengajukan', verified: 'Data dikonfirmasi', approved: 'Disetujui', rejected: 'Ditolak', submitted: 'Diajukan', reviewing: 'Ditinjau pemohon', confirmed: 'Dikonfirmasi', completed: 'Selesai' };
  return <span className={`pill ${status}`}>{label[status] ?? status}</span>;
}

export function CardPreview({ cardId }: { cardId: string }) {
  return (
    <div className="previews">
      <figure><img src={`/api/cards/${cardId}/front`} alt="Kartu bagian depan" width={1011} height={638} /><figcaption>Card Front Preview</figcaption></figure>
      <figure><img src={`/api/cards/${cardId}/back`} alt="Kartu bagian belakang" width={1011} height={638} /><figcaption>Card Back Preview</figcaption></figure>
    </div>
  );
}
