import { notFound } from 'next/navigation';
import { requirePage } from '@/lib/auth';
import { getCardWithFiles } from '@/lib/cards';
import { fmtDate } from '@/lib/format';
import { Shell, StatusPill, CardPreview } from '@/components/shell';
import { ActionButton } from '@/components/client';

export const dynamic = 'force-dynamic';

export default async function CardView({ params }: { params: Promise<{ id: string }> }) {
  const admin = await requirePage('admin');
  const card = await getCardWithFiles((await params).id);
  if (!card) notFound();
  return (
    <Shell user={admin}>
      <h1>{card.full_name}</h1>
      <CardPreview cardId={card.id} />
      <dl className="facts">
        <div><dt>Identity ID</dt><dd className="mono">{card.identity_id}{card.revision > 1 ? ` · revisi ${card.revision}` : ''}</dd></div>
        <div><dt>Card Status</dt><dd><StatusPill status={card.status} /></dd></div>
        <div><dt>Diterbitkan</dt><dd>{fmtDate(card.issued_at)}</dd></div>
        {card.revoked_at && <div><dt>Dicabut</dt><dd>{fmtDate(card.revoked_at)}</dd></div>}
      </dl>
      <p className="row">
        <a className="btn primary" href={`/api/cards/${card.id}/pdf`}>Download PDF</a>
        {card.status === 'active' && <ActionButton url={`/api/admin/cards/${card.id}/revoke`} label="Revoke Card" variant="danger" confirm="Cabut kartu ini?" />}
        {card.status === 'revoked' && <ActionButton url={`/api/admin/cards/${card.id}/delete`} label="Delete" variant="danger" redirectTo="/admin/cards" confirm="Hapus kartu ini? File PDF dan gambar akan dihapus permanen." />}
        <ActionButton url={`/api/admin/cards/${card.id}/reissue`} label="Reissue Card" confirm="Terbitkan ulang kartu ini?" />
      </p>
    </Shell>
  );
}
