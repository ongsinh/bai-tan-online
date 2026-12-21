// Chat phòng 💬, thả cảm xúc 😂, giao diện kênh thoại 🎙️. Chỉ có ở phòng online.
import { CHAT_MAX, VOICE_MAX, REACT_COOLDOWN, EMOJIS, PHRASES } from './social-rules.js';
import { Voice } from './voice.js';
import { sound } from './sound.js';

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, ch => `&#${ch.charCodeAt(0)};`);
const COLORS = ['#7a5cff', '#e8405c', '#0f9a62', '#d9730d', '#1f7ad6', '#b5429b'];
const avatar = (id, name) => `<span class="av" style="background:${COLORS[[...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 0) % 6]}">${esc([...name][0].toUpperCase())}</span>`;
const newId = () => [...crypto.getRandomValues(new Uint8Array(12))].map(b => b.toString(16).padStart(2, '0')).join('');
const PHONE = matchMedia('(max-width:999px)');
const SNOOZE = 10 * 60 * 1000;

function readSettings() {
  try { return JSON.parse(localStorage.getItem('tan.set')) ?? {}; } catch { return {}; }
}
export const settings = { chatBtn: true, sfx: 80, voice: 100, ping: false, meme: 'on', memeVol: 70, ...readSettings() };
export function setSetting(k, v) {
  settings[k] = v;
  localStorage.setItem('tan.set', JSON.stringify(settings));
  if (k === 'voice') voice?.setVolume(v / 100);
  layout();
}

let toast = () => {}, onMeme = () => {};
/** Đang ở trong kênh thoại (meme phát nhỏ hơn). */
export const inCall = () => (voice?.level ?? 0) > 0;
let table, view, voice, rtc, msgs, pending, reported, unread, firstLoad, sending, inVoice, voiceKey, snoozeUntil, pop, wasMyTurn, lastLevel;
let open = null; // 'chat' | 'voice' | 'react' | null
function reset() {
  table = view = voice = null;
  msgs = []; pending = []; inVoice = [];
  reported = new Set();
  rtc = sending = pop = wasMyTurn = false;
  firstLoad = true;
  unread = snoozeUntil = lastLevel = 0;
  voiceKey = '[]';
}
reset();

// ───────── nối với bàn chơi ─────────
export function init(showToast, memeCame) { toast = showToast; onMeme = memeCame; }
export function attach(t) {
  detach();
  table = t;
  view = t.view;
  voice = new Voice(() => t.call('voice'), voiceChanged);
  voice.setVolume(settings.voice / 100);
  t.onSocial = receive;
  t.schedule(0);
  layout();
}
export function detach() {
  const v = voice;
  reset();
  v?.leave(); // BR-V09
  open = null;
  $('chat-input').value = '';
  layout();
}
/** Gọi mỗi khi bàn đổi. BR-C07: vừa tới lượt mình thì thu hộp chat. */
export function update(v, myTurn) {
  view = v;
  if (myTurn && !wasMyTurn) open = null;
  wasMyTurn = myTurn;
  layout();
}

function receive(d) {
  if (rtc !== !!d.rtc) { rtc = !!d.rtc; layout(); }
  if (d.chat) {
    let news = [];
    for (const m of d.chat) {
      if (m.kind === 'hide') msgs = msgs.filter(x => x.seq !== +m.body);
      else if (m.kind === 'meme') onMeme(m);
      else if (m.kind === 'react') { if (m.pid !== view.me && m.age < 8) floatReact(m.pid, m.name, m.body); }
      else {
        msgs.push(m);
        pending = pending.filter(p => p.cid !== m.cid);
        if (m.pid !== view.me) news.push(m);
      }
    }
    msgs = msgs.slice(-100);
    if (firstLoad) news = []; // lịch sử cũ thì không báo
    if (news.length && open !== 'chat' && chatVisible()) { unread += news.length; peek(news.at(-1)); }
    if (news.length && settings.ping) sound('ping');
    renderChat();
    layout();
  }
  firstLoad = false;
  const key = JSON.stringify(d.voice);
  if (key !== voiceKey) {
    voiceKey = key;
    const before = new Set(inVoice.map(p => p.id));
    inVoice = d.voice;
    const others = inVoice.filter(p => p.id !== view.me);
    // BR-V05: có người mới vào kênh thì mời; "Để sau" thì im 10 phút.
    if (rtc && voice.state === 'out' && open !== 'voice' && Date.now() > snoozeUntil && others.some(p => !before.has(p.id))) pop = true;
    if (!others.length) pop = false;
    renderVoice();
    layout();
  }
}

// ───────── bố cục ─────────
const chatVisible = () => settings.chatBtn || view?.status === 'lobby';
function show(what) {
  open = open === what ? null : what;
  if (open === 'voice') pop = false;
  layout();
  if (open === 'chat') { renderChat(true); if (!PHONE.matches) $('chat-input').focus(); }
  if (open === 'voice') renderVoice();
}
function layout() {
  const online = !!table && !!view, inGame = online && view.status !== 'lobby', phone = PHONE.matches, dock = $('dock');
  if ((open === 'chat' && !chatVisible()) || (open === 'react' && !inGame) || (open === 'voice' && !rtc)) open = null;
  if (open === 'chat') unread = 0;
  dock.hidden = !online;
  // Điện thoại trong ván: nút nằm hẳn trong hàng thông báo nên không thể che bài hay nút bấm (BR-C08).
  const inline = inGame && phone, home = inline ? $('dock-slot') : document.body;
  if (dock.parentElement !== home) home.append(dock);
  dock.classList.toggle('inline', inline);
  dock.classList.toggle('low', !inline && phone);
  $('tab-chat').hidden = !chatVisible();
  $('tab-voice').hidden = !rtc;
  $('btn-react').hidden = !inGame;
  for (const k of ['chat', 'voice', 'react']) $(k).hidden = !online || open !== k;
  $('tab-chat').setAttribute('aria-expanded', open === 'chat');
  $('tab-voice').setAttribute('aria-expanded', open === 'voice');
  $('tab-chat').querySelector('b').textContent = unread ? (unread > 9 ? '9+' : unread) : '';
  $('kick-hint').hidden = view?.host !== view?.me;
  $('chat-off').hidden = !inGame;
  $('voice-pop').hidden = !online || !pop;
  if (!online || !unread) $('peek').hidden = true;
  const side = online && (open === 'chat' || open === 'voice');
  if (document.body.classList.contains('side-open') !== side) {
    document.body.classList.toggle('side-open', side);
    dispatchEvent(new Event('resize')); // bàn co lại / giãn ra, chia lại độ đè của bài trên tay
  }
  anchor();
}
/** Đặt bong bóng cạnh cụm nút: máy tính bên phải nút, điện thoại phía trên nút. */
function anchor() {
  const r = $('dock').getBoundingClientRect();
  if (!r.width) return;
  for (const el of [$('peek'), $('voice-pop')]) {
    Object.assign(el.style, PHONE.matches
      ? { left: '12px', top: 'auto', bottom: innerHeight - r.top + 8 + 'px' }
      : { left: r.right + 8 + 'px', top: r.top + 'px', bottom: 'auto' });
  }
}
const place = y => { $('dock').style.top = Math.max(76, Math.min(innerHeight - 130, y)) + 'px'; };
place(+localStorage.getItem('tan.dock') || innerHeight * 0.42);
addEventListener('resize', () => { if (table) { place(parseFloat($('dock').style.top)); layout(); } });

// Máy tính: kéo cụm nút dọc mép trái, nhớ vị trí trên máy.
let drag = null, dragged = false;
$('dock').addEventListener('pointerdown', e => {
  dragged = false;
  if (!PHONE.matches) drag = { y: e.clientY, top: parseFloat($('dock').style.top), id: e.pointerId };
});
addEventListener('pointermove', e => {
  if (e.pointerId !== drag?.id) return;
  if (Math.abs(e.clientY - drag.y) > 6) dragged = true;
  if (dragged) { place(drag.top + e.clientY - drag.y); anchor(); }
});
for (const ev of ['pointerup', 'pointercancel']) {
  addEventListener(ev, () => {
    if (drag && dragged) localStorage.setItem('tan.dock', parseFloat($('dock').style.top));
    drag = null;
  });
}
$('dock').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (b && !dragged) show(b.id === 'tab-chat' ? 'chat' : 'voice');
});
for (const b of document.querySelectorAll('[data-close]')) b.onclick = () => show(null);
addEventListener('keydown', e => { if (e.key === 'Escape' && open) show(null); });

// ───────── chat ─────────
const clock = at => new Date(at).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
function renderChat(toEnd) {
  if ($('chat').hidden) return;
  const el = $('chat-list'), stick = toEnd || el.scrollHeight - el.scrollTop - el.clientHeight < 60;
  const here = new Set(view.members.map(m => m.id)), host = view.host === view.me;
  const all = [...msgs.filter(m => !reported.has(m.seq)), ...pending.map(p => ({ pid: view.me, body: p.text, wait: true }))];
  el.innerHTML = all.length ? all.map(m => {
    const me = m.pid === view.me;
    const who = me ? '' : host && here.has(m.pid) ? `<button class="who" data-who="${esc(m.pid)}" translate="no">${esc(m.name)}</button>` : `<span class="who" translate="no">${esc(m.name)}</span>`;
    return `<div class="m ${me ? 'me' : ''} ${m.wait ? 'wait' : ''}">${me ? '' : avatar(m.pid, m.name)}<div class="bb">${who}<p translate="no">${esc(m.body)}</p><small>${m.wait ? 'đang gửi…' : clock(m.at)}</small></div>${
      me ? '' : `<button class="flag" data-flag="${m.seq}" aria-label="Báo cáo tin của ${esc(m.name)}" title="Báo cáo">🚩</button>`}</div>`;
  }).join('') : '<p class="none">Chưa ai nói gì.<br>Chào cả phòng một câu đi 👋</p>';
  if (stick) el.scrollTop = el.scrollHeight;
}
$('chat-list').onclick = e => {
  const flag = e.target.closest('[data-flag]')?.dataset.flag, who = e.target.closest('[data-who]')?.dataset.who;
  if (flag && confirm('Báo cáo tin này? Tin sẽ ẩn với bạn, và ẩn với cả phòng nếu có thêm người báo.')) {
    reported.add(+flag);
    renderChat();
    table.call('report', { seq: +flag }).catch(err => toast(err.message));
  }
  const m = who && view.members.find(x => x.id === who);
  if (m && confirm(`Mời ${m.name} ra khỏi phòng? Người này sẽ không vào lại được phòng này.`)) table.act('kick', { id: who }).catch(err => toast(err.message));
};
$('chat-form').onsubmit = e => {
  e.preventDefault();
  const text = $('chat-input').value.trim();
  if (!text || !table) return;
  pending.push({ text, cid: newId() });
  $('chat-input').value = '';
  renderChat(true);
  flush();
};
/** BR-C04: gửi lần lượt; rớt mạng thì gửi lại cùng mã nên không mất, không trùng. */
async function flush() {
  if (sending) return;
  sending = true;
  const t = table;
  let wait = 1000, p;
  while (table === t && (p = pending.find(x => !x.sent))) {
    try {
      await t.call('chat', { text: p.text, cid: p.cid });
      p.sent = true;
      wait = 1000;
      if (table === t) t.schedule(0);
    } catch (err) {
      if (table !== t) return;
      if (!err.status || err.status >= 500) {
        await new Promise(r => setTimeout(r, wait));
        wait = Math.min(wait * 2, 8000);
        continue;
      }
      // Bị từ chối (nhắn quá nhanh…): trả chữ về ô nhập, không để mất.
      const back = pending.filter(x => !x.sent).map(x => x.text);
      pending = pending.filter(x => x.sent);
      $('chat-input').value = [...back, $('chat-input').value].filter(Boolean).join(' ').slice(0, CHAT_MAX);
      toast(err.message);
      renderChat();
    }
  }
  if (table === t) sending = false;
}
let peekTimer;
function peek(m) {
  $('peek').innerHTML = `<b translate="no">${esc(m.name)}</b> <span translate="no">${esc(m.body)}</span>`;
  $('peek').hidden = false;
  clearTimeout(peekTimer);
  peekTimer = setTimeout(() => { $('peek').hidden = true; }, 3000);
}
$('chat-off').onclick = () => {
  setSetting('chatBtn', false);
  toast('Đã ẩn nút chat trong ván. Bật lại ở ⚙️ Cài đặt');
};

// ───────── thả cảm xúc ─────────
$('react').innerHTML = `<div class="em">${EMOJIS.map(e => `<button>${e}</button>`).join('')}</div><div class="ph">${PHRASES.map(p => `<button>${p}</button>`).join('')}</div>`;
$('btn-react').onclick = () => show('react');
let cool = 0;
$('react').onclick = e => {
  const b = e.target.closest('button');
  if (!b || !table) return;
  if (Date.now() < cool) { toast('Từ từ thôi nào'); return; }
  cool = Date.now() + REACT_COOLDOWN;
  $('btn-react').classList.add('cool');
  setTimeout(() => $('btn-react').classList.remove('cool'), REACT_COOLDOWN);
  show(null);
  floatReact(view.me, 'Bạn', b.textContent);
  table.call('react', { text: b.textContent, cid: newId() }).catch(err => toast(err.message));
};
document.addEventListener('pointerdown', e => { if (open === 'react' && !e.target.closest('#react,#btn-react')) show(null); });
/** Bay lên từ ghế người thả; người xem không có ghế thì hiện giữa bàn kèm tên. */
function floatReact(pid, name, body) {
  if (view.status === 'lobby') return;
  const seat = document.querySelector(`.seat[data-pid="${CSS.escape(pid)}"]`), r = (seat ?? document.querySelector('.felt')).getBoundingClientRect();
  const el = document.createElement('div');
  el.className = 'float ' + (EMOJIS.includes(body) ? 'big' : 'say');
  el.textContent = seat ? body : `${name}: ${body}`;
  document.body.append(el);
  const half = el.offsetWidth / 2 + 6;
  el.style.left = Math.max(half, Math.min(innerWidth - half, r.left + r.width / 2)) + 'px';
  el.style.top = (seat ? r.bottom - 6 : r.top + r.height / 2) + 'px';
  setTimeout(() => el.remove(), 2600);
}

// ───────── kênh thoại ─────────
function voiceChanged() {
  if (!table) return;
  if (voice.level !== lastLevel) {
    lastLevel = table.voice = voice.level;
    table.schedule(0); // báo cả phòng biết ngay
  }
  if (voice.state !== 'out') pop = false;
  if (voice.note && open !== 'voice') toast(voice.note);
  renderVoice();
  layout();
}
function people() {
  const list = voice.people ?? inVoice.filter(p => p.id !== view.me);
  return list.map(p => ({ ...p, name: view.members.find(m => m.id === p.id)?.name })).filter(p => p.name);
}
function renderVoice() {
  if (!table) return;
  const list = people(), talk = voice.talking, out = voice.state === 'out', tab = $('tab-voice');
  tab.classList.toggle('live', voice.level > 0);
  tab.classList.toggle('talk', voice.level > 0 && talk.size > 0);
  tab.querySelector('b').textContent = list.length || '';
  if (pop) $('voice-pop-text').textContent = `🎙️ ${list.slice(0, 2).map(p => p.name).join(', ')}${list.length > 2 ? ` và ${list.length - 2} người nữa` : ''} đang trong kênh thoại`;
  if (open !== 'voice') return;
  const full = out && list.length >= VOICE_MAX;
  const B = (id, label, cls = '', dis = false) => `<button class="vb ${cls}" data-v="${id}" ${dis ? 'disabled' : ''}>${label}</button>`;
  $('voice-count').textContent = `${list.length}/${VOICE_MAX}`;
  const bar = out ? B('join', '🎧 Vào kênh thoại', 'pri', full) + B('listen', '👂 Chỉ nghe', '', full)
    : voice.state === 'joining' ? B('', 'Đang vào kênh…', 'pri', true) + B('leave', 'Huỷ')
      : B('mic', voice.mic ? '🎙️ Mic đang bật' : '🔇 Bật mic', voice.mic ? 'on' : '') + (voice.blocked ? B('unblock', '🔈 Bật tiếng', 'pri') : '') + B('leave', 'Rời kênh', 'end');
  if ($('voice-bar').innerHTML !== bar) $('voice-bar').innerHTML = bar;
  const note = voice.state === 'reconnecting' ? '📶 Mất kết nối, đang nối lại…'
    : voice.note || (full ? `Kênh đã đủ ${VOICE_MAX} người` : out ? 'Micro chỉ bật khi bạn bấm vào kênh và cho phép. Không ghi âm.' : '');
  $('voice-note').textContent = note;
  $('voice-note').hidden = !note;
  const html = list.length ? list.map(p => {
    const me = p.id === view.me, off = voice.muted.has(p.id), on = talk.has(p.id);
    return `<li class="${on ? 'talk' : ''}">${avatar(p.id, p.name)}<span class="nm" translate="no">${esc(p.name)}${me ? ' (bạn)' : ''}<small>${on ? 'đang nói' : p.mic ? 'mic bật' : 'chỉ nghe'}</small></span>${
      me || out ? '' : `<button class="vb" data-mute="${esc(p.id)}">${off ? '🔇 Đã tắt tiếng' : '🔊 Tắt tiếng'}</button>`}</li>`;
  }).join('') : '<li class="none">Chưa có ai trong kênh</li>';
  if ($('voice-list').innerHTML !== html) $('voice-list').innerHTML = html;
}
$('voice').addEventListener('click', e => {
  const v = e.target.closest('[data-v]')?.dataset.v, m = e.target.closest('[data-mute]')?.dataset.mute;
  if (m) voice.toggleMute(m);
  else if (v === 'join') voice.join(true);
  else if (v === 'listen') voice.join(false);
  else if (v === 'mic') voice.setMic(!voice.mic);
  else if (v === 'unblock') voice.unblock();
  else if (v === 'leave') voice.leave();
});
$('voice-now').onclick = () => { open = null; show('voice'); voice.join(true); };
$('voice-later').onclick = () => { pop = false; snoozeUntil = Date.now() + SNOOZE; layout(); };
