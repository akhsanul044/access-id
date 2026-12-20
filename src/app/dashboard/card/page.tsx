import { requirePage } from '@/lib/auth';
import { latestCardFor } from '@/lib/cards';
import { fmtDate } from '@/lib/format';
import { Shell, StatusPill, CardPreview } from '@/components/shell';

export const dynamic = 'force-dynamic';

export default async function MyCard() {
  const user = await requirePage('user');
  const card = await latestCardFor(user.id);
  return (
    <Shell user={user}>
      <h1>My Identity Card</h1>
      {!card ? (
        <p className="panel">Kartu belum diterbitkan. Kartu muncul di sini otomatis setelah admin menyetujui akun Anda.</p>
      ) : (<>
        <CardPreview cardId={card.id} />
        <dl className="facts">
          <div><dt>Identity ID</dt><dd className="mono">{card.identity_id}</dd></div>
          <div><dt>Card Status</dt><dd><StatusPill status={card.status} /></dd></div>
          <div><dt>Issued Date</dt><dd>{fmtDate(card.issued_at)}</dd></div>
        </dl>
        {card.status === 'active' ? (
          <p className="row">
            <a className="btn primary" href={`/api/cards/${card.id}/pdf`}>Download PDF</a>
            <a className="btn ghost" href={`/api/cards/${card.id}/qr`}>Download QR Code</a>
          </p>
        ) : <p className="notice bad">Kartu ini sudah dicabut dan tidak dapat diunduh. Hubungi admin untuk penerbitan ulang.</p>}
      </>)}
    </Shell>
  );
}
