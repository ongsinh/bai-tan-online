// Che từ tục. Chỉ bắt nguyên từ để không che nhầm ("các", "lon bia", "đi", "đều"…).
const WORDS = ['địt', 'đụ', 'đéo', 'lồn', 'cặc', 'buồi', 'đĩ', 'cứt', 'đm', 'đmm', 'đcm', 'dcm', 'dmm', 'dm', 'vcl', 'vkl', 'vãi lồn', 'clgt', 'clm', 'cmm',
  'dit me', 'dit con me', 'du ma', 'đụ má', 'con cac', 'cai lon', 'vai lon', 'óc chó', 'oc cho', 'chó đẻ', 'cho de', 'mẹ mày', 'me may', 'fuck', 'fucking', 'shit', 'bitch', 'dick', 'pussy', 'nigger', 'nigga'];
// Mỗi chữ được lặp (đmmm) và chen dấu chấm, gạch, sao (đ.ị.t); khoảng trắng chỉ khớp khoảng trắng.
const one = w => [...w].map(c => (c === ' ' ? '\\s+' : c + '+')).join('[.\\-_*]*').replaceAll('[.\\-_*]*\\s+[.\\-_*]*', '\\s+');
const RE = new RegExp(`(?<![\\p{L}\\p{N}])(?:${WORDS.map(w => w.normalize('NFC')).sort((a, b) => b.length - a.length).map(one).join('|')})(?![\\p{L}\\p{N}])`, 'giu');
export const mask = s => String(s).normalize('NFC').replace(RE, m => m.replace(/\S/g, '*'));
