import { notFound } from 'next/navigation';
import { requirePage } from '@/lib/auth';
import { getAdminApplication } from '@/lib/applications';
import { Shell } from '@/components/shell';
import { ActionButton } from '@/components/client';
import { ApplicationPanel } from '@/components/flow';

export const dynamic = 'force-dynamic';

export default async function ApplicationView({ params }: { params: Promise<{ id: string }> }) {
  const admin = await requirePage('admin');
  const id = (await params).id;
  const r = await getAdminApplication(id);
  if (!r) notFound();
  const a = r.application;
  return (
    <Shell user={admin}>
      <h1>{a.full_name}</h1>
      <ApplicationPanel id={id} initial={JSON.parse(JSON.stringify(r))} />
      <p className="row">
        {a.status !== 'completed' && a.status !== 'rejected' && <ActionButton url={`/api/admin/applications/${id}/reject`} label="Reject" variant="danger" confirm="Tolak permohonan ini?" />}
        {a.status !== 'completed' && <ActionButton url={`/api/admin/applications/${id}/delete`} label="Delete" variant="danger" redirectTo="/admin/applications" confirm="Hapus permohonan ini? Pemohon dapat mengajukan ulang." />}
      </p>
    </Shell>
  );
}
