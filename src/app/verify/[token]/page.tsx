import { verifyToken } from '@/lib/cards';
import { fmtDay } from '@/lib/format';

export const dynamic = 'force-dynamic';
export const metadata = { robots: { index: false } };

export default async function Verify({ params }: { params: Promise<{ token: string }> }) {
  const r = await verifyToken((await params).token);
  return (
    <main className="auth">
      <h1><b>ZORCAA</b> Access ID</h1>
      {r.valid ? (<>
        <p className="notice ok-box" role="status"><strong>Kartu valid</strong></p>
        <dl className="facts stack">
          <div><dt>Pemegang kartu</dt><dd>{r.holder}</dd></div>
          <div><dt>Identity ID</dt><dd className="mono">{r.identity_id}</dd></div>
          <div><dt>Diterbitkan</dt><dd>{fmtDay(r.issued_at)}</dd></div>
        </dl>
      </>) : (
        <p className="notice bad" role="status"><strong>{r.reason === 'revoked' ? 'Kartu ini sudah dicabut dan tidak berlaku.' : 'Kartu tidak dikenali.'}</strong></p>
      )}
    </main>
  );
}
