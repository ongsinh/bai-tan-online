// Âm thanh tổng hợp bằng WebAudio, không cần tải file.
let ctx, volume = 0.8, on = localStorage.getItem('tan.sound') !== '0';
export const soundOn = () => on;
export function toggleSound() {
  on = !on;
  localStorage.setItem('tan.sound', on ? '1' : '0');
  return on;
}

/** 0…1, từ ⚙️ Cài đặt. */
export const setVolume = v => { volume = v; };

function tone(freq, at, len, type = 'triangle', vol = 0.12) {
  const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + at;
  o.type = type;
  o.frequency.value = freq;
  g.gain.setValueAtTime(vol * volume * 1.25, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g).connect(ctx.destination);
  o.start(t);
  o.stop(t + len);
}
const SOUNDS = {
  attack: () => { tone(220, 0, 0.09, 'square', 0.06); tone(150, 0.03, 0.12); },
  defend: () => { tone(420, 0, 0.08); tone(560, 0.05, 0.1); },
  take: () => { tone(300, 0, 0.14); tone(220, 0.1, 0.18); tone(160, 0.22, 0.24); },
  discard: () => { tone(500, 0, 0.06, 'sine'); tone(380, 0.05, 0.08, 'sine'); },
  deal: () => { for (let i = 0; i < 5; i++) tone(320 + i * 40, i * 0.06, 0.05, 'square', 0.04); },
  turn: () => { tone(660, 0, 0.12, 'sine'); tone(880, 0.1, 0.18, 'sine'); },
  ping: () => tone(980, 0, 0.12, 'sine', 0.08),
  win: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.12, 0.25)),
  lose: () => [392, 330, 262].forEach((f, i) => tone(f, i * 0.18, 0.3)),
};
SOUNDS.add = SOUNDS.attack;
SOUNDS.swap = SOUNDS.deal;

function audio() {
  ctx ??= new AudioContext();
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}
/** Trình duyệt chặn tiếng tới khi người dùng chạm vào trang lần đầu. */
export const blocked = () => ctx?.state !== 'running';
export const unlock = () => { try { return audio().resume(); } catch { return Promise.resolve(); } };
for (const ev of ['pointerdown', 'click']) addEventListener(ev, () => { if (blocked()) unlock(); });

/** Tải sẵn một tệp nhạc. */
export async function loadClip(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(url);
  return audio().decodeAudioData(await res.arrayBuffer());
}
/** Phát đoạn nhạc, trả về hàm dừng. */
export function playClip(buf, vol, from = 0) {
  const c = audio(), s = c.createBufferSource(), g = c.createGain();
  s.buffer = buf;
  g.gain.value = vol;
  s.connect(g).connect(c.destination);
  s.start(0, from);
  return () => { try { s.stop(); } catch { /* đã dừng */ } };
}

export function sound(name) {
  if (!on || !volume || !SOUNDS[name]) return;
  try {
    audio();
    SOUNDS[name]();
  } catch { /* máy không hỗ trợ âm thanh */ }
}
