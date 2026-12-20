import Link from 'next/link';
import { requirePage } from '@/lib/auth';
import { query } from '@/lib/db';
import { latestCardFor } from '@/lib/cards';
import { getApplicationByUser } from '@/lib/applications';
import { fmtDate } from '@/lib/format';
import { Shell, StatusPill } from '@/components/shell';
import { AutoDownload, MarkReadButton } from '@/components/client';

export const dynamic = 'force-dynamic';

const MSG: Record<string, string> = {
  submitted: 'Permohonan terkirim. Temui admin: admin akan memeriksa data bersama Anda, lalu menampilkan barcode untuk Anda pindai.',
  reviewing: 'Admin sudah menampilkan barcode. Pindai dengan kamera HP Anda (login dengan akun ini) untuk menyelesaikan verifikasi.',
  rejected: 'Permohonan Anda ditolak. Hubungi admin bila ini keliru.',
};

export default async function Dashboard() {
  const user = await requirePage('user');
  const [card, app] = await Promise.all([latestCardFor(user.id), getApplicationByUser(user.id)]);
  const notes = await query<any>(
    `select id, notification_type, created_at from card_notifications
      where recipient_id=$1 and is_read=false and notification_type in ('card_issued_user','card_revoked') order by created_at desc`, [user.id]);
  const active = card?.status === 'active';
  return (
    <Shell user={user}>
      <h1>Halo, {user.full_name}</h1>
      {notes.map((n) => (
        <div key={n.id} className={`notice ${n.notification_type === 'card_revoked' ? 'bad' : ''}`} role="status">
          <strong>{n.notification_type === 'card_revoked' ? 'Kartu Anda telah dicabut.' : 'Kartu identitas Anda telah diterbitkan.'}</strong>
          <span>{fmtDate(n.created_at)}</span>
        </div>
      ))}
      {notes.length > 0 && <MarkReadButton label="Tandai notifikasi dibaca" />}
      {active && <AutoDownload manualUrl={`/api/cards/${card!.id}/pdf`} />}
      <section className="panel">
        <h2>Status permohonan</h2>
        {!app && !card && <p>Anda belum mengisi data permohonan. <Link href="/dashboard/application">Isi data permohonan</Link></p>}
        {app && <p><StatusPill status={app.status} /></p>}
        {app && MSG[app.status] && <p>{MSG[app.status]} <Link href="/dashboard/application">Buka permohonan</Link></p>}
        {app && (app.status === 'submitted' || app.status === 'reviewing') && <p className="row"><Link className="btn primary" href="/dashboard/scan">Pindai QR dari admin</Link></p>}
        {card && (
          <p>
            Identity ID <span className="mono">{card.identity_id}</span> · <StatusPill status={card.status} /> ·{' '}
            <Link href="/dashboard/card">Buka My Identity Card</Link>
            {active && <> · <a href={`/api/cards/${card.id}/pdf`}>Download PDF</a></>}
          </p>
        )}
      </section>
    </Shell>
  );
}
