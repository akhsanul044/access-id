import { requirePage } from '@/lib/auth';
import { getCardEmail, getQrTtlMinutes } from '@/lib/settings';
import { Shell } from '@/components/shell';
import { SettingsForm } from '@/components/client';

export const dynamic = 'force-dynamic';

export default async function Settings() {
  const u = await requirePage('super_admin');
  return (
    <Shell user={u}>
      <h1>Settings</h1>
      <section className="panel"><SettingsForm initial={await getCardEmail()} ttl={await getQrTtlMinutes()} /></section>
    </Shell>
  );
}
