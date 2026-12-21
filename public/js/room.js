// Phòng chơi: thành viên, luật bàn, bắt đầu/kết thúc ván. Hàm thuần, dùng chung server + trình duyệt.
import { newGame, play, tickGame, nextDue, shuffle } from './engine.js';

export const MAX = 6;
export const DEFAULT_OPTS = { deal: 8, first: 'A', swap2: false, addAfterTake: false, team: false, firstWin: false, time: 30, meme: 'on' };
const YES_NO = [true, false];
const CHOICES = { deal: [6, 8], first: ['A', 'B', 'C'], swap2: YES_NO, addAfterTake: YES_NO, team: YES_NO, firstWin: YES_NO, time: [15, 30, 60], meme: ['on', 'image', 'off'] };
const BOT_NAMES = ['Bánh Mì', 'Cà Phê', 'Phở', 'Xôi', 'Nem', 'Chè', 'Bún'];

const fail = msg => { throw new Error(msg); };
export const cleanName = n => String(n ?? '').replace(/[\u0000-\u001f\u200b-\u200f\u202a-\u202e]/g, '').trim().slice(0, 16) || 'Khách';

/** Chỉ nhận giá trị trong danh sách; "không giới hạn giờ" (0) chỉ có khi chơi với máy. */
export function cleanOpts(cur, patch, local) {
  const o = { ...cur };
  for (const k of Object.keys(CHOICES)) {
    const v = patch?.[k];
    if (CHOICES[k].includes(v) || (local && k === 'time' && v === 0)) o[k] = v;
  }
  return o;
}

const member = (id, name, bot = false, joined = 0) => ({ id, name, bot, joined, away: false, played: 0, wins: 0, losses: 0 });

export function createRoom({ code, id, name, opts, local = false }) {
  return {
    code, local, host: id, status: 'lobby', members: [member(id, cleanName(name))],
    opts: cleanOpts(DEFAULT_OPTS, opts, local), round: 0, banned: [], first: null, botSeq: 0, g: null,
  };
}

function addBot(r) {
  if (r.members.length >= MAX) fail('Phòng đã đủ 6 người');
  const name = BOT_NAMES.find(n => !r.members.some(m => m.name === n)) || 'Máy';
  r.members.push(member('bot' + ++r.botSeq, name, true));
}

/** BR-02: chủ phòng đi mất thì chuyển quyền cho người vào phòng sớm nhất còn lại. */
function passHost(r) {
  const h = r.members.find(m => m.id === r.host);
  if (h && !h.away) return;
  const humans = r.members.filter(m => !m.bot).sort((a, b) => a.joined - b.joined);
  const next = humans.find(m => !m.away) || (h ? null : humans[0]);
  if (next) r.host = next.id;
}

const seatIdx = (r, id) => (r.g ? r.g.seats.findIndex(s => s.id === id && !s.left) : -1);
/** BR-14: máy đánh thay người đã rời hoặc đang mất kết nối. */
const isBotSeat = r => i => {
  const s = r.g.seats[i];
  return s.bot || s.left || !!r.members.find(m => m.id === s.id)?.away;
};

function start(r, now, rnd) {
  const players = r.members.filter(m => !m.away);
  if (players.length < 2) fail('Cần ít nhất 2 người để chia bài');
  if (r.opts.team && players.length !== 4) fail('Chéo cánh cần đúng 4 người');
  r.members = players;
  r.round++;
  // Cách A: ván đầu chủ phòng đi trước, ván sau người hết bài đầu tiên ván trước đi trước.
  const firstId = r.opts.first === 'A' && players.some(p => p.id === r.first) ? r.first : r.host;
  r.g = newGame({ players, opts: { ...r.opts }, firstId, rnd, now });
  r.status = 'playing';
}

function finish(r) {
  if (r.status !== 'playing' || !r.g.result) return;
  const { result: res, seats } = r.g;
  r.status = 'ended';
  r.first = seats[res.order[0]].id;
  seats.forEach((s, i) => {
    const m = s.left ? null : r.members.find(x => x.id === s.id);
    if (!m) return;
    m.played++;
    if (res.type === 'draw') return;
    const win = res.type === 'team' ? i % 2 === res.team : i === res.order[0];
    const lose = res.type === 'team' ? !win : res.type === 'loser' && i === res.loser;
    if (win) m.wins++;
    if (lose) m.losses++;
  });
}

/** Hành động của người chơi. Ném lỗi (tiếng Việt) nếu không hợp lệ. */
export function roomAction(r, id, type, p, now, rnd) {
  const me = r.members.find(m => m.id === id);
  if (type === 'join') {
    if (me) {
      if (p.name) me.name = cleanName(p.name);
      me.away = false;
      return;
    }
    if (r.banned?.includes(id)) fail('Bạn đã được mời ra khỏi phòng này');
    if (r.members.length >= MAX) {
      // Nhường chỗ của máy cho người thật, trừ khi máy đang chơi.
      const k = r.status === 'playing' ? -1 : r.members.findLastIndex(m => m.bot);
      if (k < 0) fail('Phòng đã đủ 6 người');
      r.members.splice(k, 1);
    }
    // BR-03: vào lúc đang chơi thì xem, ván sau mới được chia bài.
    r.members.push(member(id, cleanName(p.name), false, now));
    return;
  }
  if (!me) fail('Bạn không ở trong phòng này');
  if (type === 'leave') {
    const i = seatIdx(r, id);
    if (i >= 0) r.g.seats[i].left = true;
    r.members = r.members.filter(m => m !== me);
    passHost(r);
    return;
  }
  if (type === 'move') {
    if (r.status !== 'playing') fail('Ván đã kết thúc');
    const i = seatIdx(r, id);
    if (i < 0) fail('Bạn đang xem, chờ ván sau nhé');
    play(r.g, i, p.move || {}, now);
    r.g.botAt = null;
    finish(r);
    return;
  }
  if (r.host !== id) fail('Chỉ chủ phòng được làm việc này');
  if (type === 'kick') {
    const m = r.members.find(x => x.id === p.id);
    if (!m) return;
    if (m === me) fail('Không thể tự mời mình ra');
    if (m.bot && r.status === 'playing') fail('Ván đang diễn ra');
    // BR-C11: mời người ra được cả lúc đang chơi (máy đánh thay), người đó không vào lại được.
    if (!m.bot) (r.banned ??= []).push(m.id);
    const i = seatIdx(r, m.id);
    if (i >= 0) r.g.seats[i].left = true;
    r.members = r.members.filter(x => x !== m);
    return;
  }
  // Riêng "Cho phép ném meme" đổi được cả giữa ván, vì không ảnh hưởng luật bài.
  if (type === 'opts' && r.status === 'playing' && p.opts?.meme) { r.opts = cleanOpts(r.opts, { meme: p.opts.meme }, r.local); return; }
  if (r.status === 'playing' && !(r.local && type === 'lobby')) fail('Ván đang diễn ra');
  if (type === 'opts') r.opts = cleanOpts(r.opts, p.opts, r.local);
  else if (type === 'addBot') addBot(r);
  else if (type === 'shuffle') r.members = shuffle(r.members, rnd);
  else if (type === 'start') start(r, now, rnd);
  else if (type === 'lobby') { r.status = 'lobby'; r.g = null; }
  else fail('Yêu cầu không hợp lệ');
}

/** Đẩy phòng theo thời gian. awayIds: id những người đang mất kết nối. */
export function tickRoom(r, now, awayIds, rnd) {
  let changed = false;
  for (const m of r.members) {
    const away = !m.bot && awayIds.includes(m.id);
    if (m.away !== away) { m.away = away; changed = true; }
  }
  if (changed) passHost(r);
  if (r.status === 'playing' && tickGame(r.g, now, isBotSeat(r), rnd)) {
    finish(r);
    changed = true;
  }
  return changed;
}

export const roomDue = r => (r.status === 'playing' ? nextDue(r.g) : null);
export const isEmpty = r => r.members.every(m => m.bot);

/** Góc nhìn của một người: KHÔNG có bài người khác, KHÔNG có thứ tự nọc. */
export function viewFor(r, id, now) {
  const due = roomDue(r), g = r.g;
  const v = {
    code: r.code, local: r.local, host: r.host, me: id, status: r.status, round: r.round, opts: { ...DEFAULT_OPTS, ...r.opts }, members: r.members,
    due: due === null ? null : Math.max(0, due - now), g: null,
  };
  if (!g) return v;
  const mine = seatIdx(r, id), auto = isBotSeat(r);
  v.g = {
    opts: g.opts, trump: g.trump, trumpCard: g.trumpCard, deck: g.deck.length, discard: g.discard,
    phase: g.phase, take: g.take, att: g.att, def: g.def, table: g.table, turn: g.turn, result: g.result, ev: g.ev, pick: g.pick,
    left: g.deadline === null ? null : Math.max(0, g.deadline - now),
    mine, hand: mine >= 0 ? g.seats[mine].hand : [],
    seats: g.seats.map((s, i) => ({ id: s.id, name: s.name, bot: s.bot, sub: !s.bot && auto(i), n: s.hand.length, out: s.out, ready: s.ready, passed: s.passed })),
  };
  return v;
}
