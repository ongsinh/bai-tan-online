// API duy nhất của game. GET = hỏi trạng thái (polling), POST = hành động.
import { createHash, randomInt } from 'node:crypto';
import { neon } from '@neondatabase/serverless';
import { mask } from '../public/js/filter.js';
import { CHAT_MAX, REACT_COOLDOWN, VOICE_MAX, isReact } from '../public/js/social-rules.js';
import { MEMES, judge } from '../public/js/memes.js';
import { voiceReady, voiceTicket, voiceRemove } from './_livekit.js';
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

/**
 * Đọc phòng + ghi nhận người này còn online. state chỉ được trả về khi có gì đó để xử lý.
 * c: tin chat cuối cùng đã nhận (-1 = lấy lịch sử, null = không lấy). m: tình trạng thoại của người này (null = giữ nguyên).
 */
async function load(code, pid, v, c = null, m = null) {
  const [row] = await sql`
    with seen as (
      update tan_presence set last_seen = now(), voice = coalesce(${m}::int, voice)
      where code = ${code} and pid = ${pid} and (last_seen < now() - interval '4 seconds' or voice <> coalesce(${m}::int, voice))
    )
    select r.version, r.playing, aw.k as away,
      case when r.version <> ${v}::int or r.next_at <= ${Date.now()}::bigint or aw.k <> r.away then r.state end as state,
      r.chat_seq, case when r.chat_seq > ${c}::int then (
        select json_agg(x order by x.seq) from (
          select t.seq, t.pid, t.name, t.kind, t.body, t.cid, (extract(epoch from t.created_at) * 1000)::float8 as at, extract(epoch from now() - t.created_at)::int as age
          from tan_chat t where t.code = r.code and t.seq > ${c}::int and not t.hidden and (${c}::int >= 0 or t.kind = 'chat')
          order by t.seq desc limit 100
        ) x
      ) end as chat,
      (select json_agg(json_build_object('id', p.pid, 'mic', p.voice = 2) order by p.pid) from tan_presence p
        where p.code = r.code and p.voice > 0 and p.last_seen > now() - interval '15 seconds') as voice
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

/** Phần chat + thoại đi kèm mỗi lần hỏi. */
const social = row => ({ v: row.version, c: row.chat_seq, chat: row.chat ?? undefined, voice: row.voice ?? [], rtc: voiceReady() });

async function poll(code, pid, v, c, m) {
  for (let tries = 0; tries < 5; tries++) {
    const row = await load(code, pid, v, c, m);
    if (!row.state) return social(row);
    const r = row.state, now = Date.now();
    if (!r.members.some(m => m.id === pid)) throw new HttpError(403, 'Bạn không còn ở trong phòng này');
    const changed = tickRoom(r, now, row.away.split(','), rnd);
    if (!changed) return { ...social(row), view: viewFor(r, pid, now) };
    if (await save(code, row, r, row.away)) return { ...social(row), v: row.version + 1, view: viewFor(r, pid, now) };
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
    // Người nhận đi mất lúc meme vừa bay tới: không tính lượt đó cho người ném.
    if (body.type === 'leave' || body.type === 'kick') {
      await sql`update tan_memes set result = 'gone' where code = ${code} and to_pid = ${body.type === 'kick' ? String(body.id) : pid} and result = 'shown' and created_at > now() - interval '1 second'`;
    }
    if (body.type === 'leave') {
      await sql`delete from tan_presence where code = ${code} and pid = ${pid}`;
      await voiceRemove(code, pid);
      return { left: true };
    }
    if (body.type === 'join') await sql`insert into tan_presence (code, pid) values (${code}, ${pid}) on conflict (code, pid) do update set last_seen = now()`;
    if (body.type === 'kick') {
      await sql`delete from tan_presence where code = ${code} and pid = ${String(body.id)}`;
      await voiceRemove(code, String(body.id));
    }
    return { v: row.version + 1, view: viewFor(r, pid, now) };
  }
  throw busy();
}

/** Gửi tin chat (BR-C01…C05) hoặc thả cảm xúc (BR-E01). Gửi lại cùng cid thì không ghi trùng. */
async function say(code, pid, body, kind) {
  const cid = String(body.cid ?? '').slice(0, 40);
  let text = String(body.text ?? '').replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]+/g, ' ').trim();
  if (!cid || !text) throw new HttpError(400, 'Tin trống');
  if (kind === 'react' && !isReact(text)) throw new HttpError(400, 'Cảm xúc không hợp lệ');
  if ([...text].length > CHAT_MAX) throw new HttpError(400, `Tin tối đa ${CHAT_MAX} ký tự`);
  if (kind === 'chat') text = mask(text);
  const [max, secs] = kind === 'chat' ? [5, 10] : [1, REACT_COOLDOWN / 1000 - 0.5];
  const [r] = await sql`
    with me as (
      select r.code, m.value ->> 'name' as name from tan_rooms r, jsonb_array_elements(r.state -> 'members') m
      where r.code = ${code} and m.value ->> 'id' = ${pid}
    ), dup as (
      select 1 from tan_chat where code = ${code} and pid = ${pid} and cid = ${cid}
    ), ok as (
      select * from me where not exists (select 1 from dup) and (
        select count(*) from tan_chat t where t.code = ${code} and t.pid = ${pid} and t.kind = any(${kind === 'react' ? ['react', 'meme'] : ['chat']}::text[]) and t.created_at > now() - ${secs}::float8 * interval '1 second'
      ) < ${max}::int
    ), u as (
      update tan_rooms r set chat_seq = r.chat_seq + 1, updated_at = now() from ok where r.code = ok.code returning r.code, r.chat_seq, ok.name
    ), ins as (
      insert into tan_chat (code, seq, pid, name, kind, body, cid) select code, chat_seq, ${pid}, name, ${kind}, ${text}, ${cid} from u
      on conflict do nothing returning seq
    )
    select (select count(*) from me)::int as member, (select count(*) from dup)::int as dup, (select seq from ins) as seq`;
  if (!r.member) throw new HttpError(403, 'Bạn không còn ở trong phòng này');
  if (!r.seq && !r.dup) throw new HttpError(429, kind === 'chat' ? 'Nhắn chậm lại chút, đợi vài giây nhé' : 'Từ từ thôi nào');
  // Giữ 100 tin gần nhất; cảm xúc và lệnh ẩn chỉ cần sống đủ lâu để mọi máy nhận được.
  if (r.seq && r.seq % 10 === 0) {
    await sql`delete from tan_chat where code = ${code} and (
      (kind <> 'chat' and created_at < now() - interval '10 minutes')
      or seq < (select seq from tan_chat where code = ${code} and kind = 'chat' order by seq desc offset 99 limit 1))`;
  }
  return { ok: true };
}

/** Ném meme: luật ở memes.js. Ghi kèm điều kiện chat_seq chưa đổi, nên hai người ném cùng lúc vẫn tính đúng hàng đợi. */
async function meme(code, pid, body) {
  const cid = String(body.cid ?? '').slice(0, 40), to = String(body.to ?? '').slice(0, 40), id = String(body.meme ?? '');
  if (!cid || !MEMES.some(m => m.id === id)) throw new HttpError(400, 'Meme không hợp lệ');
  for (let tries = 0; tries < 6; tries++) {
    const [r] = await sql`
      select r.state, r.chat_seq, (extract(epoch from now()) * 1000)::float8 as now,
        (select seq from tan_chat where code = ${code} and pid = ${pid} and cid = ${cid}) as dup,
        (select (extract(epoch from max(created_at)) * 1000)::float8 from tan_chat where code = ${code} and pid = ${pid} and kind = 'react') as react,
        (select json_object_agg(p.pid, json_build_object('off', p.meme_off, 'mute', p.meme_mute)) from tan_presence p where p.code = ${code}) as prefs,
        (select json_agg(json_build_object('from', t.from_pid, 'to', t.to_pid, 'at', (extract(epoch from t.created_at) * 1000)::float8, 'start', t.start_ms))
          from tan_memes t where t.code = ${code} and t.result = 'shown' and t.created_at > now() - interval '60 seconds') as hist
      from tan_rooms r where r.code = ${code}`;
    if (!r) throw new HttpError(404, 'Phòng không tồn tại hoặc đã đóng');
    const { members, opts, g, round } = r.state, at = g ? round : null;
    const out = seq => ({ meme: { seq, pid, name: members.find(m => m.id === pid)?.name, body: JSON.stringify({ to, id }), age: 0 } });
    if (r.dup) return out(r.dup);
    const j = judge({ rule: opts.meme, members, seats: g?.seats, from: pid, to, id, hist: r.hist ?? [], prefs: r.prefs ?? {}, lastReact: r.react ?? 0, now: r.now });
    if (j.error) {
      if (['queue', 'muted', 'locked', 'minute', 'pair'].includes(j.reason)) await sql`insert into tan_memes (code, round, from_pid, to_pid, meme, result) values (${code}, ${at}::int, ${pid}, ${to}, ${id}, ${j.reason})`;
      throw new HttpError(j.status, j.error);
    }
    const [w] = await sql`
      with u as (
        update tan_rooms set chat_seq = chat_seq + 1, updated_at = now() where code = ${code} and chat_seq = ${r.chat_seq}::int returning code, chat_seq
      ), ins as (
        insert into tan_chat (code, seq, pid, name, kind, body, cid) select code, chat_seq, ${pid}, ${out(0).meme.name}, 'meme', ${out(0).meme.body}, ${cid} from u returning seq
      )
      insert into tan_memes (code, round, seq, from_pid, to_pid, meme, result, start_ms) select ${code}, ${at}::int, seq, ${pid}, ${to}, ${id}, 'shown', ${j.start}::float8 from ins returning seq`;
    if (w) return out(w.seq);
  }
  throw busy();
}

/** Tuỳ chọn nhận meme của người này. Server phải biết để chặn ngay từ phía người ném. */
async function memePrefs(code, pid, body) {
  const mute = (Array.isArray(body.mute) ? body.mute : []).filter(x => /^p[0-9a-f]{16}$/.test(x)).slice(-100);
  await sql`update tan_presence set meme_off = ${body.off === true}::boolean, meme_mute = ${mute}::text[] where code = ${code} and pid = ${pid}`;
  return { ok: true };
}

/** 🚩 meme: lưu vào nhật ký để xử lý sau, mỗi người tính một lần. */
async function reportMeme(code, pid, body) {
  const seq = Number(body.seq);
  if (!Number.isInteger(seq) || seq < 1 || seq >= 2 ** 31) throw new HttpError(400, 'Meme không hợp lệ');
  await sql`
    update tan_memes t set reporters = array_append(t.reporters, ${pid}) from tan_rooms r
    where t.code = ${code} and t.seq = ${seq}::int and t.from_pid <> ${pid} and not ${pid} = any(t.reporters)
      and r.code = t.code and r.state -> 'members' @> ${JSON.stringify([{ id: pid }])}::jsonb`;
  return { ok: true };
}

/** Báo cáo tin: từ 2 người khác nhau báo thì tin tự ẩn với cả phòng. */
async function report(code, pid, body) {
  const seq = Number(body.seq);
  if (!Number.isInteger(seq) || seq < 1 || seq >= 2 ** 31) throw new HttpError(400, 'Tin không hợp lệ');
  await sql`
    with hit as (
      update tan_chat t set reporters = array_append(t.reporters, ${pid}), hidden = cardinality(t.reporters) >= 1
      from tan_rooms r
      where t.code = ${code} and t.seq = ${seq}::int and t.kind = 'chat' and not t.hidden and t.pid <> ${pid} and not ${pid} = any(t.reporters)
        and r.code = t.code and r.state -> 'members' @> ${JSON.stringify([{ id: pid }])}::jsonb
      returning t.code, t.seq, t.hidden
    ), u as (
      update tan_rooms r set chat_seq = r.chat_seq + 1 from hit where r.code = hit.code and hit.hidden returning r.code, r.chat_seq, hit.seq
    )
    insert into tan_chat (code, seq, pid, name, kind, body, cid) select code, chat_seq, 'system', '', 'hide', seq::text, 'hide-' || seq from u on conflict do nothing`;
  return { ok: true };
}

/** Cấp vé vào kênh thoại. */
async function voice(code, pid) {
  if (!voiceReady()) throw new HttpError(409, 'Kênh thoại chưa được bật');
  const row = await load(code, pid, -1);
  const me = row.state.members.find(m => m.id === pid);
  if (!me) throw new HttpError(403, 'Bạn không còn ở trong phòng này');
  if ((row.voice ?? []).filter(x => x.id !== pid).length >= VOICE_MAX) throw new HttpError(409, `Kênh thoại đã đủ ${VOICE_MAX} người`);
  return voiceTicket(code, pid, me.name);
}

const SOCIAL = {
  chat: (code, pid, b) => say(code, pid, b, 'chat'),
  react: (code, pid, b) => say(code, pid, b, 'react'),
  report,
  voice,
  meme,
  memePrefs,
  reportMeme,
};

async function create(pid, body) {
  await sql`delete from tan_rooms where updated_at < now() - interval '1 day'`;
  await sql`delete from tan_memes where created_at < now() - interval '30 days'`;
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
      const int = (x, lo, hi, other) => { const n = Number.parseInt(x, 10); return n >= lo && n <= hi ? n : other; };
      const q = req.query;
      return res.status(200).json(await poll(codeOf(q.code), pid, int(q.v, 1, 2 ** 31 - 1, -1), int(q.c, -1, 2 ** 31 - 1, null), int(q.m, 0, 2, 0)));
    }
    if (req.method !== 'POST') throw new HttpError(405, 'Không hỗ trợ');
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    if (typeof body.name === 'string') body.name = mask(body.name);
    if (body.type === 'create') return res.status(200).json(await create(pid, body));
    const run = Object.hasOwn(SOCIAL, body.type) ? SOCIAL[body.type] : act;
    return res.status(200).json(await run(codeOf(body.code), pid, body));
  } catch (e) {
    if (!(e instanceof HttpError)) console.error(e);
    return res.status(e instanceof HttpError ? e.status : 500).json({ error: e instanceof HttpError ? e.message : 'Máy chủ gặp lỗi, thử lại nhé' });
  }
}
