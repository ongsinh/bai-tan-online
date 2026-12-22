// Danh sách meme + luật ném, dùng chung server và trình duyệt. Hàm thuần.
// Đổi nhạc cho một meme: sửa `sound` thành số khác (public/meme/nhac-N.mp3; 1–6 theo thứ tự tên file số trong "nhac mp3", 7–10 là các file có tên).
export const MEMES = [
  { id: 'ua-gi', name: 'Ủa gì?', group: 'Bất ngờ', sound: 3 },
  { id: 'nin', name: 'Nín!', group: 'Chọc', sound: 6 },
  { id: 'binh-tinh-nao', name: 'Bình tĩnh nào', group: 'Than', sound: 1 },
  { id: 'toi-cong-chuyen', name: 'Tới công chuyện!', group: 'Bất ngờ', sound: 2 },
  { id: 'choi-nua-khong', name: 'Chơi nữa không?', group: 'Chọc', sound: 5 },
  { id: 'bo-may-nhin', name: 'Bố mày nhịn', group: 'Than', sound: 7 },
  { id: 'danh-chet-cha', name: 'Đánh chết cha', group: 'Chọc', sound: 8 },
  { id: 'ghe-chu', name: 'Ghê chưa!', group: 'Bất ngờ', sound: 9 },
  { id: 'sao-may-ngu-the', name: 'Sao mày ngu thế hả con?', group: 'Chọc', sound: 10 },
];
export const MEME_MS = 5000; // hình hiện 5 giây; nhạc dài 2–5 giây
export const FLY_MS = 500;
export const COOLDOWN = 5000; // L1
const PER_MINUTE = 6, PER_PAIR = 3, QUEUE = 2; // L2, L3, L4
export const memeOf = id => MEMES.find(m => m.id === id);

const no = (reason, status, error) => ({ reason, status, error });
const secs = ms => Math.max(1, Math.ceil(ms / 1000));

/** Người đang ngồi chơi (không phải người xem). seats = null khi ở phòng chờ. */
export const isPlayer = (id, members, seats) => members.some(m => m.id === id) && (!seats || seats.some(s => s.id === id && !s.left));

/**
 * Mục 4.3 + mục 6. Trả { start } (ms, lúc meme bắt đầu hiện) hoặc { reason, status, error }.
 * hist: các lượt đã ném [{ from, to, at, start }]; prefs: { pid: { off, mute: [] } }; lastReact: ms lần thả 😂 gần nhất.
 */
export function judge({ rule = 'on', members, seats, from, to, id, hist, prefs = {}, lastReact = 0, now }) {
  if (!memeOf(id)) return no('bad', 400, 'Meme không hợp lệ');
  if (rule === 'off') return no('off', 409, 'Chủ phòng đang tắt ném meme');
  if (from === to) return no('self', 400, 'Không ném meme cho chính mình được');
  if (!members.some(m => m.id === from)) return no('out', 403, 'Bạn không còn ở trong phòng này');
  if (!isPlayer(from, members, seats)) return no('watcher', 403, 'Bạn đang xem, vào ván mới ném meme được');
  if (!members.some(m => m.id === to)) return no('gone', 409, 'Người chơi đã rời phòng');
  if (!isPlayer(to, members, seats)) return no('gone', 409, 'Người này đang xem, chưa ném được');

  const mine = hist.filter(h => h.from === from && h.at > now - 60000).sort((a, b) => a.at - b.at);
  const wait = Math.max((mine.at(-1)?.at ?? -Infinity) + COOLDOWN, lastReact + 2500) - now;
  if (wait > 0) return no('cooldown', 429, `Chờ ${secs(wait)} giây nữa`);
  if (mine.length >= PER_MINUTE) return no('minute', 429, `Bạn ném hơi nhiều rồi, chờ ${secs(mine.at(-PER_MINUTE).at + 60000 - now)} giây nữa`);
  const pair = mine.filter(h => h.to === to);
  if (pair.length >= PER_PAIR) return no('pair', 429, `Bạn ném người này hơi nhiều rồi, chờ ${secs(pair.at(-PER_PAIR).at + 60000 - now)} giây nữa`);

  const p = prefs[to];
  if (p?.off || p?.mute?.includes(from)) return no('muted', 409, 'Người này đang tắt meme');
  // Bị từ 2 người, hoặc từ nửa bàn, tắt meme thì khoá quyền ném trong phòng này.
  const muters = members.filter(m => prefs[m.id]?.mute?.includes(from)).length;
  if (muters >= 2 || (muters && muters * 2 >= members.length)) return no('locked', 409, 'Nhiều người đã tắt meme của bạn, bạn tạm không ném được ở phòng này');

  const lane = hist.filter(h => h.to === to);
  if (lane.filter(h => h.start > now).length >= QUEUE) return no('queue', 429, 'Người này đang bị ném quá nhiều, thử lại sau');
  return { start: Math.max(now, ...lane.map(h => h.start + FLY_MS + MEME_MS)) };
}
