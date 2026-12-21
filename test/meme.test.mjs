import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, statSync } from 'node:fs';
import { MEMES, judge } from '../public/js/memes.js';
import { createRoom, roomAction, viewFor } from '../public/js/room.js';

const members = ['a', 'b', 'c', 'd', 'e'].map(id => ({ id }));
const T = 1e9;
const go = (o = {}) => judge({ members, seats: null, from: 'a', to: 'b', id: 'nin', hist: [], now: T, ...o });
const h = (from, to, ago, start = T - ago) => ({ from, to, at: T - ago, start });

test('mỗi meme đủ hình, hình nhỏ, nhạc và đúng dung lượng', () => {
  for (const m of MEMES) {
    for (const [f, max] of [[`${m.id}.webp`, 150], [`${m.id}-s.webp`, 150], [`nhac-${m.sound}.mp3`, 80]]) {
      const p = new URL('../public/meme/' + f, import.meta.url);
      assert.ok(existsSync(p), f);
      assert.ok(statSync(p).size <= max * 1024, f + ' quá nặng');
    }
  }
  assert.equal(new Set(MEMES.map(m => m.sound)).size, MEMES.length, 'hai meme trùng nhạc');
});

test('mục 4.3: ai ném được cho ai', () => {
  assert.equal(go().start, T);
  assert.equal(go({ id: 'x' }).reason, 'bad');
  assert.equal(go({ to: 'a' }).reason, 'self');
  assert.equal(go({ from: 'z' }).reason, 'out');
  assert.equal(go({ to: 'z' }).reason, 'gone');
  assert.equal(go({ rule: 'off' }).reason, 'off');
  assert.ok(go({ rule: 'image' }).start);
  const seats = [{ id: 'b' }, { id: 'c', left: true }];
  assert.equal(go({ seats }).reason, 'watcher', 'người xem không ném được');
  assert.equal(go({ seats, from: 'b', to: 'a' }).reason, 'gone');
  assert.equal(go({ seats, from: 'b', to: 'c' }).reason, 'gone');
});

test('L1–L3: thời gian chờ, 6 lần/phút, 3 lần/phút cùng người', () => {
  assert.match(go({ hist: [h('a', 'c', 1000)] }).error, /Chờ 4 giây/);
  assert.ok(go({ hist: [h('a', 'c', 5000)] }).start);
  assert.equal(go({ lastReact: T - 1000 }).reason, 'cooldown', 'chung bộ đếm với 😂');
  const six = ['c', 'c', 'c', 'd', 'd', 'd'].map((to, i) => h('a', to, 50000 - i * 5000));
  assert.equal(go({ hist: six }).reason, 'minute');
  assert.match(go({ hist: six }).error, /10 giây/);
  assert.ok(go({ hist: six.map(x => ({ ...x, at: x.at - 11000 })) }).start);
  assert.equal(go({ hist: [h('a', 'b', 50000), h('a', 'b', 40000), h('a', 'b', 30000)] }).reason, 'pair');
});

test('L4: hàng đợi tối đa 2 meme', () => {
  const one = [h('c', 'b', 1000)];
  assert.equal(go({ hist: one }).start, T - 1000 + 5500);
  const two = [...one, h('d', 'b', 900, T + 4500)];
  assert.equal(go({ hist: two }).start, T + 10000);
  assert.equal(go({ hist: [...two, h('e', 'b', 800, T + 10000)] }).reason, 'queue');
  assert.ok(go({ to: 'c', hist: [...two, h('e', 'b', 800, T + 10000)] }).start, 'người khác vẫn nhận được');
});

test('BR-M10 + khoá quyền khi nhiều người tắt', () => {
  assert.equal(go({ prefs: { b: { off: true, mute: [] } } }).reason, 'muted');
  assert.equal(go({ prefs: { b: { off: false, mute: ['a'] } } }).reason, 'muted');
  assert.ok(go({ prefs: { c: { mute: ['a'] } } }).start, '1/5 người tắt thì vẫn ném cho người khác được');
  assert.equal(go({ prefs: { c: { mute: ['a'] }, d: { mute: ['a'] } } }).reason, 'locked');
  assert.equal(go({ members: members.slice(0, 2), prefs: { b: { mute: ['a'] } } }).reason, 'muted');
});

test('BR-M11: chủ phòng đổi luật meme giữa ván, không đổi được luật khác', () => {
  const r = createRoom({ code: 'AAAAA', id: 'a', name: 'A' }), act = (id, t, p = {}) => roomAction(r, id, t, p, 1, Math.random);
  assert.equal(viewFor(r, 'a', 1).opts.meme, 'on');
  act('b', 'join', { name: 'B' });
  act('a', 'start');
  act('a', 'opts', { opts: { meme: 'image', deal: 6 } });
  assert.equal(r.opts.meme, 'image');
  assert.equal(r.opts.deal, 8);
  assert.throws(() => act('a', 'opts', { opts: { deal: 6 } }), /đang diễn ra/);
  assert.throws(() => act('b', 'opts', { opts: { meme: 'off' } }), /chủ phòng/);
  delete r.opts.meme; // phòng tạo trước khi có tính năng này
  assert.equal(viewFor(r, 'a', 1).opts.meme, 'on');
});
