// API duy nhất của game. GET = hỏi trạng thái (polling), POST = hành động.
import { createHash, randomInt } from 'node:crypto';
import { neon } from '@neondatabase/serverless';
import { createRoom, roomAction, tickRoom, roomDue, viewFor, isEmpty } from '../public/js/room.js';

let db;
const sql = (...a) => (db ??= neon(process.env.DATABASE_URL))(...a);
const rnd = () => randomInt(0, 2 ** 40) / 2 ** 40;
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // bỏ I, O, 0, 1 cho dễ đọc
const newCode = () => Array.from({ length: 5 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');

class HttpError extends Error {
  constructor(status, msg) { super(msg); this.status = status; }
}
const busy = () => new HttpError(503, 'Phòng đang bận, thử lại nhé');

/** Token bí mật nằm ở máy người chơi; mọi người khác chỉ thấy bản băm. */
function whoami(req) {
  const t = req.headers['x-token'];
  if (typeof t !== 'string' || t.length < 16 || t.length > 80) throw new HttpError(401, 'Thiếu mã người chơi');
  return 'p' + createHash('sha256').update(t).digest('hex').slice(0, 16);
}
function codeOf(v) {
  const c = String(v ?? '').trim().toUpperCase();
  if (!/^[A-Z0-9]{5}$/.test(c)) throw new HttpError(404, 'Mã phòng gồm 5 ký tự');
  return c;
}

/** Đọc phòng + ghi nhận người này còn online. state chỉ được trả về khi có gì đó để xử lý. */
async function load(code, pid, v) {
  const [row] = await sql`
    with seen as (
      update tan_presence set last_seen = now()
      where code = ${code} and pid = ${pid} and last_seen < now() - interval '4 seconds'
    )
    select r.version, r.playing, aw.k as away,
      case when r.version <> ${v}::int or r.next_at <= ${Date.now()}::bigint or aw.k <> r.away then r.state end as state
    from tan_rooms r, lateral (
      select coalesce(string_agg(p.pid, ',' order by p.pid), '') as k
      from tan_presence p
      where p.code = r.code and p.pid <> ${pid}
        and p.last_seen < now() - case when r.playing then interval '20 seconds' else interval '90 seconds' end
    ) aw
    where r.code = ${code}`;
  if (!row) throw new HttpError(404, 'Phòng không tồn tại hoặc đã đóng');
  return row;
}

/** Ghi nếu chưa ai ghi trước (khoá lạc quan). Ván vừa xong thì lưu lịch sử trong cùng câu lệnh. */
async function save(code, row, r, away) {
  if (isEmpty(r)) return (await sql`delete from tan_rooms where code = ${code} and version = ${row.version}::int returning code`).length > 0;
  const state = JSON.stringify(r), due = roomDue(r), playing = r.status === 'playing', g = r.g;
  if (row.playing && r.status === 'ended') {
    const players = g.seats.map((s, i) => ({ seat: i, name: s.name, bot: s.bot, left: s.left, rank: g.result.order.indexOf(i) + 1, cards: s.hand.length }));
    const rows = await sql`
      with u as (
        update tan_rooms set state = ${state}::jsonb, version = version + 1, next_at = null, playing = false, away = ${away}, updated_at = now()
        where code = ${code} and version = ${row.version}::int returning code
      )
      insert into tan_games (code, round, opts, players, result, turns, started_at)
      select code, ${r.round}::int, ${JSON.stringify(g.opts)}::jsonb, ${JSON.stringify(players)}::jsonb, ${JSON.stringify(g.result)}::jsonb,
        ${g.turn}::int, ${new Date(g.startedAt).toISOString()}::timestamptz
      from u returning id`;
    return rows.length > 0;
  }
  const rows = await sql`
    update tan_rooms set state = ${state}::jsonb, version = version + 1, next_at = ${due}::bigint, playing = ${playing}::boolean, away = ${away}, updated_at = now()
    where code = ${code} and version = ${row.version}::int returning code`;
  return rows.length > 0;
}

async function poll(code, pid, v) {
  for (let tries = 0; tries < 5; tries++) {
    const row = await load(code, pid, v);
    if (!row.state) return { v: row.version };
    const r = row.state, now = Date.now();
    if (!r.members.some(m => m.id === pid)) throw new HttpError(403, 'Bạn không còn ở trong phòng này');
    const changed = tickRoom(r, now, row.away.split(','), rnd);
    if (!changed) return { v: row.version, view: viewFor(r, pid, now) };
    if (await save(code, row, r, row.away)) return { v: row.version + 1, view: viewFor(r, pid, now) };
  }
  throw busy();
}

async function act(code, pid, body) {
  for (let tries = 0; tries < 6; tries++) {
    const row = await load(code, pid, -1);
    const r = row.state, now = Date.now();
    try {
      roomAction(r, pid, body.type, body, now, rnd);
    } catch (e) {
      throw e.constructor === Error ? new HttpError(409, e.message) : e;
    }
    const away = row.away.split(',').filter(x => x && x !== pid);
    tickRoom(r, now, away, rnd);
    if (!(await save(code, row, r, away.join(',')))) continue;
    if (body.type === 'leave') {
      await sql`delete from tan_presence where code = ${code} and pid = ${pid}`;
      return { left: true };
    }
    if (body.type === 'join') await sql`insert into tan_presence (code, pid) values (${code}, ${pid}) on conflict (code, pid) do update set last_seen = now()`;
    if (body.type === 'kick') await sql`delete from tan_presence where code = ${code} and pid = ${String(body.id)}`;
    return { v: row.version + 1, view: viewFor(r, pid, now) };
  }
  throw busy();
}

async function create(pid, body) {
  await sql`delete from tan_rooms where updated_at < now() - interval '1 day'`;
  for (let tries = 0; tries < 5; tries++) {
    const code = newCode();
    const r = createRoom({ code, id: pid, name: body.name, opts: body.opts });
    const rows = await sql`insert into tan_rooms (code, state) values (${code}, ${JSON.stringify(r)}::jsonb) on conflict do nothing returning code`;
    if (!rows.length) continue;
    await sql`insert into tan_presence (code, pid) values (${code}, ${pid})`;
    return { v: 1, view: viewFor(r, pid, Date.now()) };
  }
  throw busy();
}

export default async function handler(req, res) {
  res.setHeader('cache-control', 'no-store');
  try {
    const pid = whoami(req);
    if (req.method === 'GET') {
      const v = Number.parseInt(req.query.v, 10);
      return res.status(200).json(await poll(codeOf(req.query.code), pid, v > 0 && v < 2 ** 31 ? v : -1));
    }
    if (req.method !== 'POST') throw new HttpError(405, 'Không hỗ trợ');
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    return res.status(200).json(body.type === 'create' ? await create(pid, body) : await act(codeOf(body.code), pid, body));
  } catch (e) {
    if (!(e instanceof HttpError)) console.error(e);
    return res.status(e instanceof HttpError ? e.status : 500).json({ error: e instanceof HttpError ? e.message : 'Máy chủ gặp lỗi, thử lại nhé' });
  }
}
