// Faces around the table. Every pair of players keeps one two-way video call (a mesh: fine for 8 people
// at small sizes). Calls start with a blank picture and silent sound; turning the camera on dials everyone
// again with the real tracks (see redial). The old call keeps running until the new one has a picture, so
// nobody's face goes black while it connects.
//
// Kept as close to live as the network allows (see tune): 5 frames a second and under 100 kbit/s a call (enough to see faces, and very little data,
// which matters when a call goes through the paid relay), the smallest playback buffer the
// browser will keep, smooth motion before sharpness when the connection is weak, and the calls' packets marked
// as urgent.
export const FPS = 5;
const CAM = {
  video: { facingMode: 'user', width: { ideal: 320 }, height: { ideal: 240 }, frameRate: { ideal: FPS } },   // all 'ideal': a hard limit makes some cameras (MacBooks in Safari) refuse to start
  audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
};

export class Video {
  constructor(onChange) {
    this.onChange = onChange;
    this.calls = new Map();     // remote peer id -> call
    this.prev = new Map();      // remote peer id -> { call, stream }: the call being replaced, kept until the new one has a picture
    this.stale = new Set();     // remote peer ids whose call doesn't carry what we send now (dialled again by sync)
    this.streams = new Map();   // remote peer id -> MediaStream
    this.cam = null;            // our camera + mic stream
    this.peer = null;
    this.blank = null;
    this.want = [];             // who we should have a call with (see sync)
    this.camPeers = new Set();  // which of them have their camera on (their picture should keep moving)
    this.micId = '';            // the microphone chosen in Settings ('' = the device's default)
    this.healT = 0;
  }

  // Must run inside a click so the silent audio is allowed to start.
  init() {
    const cv = document.createElement('canvas');
    cv.width = 160; cv.height = 120;
    const g = cv.getContext('2d');
    const paint = () => { g.fillStyle = '#000'; g.fillRect(0, 0, 160, 120); };
    paint(); setInterval(paint, 1000);
    const vt = cv.captureStream ? cv.captureStream(1).getVideoTracks()[0] : null;
    let at = null;
    try {
      const ac = new (window.AudioContext || window.webkitAudioContext)();
      at = ac.createMediaStreamDestination().stream.getAudioTracks()[0];
    } catch (e) { /* no audio */ }
    this.blank = { video: vt, audio: at };
  }

  track(kind) {
    const real = this.cam && this.cam.getTracks().find(t => t.kind === kind && t.readyState === 'live');
    return real || this.blank[kind];
  }
  outStream() { return new MediaStream([this.track('video'), this.track('audio')].filter(Boolean)); }

  setPeer(peer) {
    this.hangUpAll();
    this.peer = peer;
    // Calls drop now and then (a phone sleeps, Safari gives up on one): check every few seconds and dial again.
    clearInterval(this.healT);
    this.healT = setInterval(() => this.sync(this.want), 5000);
    clearInterval(this.frozenT);
    this.frozenT = setInterval(() => this.checkFrozen(), 2000);
    peer.on('call', call => {
      const id = call.peer, mine = this.calls.get(id);
      // Both of us dialled at once (say we both turned a camera on): keep the call from the lower id, on both sides.
      if (mine && mine.out && !mine.got && this.peer.id < id) { try { call.close(); } catch (e) { /* ignore */ } return; }
      this.replace(id);
      this.stale.delete(id);   // our answer carries what we send now
      this.watchCall(call);
      call.answer(this.outStream());
      preferVP8(call.peerConnection);
    });
    this.onChange();
  }

  // A new call to id is about to take over: keep the current one (if it has a picture) until the new one does.
  replace(id) {
    const cur = this.calls.get(id);
    if (!cur) return;
    this.calls.delete(id);
    if (cur.got && alive(cur)) {
      const pv = this.prev.get(id);
      if (pv) try { pv.call.close(); } catch (e) { /* ignore */ }
      this.prev.set(id, { call: cur, stream: this.streams.get(id) });
    } else try { cur.close(); } catch (e) { /* ignore */ }
  }

  watchCall(call) {
    const id = call.peer;
    this.calls.set(id, call);
    const timer = setTimeout(() => { if (!call.got && this.calls.get(id) === call) this.drop(id, call); }, 20000);
    call.on('stream', s => {
      clearTimeout(timer);
      if (this.calls.get(id) !== call) return;
      call.got = true;
      this.streams.set(id, s);
      const pv = this.prev.get(id);   // the new call has a picture: the old one can go
      if (pv) { this.prev.delete(id); try { pv.call.close(); } catch (e) { /* ignore */ } }
      this.tune(call); this.onChange();
    });
    if (call.peerConnection) call.peerConnection.addEventListener('connectionstatechange', () => { if (call.peerConnection.connectionState === 'connected') this.tune(call); });
    call.on('close', () => this.drop(id, call));
    call.on('error', () => this.drop(id, call));
  }

  drop(id, call) {
    const pv = this.prev.get(id);
    if (pv && pv.call === call) { this.prev.delete(id); try { call.close(); } catch (e) { /* ignore */ } return; }
    if (this.calls.get(id) !== call) return;
    this.calls.delete(id); this.streams.delete(id);
    try { call.close(); } catch (e) { /* ignore */ }
    // The new call didn't work out: go back to the old one if it is still going, and try again later.
    if (pv) {
      this.prev.delete(id);
      if (alive(pv.call)) { this.calls.set(id, pv.call); if (pv.stream) this.streams.set(id, pv.stream); this.stale.add(id); }
      else try { pv.call.close(); } catch (e) { /* ignore */ }
    }
    this.onChange();
  }

  // Dial id with what we send now, in place of any call there is.
  dial(id) {
    let call;
    try { call = this.peer.call(id, this.outStream()); } catch (e) { return; }
    if (!call) return;
    call.out = true;
    preferVP8(call.peerConnection);   // (before the offer is written, which happens a moment later)
    this.stale.delete(id);
    this.replace(id);
    this.watchCall(call);
  }

  // The Reconnect video button: a fresh call to id now (the old one stays up until the new one has a picture).
  reconnect(id) {
    if (!this.peer || !this.peer.id || this.peer.destroyed || id === this.peer.id) return false;
    this.dial(id);
    return true;
  }

  // For Settings > Video check: how each call is doing, from the browser's own counters. Rates are worked out
  // since the last time this was asked (so ask every couple of seconds).
  async report() {
    const out = [];
    for (const [id, c] of this.calls) {
      const pc = c.peerConnection, row = { peer: id, state: pc ? pc.connectionState : 'none', got: !!c.got };
      if (pc) {
        let st;
        try { st = await pc.getStats(); } catch (e) { st = null; }
        if (st) {
          let o = null, i = null, pair = null;
          const byId = new Map();
          st.forEach(r => {
            byId.set(r.id, r);
            if (r.type === 'outbound-rtp' && (r.kind || r.mediaType) === 'video') o = r;
            if (r.type === 'inbound-rtp' && (r.kind || r.mediaType) === 'video') i = r;
            if (r.type === 'candidate-pair' && r.state === 'succeeded' && (r.nominated || r.selected)) pair = pair || r;
          });
          st.forEach(r => { if (r.type === 'transport' && r.selectedCandidatePairId) pair = byId.get(r.selectedCandidatePairId) || pair; });
          const prev = c.rep || {}, now = performance.now(), dt = prev.t ? (now - prev.t) / 1000 : 0;
          const rate = (v, k) => (dt && v != null && prev[k] != null ? Math.max(0, (v - prev[k]) / dt) : null);
          if (o) {
            row.outFps = rate(o.framesEncoded, 'fe');
            row.outKbps = rate(o.bytesSent, 'bs') != null ? rate(o.bytesSent, 'bs') * 8 / 1000 : null;
            row.outCodec = (byId.get(o.codecId) || {}).mimeType;
            row.enc = o.encoderImplementation; row.hwEnc = o.powerEfficientEncoder;
            row.limit = o.qualityLimitationReason;
            row.size = o.frameWidth ? o.frameWidth + '×' + o.frameHeight : '';
          }
          if (i) {
            row.inFps = rate(i.framesDecoded, 'fd');
            row.inKbps = rate(i.bytesReceived, 'br') != null ? rate(i.bytesReceived, 'br') * 8 / 1000 : null;
            row.inCodec = (byId.get(i.codecId) || {}).mimeType;
            row.dec = i.decoderImplementation; row.hwDec = i.powerEfficientDecoder;
            row.lost = i.packetsReceived ? Math.round(100 * (i.packetsLost || 0) / (i.packetsReceived + (i.packetsLost || 0))) : 0;
            row.freezes = i.freezeCount;
          }
          if (pair) {
            const loc = byId.get(pair.localCandidateId), rem = byId.get(pair.remoteCandidateId);
            row.relay = !!((loc && loc.candidateType === 'relay') || (rem && rem.candidateType === 'relay'));
            row.rtt = pair.currentRoundTripTime != null ? Math.round(pair.currentRoundTripTime * 1000) : null;
          }
          c.rep = { t: now, fe: o && o.framesEncoded, bs: o && o.bytesSent, fd: i && i.framesDecoded, br: i && i.bytesReceived };
        }
      }
      out.push(row);
    }
    return out;
  }

  hangUpAll() {
    for (const c of this.calls.values()) try { c.close(); } catch (e) { /* ignore */ }
    for (const pv of this.prev.values()) try { pv.call.close(); } catch (e) { /* ignore */ }
    this.calls.clear(); this.streams.clear(); this.prev.clear(); this.stale.clear();
  }

  // Keep a call open to every other player at the table. The lower id dials so each pair has one call.
  sync(ids, camIds) {
    this.want = ids;
    if (camIds) this.camPeers = new Set(camIds);
    if (!this.peer || !this.peer.id || this.peer.destroyed) return;
    const want = new Set(ids), now = Date.now();
    for (const [id, pv] of [...this.prev]) if (!want.has(id)) this.drop(id, pv.call);
    for (const [id, c] of [...this.calls]) {
      if (!want.has(id)) { this.drop(id, c); continue; }
      // A call whose connection died without hanging up (a phone that slept, a network that changed) shows a
      // frozen or black picture for good: hang it up, so it gets dialled again.
      const st = c.peerConnection && c.peerConnection.connectionState;
      if (st === 'disconnected') { c.lost = c.lost || now; } else c.lost = 0;
      if (st === 'failed' || st === 'closed' || (c.lost && now - c.lost > 8000)) this.drop(id, c);
    }
    for (const id of [...this.stale]) if (!want.has(id)) this.stale.delete(id);
    for (const id of want) {
      if (id === this.peer.id) continue;
      const c = this.calls.get(id);
      if (c ? this.stale.has(id) && c.got : this.peer.id < id) this.dial(id);
    }
    for (const c of this.calls.values()) this.tune(c);   // (the share of upload for each call changes with how many there are)
  }

  // A picture that stops moving while the call still says it is connected (the network dropped the video but
  // not the call): count the frames that arrive, and dial again if none have for a while. Only for people whose
  // camera is on (the blank picture hardly changes).
  async checkFrozen() {
    const now = Date.now();
    for (const [id, c] of [...this.calls]) {
      const pc = c.peerConnection;
      if (!c.got || !pc || pc.connectionState !== 'connected' || !this.camPeers.has(id)) { c.framesAt = 0; continue; }
      let frames = -1;
      try {
        (await pc.getStats()).forEach(r => { if (r.type === 'inbound-rtp' && (r.kind || r.mediaType) === 'video') frames = Math.max(frames, r.framesDecoded || r.framesReceived || 0); });
      } catch (e) { continue; }
      if (frames < 0 || this.calls.get(id) !== c) continue;
      if (!c.framesAt || frames !== c.frames) { c.frames = frames; c.framesAt = now; continue; }
      if (now - c.framesAt > 5000) { c.framesAt = now; this.dial(id); }   // frozen: a fresh call (the old one stays up until it has a picture)
    }
  }

  // Make a call as close to live as it can be. Each setting is a request the browser may ignore (Safari ignores
  // some), and each is only sent when it isn't already in place, so this is cheap to repeat.
  tune(call) {
    const pc = call && call.peerConnection;
    if (!pc || pc.connectionState === 'closed') return;
    // Incoming: the browser holds pictures and sound in a buffer to smooth out a bumpy connection. Ask for the
    // smallest one it will keep (it still grows by itself if the connection really is bumpy).
    for (const r of pc.getReceivers()) {
      try {
        if ('jitterBufferTarget' in r) { if (r.jitterBufferTarget !== 0) r.jitterBufferTarget = 0; }
        else if ('playoutDelayHint' in r && r.playoutDelayHint !== 0) r.playoutDelayHint = 0;   // older Chrome
      } catch (e) { /* not supported here */ }
    }
    // Outgoing: up to 5 frames a second; on a weak connection keep the motion smooth and let the picture get a
    // little softer (rather than freezing); share the upload between the calls; mark the packets as urgent.
    const bitrate = Math.round(Math.min(90e3, Math.max(50e3, 400e3 / Math.max(1, this.calls.size))));
    for (const s of pc.getSenders()) {
      const kind = s.track && s.track.kind;
      if (!kind || !s.getParameters) continue;
      const p = s.getParameters(), e = p.encodings && p.encodings[0];
      if (!e) continue;   // not set up yet: done on the next pass
      let change = false;
      const set = (o, k, v) => { if (o[k] !== v) { o[k] = v; change = true; } };
      set(e, 'priority', 'high'); set(e, 'networkPriority', 'high');
      if (kind === 'video') { set(e, 'maxFramerate', FPS); set(e, 'maxBitrate', bitrate); set(p, 'degradationPreference', 'maintain-framerate'); }
      if (!change) continue;
      s.setParameters(p).catch(() => {
        // a browser that refuses part of it: try again with just the frame rate and the upload share
        if (kind !== 'video') return;
        const q = s.getParameters(), f = q.encodings && q.encodings[0];
        if (!f) return;
        f.maxFramerate = FPS; f.maxBitrate = bitrate;
        s.setParameters(q).catch(() => {});
      });
    }
  }

  // Call everyone again with what we send now. Used when the camera or microphone starts or stops: swapping the
  // picture into a call that started with the blank one leaves it black in Safari, while a fresh call works
  // everywhere. The other side answers the new call in place of the old one.
  // Until a new call has a picture the old one carries on, with the picture swapped in where the browser can.
  redial() {
    this.swapTracks();
    if (!this.peer || !this.peer.id || this.peer.destroyed) return;
    for (const id of [...this.calls.keys()]) this.dial(id);
  }

  swapTracks() {
    for (const c of this.calls.values()) {
      const pc = c.peerConnection;
      if (!pc) continue;
      for (const s of pc.getSenders()) {
        const kind = s.track && s.track.kind;
        if (kind) s.replaceTrack(this.track(kind)).catch(() => {});
      }
    }
  }

  async cameraOn(fake) {
    if (fake) this.cam = fakeCamera();
    else {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('This browser cannot use a camera here.');
      const chosen = this.micAsk();
      this.cam = await firstThatWorks([
        ...(this.micId ? [{ video: CAM.video, audio: chosen }, { video: true, audio: chosen }] : []),   // the chosen microphone; if it's gone, the default
        CAM, { video: true, audio: CAM.audio }, { video: true, audio: true },
        { video: CAM.video }, { video: true }]);   // simpler asks if a camera won't take ours; last, a camera without a microphone
    }
    // faces move: tell the encoder smooth motion matters more than fine detail
    for (const t of this.cam.getVideoTracks()) try { t.contentHint = 'motion'; } catch (e) { /* not supported */ }
    // The camera can stop by itself (another app took it, the computer slept, it was unplugged): everyone would
    // see the last picture frozen. Start it again; if that can't be done, send the blank picture.
    const cam = this.cam;
    for (const t of cam.getVideoTracks()) t.addEventListener('ended', () => {
      if (this.cam !== cam) return;
      for (const k of cam.getTracks()) k.stop();
      this.cameraOn(fake).then(() => this.onChange(), () => { if (this.cam === cam) { this.cam = null; this.redial(); this.onChange(); } });
    });
    this.redial();
    return this.cam;
  }

  // What to ask the browser for: the chosen microphone, with echo cancelling and the rest.
  micAsk() { return this.micId ? { ...CAM.audio, deviceId: { exact: this.micId } } : CAM.audio; }
  // The microphone in use right now (its device id), if the camera is on.
  micInUse() {
    const t = this.cam && this.cam.getAudioTracks()[0];
    return t && t.getSettings ? t.getSettings().deviceId || '' : '';
  }

  // Switch to another microphone. With the camera on, the new one goes into every call at once.
  async useMic(id, on) {
    this.micId = id || '';
    if (!this.cam) return;   // used the next time the camera goes on
    const fresh = await navigator.mediaDevices.getUserMedia({ audio: this.micAsk() });
    const t = fresh.getAudioTracks()[0];
    if (!t) return;
    t.enabled = on;
    for (const old of this.cam.getAudioTracks()) old.stop();
    this.cam = new MediaStream([...this.cam.getVideoTracks(), t]);
    this.redial();
    if (this.onChange) this.onChange();
  }

  cameraOff() {
    if (this.cam) for (const t of this.cam.getTracks()) t.stop();
    this.cam = null;
    this.redial();
  }

  // Hang up every call and turn the camera off.
  stopAll() {
    this.hangUpAll();
    clearInterval(this.healT); clearInterval(this.frozenT); this.want = [];
    this.cameraOff();
    this.peer = null;
  }

  setMic(on) {
    if (this.cam) for (const t of this.cam.getAudioTracks()) t.enabled = on;
  }
  hasMic() { return !!(this.cam && this.cam.getAudioTracks().length); }
}

// Faces are sent as VP8 where both sides can: it is compressed in software, which any device manages at this
// size and frame rate. H.264 (what Safari and iPhones pick by default) uses the device's video chip, and many
// can only run a few of those at once: past about four calls, pictures froze or went black.
function preferVP8(pc) {
  try {
    const caps = RTCRtpReceiver.getCapabilities && RTCRtpReceiver.getCapabilities('video');
    if (!pc || !caps || !pc.getTransceivers) return;
    const isVP8 = c => /\/vp8$/i.test(c.mimeType);
    const order = [...caps.codecs.filter(isVP8), ...caps.codecs.filter(c => !isVP8(c))];
    for (const t of pc.getTransceivers()) {
      const kind = (t.receiver && t.receiver.track && t.receiver.track.kind) || (t.sender && t.sender.track && t.sender.track.kind);
      if (kind === 'video' && t.setCodecPreferences) t.setCodecPreferences(order);
    }
  } catch (e) { /* the browser's own choice, then */ }
}

function alive(call) {
  const st = call && call.peerConnection && call.peerConnection.connectionState;
  return !!st && st !== 'closed' && st !== 'failed';
}

// Ask for each in turn until one works. Blocked permission or no device: stop at once, the rest would fail too.
async function firstThatWorks(asks) {
  let err;
  for (const a of asks) {
    try { return await navigator.mediaDevices.getUserMedia(a); }
    catch (e) { err = e; if (e && (e.name === 'NotAllowedError' || e.name === 'SecurityError')) throw e; }
  }
  throw err;
}

// A moving test picture instead of a real camera (add ?fakecam to the address), for trying it out on one computer.
function fakeCamera() {
  const cv = document.createElement('canvas');
  cv.width = 320; cv.height = 240;
  const g = cv.getContext('2d');
  const hue = Math.floor(Math.random() * 360);
  let t = 0;
  setInterval(() => {
    t++;
    g.fillStyle = `hsl(${hue},60%,40%)`; g.fillRect(0, 0, 320, 240);
    g.fillStyle = '#ffe9c9';
    g.beginPath(); g.arc(160 + Math.sin(t / 8) * 30, 120, 70, 0, 7); g.fill();
    g.fillStyle = '#222';
    g.beginPath(); g.arc(135 + Math.sin(t / 8) * 30, 105, 9, 0, 7); g.arc(185 + Math.sin(t / 8) * 30, 105, 9, 0, 7); g.fill();
    g.fillRect(140 + Math.sin(t / 8) * 30, 150, 40, 8);
  }, 1000 / FPS);
  return cv.captureStream(FPS);
}
