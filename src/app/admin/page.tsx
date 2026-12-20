import Link from 'next/link';
import { requirePage } from '@/lib/auth';
import { query } from '@/lib/db';
import { cardStats } from '@/lib/cards';
import { fmtDate } from '@/lib/format';
import { Shell, StatusPill } from '@/components/shell';
import { MarkReadButton } from '@/components/client';

export const dynamic = 'force-dynamic';

export default async function AdminHome() {
  const admin = await requirePage('admin');
  const [stats, fresh, apps] = await Promise.all([
    cardStats(),
    query<any>(
      `select n.id, c.id card_id, c.identity_id, c.status, c.issued_at, u.full_name
         from card_notifications n join access_cards c on c.id=n.card_id join users u on u.id=c.user_id
        where n.recipient_id=$1 and n.is_read=false and n.notification_type='card_issued_admin' and c.deleted_at is null
        order by c.issued_at desc limit 20`, [admin.id]),
    query<any>(`select a.id, a.full_name, a.status, a.updated_at, u.email from applications a join users u on u.id=a.user_id
                 where a.status in ('submitted','reviewing','confirmed') order by a.updated_at`),
  ]);
  return (
    <Shell user={admin} wide>
      <h1>Admin Dashboard</h1>
      <dl className="stats">
        <div><dt>Total Cards</dt><dd>{stats.total}</dd></div>
        <div><dt>Active Cards</dt><dd>{stats.active}</dd></div>
        <div><dt>Disabled Cards</dt><dd>{stats.disabled}</dd></div>
        <div><dt>Recently Issued Cards</dt><dd>{stats.recent}<small> 7 hari</small></dd></div>
      </dl>

      {fresh.length > 0 && (
        <section className="panel highlight">
          <h2>New Identity Card Issued</h2>
          <table>
            <thead><tr><th>Nama</th><th>Identity ID</th><th>Waktu terbit</th><th>Status</th><th></th></tr></thead>
            <tbody>{fresh.map((n) => (
              <tr key={n.id}>
                <td>{n.full_name}</td><td className="mono">{n.identity_id}</td><td>{fmtDate(n.issued_at)}</td>
                <td><StatusPill status={n.status} /></td>
                <td className="right"><Link href={`/admin/cards/${n.card_id}`}>Preview</Link> · <a href={`/api/cards/${n.card_id}/pdf`}>Download PDF</a></td>
              </tr>))}
            </tbody>
          </table>
          <MarkReadButton label="Tandai semua dibaca" />
        </section>
      )}

      <section className="panel">
        <h2>Permohonan berjalan ({apps.length})</h2>
        {apps.length === 0 ? <p>Tidak ada permohonan yang menunggu.</p> : (
          <table>
            <thead><tr><th>Nama</th><th>Email</th><th>Diperbarui</th><th>Status</th><th></th></tr></thead>
            <tbody>{apps.map((a) => (
              <tr key={a.id}><td>{a.full_name}</td><td>{a.email}</td><td>{fmtDate(a.updated_at)}</td><td><StatusPill status={a.status} /></td>
                <td className="right"><Link className="btn primary" href={`/admin/applications/${a.id}`}>Buka</Link></td></tr>))}
            </tbody>
          </table>
        )}
      </section>
    </Shell>
  );
}
