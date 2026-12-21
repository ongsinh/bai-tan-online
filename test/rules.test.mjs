import { test } from 'node:test';
import assert from 'node:assert/strict';
import { beats, newGame, play, tickGame, roomForMore, mayAdd } from '../public/js/engine.js';
import { createRoom, roomAction, tickRoom, viewFor, DEFAULT_OPTS } from '../public/js/room.js';

const S = { S: 0, C: 1, D: 2, H: 3 }, R = { J: 11, Q: 12, K: 13, A: 14 };
const c = t => S[t.at(-1)] * 13 + (R[t.slice(0, -1)] || +t.slice(0, -1)) - 2;
const cs = s => s.split(' ').filter(Boolean).map(c);
const nobody = () => false;

/** Dựng thẳng một thế bài. */
function table(hands, { deck = '', trump = 'S', att = 0, opts = {} } = {}) {
  const o = { ...DEFAULT_OPTS, deal: 6, ...opts };
  const g = newGame({ players: hands.map((h, i) => ({ id: 'p' + i, name: 'P' + i })), opts: { ...o, swap2: false }, firstId: 'p' + att, rnd: Math.random, now: 0 });
  g.opts = o;
  g.trump = S[trump];
  g.deck = cs(deck);
  g.trumpCard = g.deck[0] ?? c('2' + trump);
  hands.forEach((h, i) => { g.seats[i].hand = cs(h); });
  return g;
}
const atk = (g, i, s) => play(g, i, { type: 'attack', cards: cs(s) }, 0);
const add = (g, i, s) => play(g, i, { type: 'add', cards: cs(s) }, 0);
const def = (g, p, k, s) => play(g, p, { type: 'defend', i: k, card: c(s) }, 0);
const take = (g, p) => play(g, p, { type: 'take' }, 0);
const sweep = g => { assert.equal(g.phase, 'sweep'); tickGame(g, g.deadline, nobody, Math.random); };

test('BR-05 bảng đỡ bài', () => {
  assert.ok(beats(c('9H'), c('7H'), 0));
  assert.ok(!beats(c('7H'), c('9H'), 0));
  assert.ok(beats(c('2S'), c('AH'), 0));
  assert.ok(!beats(c('AC'), c('7H'), 0));
  assert.ok(!beats(c('AH'), c('2S'), 0));
  assert.ok(beats(c('AS'), c('KS'), 0));
  assert.ok(!beats(c('3S'), c('4S'), 0));
});

test('ví dụ 4.11: tấn 7♥, đỡ 9♥, tấn thêm 9♣, bốc hết → C tấn', () => {
  const g = table(['7H 9C KD', '9H 3D 4D', '5D 6D']);
  atk(g, 0, '7H'); def(g, 1, 0, '9H'); add(g, 0, '9C'); take(g, 1); sweep(g);
  assert.deepEqual(g.seats[1].hand.sort(), cs('3D 4D 7H 9H 9C').sort());
  assert.equal(g.att, 2);
  assert.equal(g.def, 0);
});

test('BR-09 đỡ hết → thải, người đỡ tấn tiếp; BR-10 thứ tự bốc, lá chủ bốc cuối cùng', () => {
  const g = table(['7H 3C 4C 5C 6C 8C', '9H 3D 4D 5D 6D 8D', '3H 4H 5H 6H 8H'], { deck: '2S KC QC' });
  atk(g, 0, '7H'); def(g, 1, 0, '9H'); sweep(g);
  assert.ok(g.seats[0].hand.includes(c('QC')), 'người tấn bốc trước');
  assert.ok(g.seats[2].hand.includes(c('KC')), 'người khác bốc giữa');
  assert.ok(g.seats[1].hand.includes(c('2S')), 'người đỡ bốc cuối, nhận lá chủ');
  assert.equal(g.att, 1);
  assert.equal(g.discard, 2);
});

test('nước đi sai bị chặn', () => {
  const g = table(['7H 7C 7D 8C', '9H 3D', '7S 2C 3C']);
  assert.throws(() => atk(g, 1, '9H'), /lượt/);
  assert.throws(() => atk(g, 0, '7H 8C'), /cùng số/);
  assert.throws(() => atk(g, 0, '7H 7C 7D'), /không đủ bài/);
  assert.throws(() => atk(g, 0, 'AH'), /không hợp lệ/);
  assert.throws(() => atk(g, 0, '7H 7H'), /không hợp lệ/);
  atk(g, 0, '7H');
  assert.throws(() => add(g, 2, '2C'), /cùng số/);
  assert.throws(() => add(g, 1, '9H'), /tấn thêm/, 'BR-08');
  assert.throws(() => def(g, 1, 0, '3D'), /không đỡ được/);
  assert.throws(() => def(g, 2, 0, '7S'), /người đỡ/);
  add(g, 2, '7S');
  assert.equal(roomForMore(g), 0);
  assert.throws(() => add(g, 0, '7C'), /tấn thêm/);
});

test('BR-07 tấn thêm quá 6 lá trong một lượt', () => {
  const g = table(['3H 5C 5D 3D 4C 4H 6C 6D KH', '5H 7C 7D 4D 8C 6H 9C 8D 10D']);
  atk(g, 0, '3H'); def(g, 1, 0, '5H');
  [['5C', '7C'], ['5D', '7D'], ['3D', '4D'], ['4C', '8C'], ['4H', '6H'], ['6C', '9C'], ['6D', '8D']].forEach(([a, d], k) => { add(g, 0, a); def(g, 1, k + 1, d); });
  assert.equal(g.table.length, 8);
});

test('tuỳ chọn tấn thêm sau khi ôm', () => {
  const off = table(['7H 7C 2C', '3D 4D 5D', '2D']);
  atk(off, 0, '7H'); take(off, 1);
  assert.equal(off.phase, 'sweep');
  const on = table(['7H 7C 2C', '3D 4D 5D', '2D'], { opts: { addAfterTake: true } });
  atk(on, 0, '7H'); take(on, 1);
  assert.equal(on.phase, 'taking');
  add(on, 0, '7C'); sweep(on);
  assert.equal(on.seats[1].hand.length, 5);
});

test('BR-12 thua / hòa / dừng khi có người thắng đầu tiên', () => {
  let g = table(['7H', '9H']);
  atk(g, 0, '7H'); def(g, 1, 0, '9H'); sweep(g);
  assert.equal(g.result.type, 'draw');
  g = table(['7H', '9H 2D']);
  atk(g, 0, '7H'); def(g, 1, 0, '9H'); sweep(g);
  assert.deepEqual([g.result.type, g.result.loser], ['loser', 1]);
  g = table(['7H', '9H 2D', '3D'], { opts: { firstWin: true } });
  atk(g, 0, '7H');
  assert.deepEqual([g.result.type, g.result.order[0]], ['first', 0]);
});

test('Chéo cánh: đồng đội không tấn nhau, cả đội hết bài thì thắng', () => {
  const g = table(['7H 7D', '9H 10D 2C', 'KC 3C', '7C 4C'], { opts: { team: true } });
  atk(g, 0, '7H');
  assert.equal(mayAdd(g, 3), false, 'đồng đội người đỡ không được tấn thêm');
  assert.equal(mayAdd(g, 0), true);

  const h = table(['7H', '9H 2C', '', '7C 4C'], { opts: { team: true } });
  h.seats[2].out = 1; h.finish = [2];
  atk(h, 0, '7H'); take(h, 1); sweep(h);
  assert.deepEqual([h.result.type, h.result.team], ['team', 0]);

  const k = table(['7H 8H', '', 'KC', '9C 4C'], { opts: { team: true } });
  k.seats[1].out = 1; k.finish = [1]; k.def = 3;
  atk(k, 0, '7H'); take(k, 3); sweep(k);
  assert.equal(k.att, 0);
  assert.equal(k.def, 3, 'bỏ qua đồng đội ghế 2');
});

test('đổi 2 chủ: người kế tấn trước', () => {
  const g = table(['7H 8H', '2S 9H', '3D 4D'], { deck: 'KS 3C 4C', opts: { swap2: true } });
  g.phase = 'swap';
  assert.throws(() => play(g, 0, { type: 'swap' }, 0), /2 chủ/);
  play(g, 1, { type: 'swap' }, 0);
  assert.ok(g.seats[1].hand.includes(c('KS')));
  assert.equal(g.deck[0], c('2S'));
  assert.equal(g.trumpCard, c('2S'));
  assert.equal(g.att, 2);
  assert.equal(g.phase, 'attack');
});

test('BR-13 hết giờ: người tấn đánh lá nhỏ nhất, người đỡ bốc hết', () => {
  const g = table(['7H 3S', '9H 2D', '5C']);
  tickGame(g, 30000, nobody, Math.random);
  assert.equal(g.table[0].a, c('7H'), 'ưu tiên lá không phải chủ');
  tickGame(g, 60000, nobody, Math.random);
  assert.equal(g.take, true);
});

test('view không lộ bài người khác', () => {
  const r = createRoom({ code: 'AAAAA', id: 'a', name: 'A' });
  roomAction(r, 'b', 'join', { name: 'B' }, 1, Math.random);
  roomAction(r, 'a', 'start', {}, 1, Math.random);
  const v = viewFor(r, 'b', 1);
  assert.deepEqual(v.g.hand, r.g.seats[1].hand);
  assert.ok(!v.g.seats.some(s => 'hand' in s));
  assert.equal(typeof v.g.deck, 'number');
  assert.ok(!JSON.stringify(v).includes(JSON.stringify(r.g.seats[0].hand)));
});

test('phòng: quyền chủ, rời phòng, mất kết nối, vào giữa ván', () => {
  const r = createRoom({ code: 'AAAAA', id: 'a', name: 'A' });
  const go = (id, t, p = {}, n = 1) => roomAction(r, id, t, p, n, Math.random);
  assert.throws(() => go('a', 'start'), /ít nhất 2/);
  go('b', 'join', { name: 'B' }, 2);
  go('c', 'join', { name: 'C' }, 3);
  assert.throws(() => go('b', 'start'), /chủ phòng/);
  assert.throws(() => go('b', 'opts', { opts: { deal: 6 } }), /chủ phòng/);
  go('a', 'opts', { opts: { deal: 99, time: 0, team: true } });
  assert.deepEqual([r.opts.deal, r.opts.time], [8, 30]);
  assert.throws(() => go('a', 'start'), /đúng 4/);
  go('a', 'opts', { opts: { team: false } });
  go('a', 'start');
  go('d', 'join', { name: 'D' }, 4);
  assert.equal(viewFor(r, 'd', 4).g.mine, -1);
  assert.throws(() => go('d', 'move', {}), /đang xem/);
  go('a', 'leave');
  assert.equal(r.host, 'b');
  assert.equal(r.g.seats[0].left, true);
  tickRoom(r, 5, ['b'], Math.random);
  assert.equal(r.host, 'c');
  assert.equal(viewFor(r, 'c', 5).g.seats[1].sub, true, 'máy đánh thay');
  tickRoom(r, 6, [], Math.random);
  assert.equal(viewFor(r, 'c', 6).g.seats[1].sub, false, 'quay lại thì tự chơi tiếp');
});
