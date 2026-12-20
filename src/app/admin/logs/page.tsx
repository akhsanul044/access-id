import Link from 'next/link';
import { requirePage } from '@/lib/auth';
import { listLogs } from '@/lib/logs';
import { fmtDate } from '@/lib/format';
import { Shell } from '@/components/shell';
import { ActionButton } from '@/components/client';
import { LogTools } from '@/components/flow';

export const dynamic = 'force-dynamic';
const PAGE_SIZE = 25;

export default async function Logs({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requirePage('super_admin');
  const sp = await searchParams;
  const page = Math.max(1, parseInt(sp.page ?? '1', 10) || 1);
  const { rows, total } = await listLogs({ q: sp.q, page, pageSize: PAGE_SIZE });
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const href = (p: number) => `/admin/logs?${new URLSearchParams({ ...(sp.q ? { q: sp.q } : {}), page: String(p) })}`;
  return (
    <Shell user={user} wide>
      <h1>Activity Logs</h1>
      <p className="hint">Log kartu kurang dari 90 hari dan catatan penghapusan log bersifat permanen dan tidak dapat dihapus.</p>
      <form className="filters" method="get">
        <input name="q" defaultValue={sp.q} placeholder="Cari aksi, ID, atau nama aktor" aria-label="Cari" />
        <button className="btn primary">Cari</button>
      </form>
      <LogTools />
      <section className="panel flush">
        <table>
          <thead><tr><th>Waktu</th><th>Aktor</th><th>Aksi</th><th>Objek</th><th>Detail</th><th></th></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={6}>Tidak ada log.</td></tr>}
            {rows.map((l) => (
              <tr key={l.id}>
                <td>{fmtDate(l.created_at)}</td>
                <td>{l.actor_name ?? <small>—</small>}</td>
                <td className="mono">{l.action}</td>
                <td><small>{l.entity_type}{l.entity_id ? ` · ${String(l.entity_id).slice(0, 8)}` : ''}</small></td>
                <td><small>{JSON.stringify(l.meta) === '{}' ? '' : JSON.stringify(l.meta).slice(0, 260)}</small></td>
                <td className="right">{l.protected ? <small>Dilindungi</small> : <ActionButton url="/api/admin/logs/delete" body={{ id: l.id }} label="Delete" variant="danger" confirm="Hapus log ini?" />}</td>
              </tr>))}
          </tbody>
        </table>
      </section>
      <nav className="pager" aria-label="Halaman">
        {page > 1 ? <Link href={href(page - 1)}>Sebelumnya</Link> : <span />}
        <span>Halaman {page} dari {pages} · {total} log</span>
        {page < pages ? <Link href={href(page + 1)}>Berikutnya</Link> : <span />}
      </nav>
    </Shell>
  );
}
