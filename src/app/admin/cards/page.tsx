import Link from 'next/link';
import { requirePage } from '@/lib/auth';
import { listCards } from '@/lib/cards';
import { fmtDate } from '@/lib/format';
import { Shell, StatusPill } from '@/components/shell';
import { ActionButton } from '@/components/client';

export const dynamic = 'force-dynamic';
const PAGE_SIZE = 10;

export default async function Cards({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const admin = await requirePage('admin');
  const sp = await searchParams;
  const page = Math.max(1, parseInt(sp.page ?? '1', 10) || 1);
  const { rows, total } = await listCards({ q: sp.q, status: sp.status, sort: sp.sort, page, pageSize: PAGE_SIZE });
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const href = (p: number) => {
    const u = new URLSearchParams();
    if (sp.q) u.set('q', sp.q); if (sp.status) u.set('status', sp.status); if (sp.sort) u.set('sort', sp.sort); u.set('page', String(p));
    return `/admin/cards?${u}`;
  };
  return (
    <Shell user={admin} wide>
      <h1>Card Management</h1>
      <form className="filters" method="get">
        <input name="q" defaultValue={sp.q} placeholder="Cari nama, email, atau Identity ID" aria-label="Cari" />
        <select name="status" defaultValue={sp.status ?? ''} aria-label="Filter status">
          <option value="">Semua status</option><option value="active">Active</option><option value="revoked">Disabled</option>
        </select>
        <select name="sort" defaultValue={sp.sort ?? 'desc'} aria-label="Urutkan">
          <option value="desc">Terbaru dulu</option><option value="asc">Terlama dulu</option>
        </select>
        <button className="btn primary">Terapkan</button>
      </form>
      <section className="panel flush">
        <table>
          <thead><tr><th>Nama</th><th>Identity ID</th><th>Diterbitkan</th><th>Status</th><th></th></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={5}>Tidak ada kartu yang cocok.</td></tr>}
            {rows.map((c) => (
              <tr key={c.id}>
                <td>{c.full_name}<br /><small>{c.email}</small></td>
                <td className="mono">{c.identity_id}{c.revision > 1 && <small> R{c.revision}</small>}</td>
                <td>{fmtDate(c.issued_at)}</td>
                <td><StatusPill status={c.status} /></td>
                <td className="right actions">
                  <Link className="btn ghost" href={`/admin/cards/${c.id}`}>View Card</Link>
                  <a className="btn ghost" href={`/api/cards/${c.id}/pdf`}>Download PDF</a>
                  {c.status === 'active' && <ActionButton url={`/api/admin/cards/${c.id}/revoke`} label="Revoke Card" variant="danger" confirm={`Cabut kartu ${c.identity_id}? QR akan langsung tidak berlaku.`} />}
                  {c.status === 'revoked' && <ActionButton url={`/api/admin/cards/${c.id}/delete`} label="Delete" variant="danger" confirm="Hapus kartu ini? File PDF dan gambar akan dihapus permanen." />}
                  <ActionButton url={`/api/admin/cards/${c.id}/reissue`} label="Reissue Card" confirm={`Terbitkan ulang ${c.identity_id}? Kartu aktif saat ini akan dicabut.`} />
                </td>
              </tr>))}
          </tbody>
        </table>
      </section>
      <nav className="pager" aria-label="Halaman">
        {page > 1 ? <Link href={href(page - 1)}>Sebelumnya</Link> : <span />}
        <span>Halaman {page} dari {pages} · {total} kartu</span>
        {page < pages ? <Link href={href(page + 1)}>Berikutnya</Link> : <span />}
      </nav>
    </Shell>
  );
}
