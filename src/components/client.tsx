'use client';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';

export async function post(url: string, body?: unknown) {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const err = new Error((data.error || 'Permintaan gagal') + (data.detail ? ` — ${data.detail}` : '')) as Error & { status?: number }; err.status = res.status; throw err; }
  return data;
}

export function ActionButton({ url, label, confirm: ask, variant = 'ghost', body, redirectTo }: { url: string; label: string; confirm?: string; variant?: 'primary' | 'ghost' | 'danger'; body?: unknown; redirectTo?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  return (
    <span className="act">
      <button className={`btn ${variant}`} disabled={busy} onClick={async () => {
        if (ask && !window.confirm(ask)) return;
        setBusy(true); setErr('');
        try { await post(url, body); if (redirectTo) router.push(redirectTo); router.refresh(); } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
      }}>{busy ? 'Memproses…' : label}</button>
      {err && <span className="err" role="alert">{err}</span>}
    </span>
  );
}

export function LogoutButton() {
  const router = useRouter();
  return <button className="linkbtn" onClick={async () => { await post('/api/auth/logout'); router.push('/login'); router.refresh(); }}>Keluar</button>;
}

export function MarkReadButton({ label }: { label: string }) {
  const router = useRouter();
  return <button className="btn ghost" onClick={async () => { await post('/api/notifications/read'); router.refresh(); }}>{label}</button>;
}

export function AuthForm({ mode, next }: { mode: 'login' | 'register'; next?: string }) {
  const router = useRouter();
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <form className="form" onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setErr('');
      const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
      try {
        const r = await post(`/api/auth/${mode}`, f);
        router.push(r.role && r.role !== 'user' ? '/admin' : next && /^\/(?!\/)/.test(next) ? next : '/dashboard'); router.refresh();
      } catch (x: any) { setErr(x.message); setBusy(false); }
    }}>
      {mode === 'register' && <label>Nama lengkap<input name="full_name" required minLength={2} maxLength={120} autoComplete="name" /></label>}
      <label>Email<input name="email" type="email" required autoComplete="email" /></label>
      <label>Password<input name="password" type="password" required minLength={8} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} /></label>
      {err && <p className="err" role="alert">{err}</p>}
      <button className="btn primary" disabled={busy}>{busy ? 'Memproses…' : mode === 'login' ? 'Masuk' : 'Daftar'}</button>
    </form>
  );
}

export function SettingsForm({ initial, ttl }: { initial: string; ttl: number }) {
  const router = useRouter();
  const [msg, setMsg] = useState(''); const [err, setErr] = useState('');
  return (
    <form className="form" onSubmit={async (e) => {
      e.preventDefault(); setMsg(''); setErr('');
      const f = new FormData(e.currentTarget);
      try { await post('/api/admin/settings', { card_email: f.get('card_email'), qr_ttl_minutes: Number(f.get('qr_ttl_minutes')) }); setMsg('Tersimpan.'); router.refresh(); }
      catch (x: any) { setErr(x.message); }
    }}>
      <label>Email resmi pada bagian belakang kartu<input name="card_email" type="email" defaultValue={initial} required maxLength={80} /></label>
      <p className="hint">Berlaku untuk kartu yang diterbitkan setelah perubahan. Kartu lama tidak berubah; gunakan Reissue bila perlu.</p>
      <label>Masa berlaku QR verifikasi (menit)<input name="qr_ttl_minutes" type="number" min={1} max={30} step={1} defaultValue={ttl} required /></label>
      <p className="hint">1–30 menit. Berlaku untuk QR yang dibuat setelah perubahan. Jika QR habis, admin menekan &ldquo;Buat QR baru&rdquo;.</p>
      {msg && <p className="ok" role="status">{msg}</p>}{err && <p className="err" role="alert">{err}</p>}
      <button className="btn primary">Simpan</button>
    </form>
  );
}

/** Memicu unduhan PDF otomatis tepat satu kali (klaim atomik di server). Jika diblokir browser, tombol manual tetap tersedia. */
export function AutoDownload({ manualUrl }: { manualUrl: string }) {
  const [state, setState] = useState<'idle' | 'started'>('idle');
  const ran = useRef(false);
  useEffect(() => {
    if (ran.current) return; ran.current = true;   // StrictMode memanggil effect dua kali di dev
    post('/api/me/card/auto-download').then((r) => {
      if (!r.download) return;
      const a = document.createElement('a');
      a.href = r.url; a.download = ''; a.style.display = 'none';
      document.body.appendChild(a); a.click(); a.remove();
      setState('started');
    }).catch(() => {});
  }, []);
  if (state !== 'started') return null;
  return (
    <p className="ok" role="status">
      Unduhan PDF kartu dimulai otomatis. Jika tidak muncul (diblokir browser), <a href={manualUrl}>klik Download PDF</a>.
    </p>
  );
}
