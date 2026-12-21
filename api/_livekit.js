// Máy chủ thoại LiveKit: ký vé vào kênh + đưa người ra khỏi kênh. Khoá bí mật chỉ nằm ở server.
import { createHmac } from 'node:crypto';
import { VOICE_MAX } from '../public/js/social-rules.js';

const env = () => ({ url: process.env.LIVEKIT_URL, key: process.env.LIVEKIT_API_KEY, secret: process.env.LIVEKIT_API_SECRET });
export const voiceReady = () => Object.values(env()).every(Boolean);
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const roomName = code => 'tan-' + code;

function sign(claims, ttl) {
  const { key, secret } = env(), now = Math.floor(Date.now() / 1000);
  const body = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ iss: key, nbf: now - 10, exp: now + ttl, ...claims })}`;
  return `${body}.${createHmac('sha256', secret).update(body).digest('base64url')}`;
}

/** Vé vào kênh của đúng một phòng, chỉ được phát tiếng từ micro (BR-V01), kênh tối đa 8 người (BR-V03). */
export const voiceTicket = (code, pid, name) => ({
  url: env().url,
  token: sign({
    sub: pid, name,
    video: { roomJoin: true, room: roomName(code), canSubscribe: true, canPublish: true, canPublishSources: ['microphone'], canPublishData: false },
    roomConfig: { maxParticipants: VOICE_MAX, emptyTimeout: 60 },
  }, 300),
});

/** BR-V09: rời phòng / bị mời ra thì rời kênh, kể cả khi máy người đó không hợp tác. */
export async function voiceRemove(code, pid) {
  if (!voiceReady()) return;
  try {
    await fetch(env().url.replace(/^ws/, 'http') + '/twirp/livekit.RoomService/RemoveParticipant', {
      method: 'POST', signal: AbortSignal.timeout(3000),
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + sign({ video: { roomAdmin: true, room: roomName(code) } }, 60) },
      body: JSON.stringify({ room: roomName(code), identity: pid }),
    });
  } catch (e) { console.error('voiceRemove', e.message); }
}
