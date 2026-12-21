// Hai "bàn chơi" cùng giao diện {act, stop}: OnlineTable hỏi server, LocalTable chạy luật ngay trong trình duyệt.
import { judge } from './memes.js';
import { createRoom, roomAction, tickRoom, roomDue, viewFor } from './room.js';

const KEY = 'tan.token';
function token() {
  let t = localStorage.getItem(KEY);
  if (!t) {
    t = [...crypto.getRandomValues(new Uint8Array(24))].map(b => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem(KEY, t);
  }
  return t;
}

async function api(path, body) {
  let res;
  try {
    res = await fetch('/api/room' + path, {
      method: body ? 'POST' : 'GET',
      headers: { 'x-token': token(), ...(body && { 'content-type': 'application/json' }) },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(12000),
    });
  } catch {
    throw Object.assign(new Error('Mất kết nối, đang thử lại…'), { status: 0 });
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Máy chủ gặp lỗi, thử lại nhé'), { status: res.status });
  return data;
}

export class OnlineTable {
  /** Tạo phòng (type 'create') hoặc vào phòng (type 'join'). */
  static async open(body, onView, onGone) {
    const d = await api('', body);
    return new OnlineTable(d, onView, onGone);
  }

  constructor(d, onView, onGone) {
    Object.assign(this, { code: d.view.code, v: 0, c: -1, voice: 0, onSocial: null, onView, onGone, dead: false, slow: 0 });
    this.wake = () => { if (!document.hidden) this.schedule(0); };
    document.addEventListener('visibilitychange', this.wake);
    addEventListener('online', this.wake);
    this.take(d);
  }

  take(d) {
    if (this.dead) return;
    this.social(d);
    if (d.v < this.v) return; // phản hồi cũ tới muộn
    this.v = d.v;
    if (d.view) {
      this.view = d.view;
      this.dueAt = d.view.due === null ? null : performance.now() + d.view.due;
      this.onView(d.view);
    }
    this.schedule();
  }

  /** Chat + thoại đi kèm phản hồi. Bỏ tin đã nhận (hai lần hỏi có thể chồng nhau). */
  social(d) {
    if (d.c === undefined || !this.onSocial || d.asked === false) return;
    const chat = d.chat?.filter(m => m.seq > this.c);
    this.c = Math.max(this.c, d.c);
    this.onSocial({ ...d, chat });
  }

  schedule(ms) {
    clearTimeout(this.timer);
    if (this.dead) return;
    if (ms === undefined) {
      ms = document.hidden ? 5000 : 1000;
      if (this.view.status === 'playing' && this.dueAt !== null) ms = Math.min(ms, Math.max(250, this.dueAt - performance.now() + 60));
    }
    this.timer = setTimeout(() => this.poll(), ms);
  }

  async poll() {
    const asked = !!this.onSocial;
    try {
      const d = await api(`?code=${this.code}&v=${this.v}&m=${this.voice}${asked ? '&c=' + this.c : ''}`);
      d.asked = asked;
      if (this.slow) this.onView(this.view);
      this.slow = 0;
      this.take(d);
    } catch (e) {
      if (this.dead) return;
      if (e.status === 404 || e.status === 403) { this.stop(); this.onGone(e.message); return; }
      if (++this.slow === 2) this.onGone(null, e.message);
      this.schedule(Math.min(8000, 1000 * 2 ** this.slow));
    }
  }

  /** Gọi server mà không đổi trạng thái bàn (chat, cảm xúc, báo cáo, vé thoại). */
  call(type, p = {}) {
    return api('', { ...p, type, code: this.code });
  }

  async act(type, p = {}) {
    const d = await api('', { ...p, type, code: this.code });
    if (d.view) this.take(d);
  }

  stop() {
    this.dead = true;
    clearTimeout(this.timer);
    document.removeEventListener('visibilitychange', this.wake);
    removeEventListener('online', this.wake);
  }
}

export class LocalTable {
  constructor(name, opts, bots, onView) {
    this.onView = onView;
    this.room = createRoom({ code: '', id: 'me', name, opts: { ...opts, time: opts?.time ?? 0 }, local: true });
    for (let i = 0; i < bots; i++) roomAction(this.room, 'me', 'addBot', {}, 0, Math.random);
    roomAction(this.room, 'me', 'start', {}, Date.now(), Math.random);
    this.step();
  }

  step() {
    clearTimeout(this.timer);
    const now = Date.now();
    tickRoom(this.room, now, [], Math.random);
    // Bản sao: giao diện không bao giờ giữ tham chiếu vào trạng thái thật.
    this.onView(structuredClone(viewFor(this.room, 'me', now)));
    const due = roomDue(this.room);
    if (due !== null && !this.dead) this.timer = setTimeout(() => this.step(), Math.max(0, due - Date.now()));
  }

  /** Chơi với máy: chỉ có ném meme, cùng luật với server. */
  async call(type, p = {}) {
    if (type !== 'meme') return {};
    const now = Date.now(), { members, g } = this.room;
    const j = judge({ members, seats: g?.seats, from: 'me', to: p.to, id: p.meme, hist: this.memes ??= [], now });
    if (j.error) throw new Error(j.error);
    this.memes.push({ from: 'me', to: p.to, at: now, start: j.start });
    return { meme: { seq: this.memes.length, pid: 'me', name: members[0].name, body: JSON.stringify({ to: p.to, id: p.meme }), age: 0 } };
  }

  async act(type, p = {}) {
    roomAction(this.room, 'me', type, p, Date.now(), Math.random);
    if (type !== 'leave') this.step();
  }

  stop() {
    this.dead = true;
    clearTimeout(this.timer);
  }
}
