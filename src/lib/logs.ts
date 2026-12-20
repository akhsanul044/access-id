import { query, withTx, txQuery, logActivity } from './db';
import { HttpError } from './errors';

/** Log yang tidak boleh dihapus: jejak penghapusan log itu sendiri, dan log kartu < 90 hari. */
const PROTECTED = `(action = 'logs.deleted' or (action like 'card.%' and created_at > now() - interval '90 days'))`;
const esc = (s: string) => s.replace(/[\\%_]/g, (m) => '\\' + m);

export async function listLogs(p: { q?: string; page: number; pageSize: number }) {
  const q = p.q?.trim() ? `%${esc(p.q.trim())}%` : null;
  const where = `($1::text is null or l.action ilike $1 or l.entity_id ilike $1 or u.email ilike $1 or u.full_name ilike $1)`;
  const total = Number((await query<{ n: string }>(
    `select count(*) n from activity_logs l left join users u on u.id = l.actor_id where ${where}`, [q]))[0].n);
  const rows = await query<any>(
    `select l.id, l.action, l.entity_type, l.entity_id, l.meta, l.created_at, u.full_name actor_name, u.email actor_email,
            ${PROTECTED.replace(/action/g, 'l.action').replace(/created_at/g, 'l.created_at')} as protected
       from activity_logs l left join users u on u.id = l.actor_id where ${where}
      order by l.created_at desc, l.id desc limit $2 offset $3`, [q, p.pageSize, (p.page - 1) * p.pageSize]);
  return { rows, total };
}

export async function deleteLogs(actorId: string, input: { id?: unknown; before?: unknown }) {
  let cond: string, params: unknown[], meta: object;
  if (input.id !== undefined) {
    const id = Number(input.id);
    if (!Number.isSafeInteger(id) || id < 1) throw new HttpError(400, 'ID log tidak valid');
    cond = 'id = $1'; params = [id]; meta = { id };
  } else if (input.before !== undefined) {
    const d = new Date(String(input.before));
    if (isNaN(d.getTime())) throw new HttpError(400, 'Tanggal tidak valid');
    if (d.getTime() > Date.now()) throw new HttpError(400, 'Tanggal tidak boleh di masa depan');
    cond = 'created_at < $1'; params = [d.toISOString()]; meta = { before: d.toISOString() };
  } else throw new HttpError(400, 'Sebutkan id atau before');

  return withTx(async (c) => {
    const matched = Number((await txQuery<{ n: string }>(c, `select count(*) n from activity_logs where ${cond}`, params))[0].n);
    const deleted = (await txQuery(c, `delete from activity_logs where ${cond} and not ${PROTECTED} returning id`, params)).length;
    // Catatan penghapusan ini sendiri permanen (dilindungi).
    await logActivity(c, actorId, 'logs.deleted', 'logs', null, { ...meta, deleted, skipped_protected: matched - deleted });
    return { deleted, skipped_protected: matched - deleted };
  });
}
