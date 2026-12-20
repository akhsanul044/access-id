'use client';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { post } from './client';
import { extractScanToken } from '@/lib/scan-token';
import { decodeQrFrame } from '@/lib/qr-decode';
import { applyContinuousFocus, createNativeQrDetector, type NativeQr } from '@/lib/qr-native';
import { type Facing, IDLE_MS, canTryToken, cameraErrorMessage, flipFacing, isConstraintError, readFacing, saveFacing, scanStatusText, videoConstraints } from '@/lib/camera';

export type AppData = { full_name: string; phone: string; address: string; birth_date: string };

function useCountdown(iso?: string | null) {
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    if (!iso) { setLeft(null); return; }
    const tick = () => setLeft(Math.max(0, Math.floor((new Date(iso).getTime() - Date.now()) / 1000)));
    tick(); const t = setInterval(tick, 1000); return () => clearInterval(t);
  }, [iso]);
  return left;
}
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** Form data permohonan. Dipakai pemohon (PUT /api/me/application) dan admin (POST …/edit dengan expected_version). */
export function ApplicationForm({ initial, onSaved, label = 'Simpan data', endpoint = '/api/me/application', method = 'PUT', extra, redirectTo }: {
  initial: AppData | null; onSaved?: (d: any) => void; label?: string; endpoint?: string; method?: 'PUT' | 'POST'; extra?: Record<string, unknown>; redirectTo?: string;
}) {
  const router = useRouter();
  const [msg, setMsg] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  return (
    <form className="form" onSubmit={async (e) => {
      e.preventDefault(); setMsg(''); setErr(''); setBusy(true);
      const f = Object.fromEntries(new FormData(e.currentTarget));
      try {
        const r = await fetch(endpoint, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...f, ...extra }) });
        const d = await r.json(); if (!r.ok) throw new Error(d.error || 'Gagal menyimpan');
        setMsg('Data tersimpan.'); onSaved?.(d); if (redirectTo) router.push(redirectTo); else router.refresh();
      } catch (x: any) { setErr(x.message); } finally { setBusy(false); }
    }}>
      <label>Nama lengkap<input name="full_name" defaultValue={initial?.full_name} required minLength={2} maxLength={120} /></label>
      <label>Nomor telepon<input name="phone" type="tel" defaultValue={initial?.phone} required placeholder="08123456789" /></label>
      <label>Alamat<textarea name="address" defaultValue={initial?.address} required minLength={5} maxLength={300} rows={3} /></label>
      <label>Tanggal lahir<input name="birth_date" type="date" defaultValue={initial?.birth_date} required max={new Date().toISOString().slice(0, 10)} /></label>
      {msg && <p className="ok" role="status">{msg}</p>}{err && <p className="err" role="alert">{err}</p>}
      <button className="btn primary" disabled={busy}>{busy ? 'Menyimpan…' : label}</button>
    </form>
  );
}

/** Layar HP pemohon: memindai QR admin langsung menyelesaikan verifikasi dan menerbitkan kartu. */
export function ScanComplete({ token }: { token: string }) {
  const router = useRouter();
  const [state, setState] = useState<'loading' | 'ok' | 'err'>('loading');
  const [res, setRes] = useState<{ card_id: string; identity_id: string } | null>(null); const [err, setErr] = useState('');
  const ran = useRef(false);
  const run = () => {
    setState('loading'); setErr('');
    post(`/api/scan/${token}/complete`).then((r) => { setRes(r); setState('ok'); }).catch((e) => { setErr(e.message); setState('err'); });
  };
  useEffect(() => { if (!ran.current) { ran.current = true; run(); } }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  if (state === 'loading') return <p>Memverifikasi…</p>;
  if (state === 'err') return (<>
    <p className="notice bad" role="alert"><strong>{err}</strong></p>
    <p className="row"><button className="btn primary" onClick={run}>Coba lagi</button></p>
  </>);
  return <ScanSuccess res={res!} />;
}

export function ScanSuccess({ res }: { res: { card_id: string; identity_id: string } }) {
  const router = useRouter();
  return (<>
    <p className="notice ok-box" role="status"><strong>Verifikasi berhasil. Kartu identitas Anda telah diterbitkan.</strong></p>
    <dl className="facts"><div><dt>Identity ID</dt><dd className="mono">{res.identity_id}</dd></div></dl>
    <p className="row">
      <a className="btn primary" href={`/api/cards/${res.card_id}/pdf`}>Download PDF</a>
      <button className="btn ghost" onClick={() => router.push('/dashboard/card')}>Lihat My Identity Card</button>
    </p>
  </>);
}

type ScanApp = AppData & { status: string; version?: number };
const FIELD_LABELS: [keyof AppData, string][] = [['full_name', 'Nama lengkap'], ['phone', 'Telepon'], ['address', 'Alamat'], ['birth_date', 'Tanggal lahir']];

/**
 * Layar pindai milik pemohon. Kamera terbuka OTOMATIS sejak pemohon selesai mengisi data (tidak menunggu admin);
 * admin tetap memeriksa/mengedit data dan baru kemudian membuat barcode. Begitu barcode muncul, kamera yang sudah
 * siap langsung membacanya. Mendukung kamera depan/belakang, berhenti saat tab disembunyikan atau tidak aktif.
 */
export function UserScanner({ initial, idleMs = IDLE_MS, pollMs = 3000 }: { initial: ScanApp; idleMs?: number; pollMs?: number }) {
  const video = useRef<HTMLVideoElement>(null);
  const [app, setApp] = useState<ScanApp>(initial);
  // null = belum dibaca dari localStorage. Render pertama HARUS sama di server dan browser (kalau tidak: galat hidrasi),
  // jadi pilihan tersimpan dibaca di efek, dan kamera baru menyala setelah arahnya diketahui (satu kali, tanpa menyala dua kali).
  const [facing, setFacing] = useState<Facing | null>(null);
  useEffect(() => { setFacing(readFacing(window.localStorage)); }, []);
  const [want, setWant] = useState(true);            // kamera diinginkan menyala (otomatis sejak awal)
  const [pollFails, setPollFails] = useState(0);       // polling gagal beruntun → tetap memindai (status bisa basi)
  const [attempt, setAttempt] = useState(0);          // dinaikkan saat pengguna menekan "Buka kamera" agar kamera dicoba ulang
  const [visible, setVisible] = useState(true);       // tab sedang terlihat
  const [cam, setCam] = useState<{ state: 'starting' | 'on' | 'error' | 'off'; msg?: string }>({ state: 'starting' });
  const [msg, setMsg] = useState(''); const [done, setDone] = useState<{ card_id: string; identity_id: string } | null>(null);
  const [paste, setPaste] = useState(''); const [pasteErr, setPasteErr] = useState('');
  const last = useRef<{ token: string; at: number } | null>(null); const submitting = useRef(false); const idleTimer = useRef(0);
  const active = facing !== null && want && visible && !done && (app.status === 'submitted' || app.status === 'reviewing');

  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState<string | null>(null);   // token yang ditolak server → tombol "Coba lagi"
  const failed = useRef(new Set<string>());
  const submit = async (token: string, force = false) => {
    if (submitting.current) return;
    if (force) failed.current.delete(token);
    else if (failed.current.has(token) || !canTryToken(token, last.current, Date.now())) return;
    last.current = { token, at: Date.now() }; submitting.current = true; setBusy(true); setRetry(null); setMsg('');
    try { const r = await post(`/api/scan/${token}/complete`); setDone(r); }
    catch (e: any) {
      setMsg(e.message);                                   // kamera tetap menyala: pindai QR yang benar
      // Server menjawab galat → JANGAN kirim ulang otomatis (membebani server dan menyembunyikan pesan); tawarkan "Coba lagi".
      if (e.status) { failed.current.add(token); setRetry(token); }
    } finally { submitting.current = false; setBusy(false); }
  };
  const [code, setCode] = useState(''); const [codeErr, setCodeErr] = useState('');
  const verifyCode = async () => {
    if (submitting.current) return;
    submitting.current = true; setBusy(true); setCodeErr(''); setMsg('');
    try { const r = await post('/api/me/application/verify-code', { code }); setDone(r); }
    catch (e: any) { setCodeErr(e.message); } finally { submitting.current = false; setBusy(false); }
  };
  const submitRef = useRef(submit); submitRef.current = submit;
  // Memindai HANYA bila barcode sudah ada (status "reviewing"). Selama menunggu admin tidak ada yang dibaca: CPU/baterai HP hemat.
  const scanOn = useRef(false); scanOn.current = app.status === 'reviewing' || pollFails >= 2;

  // Tab disembunyikan → matikan kamera; terlihat lagi → nyalakan.
  useEffect(() => {
    const on = () => setVisible(!document.hidden);
    document.addEventListener('visibilitychange', on); on();
    return () => document.removeEventListener('visibilitychange', on);
  }, []);

  // Status permohonan terbaru (admin mengedit data / mulai verifikasi).
  useEffect(() => {
    const t = setInterval(async () => {
      if (document.hidden || done) return;
      try { const r = await fetch('/api/me/application', { cache: 'no-store' }); if (r.ok) { const d = await r.json(); if (d.application) setApp((p) => ({ ...p, ...d.application })); setPollFails(0); } else setPollFails((n) => n + 1); } catch { setPollFails((n) => n + 1); }
    }, pollMs);
    return () => clearInterval(t);
  }, [done, pollMs]);

  // Kamera: otomatis menyala, bisa dibalik depan/belakang.
  useEffect(() => {
    if (!active) return;
    let cancelled = false; let stream: MediaStream | null = null; let timer = 0; let busy = false;
    const stop = () => { clearInterval(timer); stream?.getTracks().forEach((t) => t.stop()); if (video.current) video.current.srcObject = null; };
    setCam({ state: 'starting' });
    (async () => {
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) { setCam({ state: 'error', msg: cameraErrorMessage(window.isSecureContext ? null : {}, !!window.isSecureContext) }); return; }
      try {
        try { stream = await navigator.mediaDevices.getUserMedia(videoConstraints(facing!)); }
        catch (e) { if (isConstraintError(e)) stream = await navigator.mediaDevices.getUserMedia(videoConstraints(facing!, true)); else throw e; }
        if (cancelled) { stream.getTracks().forEach((t) => t.stop()); return; }
        const v = video.current!; v.srcObject = stream; await v.play();
        applyContinuousFocus(stream.getVideoTracks?.()[0]);            // tidak menunggu; gagal pun tidak masalah
        let native: NativeQr | null = await createNativeQrDetector(window);
        if (cancelled) return;
        setCam({ state: 'on' });
        const canvas = document.createElement('canvas'); const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
        let n = 0;
        timer = window.setInterval(async () => {
          if (cancelled || busy || !scanOn.current || v.videoWidth === 0) return;
          busy = true;
          try {
            let text: string | null = null;
            if (native) { try { text = await native.detect(v); } catch { native = null; } }   // gagal → pakai decoder JS
            // Decoder JS: bila detektor bawaan tidak ada/gagal; dan sebagai cadangan tiap 4 bingkai bila detektor bawaan tak menemukan apa pun.
            if (!text && (!native || ++n % 4 === 0)) {
              const w = Math.min(800, v.videoWidth), h = Math.round((v.videoHeight * w) / v.videoWidth);
              canvas.width = w; canvas.height = h; ctx.drawImage(v, 0, 0, w, h);
              text = decodeQrFrame(ctx.getImageData(0, 0, w, h).data, w, h);
            }
            const token = text ? extractScanToken(text) : null;
            if (token && !cancelled) submitRef.current(token);
          } finally { busy = false; }
        }, 250);
      } catch (e: any) { if (!cancelled) setCam({ state: 'error', msg: cameraErrorMessage(e, true) }); }
    })();
    return () => { cancelled = true; stop(); };
  }, [active, facing, attempt]);

  // Tidak aktif terlalu lama → matikan kamera (hemat baterai & privasi).
  useEffect(() => {
    if (!active) return;
    const reset = () => { clearTimeout(idleTimer.current); idleTimer.current = window.setTimeout(() => { setWant(false); setCam({ state: 'off', msg: 'Kamera dimatikan karena tidak ada aktivitas. Ketuk "Buka kamera" untuk menyalakan lagi.' }); }, idleMs); };
    reset();
    const evs = ['pointerdown', 'keydown', 'touchstart'] as const;
    evs.forEach((e) => window.addEventListener(e, reset));
    return () => { clearTimeout(idleTimer.current); evs.forEach((e) => window.removeEventListener(e, reset)); };
  }, [active, idleMs, app.status]);

  const flip = () => { const n = flipFacing(facing ?? 'environment'); saveFacing(window.localStorage, n); setFacing(n); };

  if (app.status === 'completed' && !done) return <p className="notice ok-box">Verifikasi selesai. <a href="/dashboard/card">Buka My Identity Card</a></p>;
  if (done) return <ScanSuccess res={done} />;

  return (<>
    <section className="panel">
      <h2>Data permohonan Anda</h2>
      <p role="status" aria-live="polite"><strong>{scanStatusText(app.status)}</strong></p>
      <dl className="facts stack">{FIELD_LABELS.map(([k, l]) => <div key={k}><dt>{l}</dt><dd>{app[k]}</dd></div>)}</dl>
      {app.status === 'submitted' && <p className="hint">Ada yang salah? <a href="/dashboard/application">Ubah data</a> (hanya bisa sebelum admin memulai verifikasi).</p>}
    </section>

    <section className="panel highlight">
      <h2>Kamera pemindai</h2>
      <div className="scanner" style={{ display: cam.state === 'on' || cam.state === 'starting' ? 'block' : 'none' }}>
        <video ref={video} playsInline muted aria-label="Pratinjau kamera pemindai" />
      </div>
      {cam.state === 'starting' && <p className="hint">Menyalakan kamera… izinkan akses kamera bila browser bertanya.</p>}
      {cam.state === 'error' && <p className="err" role="alert">{cam.msg}</p>}
      {cam.state === 'off' && <p className="hint">{cam.msg}</p>}
      {busy && <p className="hint" role="status">Menerbitkan kartu… ini bisa memakan waktu hingga 20 detik. Jangan tutup halaman ini.</p>}
      {msg && !busy && <p className="err" role="alert">{msg}</p>}
      {retry && !busy && <p className="row"><button className="btn primary" onClick={() => submit(retry, true)}>Coba lagi</button></p>}
      <p className="row">
        <button className="btn ghost" onClick={flip}>Balik kamera ({(facing ?? 'environment') === 'environment' ? 'belakang' : 'depan'})</button>
        {cam.state === 'on' || cam.state === 'starting'
          ? <button className="btn ghost" onClick={() => { setWant(false); setCam({ state: 'off', msg: 'Kamera dimatikan.' }); }}>Matikan kamera</button>
          : <button className="btn primary" onClick={() => { setWant(true); setAttempt((a) => a + 1); setCam({ state: 'starting' }); }}>Buka kamera</button>}
      </p>
    </section>

    <section className="panel">
      <h2>Atau ketik kode verifikasi</h2>
      <p className="hint">Kode tertulis di bawah QR pada layar admin (contoh K7QD-9XMA). Pakai ini bila kamera tidak bisa membaca QR.</p>
      <form className="row" onSubmit={(e) => { e.preventDefault(); verifyCode(); }}>
        <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="K7QD-9XMA" aria-label="Kode verifikasi dari admin" autoCapitalize="characters" autoComplete="off" spellCheck={false} maxLength={12} style={{ flex: 1, minWidth: 160, fontFamily: 'var(--mono)', letterSpacing: '.12em' }} />
        <button className="btn primary" disabled={busy}>Verifikasi</button>
      </form>
      {codeErr && <p className="err" role="alert">{codeErr}</p>}
    </section>

    <section className="panel">
      <h2>Atau tempel tautan dari admin</h2>
      <form className="row" onSubmit={(e) => { e.preventDefault(); const t = extractScanToken(paste); if (t) { setPasteErr(''); submit(t, true); } else setPasteErr('Tautan/kode tidak dikenali. Salin tautan lengkap dari layar admin.'); }}>
        <input value={paste} onChange={(e) => setPaste(e.target.value)} placeholder="http://…/scan/…" aria-label="Tautan atau kode dari admin" style={{ flex: 1, minWidth: 220 }} />
        <button className="btn ghost">Proses</button>
      </form>
      {pasteErr && <p className="err" role="alert">{pasteErr}</p>}
    </section>
  </>);
}

const STEPS: [string, string][] = [['submitted', 'Diajukan'], ['reviewing', 'Barcode aktif'], ['completed', 'Selesai']];
const LABELS: Record<string, string> = { full_name: 'Nama lengkap', phone: 'Telepon', address: 'Alamat', birth_date: 'Tanggal lahir' };

type Data = { application: any; scan: { expires_at: string } | null; card: { id: string; identity_id: string } | null };

export function ApplicationPanel({ id, initial }: { id: string; initial: Data }) {
  const [data, setData] = useState<Data>(initial); const base = useRef<number>(initial.application.version);
  const [qr, setQr] = useState<{ url: string; qr_data_url: string; expires_at: string; ttl_minutes: number; manual_code: string | null } | null>(null);
  const [copied, setCopied] = useState(false);
  const [err, setErr] = useState(''); const [notice, setNotice] = useState(''); const [busy, setBusy] = useState(false);
  const a = data.application;
  const left = useCountdown(qr?.expires_at);
  const editable = a.status === 'submitted' || a.status === 'reviewing';

  const refresh = async () => { const r = await fetch(`/api/admin/applications/${id}`, { cache: 'no-store' }); if (r.ok) setData(await r.json()); };
  useEffect(() => { const t = setInterval(() => { if (!document.hidden) refresh().catch(() => {}); }, 3000); return () => clearInterval(t); }, [id]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!editable) setQr(null); }, [editable]);

  const step = STEPS.findIndex(([k]) => k === a.status);
  const byUser = a.version > base.current;
  const hasHiddenQr = !qr && data.scan;

  return (<>
    <ol className="stepper" aria-label="Tahapan permohonan">
      {STEPS.map(([k, l], i) => <li key={k} className={a.status === 'rejected' ? '' : i < step || a.status === 'completed' ? 'done' : i === step ? 'now' : ''} aria-current={i === step ? 'step' : undefined}>{l}</li>)}
    </ol>
    {a.status === 'rejected' && <p className="notice bad"><strong>Permohonan ditolak.</strong></p>}

    <section className="panel">
      <h2>Data permohonan {byUser && <span className="pill active">Diperbarui pemohon</span>}</h2>
      {editable ? (<>
        <p className="hint">Tanyakan data ini langsung kepada pemohon. Jika ada yang salah, ubah di sini lalu simpan. Jika sudah benar, lanjut ke barcode di bawah.</p>
        <ApplicationForm key={a.version} initial={a} label="Simpan perubahan" method="POST" endpoint={`/api/admin/applications/${id}/edit`} extra={{ expected_version: a.version }}
          onSaved={(d) => { base.current = d.application.version; if (d.qr_invalidated) { setQr(null); setNotice('Data diubah — QR sebelumnya dibatalkan. Buat QR baru setelah data sesuai.'); } else setNotice(''); refresh(); }} />
        <p className="hint">Email akun: {a.email}</p>
      </>) : (
        <dl className="facts stack">
          {Object.entries(LABELS).map(([k, l]) => <div key={k}><dt>{l}</dt><dd>{a[k]}</dd></div>)}
          <div><dt>Email akun</dt><dd>{a.email}</dd></div>
        </dl>
      )}
      {notice && <p className="notice" role="status">{notice}</p>}
    </section>

    {editable && (
      <section className="panel highlight">
        <h2>Verifikasi dengan barcode</h2>
        <p>Jika data sudah benar, tampilkan barcode. Pemohon memindainya dengan kamera HP; setelah berhasil, kartu terbit otomatis.</p>
        <p className="row">
          <button className="btn primary" disabled={busy} onClick={async () => { setBusy(true); setErr(''); setNotice(''); try { setQr(await post(`/api/admin/applications/${id}/session`)); await refresh(); } catch (e: any) { setErr(e.message); } finally { setBusy(false); } }}>
            {qr || data.scan ? 'Buat QR baru' : 'Data sesuai — buat barcode'}
          </button>
        </p>
        {qr && (
          <div className="qrbox">
            <img src={qr.qr_data_url} alt="Barcode verifikasi untuk dipindai pemohon" width={300} height={300} style={{ opacity: left === 0 ? 0.25 : 1 }} />
            <p>{left === 0 ? 'QR kedaluwarsa — tekan “Buat QR baru”.' : <>Berlaku <strong>{left === null ? '…' : mmss(left)}</strong> dari {qr.ttl_minutes} menit</>}</p>
            {qr.manual_code
              ? <div style={{ width: '100%', textAlign: 'center' }}><p style={{ margin: '.25rem 0 0', fontSize: '.85rem' }}>Atau minta pemohon mengetik kode ini:</p><p className="mono manualcode" aria-label="Kode verifikasi manual">{qr.manual_code}</p></div>
              : <p style={{ margin: 0, fontSize: '.8rem', color: '#555' }}>Kode manual belum aktif (migrasi database 0004 belum dijalankan).</p>}
            <div className="row" style={{ margin: 0, width: '100%' }}>
              <input readOnly value={qr.url} onFocus={(e) => e.target.select()} aria-label="Tautan verifikasi" style={{ flex: 1, minWidth: 0, background: '#f1f1f2', color: '#111' }} />
              <button className="btn" style={{ color: '#111', borderColor: '#999' }} onClick={async () => { try { await navigator.clipboard.writeText(qr.url); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* http non-localhost: pilih manual */ } }}>{copied ? 'Tersalin' : 'Salin tautan'}</button>
            </div>
          </div>
        )}
        <p className="hint">
          {hasHiddenQr ? 'Ada QR aktif, tetapi gambarnya tidak dapat ditampilkan ulang setelah halaman dimuat ulang. Tekan “Buat QR baru”.'
            : qr ? 'Menunggu pemohon memindai… Jika gagal atau habis waktu, tekan “Buat QR baru”.' : 'Belum ada QR aktif.'}
        </p>
      </section>
    )}

    {a.status === 'completed' && data.card && (
      <section className="panel highlight">
        <h2>Berhasil — kartu diterbitkan</h2>
        <p>Identity ID <span className="mono">{data.card.identity_id}</span></p>
        <p className="row"><a className="btn primary" href={`/admin/cards/${data.card.id}`}>View Card</a><a className="btn ghost" href={`/api/cards/${data.card.id}/pdf`}>Download PDF</a></p>
      </section>
    )}
    {err && <p className="err" role="alert">{err}</p>}
  </>);
}

export function LogTools() {
  const router = useRouter(); const [d, setD] = useState(''); const [msg, setMsg] = useState(''); const [err, setErr] = useState('');
  return (
    <form className="filters" onSubmit={async (e) => {
      e.preventDefault(); setMsg(''); setErr('');
      if (!window.confirm(`Hapus semua log sebelum ${d}? Log kartu < 90 hari dan catatan penghapusan tidak ikut terhapus.`)) return;
      try { const r = await post('/api/admin/logs/delete', { before: new Date(d + 'T00:00:00+07:00').toISOString() }); setMsg(`${r.deleted} log dihapus, ${r.skipped_protected} dilindungi.`); router.refresh(); }
      catch (x: any) { setErr(x.message); }
    }}>
      <label className="inline">Hapus log sebelum tanggal <input type="date" required value={d} onChange={(e) => setD(e.target.value)} max={new Date().toISOString().slice(0, 10)} /></label>
      <button className="btn danger" disabled={!d}>Hapus</button>
      {msg && <span className="ok" role="status">{msg}</span>}{err && <span className="err" role="alert">{err}</span>}
    </form>
  );
}
