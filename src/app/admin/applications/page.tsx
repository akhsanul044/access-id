import Link from 'next/link';
import { requirePage } from '@/lib/auth';
import { listApplications } from '@/lib/applications';
import { fmtDate } from '@/lib/format';
import { Shell, StatusPill } from '@/components/shell';

export const dynamic = 'force-dynamic';
const PAGE_SIZE = 15;

export default async function Applications({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const admin = await requirePage('admin');
  const sp = await searchParams;
  const page = Math.max(1, parseInt(sp.page ?? '1', 10) || 1);
  const { rows, total } = await listApplications({ status: sp.status, page, pageSize: PAGE_SIZE });
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const href = (p: number) => `/admin/applications?${new URLSearchParams({ ...(sp.status ? { status: sp.status } : {}), page: String(p) })}`;
  return (
    <Shell user={admin} wide>
      <h1>Applications</h1>
      <form className="filters" method="get">
        <select name="status" defaultValue={sp.status ?? ''} aria-label="Filter status">
          <option value="">Semua status</option><option value="submitted">Diajukan</option><option value="reviewing">Ditinjau pemohon</option>
          <option value="confirmed">Dikonfirmasi</option><option value="completed">Selesai</option><option value="rejected">Ditolak</option>
        </select>
        <button className="btn primary">Terapkan</button>
      </form>
      <section className="panel flush">
        <table>
          <thead><tr><th>Nama</th><th>Email</th><th>Diperbarui</th><th>Status</th><th></th></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={5}>Belum ada permohonan.</td></tr>}
            {rows.map((a) => (
              <tr key={a.id}><td>{a.full_name}</td><td>{a.email}</td><td>{fmtDate(a.updated_at)}</td><td><StatusPill status={a.status} /></td>
                <td className="right"><Link className="btn ghost" href={`/admin/applications/${a.id}`}>Buka</Link></td></tr>))}
          </tbody>
        </table>
      </section>
      <nav className="pager" aria-label="Halaman">
        {page > 1 ? <Link href={href(page - 1)}>Sebelumnya</Link> : <span />}
        <span>Halaman {page} dari {pages} · {total} permohonan</span>
        {page < pages ? <Link href={href(page + 1)}>Berikutnya</Link> : <span />}
      </nav>
    </Shell>
  );
}
