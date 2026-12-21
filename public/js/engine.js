// Luật bài Tấn – hàm thuần, dùng chung cho server (online) và trình duyệt (chơi với máy).
// Lá bài là số 0..51: chất = c / 13 (♠ ♣ ♦ ♥), số = c % 13 + 2 (2..14, 14 = A).
export const SUIT_NAMES = ['Bích', 'Chuồn', 'Rô', 'Cơ'];
export const suitOf = c => Math.floor(c / 13);
export const rankOf = c => (c % 13) + 2;
export const rankText = c => ({ 11: 'J', 12: 'Q', 13: 'K', 14: 'A' })[rankOf(c)] || String(rankOf(c));

const SWEEP_MS = 1300; // giữ bài trên bàn một nhịp để mọi người kịp thấy lá cuối
const SWAP_MS = 12000;

/** BR-05: lá d đè được lá a không? */
export function beats(d, a, trump) {
  if (suitOf(d) === suitOf(a)) return rankOf(d) > rankOf(a);
  return suitOf(d) === trump;
}

export function shuffle(arr, rnd) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const sameTeam = (g, i, j) => g.opts.team && i % 2 === j % 2;
export const openPairs = g => g.table.filter(p => p.d === null).length;

/** Người kế tiếp còn trong ván. */
function nextSeat(g, from) {
  for (let k = 1; k <= g.seats.length; k++) {
    const i = (from + k) % g.seats.length;
    if (!g.seats[i].out) return i;
  }
  return from;
}

/** Người bị tấn: người kế tiếp còn bài và không phải đồng đội. */
function targetOf(g, att) {
  for (let k = 1; k < g.seats.length; k++) {
    const i = (att + k) % g.seats.length;
    if (!g.seats[i].out && !sameTeam(g, i, att)) return i;
  }
  return -1;
}

export function addRanks(table) {
  const s = new Set();
  for (const p of table) {
    s.add(rankOf(p.a));
    if (p.d !== null) s.add(rankOf(p.d));
  }
  return s;
}

/** Số lá còn được đánh thêm (BR-07: lá chưa đỡ ≤ số bài người bị tấn đang cầm). */
export const roomForMore = g => g.seats[g.def].hand.length - openPairs(g);

export function mayAdd(g, i) {
  if (g.phase !== 'defend' && g.phase !== 'taking') return false;
  const s = g.seats[i];
  if (!s || s.out || i === g.def || sameTeam(g, i, g.def) || roomForMore(g) < 1) return false;
  const ranks = addRanks(g.table);
  return s.hand.some(c => ranks.has(rankOf(c)));
}
const someoneMayAdd = g => g.seats.some((s, i) => !s.passed && mayAdd(g, i));

function event(g, type, seat, cards = []) {
  g.ev = { n: (g.ev?.n || 0) + 1, type, seat, cards };
}
function setDeadline(g, now, ms = g.opts.time * 1000) {
  g.deadline = ms > 0 ? now + ms : null;
}

export function newGame({ players, opts, firstId, rnd, now }) {
  const cards = shuffle([...Array(52).keys()], rnd);
  const seats = players.map(p => ({ id: p.id, name: p.name, bot: !!p.bot, left: false, hand: [], out: 0, passed: false, ready: false }));
  for (let k = 0; k < opts.deal; k++) for (const s of seats) s.hand.push(cards.pop());
  // Lá trên cùng nọc lật ra làm chủ rồi đặt ngửa ở đáy (index 0) → là lá bốc cuối cùng.
  const trumpCard = cards.pop();
  cards.unshift(trumpCard);
  const g = {
    opts, seats, deck: cards, trump: suitOf(trumpCard), trumpCard, discard: 0,
    phase: 'attack', att: 0, def: 0, table: [], take: false, turn: 1, finish: [], result: null,
    startedAt: now, deadline: null, botAt: null, ev: null, pick: null,
  };
  let att = Math.max(seats.findIndex(s => s.id === firstId), 0);
  if (opts.first === 'B') {
    // Bốc ngẫu nhiên 1 lá, đếm từ người chia (A=1, J=11, Q=12, K=13); lá này được trả lại nọc.
    g.pick = Math.floor(rnd() * 52);
    const v = rankOf(g.pick) === 14 ? 1 : rankOf(g.pick);
    att = (att + v - 1) % seats.length;
  } else if (opts.first === 'C') {
    let best = 99;
    seats.forEach((s, i) => s.hand.forEach(c => {
      if (suitOf(c) === g.trump && rankOf(c) < best) { best = rankOf(c); att = i; }
    }));
  }
  g.att = att;
  g.def = targetOf(g, att);
  event(g, 'deal', att);
  if (opts.swap2 && rankOf(trumpCard) !== 2) {
    g.phase = 'swap';
    setDeadline(g, now, SWAP_MS);
  } else setDeadline(g, now);
  return g;
}

/** BR-11: nọc hết + tay hết bài → ra khỏi ván. */
function markOut(g, i) {
  const s = g.seats[i];
  if (s.out || s.hand.length || g.deck.length) return;
  g.finish.push(i);
  s.out = g.finish.length;
}

function startTurn(g, att, now) {
  g.att = att;
  g.def = targetOf(g, att);
  g.phase = 'attack';
  g.take = false;
  g.turn++;
  g.seats.forEach(s => { s.passed = false; });
  setDeadline(g, now);
}

function endGame(g, result) {
  g.result = result;
  g.phase = 'over';
  g.deadline = null;
  g.botAt = null;
}

const alive = g => g.seats.map((s, i) => i).filter(i => !g.seats[i].out);

function checkEnd(g) {
  const rest = alive(g);
  if (g.opts.team) {
    const done = [0, 1].filter(t => !rest.some(i => i % 2 === t));
    if (done.length === 2) endGame(g, { type: 'draw', order: g.finish.slice() });
    else if (done.length === 1) endGame(g, { type: 'team', team: done[0], order: [...g.finish, ...rest] });
  } else if (rest.length === 0) endGame(g, { type: 'draw', order: g.finish.slice() });
  else if (rest.length === 1) endGame(g, { type: 'loser', loser: rest[0], order: [...g.finish, rest[0]] });
  return !!g.result;
}

function checkFirstWin(g) {
  if (!g.opts.firstWin || g.opts.team || !g.finish.length) return false;
  const rest = alive(g).sort((a, b) => g.seats[a].hand.length - g.seats[b].hand.length);
  endGame(g, { type: 'first', order: [...g.finish, ...rest] });
  return true;
}

function endTurn(g, now) {
  const { att, def, take } = g, n = g.seats.length;
  const cards = g.table.flatMap(p => (p.d === null ? [p.a] : [p.a, p.d]));
  if (take) g.seats[def].hand.push(...cards);
  else g.discard += cards.length;
  g.table = [];
  // BR-10: người tấn chính bốc trước, theo chiều đánh, người bị tấn bốc cuối.
  const order = [];
  for (let k = 0; k < n; k++) if ((att + k) % n !== def) order.push((att + k) % n);
  order.push(def);
  for (const i of order) {
    const s = g.seats[i];
    while (!s.out && s.hand.length < g.opts.deal && g.deck.length) s.hand.push(g.deck.pop());
  }
  for (const i of order) markOut(g, i);
  event(g, take ? 'took' : 'discard', def);
  if (checkFirstWin(g) || checkEnd(g)) return;
  // BR-09: đỡ hết → người đỡ tấn tiếp; ôm → người kế sau người ôm.
  startTurn(g, take || g.seats[def].out ? nextSeat(g, def) : def, now);
}

/** Sau mỗi thay đổi: lượt đã xong chưa? */
function settle(g, now) {
  if (checkFirstWin(g)) return;
  const done = g.phase === 'taking' || (g.phase === 'defend' && openPairs(g) === 0);
  if (done && !someoneMayAdd(g)) {
    g.take = g.phase === 'taking';
    g.phase = 'sweep';
    g.deadline = now + SWEEP_MS;
  }
}

function tableChanged(g, now) {
  g.seats.forEach(s => { s.passed = false; });
  setDeadline(g, now);
  settle(g, now);
}

const fail = msg => { throw new Error(msg); };

/** Áp dụng nước đi. Ném lỗi (tiếng Việt) nếu không hợp lệ; khi đó state không đổi. */
export function play(g, i, move, now) {
  const s = g.seats[i];
  if (!s || s.out || g.result) fail('Bạn không còn trong ván này');
  const { type } = move;

  if (type === 'swap') {
    const two = g.trump * 13;
    if (g.phase !== 'swap') fail('Đã hết lúc đổi 2 chủ');
    if (!s.hand.includes(two)) fail('Bạn không có lá 2 chủ');
    s.hand[s.hand.indexOf(two)] = g.trumpCard;
    g.trumpCard = g.deck[0] = two;
    // Người kế tiếp được tấn trước, người đổi tấn cuối.
    g.att = nextSeat(g, i);
    g.def = targetOf(g, g.att);
    g.phase = 'attack';
    event(g, 'swap', i, [two]);
    setDeadline(g, now);
  } else if (type === 'ready') {
    if (g.phase !== 'swap') fail('Đã hết lúc đổi 2 chủ');
    s.ready = true;
    if (g.seats.every(x => x.ready)) { g.phase = 'attack'; setDeadline(g, now); }
  } else if (type === 'attack' || type === 'add') {
    const cards = Array.isArray(move.cards) ? move.cards : [];
    if (!cards.length || new Set(cards).size !== cards.length || !cards.every(c => s.hand.includes(c))) fail('Lá bài không hợp lệ');
    if (type === 'attack') {
      if (g.phase !== 'attack' || i !== g.att) fail('Chưa tới lượt bạn tấn');
      if (new Set(cards.map(rankOf)).size > 1) fail('Chỉ được tấn các lá cùng số');
    } else {
      if (!mayAdd(g, i)) fail('Bạn không thể tấn thêm lúc này');
      const ranks = addRanks(g.table);
      if (!cards.every(c => ranks.has(rankOf(c)))) fail('Lá tấn thêm phải cùng số với lá trên bàn');
    }
    if (cards.length > roomForMore(g)) fail('Người đỡ không đủ bài để đỡ từng ấy lá');
    s.hand = s.hand.filter(c => !cards.includes(c));
    for (const c of cards) g.table.push({ a: c, d: null, by: i });
    if (type === 'attack') g.phase = 'defend';
    markOut(g, i);
    event(g, type, i, cards);
    tableChanged(g, now);
  } else if (type === 'defend') {
    const p = g.table[move.i];
    if (g.phase !== 'defend' || i !== g.def) fail('Bạn không phải người đỡ');
    if (!p || p.d !== null) fail('Lá này đã được đỡ');
    if (!s.hand.includes(move.card)) fail('Lá bài không hợp lệ');
    if (!beats(move.card, p.a, g.trump)) fail('Lá này không đỡ được');
    s.hand = s.hand.filter(c => c !== move.card);
    p.d = move.card;
    markOut(g, i);
    event(g, 'defend', i, [move.card]);
    tableChanged(g, now);
  } else if (type === 'take') {
    if (g.phase !== 'defend' || i !== g.def) fail('Bạn không phải người đỡ');
    if (openPairs(g) === 0) fail('Bạn đã đỡ hết rồi');
    g.phase = 'taking';
    event(g, 'take', i);
    setDeadline(g, now);
    g.seats.forEach(x => { x.passed = !g.opts.addAfterTake; });
    settle(g, now);
  } else if (type === 'pass') {
    if (!mayAdd(g, i)) fail('Bạn không cần bỏ lượt lúc này');
    s.passed = true;
    settle(g, now);
  } else fail('Nước đi không hợp lệ');
}

// ───────────────────────── Máy (bot) ─────────────────────────
const cost = (g, c) => rankOf(c) + (suitOf(c) === g.trump ? 20 : 0);
const cheapest = (g, hand) => hand.slice().sort((a, b) => cost(g, a) - cost(g, b));

/** Nước đi của máy ở ghế i (chỉ dùng bài của chính ghế đó + thông tin trên bàn), null nếu chưa phải làm gì. */
export function botMove(g, i) {
  const s = g.seats[i];
  if (s.out || g.result) return null;
  const hand = cheapest(g, s.hand);
  if (g.phase === 'swap') {
    if (s.ready) return null;
    return hand.includes(g.trump * 13) && rankOf(g.trumpCard) >= 9 ? { type: 'swap' } : { type: 'ready' };
  }
  if (g.phase === 'attack' && i === g.att) {
    // Ván kéo quá dài thường là do các lá nhỏ chạy vòng quanh bàn: đổi lá tấn để phá vòng lặp.
    const low = g.turn > 80 ? hand[g.turn % hand.length] : hand[0];
    const group = hand.filter(c => c === low || (rankOf(c) === rankOf(low) && (suitOf(c) !== g.trump || !g.deck.length)));
    return { type: 'attack', cards: group.slice(0, roomForMore(g)) };
  }
  if (g.phase === 'defend' && i === g.def && openPairs(g)) {
    // Phải đỡ được mọi lá đang mở, dùng lá rẻ nhất; nếu tốn chủ lớn khi nọc còn nhiều thì thà ôm.
    let left = hand, trumps = 0, first = null;
    const opens = g.table.map((p, k) => ({ a: p.a, d: p.d, k })).filter(p => p.d === null).sort((x, y) => cost(g, y.a) - cost(g, x.a));
    for (const p of opens) {
      const c = left.find(x => beats(x, p.a, g.trump));
      if (c === undefined) return { type: 'take' };
      left = left.filter(x => x !== c);
      if (suitOf(c) === g.trump) trumps += rankOf(c);
      first ??= { type: 'defend', i: p.k, card: c };
    }
    return g.deck.length > 8 && trumps > 12 && g.table.length <= 2 ? { type: 'take' } : first;
  }
  if (!s.passed && mayAdd(g, i) && (g.phase === 'taking' || openPairs(g) === 0)) {
    const ranks = addRanks(g.table), late = !g.deck.length;
    const c = hand.find(x => ranks.has(rankOf(x)) && (late || (suitOf(x) !== g.trump && rankOf(x) <= 11)));
    return c === undefined ? { type: 'pass' } : { type: 'add', cards: [c] };
  }
  return null;
}

/** BR-13: hết giờ. */
function timeout(g, now) {
  if (g.phase === 'sweep') endTurn(g, now);
  else if (g.phase === 'swap') { g.phase = 'attack'; setDeadline(g, now); }
  else if (g.phase === 'attack') play(g, g.att, { type: 'attack', cards: [cheapest(g, g.seats[g.att].hand)[0]] }, now);
  else if (g.phase === 'defend' && openPairs(g)) play(g, g.def, { type: 'take' }, now);
  else { g.seats.forEach(s => { s.passed = true; }); settle(g, now); }
}

/** Đẩy ván theo thời gian: hết giờ + nước đi của máy. isBot(i): ghế i do máy điều khiển. */
export function tickGame(g, now, isBot, rnd) {
  if (g.result) return false;
  let changed = false;
  if (g.deadline !== null && now >= g.deadline) {
    timeout(g, now);
    g.botAt = null;
    changed = true;
  } else if (g.botAt !== null && now >= g.botAt) {
    const i = g.seats.findIndex((s, k) => isBot(k) && botMove(g, k));
    if (i >= 0) play(g, i, botMove(g, i), now);
    g.botAt = null;
    changed = true;
  }
  // Máy "bỏ lượt" thì làm ngay, không bắt mọi người chờ.
  for (let i = 0; i < g.seats.length; i++) {
    const m = isBot(i) ? botMove(g, i) : null;
    if (m && (m.type === 'pass' || m.type === 'ready')) { play(g, i, m, now); changed = true; }
  }
  const busy = g.seats.some((s, k) => isBot(k) && botMove(g, k));
  if (busy && g.botAt === null) { g.botAt = now + 900 + Math.floor(rnd() * 700); changed = true; }
  if (!busy && g.botAt !== null) { g.botAt = null; changed = true; }
  return changed;
}

/** Mốc thời gian gần nhất cần gọi tickGame. */
export function nextDue(g) {
  const t = g.result ? [] : [g.deadline, g.botAt].filter(x => x !== null);
  return t.length ? Math.min(...t) : null;
}
