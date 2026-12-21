// Quy định chat / cảm xúc / thoại, dùng chung server + trình duyệt.
export const CHAT_MAX = 200;
export const VOICE_MAX = 8;
export const REACT_COOLDOWN = 3000;
export const EMOJIS = ['😂', '😈', '😭', '🔥', '💀', '👏', '🙏', '😱'];
export const PHRASES = ['Tấn nè!', 'Đỡ nổi không?', 'Ôm đi!', 'Hay!', 'Từ từ…', 'Hết cứu!'];
export const isReact = e => EMOJIS.includes(e) || PHRASES.includes(e);
