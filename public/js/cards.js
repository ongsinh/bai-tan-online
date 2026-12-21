// Vẽ lá bài bằng SVG (tự vẽ, không dùng ảnh).
import { suitOf, rankOf, rankText, SUIT_NAMES } from './engine.js';

const IDS = ['s', 'c', 'd', 'h'];
export const isRed = suit => suit > 1;
export const suitIcon = suit => `<svg class="su ${isRed(suit) ? 'red' : ''}" viewBox="0 0 24 24" role="img" aria-label="${SUIT_NAMES[suit]}"><use href="#s-${IDS[suit]}"/></svg>`;
export const cardName = c => `${rankText(c)} ${SUIT_NAMES[suitOf(c)]}`;

const L = 31, M = 50, R = 69;
const PIPS = {
  2: [[M, 34], [M, 106]],
  3: [[M, 34], [M, 70], [M, 106]],
  4: [[L, 34], [R, 34], [L, 106], [R, 106]],
  5: [[L, 34], [R, 34], [M, 70], [L, 106], [R, 106]],
  6: [[L, 34], [R, 34], [L, 70], [R, 70], [L, 106], [R, 106]],
  7: [[L, 34], [R, 34], [M, 52], [L, 70], [R, 70], [L, 106], [R, 106]],
  8: [[L, 34], [R, 34], [M, 52], [L, 70], [R, 70], [M, 88], [L, 106], [R, 106]],
  9: [[L, 32], [R, 32], [L, 57], [R, 57], [M, 70], [L, 83], [R, 83], [L, 108], [R, 108]],
  10: [[L, 32], [R, 32], [M, 44], [L, 57], [R, 57], [L, 83], [R, 83], [M, 96], [L, 108], [R, 108]],
};
const use = (id, x, y, s, flip) => `<use href="#s-${id}" x="${x - s / 2}" y="${y - s / 2}" width="${s}" height="${s}"${flip ? ` transform="rotate(180 ${x} ${y})"` : ''}/>`;
const HAT = {
  11: '<path d="M37 47c1-9 7-13 13-13s12 4 13 13z"/><path d="M61 37c6-3 8-8 7-13-6 2-9 6-9 12z"/>',
  12: '<path d="M35 47l-2-14 9 6 8-11 8 11 9-6-2 14z"/><circle cx="50" cy="26" r="2.6"/>',
  13: '<path d="M34 47l-3-17 10 7 9-12 9 12 10-7-3 17z"/><path d="M48.5 13h3v4h4v3h-4v5h-3v-5h-4v-3h4z"/>',
};

export function cardSvg(c) {
  const id = IDS[suitOf(c)], r = rankOf(c), t = rankText(c);
  const corner = `<text x="13" y="24" class="rk">${t}</text>${use(id, 13, 36, 15)}`;
  let mid;
  if (r === 14) mid = use(id, 50, 70, 46);
  else if (r > 10) {
    mid = `<rect x="25" y="13" width="50" height="114" rx="5" class="fr"/><g class="hat">${HAT[r]}</g>
      <text x="50" y="86" class="big">${t}</text>${use(id, 50, 106, 24)}`;
  } else mid = PIPS[r].map(([x, y]) => use(id, x, y, 18, y > 70)).join('');
  return `<svg class="cf" viewBox="0 0 100 140" aria-hidden="true">${mid}${corner}<g transform="rotate(180 50 70)">${corner}</g></svg>`;
}

/** Thẻ lá bài. tag 'button' cho bài trên tay. */
export function card(c, { cls = '', tag = 'div', attrs = '' } = {}) {
  return `<${tag} class="card ${isRed(suitOf(c)) ? 'red' : ''} ${cls}" ${tag === 'button' ? `type="button" aria-label="${cardName(c)}"` : `role="img" aria-label="${cardName(c)}"`} data-c="${c}" ${attrs}>${cardSvg(c)}</${tag}>`;
}
export const cardBack = '<div class="card back" aria-hidden="true"></div>';
