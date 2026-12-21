import { beats, addRanks, suitOf, rankOf, SUIT_NAMES } from './engine.js';
import { cardBack, card, suitIcon, cardName } from './cards.js';
import { OnlineTable, LocalTable } from './net.js';
import { sound, soundOn, toggleSound, setVolume } from './sound.js';
import * as social from './social.js';
import * as meme from './meme.js';
import { GUIDE, NEWS } from './text.js';

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, ch => `&#${ch.charCodeAt(0)};`);
const COLORS = ['#7a5cff', '#e8405c', '#0f9a62', '#d9730d', '#1f7ad6', '#b5429b'];
const store = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem('tan.' + k)) ?? d; } catch { return d; } },
  set: (k, v) => localStorage.setItem('tan.' + k, JSON.stringify(v)),
};

let table = null, view = null; // bàn đang ngồi + góc nhìn mới nhất
let sel = new Set(), target = null, busy = false; // lá đang chọn, lá tấn định đỡ, đang chờ server
let deadline = null, lastEv = null, lastKey = '', modalKind = null, wasMyTurn = false;

// ───────── tiện ích giao diện ─────────
let toastTimer;
function toast(msg) {
  $('toast').textContent = msg;
  $('toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('show'), 2600);
}
function screen(name) {
  for (const s of document.querySelectorAll('.screen')) s.classList.toggle('active', s.id === 'screen-' + name);
}
function openModal(kind, html) {
  modalKind = kind;
  $('modal-box').innerHTML = html;
  $('modal').classList.add('open');
  $('modal-box').scrollTop = 0;
  $('modal-box').querySelector('button')?.focus({ preventScroll: true });
}
function closeModal() {
  modalKind = null;
  $('modal').classList.remove('open');
  if (view) render(); // hộp tổng kết có thể đang chờ phía sau
}
const avatar = (name, i) => `<span class="av" style="background:${COLORS[i % 6]}">${esc([...name][0].toUpperCase())}</span>`;

// ───────── vào / ra bàn ─────────
function sit(t) {
  table = t;
  if (t instanceof OnlineTable) social.attach(t);
  meme.attach(t);
}
function goHome(msg) {
  table?.stop();
  social.detach();
  meme.detach();
  table = view = null;
  sel.clear();
  modalKind = null;
  $('modal').classList.remove('open');
  history.replaceState(null, '', location.pathname);
  screen('home');
  if (msg) toast(msg);
}
function onView(v) {
  const newRound = !view || view.round !== v.round || view.status !== v.status;
  view = v;
  deadline = v.g?.left == null ? null : performance.now() + v.g.left;
  if (newRound) { sel.clear(); target = null; if (modalKind === 'sum' || modalKind === 'leave') { modalKind = null; $('modal').classList.remove('open'); } }
  if (!v.local) history.replaceState(null, '', '?room=' + v.code);
  playEvent(v.g);
  render();
}
function onGone(gone, warn) {
  if (gone) goHome(gone); else toast(warn);
}
function myName() {
  const n = $('name').value.trim();
  if (n) store.set('name', n);
  return n;
}
async function guard(fn) {
  if (busy) return;
  busy = true;
  document.body.classList.add('busy');
  try { await fn(); } catch (e) { toast(e.message); } finally {
    busy = false;
    document.body.classList.remove('busy');
  }
}
const act = (type, p) => guard(() => table?.act(type, p));
const move = m => guard(async () => {
  try { await table?.act('move', { move: m }); } finally { sel.clear(); target = null; if (view) render(); }
});

function needName() {
  const n = myName();
  if (!n) { $('name').focus(); toast('Nhập tên của bạn trước nhé'); }
  return n;
}
const joinRoom = code => {
  if (!/^[A-Z0-9]{5}$/.test(code)) { $('join-code').focus(); return toast('Mã phòng gồm 5 ký tự'); }
  const name = needName();
  if (name) guard(async () => sit(await OnlineTable.open({ type: 'join', code, name }, onView, onGone)));
};

$('btn-create').onclick = () => {
  const name = needName();
  if (name) guard(async () => sit(await OnlineTable.open({ type: 'create', name, opts: store.get('opts', {}) }, onView, onGone)));
};
$('join-form').onsubmit = e => { e.preventDefault(); joinRoom($('join-code').value.trim().toUpperCase()); };
$('btn-offline').onclick = () => {
  const o = store.get('offline', { opts: {}, bots: 2 });
  if (o.opts.team && o.bots !== 3) o.opts.team = false;
  sit(new LocalTable(myName() || 'Bạn', o.opts, o.bots, onView));
};

// ───────── phòng chờ ─────────
const OPTS = [
  ['deal', '🖐️ Số lá mỗi người', [[8, '8 lá'], [6, '6 lá']], o => (o.deal === 8 ? 'Bàn 5–6 người nên chọn 6 lá để nọc còn nhiều bài.' : 'Hết mỗi lượt, ai thiếu bài thì bốc bù cho đủ, tới khi hết nọc.')],
  ['first', '🚩 Ai tấn trước', [['A', 'Chủ phòng'], ['B', 'Bốc lá đếm'], ['C', 'Chủ nhỏ nhất']], o => ({ A: 'Ván đầu chủ phòng đi trước, các ván sau người hết bài đầu tiên ván trước đi trước.', B: 'Lật ngẫu nhiên một lá rồi đếm từ chủ phòng (A = 1, J = 11, Q = 12, K = 13).', C: 'Người cầm lá chủ nhỏ nhất đi trước.' })[o.first]],
  ['addAfterTake', '⚔️ Tấn thêm khi người đỡ đã ôm', [[false, 'Không'], [true, 'Được']], o => (o.addAfterTake ? 'Người đỡ bấm Bốc hết rồi vẫn bị ném thêm lá cùng số.' : 'Người đỡ bấm Bốc hết là lượt dừng ngay.')],
  ['team', '🤝 Kiểu chơi', [[false, 'Cá nhân'], [true, 'Chéo cánh (2 đấu 2)']], o => (o.team ? 'Đúng 4 người, ngồi xen kẽ. Đội nào cả hai hết bài trước thì thắng.' : 'Ai còn bài sau cùng là người thua.')],
  ['firstWin', '🏁 Dừng khi có người hết bài đầu tiên', [[false, 'Không'], [true, 'Có']], o => (o.team ? 'Không áp dụng cho Chéo cánh.' : o.firstWin ? 'Người hết bài đầu tiên thắng, ván dừng luôn.' : 'Chơi tới khi biết ai thua.')],
  ['swap2', '🔁 Đổi lá 2 chủ', [[false, 'Không'], [true, 'Có']], () => 'Trước lượt đầu, người cầm 2 chủ được đổi lấy lá chủ dưới nọc; người kế tiếp sẽ tấn trước.'],
  ['time', '⏱️ Thời gian mỗi hành động', [[15, '15 giây'], [30, '30 giây'], [60, '60 giây']], () => 'Hết giờ: người tấn tự ra lá nhỏ nhất, người đỡ tự Bốc hết.'],
  ['meme', '🎵 Ném meme nhạc', [['on', 'Bật'], ['image', 'Chỉ hình'], ['off', 'Tắt']], () => 'Bấm vào một người chơi để ném meme. Đổi được cả giữa ván trong ⚙️ Cài đặt.'],
];

function renderLobby() {
  const v = view, host = v.host === v.me, n = v.members.length, o = v.opts;
  $('code-box').hidden = v.local;
  $('code-box').style.display = v.local ? 'none' : '';
  $('room-code').textContent = v.code;
  $('pcount').textContent = `${n}/6 người`;
  $('plist').innerHTML = v.members.map((m, i) => `<li class="${m.away ? 'off' : ''}" data-pid="${esc(m.id)}">${avatar(m.name, i)}
    <span class="nm">${esc(m.name)} <small>${[m.id === v.me && 'bạn', m.id === v.host && !v.local && 'chủ phòng', m.bot && 'máy', m.away && 'mất kết nối', m.played && `thắng ${m.wins} · thua ${m.losses}`].filter(Boolean).map(x => '· ' + x).join(' ')}</small></span>
    ${o.team ? `<span class="team t${i % 2}">Đội ${i % 2 + 1}</span>` : ''}
    ${m.id !== v.me ? `<button class="toss" data-toss="${esc(m.id)}" data-name="${esc(m.name)}" title="Ném meme" aria-label="Ném meme cho ${esc(m.name)}">🎵</button>` : ''}
    ${host && m.id !== v.me ? `<button class="x" data-kick="${m.id}" aria-label="Mời ${esc(m.name)} ra">✕</button>` : ''}</li>`).join('');
  $('add-box').innerHTML = host ? `${n < 6 ? '<button class="btn" data-act="addBot">+ Thêm máy</button>' : ''}${n > 1 ? '<button class="btn" data-act="shuffle">🔀 Đổi chỗ</button>' : ''}` : '';
  $('opts').innerHTML = OPTS.filter(([k]) => k !== 'meme' || !v.local).map(([k, label, choices, hint]) => `<div class="opt"><b>${label}</b><div class="seg">${(k === 'time' && v.local ? [[0, 'Không giới hạn'], ...choices] : choices)
    .map(([val, t], i) => `<button data-opt="${k}" data-val='${JSON.stringify(val)}' aria-pressed="${o[k] === val}" ${host ? '' : 'disabled'}>${t}</button>`).join('')}</div><small>${hint(o)}</small></div>`).join('');
  const why = n < 2 ? 'Cần ít nhất 2 người. Gửi link cho bạn bè hoặc thêm máy.' : o.team && n !== 4 ? `Chéo cánh cần đúng 4 người (đang có ${n}).` : '';
  $('wait-msg').textContent = host ? why : 'Đang chờ chủ phòng bắt đầu…';
  $('btn-start').parentElement.hidden = !host;
  $('btn-start').disabled = !!why;
}
$('screen-lobby').onclick = e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.kick) {
    const m = view.members.find(x => x.id === b.dataset.kick);
    if (m && (m.bot || confirm(`Mời ${m.name} ra khỏi phòng? Người này sẽ không vào lại được phòng này.`))) act('kick', { id: m.id });
  }
  else if (b.dataset.act) act(b.dataset.act);
  else if (b.dataset.opt) {
    const opts = { [b.dataset.opt]: JSON.parse(b.dataset.val) };
    if (!view.local) store.set('opts', { ...view.opts, ...opts });
    act('opts', { opts });
  }
};
$('btn-start').onclick = () => {
  if (view.local) store.set('offline', { opts: view.opts, bots: view.members.length - 1 });
  act('start');
};
$('btn-leave-lobby').onclick = () => leave();
$('btn-copy').onclick = async () => {
  const link = `${location.origin}/?room=${view.code}`;
  try { await navigator.clipboard.writeText(link); toast('Đã sao chép link phòng'); } catch { prompt('Sao chép link phòng:', link); }
};
async function leave() {
  const t = table;
  goHome();
  try { await t?.act('leave'); } catch { /* đã rời phía mình rồi */ }
}

// ───────── ván chơi ─────────
/** Việc mình cần làm lúc này. */
function myRole(g) {
  const i = g.mine;
  if (i < 0 || g.seats[i].out || g.result) return 'watch';
  if (g.phase === 'swap') return g.seats[i].ready ? 'watch' : 'swap';
  if (g.phase === 'attack') return i === g.att ? 'attack' : 'watch';
  if (g.phase === 'defend' && i === g.def && g.table.some(p => p.d === null)) return 'defend';
  if ((g.phase === 'defend' || g.phase === 'taking') && i !== g.def && !(g.opts.team && i % 2 === g.def % 2) && more(g) > 0) {
    const ranks = addRanks(g.table);
    if (g.hand.some(c => ranks.has(rankOf(c)))) return 'add';
  }
  return 'watch';
}
const more = g => g.seats[g.def].n - g.table.filter(p => p.d === null).length;
const openTargets = (g, c) => g.table.map((p, i) => i).filter(i => g.table[i].d === null && beats(c, g.table[i].a, g.trump));

function playable(g, role) {
  if (role === 'attack') {
    const picked = [...sel][0];
    return c => picked === undefined || rankOf(c) === rankOf(picked);
  }
  if (role === 'add') { const r = addRanks(g.table); return c => r.has(rankOf(c)); }
  if (role === 'defend') return c => openTargets(g, c).length > 0;
  return () => false;
}

function message(g, role) {
  const nm = i => (i === g.mine ? 'bạn' : esc(g.seats[i].name));
  const open = g.table.some(p => p.d === null);
  switch (role) {
    case 'swap': return g.hand.includes(g.trump * 13) ? '🔁 Bạn có 2 chủ: đổi lấy lá chủ dưới nọc không?' : '🔁 Ai cầm 2 chủ có thể đổi trước khi bắt đầu';
    case 'attack': return `⚔️ Tới lượt bạn tấn ${nm(g.def)}: chọn 1 lá hoặc nhiều lá cùng số`;
    case 'defend': return `🛡️ Bạn đang đỡ: chạm lá cùng chất lớn hơn, hoặc lá chủ ${suitIcon(g.trump)}`;
    case 'add': return g.seats[g.mine].passed ? 'Đợi người khác…' : g.phase === 'taking' ? `😈 ${nm(g.def)} sẽ ôm bài, ném thêm lá cùng số?` : open ? `⚔️ Bạn có thể tấn thêm lá cùng số vào ${nm(g.def)}` : `🛡️ ${nm(g.def)} đỡ hết rồi. Tấn thêm hay cho qua?`;
  }
  if (g.result) return '';
  const lead = g.mine < 0 ? '👀 Bạn đang xem. ' : g.seats[g.mine].out ? '🎉 Bạn đã hết bài! ' : '';
  if (g.phase === 'sweep') return g.take ? `😵 ${cap(nm(g.def))} ôm ${count(g)} lá` : `✅ ${cap(nm(g.def))} đỡ được hết!`;
  if (g.phase === 'swap') return lead + 'Chờ mọi người xem có đổi 2 chủ không…';
  if (g.phase === 'attack') return `${lead}${cap(nm(g.att))} đang chọn lá tấn ${nm(g.def)}…`;
  if (g.phase === 'taking' || !open) return lead + 'Chờ mọi người tấn thêm hoặc bỏ lượt…';
  return `${lead}${cap(nm(g.def))} đang đỡ…`;
}
const you = (s, i, g) => (i === g.mine && s.name !== 'Bạn' ? ' (bạn)' : '');
const cap = s => (s === 'bạn' ? 'Bạn' : s);
const count = g => g.table.reduce((n, p) => n + (p.d === null ? 1 : 2), 0);

function renderGame() {
  const v = view, g = v.g, role = myRole(g), team = g.opts.team;
  // Bỏ các lá đang chọn không còn hợp lệ.
  for (const c of [...sel]) if (!g.hand.includes(c) || (role !== 'attack' && role !== 'add')) sel.delete(c);
  const can = playable(g, role);
  for (const c of [...sel]) if (!can(c)) sel.delete(c);
  if (role !== 'defend' || g.table[target]?.d !== null) target = null;

  $('round').innerHTML = `Nọc ${g.deck} · Chủ ${suitIcon(g.trump)} ${SUIT_NAMES[g.trump]}`;
  $('btn-sound').textContent = soundOn() ? '🔊' : '🔇';

  $('seats').classList.toggle('many', g.seats.length > 4);
  $('seats').innerHTML = g.seats.map((s, i) => {
    const lost = g.result?.type === 'loser' && g.result.loser === i;
    const cls = [i === g.mine ? 'me' : 'tap', s.out ? 'out' : lost ? 'lose' : i === g.att ? 'att' : i === g.def && 'def'].filter(Boolean).join(' ');
    const badge = s.out ? `✓ Hạng ${s.out}` : lost ? 'Thua' : i === g.att ? '⚔️ Tấn' : i === g.def ? (g.take || g.phase === 'taking' ? '😵 Ôm' : '🛡️ Đỡ') : s.passed && g.phase !== 'sweep' && g.phase !== 'attack' ? 'Xong' : '';
    return `<div class="seat ${cls}" data-pid="${esc(s.id)}" ${i === g.mine ? '' : `data-name="${esc(s.name)}" role="button" tabindex="0" aria-label="${esc(s.name)}, mở thẻ người chơi"`}>${badge ? `<span class="role">${badge}</span>` : ''}${team ? `<span class="dot t${i % 2}" title="Đội ${i % 2 + 1}"></span>` : ''}${avatar(s.name, i)}
      <b>${esc(s.name)}${you(s, i, g)}</b><small>${s.out ? 'Hết bài' : `🂠 ${s.n} lá`}${s.sub ? ' · máy thay' : ''}</small></div>`;
  }).join('');

  $('pile').innerHTML = g.deck
    ? `${card(g.trumpCard, { cls: 'trump' })}${g.deck > 1 ? cardBack : ''}<span class="tsuit">${suitIcon(g.trump)}</span><span class="cnt" title="Số lá còn trong nọc">${g.deck}</span>`
    : `<div class="ts"><span>${suitIcon(g.trump)}</span>Hết nọc</div>`;

  // Chỉ lá vừa xuất hiện mới có hiệu ứng.
  const fresh = new Set(g.ev && g.ev.n !== lastEv?.drawn ? g.ev.cards : []);
  if (g.ev) lastEv = { ...lastEv, drawn: g.ev.n };
  const selected = role === 'defend' ? target ?? g.table.findIndex(p => p.d === null) : -1;
  $('tbl').classList.toggle('many', g.table.length > 6);
  $('tbl').innerHTML = g.table.length
    ? g.table.map((p, i) => {
      const tg = role === 'defend' && p.d === null;
      const inner = card(p.a, { cls: fresh.has(p.a) ? 'new' : '' }) + (p.d === null ? '' : card(p.d, { cls: 'd' + (fresh.has(p.d) ? ' new' : '') }));
      return tg ? `<button type="button" class="pair tg ${i === selected ? 'on' : ''}" data-i="${i}" aria-label="Đỡ lá ${cardName(p.a)}">${inner}</button>` : `<div class="pair">${inner}</div>`;
    }).join('')
    : `<div class="empty">${g.phase === 'attack' ? (role === 'attack' ? 'Bàn trống – bạn ra bài đi!' : 'Bàn trống') : ''}</div>`;

  $('msg').innerHTML = message(g, role);

  const n = sel.size;
  const B = (id, label, pri, dis) => `<button class="btn ${pri ? 'pri' : ''}" data-do="${id}" ${dis ? 'disabled' : ''}>${label}</button>`;
  let acts = '';
  if (role === 'swap') acts = (g.hand.includes(g.trump * 13) ? B('swap', '🔁 Đổi 2 chủ', true) : '') + B('ready', g.hand.includes(g.trump * 13) ? 'Giữ lại' : 'Sẵn sàng');
  else if (role === 'attack') acts = B('attack', n ? `⚔️ Tấn ${n} lá` : '⚔️ Tấn', true, !n);
  else if (role === 'defend') acts = B('take', `😵 Bốc hết (${count(g)} lá)`);
  else if (role === 'add' && !g.seats[g.mine].passed) acts = B('add', n ? `⚔️ Tấn thêm ${n} lá` : '⚔️ Tấn thêm', true, !n) + (g.phase === 'taking' || !g.table.some(p => p.d === null) ? B('pass', '✋ Xong') : '');
  else if (g.result) acts = B('sum', '🏆 Xem kết quả', true);
  if ($('acts').innerHTML !== acts) $('acts').innerHTML = acts;

  renderHand(g, role, can);
  const mine = role === 'attack' || role === 'defend';
  if (mine && !wasMyTurn) sound('turn');
  wasMyTurn = mine;
  if (v.status === 'ended' && !modalKind) showSummary();
}

function renderHand(g, role, can) {
  const order = s => (s === g.trump ? 9 : [0, 3, 1, 2].indexOf(s)); // đen đỏ xen kẽ, chủ nằm cuối
  const hand = g.hand.slice().sort((a, b) => order(suitOf(a)) - order(suitOf(b)) || a - b);
  const el = $('hand');
  if (!hand.length) { el.innerHTML = `<div class="empty">${g.mine < 0 ? 'Bạn sẽ được chia bài từ ván sau' : ''}</div>`; return; }
  const act = role !== 'watch' && role !== 'swap' && !(role === 'add' && g.seats[g.mine].passed);
  el.innerHTML = hand.map(c => card(c, { tag: 'button', cls: [suitOf(c) === g.trump && 'tr', act && (sel.has(c) ? 'sel' : can(c) ? 'ok' : 'dim')].filter(Boolean).join(' '), attrs: `aria-pressed="${sel.has(c)}"` })).join('');
  const cw = el.firstElementChild.offsetWidth, room = el.clientWidth - 16;
  el.style.setProperty('--ov', Math.max(-0.7, Math.min(-0.12, ((room - cw) / Math.max(1, hand.length - 1)) / cw - 1)).toFixed(3));
}

$('hand').onclick = e => {
  const el = e.target.closest('[data-c]');
  if (!el || busy) return;
  const g = view.g, c = +el.dataset.c, role = myRole(g);
  if (role === 'defend') {
    const t = openTargets(g, c);
    if (!t.length) return toast('Lá này không đỡ được');
    const i = target !== null && t.includes(target) ? target : t[0];
    return move({ type: 'defend', i, card: c });
  }
  if ((role !== 'attack' && role !== 'add') || (role === 'add' && g.seats[g.mine].passed)) return;
  if (sel.has(c)) sel.delete(c);
  else {
    if (role === 'attack' && sel.size && !playable(g, role)(c)) sel.clear(); // đổi ý sang số khác
    if (role === 'add' && !playable(g, role)(c)) return toast('Phải cùng số với lá trên bàn');
    if (sel.size >= more(g)) return toast(`${g.seats[g.def].name} chỉ đỡ thêm được ${more(g)} lá`);
    sel.add(c);
  }
  const x = $('hand').scrollLeft;
  renderGame();
  $('hand').scrollLeft = x;
  $('hand').querySelector(`[data-c="${c}"]`)?.focus({ preventScroll: true });
};
$('tbl').onclick = e => {
  const p = e.target.closest('.pair.tg');
  if (p) { target = +p.dataset.i; renderGame(); }
};
$('acts').onclick = e => {
  const d = e.target.closest('[data-do]')?.dataset.do;
  if (!d) return;
  if (d === 'sum') showSummary();
  else if (d === 'attack' || d === 'add') move({ type: d, cards: [...sel] });
  else move({ type: d });
};

function playEvent(g) {
  if (!g?.ev) { lastEv = null; return; }
  const key = view.round + ':' + g.ev.n;
  if (key === lastKey) return;
  lastKey = key;
  if (view.status === 'ended') {
    const r = g.result, i = g.mine;
    if (i >= 0 && r.type !== 'draw') sound((r.type === 'team' ? i % 2 !== r.team : r.type === 'loser' ? i === r.loser : i !== r.order[0]) ? 'lose' : 'win');
    return;
  }
  sound(g.ev.type);
  const who = g.ev.seat === g.mine ? 'Bạn' : g.seats[g.ev.seat].name;
  if (g.ev.type === 'swap') toast(`${who} đã đổi 2 chủ`);
  if (g.ev.type === 'deal' && g.pick !== null) toast(`Lật được ${cardName(g.pick)}: ${who} tấn trước`);
}

function showSummary() {
  const v = view, g = v.g, r = g.result, host = v.host === v.me, nm = i => (i === g.mine ? 'Bạn' : esc(g.seats[i].name));
  const title = r.type === 'draw' ? '🤝 Ván hòa!'
    : r.type === 'first' ? `🏆 ${nm(r.order[0])} thắng!`
      : r.type === 'team' ? `🏆 Đội ${r.team + 1} thắng!`
        : r.loser === g.mine ? '😵 Bạn ôm bài cuối, thua rồi!' : `😈 ${nm(r.loser)} ôm bài cuối, thua!`;
  const lose = i => (r.type === 'team' ? i % 2 !== r.team : r.type === 'loser' && i === r.loser);
  const medal = (i, k) => (lose(i) ? '😵' : ['🥇', '🥈', '🥉'][k] || k + 1);
  openModal('sum', `<h2>${title}</h2><p class="sub">Ván ${v.round} · ${g.turn} lượt tấn</p><ol class="sum">${r.order.map((i, k) => {
    const s = g.seats[i], m = v.members.find(x => x.id === s.id);
    return `<li class="${lose(i) ? 'lose' : ''}"><span class="md">${r.type === 'draw' ? '🤝' : medal(i, k)}</span>${avatar(s.name, i)}<span class="nm">${esc(s.name)}${you(s, i, g)}<small>${s.n ? `còn ${s.n} lá` : 'hết bài'}${m ? ` · thắng ${m.wins} · thua ${m.losses}` : ' · đã rời'}</small></span>${g.opts.team ? `<span class="team t${i % 2}">Đội ${i % 2 + 1}</span>` : ''}</li>`;
  }).join('')}</ol>
  ${host ? '' : '<p class="wait">Đang chờ chủ phòng chia ván mới…</p>'}
  <div class="btns">${host ? '<button class="btn pri" data-m="start">🃏 Ván mới</button><button class="btn" data-m="lobby">⚙️ Phòng chờ</button>' : ''}<button class="btn" data-m="leave">Rời bàn</button></div>`);
}

$('btn-leave').onclick = () => {
  if (view.status === 'ended') return leave();
  const watching = view.g.mine < 0;
  openModal('leave', `<h2>Rời ván?</h2><p class="sub">${view.local ? 'Ván đang chơi với máy sẽ kết thúc.' : watching ? 'Bạn đang xem ván này.' : 'Máy sẽ đánh tiếp thay bạn tới hết ván.'}</p>
    <div class="btns"><button class="btn pri" data-m="close">Chơi tiếp</button>${view.local ? '<button class="btn" data-m="lobby">⚙️ Đổi luật bàn</button>' : ''}<button class="btn" data-m="leave">Rời ván</button></div>`);
};
$('btn-sound').onclick = () => { $('btn-sound').textContent = toggleSound() ? '🔊' : '🔇'; };
$('modal').onclick = e => {
  const m = e.target.closest('[data-m]')?.dataset.m;
  if (e.target === $('modal') && modalKind !== 'sum') return closeModal();
  if (m === 'close') closeModal();
  else if (m === 'leave') leave();
  else if (m) act(m); // start | lobby
};
addEventListener('keydown', e => { if (e.key === 'Escape' && modalKind && modalKind !== 'sum') closeModal(); });
function openSettings() {
  const s = social.settings;
  const range = (k, label, hint = '') => `<label class="set"><b>${label}</b><input type="range" min="0" max="100" step="5" value="${s[k]}" data-set="${k}"><output>${s[k]}</output>${hint}</label>`;
  const flip = (k, label, yes, no) => `<div class="set"><b>${label}</b><div class="seg">${[[true, yes], [false, no]].map(([v, t]) => `<button data-flip="${k}" data-val="${v}" aria-pressed="${s[k] === v}">${t}</button>`).join('')}</div></div>`;
  const pick3 = (attr, label, cur, list) => `<div class="set"><b>${label}</b><div class="seg">${list.map(([v, t]) => `<button ${attr} data-val="${v}" aria-pressed="${cur === v}">${t}</button>`).join('')}</div></div>`;
  const off = Object.entries(meme.muted);
  openModal('info', `<h2>⚙️ Cài đặt</h2>${flip('chatBtn', '💬 Nút chat phòng trong ván', 'Hiện', 'Ẩn')}${flip('ping', '📨 Âm báo khi có tin mới', 'Bật', 'Tắt')}${range('sfx', '🔔 Âm lượng hiệu ứng')}${range('voice', '🎙️ Âm lượng kênh thoại', '<small>Trên iPhone hãy dùng phím âm lượng của máy; kéo về 0 vẫn tắt tiếng được.</small>')}
    ${pick3('data-pick="meme"', '🎵 Nhận meme nhạc', s.meme, [['on', 'Bật'], ['image', 'Chỉ hình'], ['off', 'Tắt hẳn']])}${range('memeVol', '🎶 Âm lượng meme')}
    ${off.length ? `<div class="set"><b>🔕 Đã tắt meme của</b><div class="muted">${off.map(([id, n]) => `<button class="vb" data-unmute="${esc(id)}">${esc(n)} ✕</button>`).join('')}</div></div>` : ''}
    ${view && !view.local && view.host === view.me ? pick3('data-rule', '👑 Luật bàn: cho phép ném meme', view.opts.meme, [['on', 'Bật'], ['image', 'Chỉ hình'], ['off', 'Tắt']]) : ''}
    <p class="note">Cài đặt được nhớ trên máy này.</p><div class="btns"><button class="btn pri" data-m="close">Xong</button></div>`);
}
$('modal-box').addEventListener('input', e => {
  const k = e.target.dataset.set;
  if (!k) return;
  e.target.nextElementSibling.textContent = e.target.value;
  social.setSetting(k, +e.target.value);
  if (k === 'sfx') setVolume(e.target.value / 100);
});
$('modal-box').addEventListener('change', e => { if (e.target.dataset.set === 'sfx') sound('defend'); });
$('modal-box').addEventListener('click', e => {
  const b = e.target.closest('[data-flip],[data-pick],[data-rule],[data-unmute]');
  if (!b) return;
  if (b.dataset.unmute) { meme.setMuted(b.dataset.unmute, null); (b.parentElement.children.length > 1 ? b : b.closest('.set')).remove(); return; }
  if (b.dataset.flip) social.setSetting(b.dataset.flip, b.dataset.val === 'true');
  else if (b.dataset.pick) { social.setSetting(b.dataset.pick, b.dataset.val); meme.sync(); }
  else { const opts = { meme: b.dataset.val }; store.set('opts', { ...view.opts, ...opts }); act('opts', { opts }); }
  for (const x of b.parentElement.children) x.setAttribute('aria-pressed', x === b);
});
for (const b of document.querySelectorAll('[data-open]')) b.onclick = () => (b.dataset.open === 'settings' ? openSettings() : openInfo(b));
function openInfo(b) {
  openModal('info', (b.dataset.open === 'guide' ? GUIDE : NEWS) + '<div class="btns"><button class="btn pri" data-m="close">Đã hiểu</button></div>');
}
social.init(toast, meme.receive);
meme.init(toast);
setVolume(social.settings.sfx / 100);

function render() {
  if (!view) return;
  if (view.status === 'lobby') { screen('lobby'); renderLobby(); } else { screen('game'); renderGame(); }
  const myTurn = view.status === 'playing' && ['attack', 'defend'].includes(myRole(view.g));
  if (!view.local) social.update(view, myTurn);
  meme.update(view, myTurn);
}
setInterval(() => {
  const show = view?.status === 'playing' && deadline !== null && view.g.phase !== 'sweep';
  const s = show ? Math.max(0, Math.ceil((deadline - performance.now()) / 1000)) : null;
  $('cd').textContent = show ? s + 's' : '';
  $('cd').classList.toggle('low', show && s <= 5);
}, 250);
addEventListener('resize', () => { if (view?.g) renderGame(); });

// ───────── khởi động ─────────
$('hero').innerHTML = [[5, -16, 6], [25, -5, 0], [50, 6, 0], [12, 17, 6]].map(([c, r, up]) => card(c, { attrs: `style="--rot:${r}deg;--up:${up}px"` })).join('');
$('name').value = store.get('name', '');
const invited = new URLSearchParams(location.search).get('room')?.trim().toUpperCase();
if (invited) {
  $('join-code').value = invited;
  if ($('name').value) joinRoom(invited);
  else { $('name').focus(); toast('Nhập tên rồi bấm Vào để vào phòng ' + invited.slice(0, 5)); }
}
