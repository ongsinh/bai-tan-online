// Kênh thoại: chỉ có tiếng, đi qua máy chủ LiveKit. File này chỉ lo cuộc gọi; giao diện ở social.js.
const LIB = '/vendor/livekit-client-2.26.3.js';
const HIDE_LIMIT = 5 * 60 * 1000; // BR-V06

let lib;
function loadLib() {
  lib ??= new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = LIB;
    s.onload = () => ok(window.LivekitClient);
    s.onerror = () => { lib = null; no(new Error('Chưa tải được kênh thoại, thử lại nhé')); };
    document.head.append(s);
  });
  return lib;
}

const MIC_ERRORS = {
  NoApi: 'Trình duyệt này không cho dùng micro. Hãy mở bằng Chrome hoặc Safari. Bạn vẫn nghe được.',
  NotAllowedError: 'Bạn chưa cho phép dùng micro. Mở quyền micro cho trang này rồi bấm Bật mic. Bạn vẫn nghe được.',
  NotFoundError: 'Không tìm thấy micro. Bạn vẫn nghe được.',
};

export class Voice {
  /** ticket(): xin vé từ server. onChange(): có gì đó đổi, vẽ lại đi. */
  constructor(ticket, onChange) {
    Object.assign(this, { ticket, onChange, state: 'out', mic: false, blocked: false, note: '', muted: new Set(), volume: 1, audio: new Map(), run: 0, room: null });
    this.onHide = () => {
      clearTimeout(this.hideTimer);
      if (document.hidden) this.hideTimer = setTimeout(() => this.leave('Bạn ẩn trang quá 5 phút nên đã rời kênh thoại'), HIDE_LIMIT);
    };
  }

  /** 0 = ngoài kênh, 1 = chỉ nghe, 2 = bật mic. */
  get level() { return this.state === 'out' || this.state === 'joining' ? 0 : this.mic ? 2 : 1; }

  /** id những người đang nói. */
  get talking() { return new Set((this.room?.activeSpeakers ?? []).map(p => p.identity)); }

  /** Người trong kênh theo máy chủ thoại; null khi mình ở ngoài kênh. */
  get people() {
    if (!this.room || this.state !== 'in') return null;
    return [this.room.localParticipant, ...this.room.remoteParticipants.values()].map(p => ({ id: p.identity, mic: p.isMicrophoneEnabled }));
  }

  async join(withMic) {
    if (this.state !== 'out') return;
    const run = ++this.run;
    this.state = 'joining';
    this.note = '';
    this.onChange();
    try {
      await this.connect(run);
      if (run !== this.run) return;
      document.addEventListener('visibilitychange', this.onHide);
      if (withMic) await this.setMic(true);
    } catch (e) {
      if (run !== this.run) return;
      this.close();
      // Lỗi từ server mình đã là câu tiếng Việt (có status); còn lại là lỗi của thư viện thoại.
      this.note = e.status !== undefined || e.message.startsWith('Chưa') ? e.message
        : /limit|max|full|exceed/i.test(e.message) ? 'Kênh thoại đã đủ người' : 'Chưa vào được kênh thoại, kiểm tra mạng rồi thử lại nhé';
      this.onChange();
    }
  }

  async connect(run) {
    const [LK, t] = await Promise.all([loadLib(), this.ticket()]);
    if (run !== this.run) return;
    const room = new LK.Room({ audioCaptureDefaults: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    const E = LK.RoomEvent, mine = fn => (...a) => { if (this.room === room) fn(...a); };
    room.on(E.TrackSubscribed, mine((track, pub, p) => {
      if (track.kind !== 'audio') return;
      const el = track.attach();
      document.body.append(el);
      this.audio.set(track.sid, { el, id: p.identity });
      this.applyVolume();
    }));
    room.on(E.TrackUnsubscribed, track => { track.detach().forEach(el => el.remove()); this.audio.delete(track.sid); });
    for (const ev of [E.ParticipantConnected, E.ParticipantDisconnected, E.TrackMuted, E.TrackUnmuted, E.TrackSubscribed, E.TrackUnsubscribed, E.TrackPublished, E.LocalTrackPublished, E.ActiveSpeakersChanged]) room.on(ev, mine(() => this.onChange()));
    room.on(E.AudioPlaybackStatusChanged, mine(() => { this.blocked = !room.canPlaybackAudio; this.onChange(); }));
    room.on(E.Reconnecting, mine(() => { this.state = 'reconnecting'; this.onChange(); }));
    room.on(E.Reconnected, mine(() => { this.state = 'in'; this.onChange(); }));
    room.on(E.Disconnected, mine(reason => {
      const R = LK.DisconnectReason;
      if (this.state === 'joining') return; // connect() tự báo lỗi
      if (reason === R.DUPLICATE_IDENTITY) this.leave('Bạn đã vào kênh thoại ở một tab khác');
      else if (reason === R.PARTICIPANT_REMOVED || reason === R.ROOM_DELETED) this.leave('Bạn đã rời kênh thoại');
      else this.rejoin();
    }));
    this.room = room;
    try {
      await room.connect(t.url, t.token);
    } catch (e) {
      if (this.room === room) this.room = null;
      throw e;
    }
    if (run !== this.run) { room.disconnect(); return; }
    this.state = 'in';
    this.blocked = !room.canPlaybackAudio;
    this.onChange();
  }

  /** BR-V07: thư viện tự nối lại khi rớt ngắn; rớt hẳn thì vào lại từ đầu. */
  async rejoin() {
    const run = ++this.run, mic = this.mic;
    this.dropRoom();
    this.state = 'reconnecting';
    this.onChange();
    for (let i = 0; i < 8; i++) {
      await new Promise(r => setTimeout(r, Math.min(1000 * 2 ** i, 10000)));
      if (run !== this.run) return;
      try {
        await this.connect(run);
        if (run === this.run && mic) await this.setMic(true);
        return;
      } catch { /* thử tiếp */ }
    }
    if (run === this.run) this.leave('Mạng yếu quá, kênh thoại chưa nối lại được');
  }

  /** BR-V02: chỉ được gọi khi người dùng tự bấm (hoặc nối lại lúc mic đang bật sẵn). */
  async setMic(on) {
    const room = this.room;
    if (!room) return;
    this.note = '';
    try {
      if (on && !navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('no mic api'), { name: 'NoApi' });
      await room.localParticipant.setMicrophoneEnabled(on);
      if (this.room !== room) return;
      this.mic = on;
    } catch (e) {
      if (this.room !== room) return;
      this.mic = false;
      this.note = MIC_ERRORS[e.name] || 'Chưa bật được micro. Bạn vẫn nghe được.';
    }
    this.onChange();
  }

  /** BR-V04: chỉ có tác dụng trên máy mình. */
  toggleMute(id) {
    if (!this.muted.delete(id)) this.muted.add(id);
    this.applyVolume();
    this.onChange();
  }

  setVolume(v) {
    this.volume = v;
    this.applyVolume();
  }

  applyVolume() {
    for (const { el, id } of this.audio.values()) {
      el.volume = this.volume;
      el.muted = this.muted.has(id) || this.volume === 0; // iPhone bỏ qua volume, chỉ nghe theo muted
    }
  }

  /** BR-V08: gọi trong lúc người dùng bấm nút 🔈. */
  async unblock() {
    await this.room?.startAudio().catch(() => {});
    this.blocked = !!this.room && !this.room.canPlaybackAudio;
    this.onChange();
  }

  dropRoom() {
    const room = this.room;
    this.room = null;
    for (const { el } of this.audio.values()) el.remove();
    this.audio.clear();
    room?.disconnect();
  }

  close() {
    this.run++;
    this.dropRoom();
    this.state = 'out';
    this.mic = this.blocked = false;
    clearTimeout(this.hideTimer);
    document.removeEventListener('visibilitychange', this.onHide);
  }

  leave(note = '') {
    this.close();
    this.note = note;
    this.onChange();
  }
}
