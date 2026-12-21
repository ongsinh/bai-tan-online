// Ném meme kèm nhạc: thẻ người chơi, meme bay tới ghế, hàng đợi, phát nhạc. Chạy cả online lẫn chơi với máy.
import { MEMES, MEME_MS, FLY_MS, COOLDOWN, memeOf, isPlayer } from './memes.js';
import { settings, inCall } from './social.js';
import { soundOn, blocked, unlock, loadClip, playClip } from './sound.js';

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, ch => `&#${ch.charCodeAt(0)};`);
const newId = () => [...crypto.getRandomValues(new Uint8Array(12))].map(b => b.toString(16).padStart(2, '0')).join('');
const PHONE = matchMedia('(max-width:999px)'), CALM = matchMedia('(prefers-reduced-motion:reduce)');
const img = id => `/meme/${id}.webp`;
const SOUND_WAIT = 3000; // BR-M06

let toast = () => {}, table = null, view = null, busyTurn = false, coolUntil = 0;
let card = null; // { pid, from: seq của meme vừa nhận, nếu mở từ meme }
const lanes = new Map(); // người nhận → { now, wait: [] }
let seen = new Set();

// ───────── người đã bị mình tắt meme (nhớ trên máy, giữ qua các phòng) ─────────
export const muted = (() => { try { return JSON.parse(localStorage.getItem('tan.memeMute')) ?? {}; } catch { return {}; } })();
export function setMuted(pid, name) {
  if (name) muted[pid] = name; else delete muted[pid];
  localStorage.setItem('tan.memeMute', JSON.stringify(muted));
  sync();
}
/** Báo server mình có nhận meme không, để người ném được từ chối ngay. */
let syncTimer;
export function sync() {
  if (settings.meme === 'off') clearAll();
  renderCard();
  clearTimeout(syncTimer);
  const t = table;
  if (!t || view?.local) return;
  t.call('memePrefs', { off: settings.meme === 'off', mute: Object.keys(muted) }).catch(() => { if (table === t) syncTimer = setTimeout(sync, 5000); });
}

// ───────── nối với bàn ─────────
export function init(showToast) { toast = showToast; }
export function attach(t) {
  const v = t.view ?? view; // bàn với máy đã vẽ xong trước khi ngồi vào
  detach();
  table = t;
  view = v;
  sync();
  // Tải nền sau khi đã vào phòng, không chặn ván.
  setTimeout(preload, 600);
}
export function detach() {
  clearTimeout(syncTimer);
  clearAll();
  closeCard();
  table = view = null;
  seen = new Set();
  coolUntil = 0;
}
export function update(v, myTurn) {
  view = v;
  if (myTurn && !busyTurn) closeCard(); // BR-M09
  busyTurn = myTurn;
  if (v.opts.meme === 'off') for (const l of lanes.values()) l.wait = [];
  const here = new Set(v.members.map(m => m.id));
  for (const [pid, l] of lanes) {
    if (!here.has(pid)) { l.now?.end(true); lanes.delete(pid); continue; }
    l.wait = l.wait.filter(m => here.has(m.pid));
    l.now?.place();
  }
  if (card) renderCard();
}

// ───────── tải sẵn ─────────
const clips = new Map();
let loaded = false;
const clip = id => {
  if (!clips.has(id)) clips.set(id, loadClip(`/meme/nhac-${memeOf(id).sound}.mp3`).then(b => (clips.get(id).buf = b)).catch(() => clips.delete(id)));
  return clips.get(id);
};
function preload() {
  if (loaded || !table) return;
  loaded = true;
  for (const m of MEMES) { new Image().src = img(m.id); clip(m.id); }
}

// ───────── phát nhạc: mỗi lúc một đoạn ─────────
let playing = null; // { stop, until }
const loudness = () => (settings.memeVol / 100) * (inCall() ? 0.6 : 1); // BR-M12
const mayHear = () => soundOn() && settings.meme === 'on' && settings.memeVol > 0 && view?.opts.meme !== 'image';
function play(id, offset = 0) {
  const buf = clips.get(id)?.buf;
  if (!buf || !loudness()) return null;
  const p = { stop: playClip(buf, loudness(), offset), until: Date.now() + buf.duration * 1000 - offset * 1000 };
  playing = p;
  return p;
}
function stopSound() { playing?.stop(); playing = null; }
function playWhenFree(item) {
  if (!mayHear()) return;
  const left = (playing?.until ?? 0) - Date.now();
  if (left > SOUND_WAIT) return;
  const go = () => {
    if (item.dead || !mayHear() || (playing?.until ?? 0) > Date.now() + 50) return;
    if (blocked()) { item.el.classList.add('quiet'); return; } // hiện nút 🔈
    play(item.id);
  };
  if (left > 0) setTimeout(go, left); else go();
}

// ───────── nhận và hiện meme ─────────
export function receive(m) {
  if (!view || seen.has(m.seq)) return;
  seen.add(m.seq);
  let b;
  try { b = JSON.parse(m.body); } catch { return; }
  // Vào lại sau khi mất mạng thì không phát lại meme cũ.
  if (m.age > 8 || settings.meme === 'off' || muted[m.pid] || !memeOf(b.id) || !view.members.some(x => x.id === b.to)) return;
  if (!lanes.has(b.to)) lanes.set(b.to, { now: null, wait: [] });
  const lane = lanes.get(b.to), item = { seq: m.seq, pid: m.pid, name: m.name, to: b.to, id: b.id };
  if (lane.now) { if (lane.wait.length < 3) lane.wait.push(item); lane.now.place(); } else start(lane, item);
}

const anchorOf = pid => document.querySelector(`.screen.active [data-pid="${CSS.escape(pid)}"]`);
const short = pid => (pid === view.me ? 'bạn' : view.members.find(m => m.id === pid)?.name ?? '');
function start(lane, item) {
  const el = document.createElement('div'), forMe = item.to === view.me;
  el.className = 'meme';
  el.innerHTML = `<${forMe ? 'button' : 'div'} class="pic"><img src="${img(item.id)}" alt="${esc(memeOf(item.id).name)}" draggable="false"></${forMe ? 'button' : 'div'}>
    <button class="hear">🔈 Bật tiếng</button><span class="who2" translate="no"><i>${esc(item.pid === view.me ? 'Bạn' : item.name)}</i> ➜ <i>${esc(short(item.to))}</i><b></b></span>`;
  document.body.append(el);
  const began = Date.now(), fly = CALM.matches ? 0 : FLY_MS;
  item.el = el;
  item.place = () => {
    el.classList.toggle('mini', busyTurn);
    el.querySelector('.who2 b').textContent = lane.wait.length ? ` +${lane.wait.length}` : '';
    const a = anchorOf(item.to);
    el.style.visibility = a ? '' : 'hidden';
    if (!a) return;
    const r = a.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight, game = view.status !== 'lobby';
    // Máy tính: ngay dưới ghế. Điện thoại: trên hình đại diện. Không bao giờ chạm hàng nút và bài trên tay (BR-M09).
    const floor = game ? document.querySelector('.msgrow').getBoundingClientRect().top - 2 : innerHeight - 90;
    const top = game && !PHONE.matches ? r.bottom - 12 : r.top + (game ? 0 : r.height / 2 - h / 2);
    el.style.left = Math.max(4, Math.min(innerWidth - w - 4, r.left + r.width / 2 - w / 2)) + 'px';
    el.style.top = Math.max(4, Math.min(floor - h, top)) + 'px';
  };
  item.end = skipNext => {
    if (item.dead) return;
    item.dead = true;
    clearTimeout(item.timer);
    el.remove();
    lane.now = null;
    if (!skipNext && lane.wait.length && view) start(lane, lane.wait.shift());
  };
  lane.now = item;
  item.place();
  const from = anchorOf(item.pid)?.getBoundingClientRect();
  if (fly && from) {
    const r = el.getBoundingClientRect();
    const dx = from.left + from.width / 2 - r.left - r.width / 2, dy = from.top + from.height / 2 - r.top - r.height / 2;
    el.animate([{ transform: `translate(${dx}px,${dy}px) scale(.35) rotate(-200deg)` }, { transform: 'scale(1.15) rotate(8deg)', offset: 0.85 }, { transform: 'none' }], { duration: fly, easing: 'cubic-bezier(.3,.6,.4,1)' });
  }
  setTimeout(() => { if (!item.dead) playWhenFree(item); }, fly);
  item.timer = setTimeout(() => item.end(), fly + MEME_MS);
  el.querySelector('.hear').onclick = async () => {
    el.classList.remove('quiet');
    await unlock();
    const at = (Date.now() - began - fly) / 1000;
    if (!item.dead && at < 4.5 && mayHear()) { stopSound(); play(item.id, Math.max(0, at)); }
  };
  if (forMe) el.querySelector('.pic').onclick = () => openCard(item.pid, item.name, item.seq);
}
function clearAll() {
  for (const l of lanes.values()) l.now?.end(true);
  lanes.clear();
  stopSound();
}
addEventListener('resize', () => { for (const l of lanes.values()) l.now?.place(); placeCard(); });

// ───────── thẻ người chơi ─────────
export function openCard(pid, name, from = null) {
  if (!view || pid === view.me) return;
  card = { pid, name: view.members.find(m => m.id === pid)?.name ?? name, from };
  unlock();
  preload();
  renderCard();
  placeCard();
  $('pcard').querySelector('button')?.focus({ preventScroll: true });
}
export function closeCard() {
  if (!card) return;
  card = null;
  stopHold();
  $('pcard').hidden = true;
}
function renderCard() {
  if (!card || !view) return;
  const { pid, name, from } = card, m = view.members.find(x => x.id === pid), human = !view.local && pid.startsWith('p');
  const seats = view.g?.seats ?? null;
  let grid = '', note = '';
  if (!m) note = 'Người chơi đã rời phòng';
  else if (view.opts.meme === 'off') note = 'Chủ phòng đang tắt ném meme';
  else if (settings.meme === 'off') note = 'Bạn đang tắt meme. Bật lại ở ⚙️ Cài đặt';
  else if (!isPlayer(view.me, view.members, seats)) note = 'Bạn đang xem, vào ván mới ném meme được';
  else {
    grid = `<div class="mgrid">${MEMES.map(x => `<button data-meme="${x.id}" aria-label="Ném meme ${esc(x.name)}" title="${esc(x.name)}"><img src="/meme/${x.id}-s.webp" alt="" draggable="false"></button>`).join('')}</div>`;
    note = 'Chạm để ném · nhấn giữ để nghe thử';
  }
  const B = (act, label) => `<button class="vb" data-card="${act}">${label}</button>`;
  const btns = [human && B('mute', muted[pid] ? '🔔 Nhận lại meme của người này' : '🔕 Tắt meme của người này'), from && B('report', '🚩 Báo cáo'), human && m && view.host === view.me && B('kick', '🚪 Mời ra')].filter(Boolean).join('');
  const html = `<header><b translate="no">${esc(name)}</b><span>${grid ? (from ? '↩️ Ném lại' : '🎵 Ném meme') : ''}</span><em id="pcool"></em><button data-card="close" aria-label="Đóng">✕</button></header>${grid}<p>${note}</p>${btns ? `<div class="cbtns">${btns}</div>` : ''}`;
  const el = $('pcard');
  if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
  el.hidden = false;
  tickCool();
}
function placeCard() {
  if (!card) return;
  const el = $('pcard'), r = (anchorOf(card.pid) ?? document.querySelector('.screen.active')).getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight;
  const below = r.bottom + 8, floor = view.status === 'lobby' ? innerHeight - 8 : document.querySelector('.msgrow').getBoundingClientRect().top;
  el.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + 'px';
  el.style.top = Math.max(8, below + h <= floor ? below : Math.min(floor - h, below)) + 'px';
}
function tickCool() {
  if (!card) return;
  const left = coolUntil - Date.now(), el = $('pcard');
  el.classList.toggle('cooling', left > 0);
  const c = $('pcool');
  if (c) { c.textContent = left > 0 ? Math.ceil(left / 1000) : ''; c.style.setProperty('--p', Math.max(0, left / COOLDOWN)); }
}
setInterval(tickCool, 200);

async function toss(id) {
  const to = card.pid, t = table;
  if (Date.now() < coolUntil) { toast(`Chờ ${Math.ceil((coolUntil - Date.now()) / 1000)} giây nữa`); return; }
  coolUntil = Date.now() + COOLDOWN;
  closeCard();
  try {
    const d = await t.call('meme', { to, meme: id, cid: newId() });
    if (table === t) receive(d.meme);
  } catch (e) {
    coolUntil = 0;
    if (table === t) toast(e.message);
  }
}

// Chạm = ném, nhấn giữ = nghe thử (chỉ mình nghe).
let hold = null, held = false;
function stopHold() {
  clearTimeout(hold?.timer);
  hold?.sound?.stop();
  if (hold?.sound && playing === hold.sound) playing = null;
  hold?.btn.classList.remove('hearing');
  hold = null;
}
$('pcard').addEventListener('pointerdown', e => {
  const btn = e.target.closest('[data-meme]');
  held = false;
  if (!btn) return;
  const h = hold = { btn };
  h.timer = setTimeout(async () => {
    held = true;
    btn.classList.add('hearing');
    await Promise.all([unlock(), clip(btn.dataset.meme)]);
    if (hold !== h) return;
    stopSound();
    h.sound = play(btn.dataset.meme);
    if (!h.sound) toast(settings.memeVol ? 'Nhạc chưa tải xong, thử lại nhé' : 'Âm lượng meme đang ở mức 0');
  }, 350);
});
for (const ev of ['pointerup', 'pointercancel']) addEventListener(ev, stopHold);
$('pcard').addEventListener('contextmenu', e => e.preventDefault());
$('pcard').addEventListener('click', e => {
  const meme = e.target.closest('[data-meme]')?.dataset.meme, act = e.target.closest('[data-card]')?.dataset.card;
  if (meme) { if (!held) toss(meme); held = false; return; }
  if (!act) return;
  const { pid, name, from } = card;
  if (act === 'mute') {
    const off = !muted[pid];
    setMuted(pid, off && name);
    if (off) for (const l of lanes.values()) { l.wait = l.wait.filter(m => m.pid !== pid); if (l.now?.pid === pid) { stopSound(); l.now.end(); } }
    toast(off ? `Đã tắt meme của ${name}` : `Đã nhận lại meme của ${name}`);
    closeCard();
  } else if (act === 'report') {
    if (!confirm(`Báo cáo ${name} dùng meme để quấy rối?`)) return;
    table.call('reportMeme', { seq: from }).then(() => toast('Đã gửi báo cáo'), err => toast(err.message));
    closeCard();
  } else if (act === 'kick') {
    if (!confirm(`Mời ${name} ra khỏi phòng? Người này sẽ không vào lại được phòng này.`)) return;
    table.act('kick', { id: pid }).catch(err => toast(err.message));
    closeCard();
  } else closeCard();
});
const pick = e => {
  const a = e.target.closest('.seat.tap, [data-toss]');
  if (!a || !view) return false;
  const pid = a.dataset.pid ?? a.dataset.toss;
  if (card?.pid === pid) closeCard(); else openCard(pid, a.dataset.name);
  return true;
};
document.addEventListener('click', pick);
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') closeCard();
  else if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('.seat.tap') && pick(e)) e.preventDefault();
});
document.addEventListener('pointerdown', e => { if (card && !e.target.closest('#pcard, .meme, .seat.tap, [data-toss]')) closeCard(); });
