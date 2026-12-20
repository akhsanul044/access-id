// Server tiruan Supabase Storage (mengikuti permintaan yang benar-benar dikirim @supabase/storage-js 2.x).
//   mode 'deny'   : semua permintaan ditolak 403 (seperti memakai kunci publishable/anon)
//   mode 'accept' : bucket, unggah, unduh, hapus tersimpan di memori
import http from 'node:http';
export function startMockSupabase(port, mode = 'accept') {
  const store = new Map(), hits = [];
  const server = http.createServer(async (rq, rs) => {
    const chunks = []; for await (const c of rq) chunks.push(c); const body = Buffer.concat(chunks);
    const path = decodeURIComponent(new URL(rq.url, 'http://x').pathname.replace(/^\/storage\/v1/, ''));
    hits.push(`${rq.method} ${path}`);
    const send = (st, payload, headers = {}) => { rs.writeHead(st, { 'content-type': 'application/json', ...headers }); rs.end(Buffer.isBuffer(payload) ? payload : JSON.stringify(payload)); };
    if (mode === 'deny') return send(403, { statusCode: '403', error: 'Unauthorized', message: 'new row violates row-level security policy' });
    let m;
    if (rq.method === 'GET' && (m = path.match(/^\/bucket\/([^/]+)$/))) return send(200, { id: m[1], name: m[1], public: false });
    if (rq.method === 'POST' && path === '/bucket') return send(200, { name: JSON.parse(body).name });
    if (rq.method === 'POST' && (m = path.match(/^\/object\/([^/]+)\/(.+)$/))) { store.set(`${m[1]}/${m[2]}`, { body, type: rq.headers['content-type'] }); return send(200, { Key: `${m[1]}/${m[2]}`, Id: 'id' }); }
    if (rq.method === 'GET' && (m = path.match(/^\/object\/(?:authenticated\/)?([^/]+)\/(.+)$/))) { const o = store.get(`${m[1]}/${m[2]}`); return o ? send(200, o.body, { 'content-type': o.type }) : send(404, { statusCode: '404', error: 'not_found', message: 'Object not found' }); }
    if (rq.method === 'DELETE' && (m = path.match(/^\/object\/([^/]+)$/))) { for (const pfx of JSON.parse(body).prefixes) store.delete(`${m[1]}/${pfx}`); return send(200, []); }
    send(404, { message: `mock: tidak dikenal ${rq.method} ${path}` });
  }).listen(port);
  return { server, store, hits };
}
