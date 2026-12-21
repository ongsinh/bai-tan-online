import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newGame, tickGame, nextDue } from '../public/js/engine.js';

function seeded(a) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('mô phỏng 6000 ván máy: luôn kết thúc, luôn đủ 52 lá', () => {
  const kinds = {};
  for (let k = 0; k < 6000; k++) {
    const rnd = seeded(k), n = 2 + (k % 5);
    const opts = { deal: rnd() < 0.5 ? 6 : 8, first: 'ABC'[k % 3], swap2: rnd() < 0.3, addAfterTake: rnd() < 0.3, team: n === 4 && rnd() < 0.5, firstWin: rnd() < 0.1, time: 30 };
    const g = newGame({ players: Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'P' })), opts, firstId: 'p0', rnd, now: 0 });
    // Một phần ghế là "người treo máy" để đi qua cả nhánh hết giờ.
    const idle = k % 4 === 0 ? 0 : -1;
    let steps = 0;
    tickGame(g, 0, i => i !== idle, rnd);
    while (!g.result) {
      tickGame(g, nextDue(g), i => i !== idle, rnd);
      const all = [...g.deck, ...g.seats.flatMap(s => s.hand), ...g.table.flatMap(p => (p.d === null ? [p.a] : [p.a, p.d]))];
      assert.equal(all.length + g.discard, 52);
      assert.equal(new Set(all).size, all.length);
      assert.ok(++steps < 5000, `ván ${k} không kết thúc`);
    }
    assert.equal(new Set(g.result.order).size, n);
    kinds[g.result.type] = (kinds[g.result.type] || 0) + 1;
  }
  assert.ok(kinds.loser && kinds.draw && kinds.team && kinds.first, JSON.stringify(kinds));
});
