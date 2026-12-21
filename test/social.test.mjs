import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mask } from '../public/js/filter.js';
import { createRoom, roomAction } from '../public/js/room.js';

test('BR-C03 che từ tục, không che nhầm', () => {
  assert.equal(mask('địt mẹ'), '*** mẹ');
  assert.equal(mask('Đ.ị.t nha'), '***** nha');
  assert.equal(mask('ĐMMMM'), '*****');
  assert.equal(mask('đi\u0323t'), '***', 'gõ dấu tổ hợp');
  assert.equal(mask('vcl luôn'), '*** luôn');
  for (const ok of ['các bạn ơi', 'lon bia', 'cho tôi đi', 'đều đặn', 'buổi tối', 'admin', 'dit nghĩa là gì', 'con cá', 'mẹ ơi', 'chó con', 'Tấn nè!', 'đi thôi']) assert.equal(mask(ok), ok);
});

test('BR-C11 mời ra giữa ván: máy đánh thay, không vào lại được', () => {
  const r = createRoom({ code: 'AAAAA', id: 'a', name: 'A' });
  const go = (id, t, p = {}) => roomAction(r, id, t, p, 1, Math.random);
  go('b', 'join', { name: 'B' }); go('a', 'addBot'); go('a', 'start');
  assert.throws(() => go('b', 'kick', { id: 'a' }), /chủ phòng/);
  assert.throws(() => go('a', 'kick', { id: r.members.find(m => m.bot).id }), /đang diễn ra/);
  go('a', 'kick', { id: 'b' });
  assert.equal(r.g.seats[1].left, true);
  assert.equal(r.status, 'playing');
  assert.throws(() => go('b', 'join', { name: 'B2' }), /mời ra/);
});
