import Link from 'next/link';
import { requirePage } from '@/lib/auth';
import { listUsers } from '@/lib/applications';
import { fmtDate } from '@/lib/format';
import { Shell, StatusPill } from '@/components/shell';
import { ActionButton } from '@/components/client';

export const dynamic = 'force-dynamic';
const PAGE_SIZE = 20;

export default async function Users({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const admin = await requirePage('admin');
  const sp = await searchParams;
  const page = Math.max(1, parseInt(sp.page ?? '1', 10) || 1);
  const { rows, total } = await listUsers({ q: sp.q, page, pageSize: PAGE_SIZE });
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const href = (p: number) => `/admin/users?${new URLSearchParams({ ...(sp.q ? { q: sp.q } : {}), page: String(p) })}`;
  return (
    <Shell user={admin} wide>
      <h1>Users</h1>
      <form className="filters" method="get">
        <input name="q" defaultValue={sp.q} placeholder="Cari nama atau email" aria-label="Cari" />
        <button className="btn primary">Cari</button>
      </form>
      <section className="panel flush">
        <table>
          <thead><tr><th>Nama</th><th>Terdaftar</th><th>Akun</th><th>Permohonan</th><th>Kartu</th><th></th></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={6}>Tidak ada user.</td></tr>}
            {rows.map((u) => (
              <tr key={u.id}>
                <td>{u.full_name}<br /><small>{u.email}</small></td><td>{fmtDate(u.created_at)}</td>
                <td><StatusPill status={u.status} /></td>
                <td>{u.app_id ? <Link href={`/admin/applications/${u.app_id}`}><StatusPill status={u.app_status} /></Link> : <small>—</small>}</td>
                <td>{u.identity_id ? <><span className="mono">{u.identity_id}</span> <StatusPill status={u.card_status} /></> : <small>—</small>}</td>
                <td className="right actions">
                  <ActionButton url={`/api/admin/users/${u.id}/delete`} label="Delete" variant="danger"
                    confirm={`Hapus ${u.full_name}? ${u.identity_id ? 'Data pribadi akan dianonimkan; kartu aktif harus dicabut dulu.' : 'Akun dihapus permanen.'}`} />
                </td>
              </tr>))}
          </tbody>
        </table>
      </section>
      <nav className="pager" aria-label="Halaman">
        {page > 1 ? <Link href={href(page - 1)}>Sebelumnya</Link> : <span />}
        <span>Halaman {page} dari {pages} · {total} user</span>
        {page < pages ? <Link href={href(page + 1)}>Berikutnya</Link> : <span />}
      </nav>
    </Shell>
  );
}
