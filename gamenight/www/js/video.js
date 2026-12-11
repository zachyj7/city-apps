// Faces around the table, through a video server (Cloudflare Realtime SFU). Each player keeps one connection to
// the server: it sends its own camera + mic up once, and pulls down everyone else's. (Before, every pair of
// players had its own call, so a phone uploaded up to 7 copies of itself; now it uploads one, which leaves room
// for a much better picture.)
//
// The server calls go through our Cloudflare Worker (WORKER in ice.js), which holds the secret. PeerJS still
// carries the game; it also tells everyone where each player's camera is on the server (p.sfu: the session and
// track names, see pubInfo), and that is how we know what to pull.
//
// Nobody's face goes black while something reconnects: a new pull of someone's camera only takes the place of
// the old one once it has a picture, and a new connection to the server keeps the old one running until then.
//
// The camera is sent as two layers (simulcast): 640×480 at up to 20 fps (~450 kbit/s) and 320×240 (~150
// kbit/s). The server forwards the big one when there are few faces to show, the small one when there are many
// or when a viewer's connection is weak.
import { WORKER, iceServers, relayOnly } from './ice.js';

export const FPS = 20;
const CAM = {
  video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: FPS } },   // all 'ideal': a hard limit makes some cameras (MacBooks in Safari) refuse to start
  audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
};
const LAYERS = [
  { rid: 'f', scaleResolutionDownBy: 1, maxBitrate: 450e3, maxFramerate: FPS },
  { rid: 'h', scaleResolutionDownBy: 2, maxBitrate: 150e3, maxFramerate: 15 },
];
const BIG_UP_TO = 4;
const SCREEN_FPS = 15, SCREEN_BITRATE = 2.5e6;   // a shared screen: one sharp layer, documents readable   // with at most this many other cameras on, pull the big layer; more, the small one

async function api(method, path, body) {
  const r = await fetch(WORKER + path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || d.errorCode) throw new Error(`${path}: ${d.errorDescription || d.errorCode || 'HTTP ' + r.status}`);
  return d;
}
const rnd = () => Math.random().toString(36).slice(2, 10);
const keyOf = x => x.s + '/' + x.v + '/' + x.a;

export class Video {
  // onChange: pictures came or went (redraw). onPublish: where our camera is on the server changed (tell everyone).
  // onNudge(peerId, key): ask that player to send their camera up again (see nudged).
  constructor(onChange, onPublish, onNudge) {
    this.onChange = onChange;
    this.onPublish = onPublish || (() => {});
    this.onNudge = onNudge || (() => {});
    this.fails = new Map();     // peer id -> { key, n, asked }: pulls of their camera that failed in a row
    this.cam = null;            // our camera + mic stream
    this.micId = '';            // the microphone chosen in Settings ('' = the device's default)
    this.peer = null;           // our PeerJS peer: we are on a table while it is set
    this.conn = null;           // { pc, sid, lost, dead }: our connection to the server
    this.oldConns = new Set();  // the ones before, each kept running until nothing on screen comes through it
    this.stuck = 0;             // connections in a row that never got through (see sync)
    this.q = Promise.resolve(); // server calls, one at a time (the server needs each answered before the next)
    this.pub = null;            // { conn, sid, v, a, tv, ta }: our camera and mic on the server
    this.pulls = new Map();     // peer id -> the newest pull of their camera { key, info, conn, ts, stream, got }
    this.shown = new Map();     // peer id -> the pull whose picture is on screen (may be older than pulls')
    this.pending = new Map();   // peer id -> key of a pull on its way
    this.streams = new Map();   // peer id -> MediaStream on screen
    this.want = new Map();      // peer id -> { cam, sfu }: who is at the table (see sync)
    this.healT = 0; this.frozenT = 0;
    // Big Z sharing the whole screen (see screenOn), and everyone else watching it.
    this.screen = null;         // our screen capture
    this.scrPub = null;         // { conn, sid, v, tr, at }: it, on the server
    this.scrWant = null;        // { s, v }: the shared screen to watch
    this.scrPull = null;        // the pull of it { key, conn, ts, stream }
    this.scrPending = null;
    this.onScreenPub = () => {};   // where our screen is on the server changed
    this.onScreenEnd = () => {};   // our screen sharing stopped by itself (the browser's own Stop sharing)
    this.onScreen = () => {};      // the shared screen's picture (a MediaStream) arrived, or went (null)
    // A phone that goes to another app stops sending its camera, and the server drops a track that gets nothing
    // for 30 seconds. Coming back after a while: send the camera up afresh (everyone pulls the new one).
    this.hiddenAt = 0;
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { this.hiddenAt = Date.now(); return; }
      const away = this.hiddenAt ? Date.now() - this.hiddenAt : 0;
      this.hiddenAt = 0;
      if (away > 20000 && this.pub && this.cam) this.republish();
      if (away > 20000) this.sync();
    });
  }

  init() { /* (nothing to set up before the first click any more) */ }

  setPeer(peer) {
    this.peer = peer;
    clearInterval(this.healT);
    this.healT = setInterval(() => this.sync(), 5000);
    clearInterval(this.frozenT);
    this.frozenT = setInterval(() => this.checkFrozen(), 2000);
    this.sync();
    this.onChange();
  }

  // What the others need to pull our camera and mic (sent with hello and cam messages), or null.
  pubInfo() {
    const p = this.pub;
    return p && this.cam ? { s: p.sid, v: p.v || '', a: p.a || '' } : null;
  }

  op(fn) {
    const run = async () => {
      try { await fn(); } catch (e) {
        console.warn('[video]', e && e.message ? e.message : e);
        // A call that failed half way leaves our side and the server's disagreeing: start a fresh connection.
        const c = this.conn;
        if (c && !c.dead && c.pc.signalingState !== 'stable') this.heal();
      }
    };
    this.q = this.q.then(run);
    return this.q;
  }

  async ensureConn() {
    if (this.conn && !this.conn.dead) return this.conn;
    const ice = await iceServers();
    const pc = new RTCPeerConnection({ iceServers: ice, bundlePolicy: 'max-bundle', iceTransportPolicy: relayOnly() ? 'relay' : 'all' });
    let sid;
    try { sid = (await api('POST', '/sessions/new')).sessionId; } catch (e) { pc.close(); throw e; }
    const conn = { pc, sid, lost: 0, dead: false, born: Date.now(), up: false };
    pc.addEventListener('connectionstatechange', () => {
      if (pc.connectionState === 'connected' && !conn.up) { conn.up = true; if (this.conn === conn) this.stuck = 0; }
      if (pc.connectionState === 'failed' && this.conn === conn) this.heal();
      this.onChange();
    });
    this.conn = conn;
    return conn;
  }

  // Our connection to the server is gone (or wedged): make a new one in the background, send our camera up
  // again and pull everyone again. The pictures on screen stay until their new pulls have a picture.
  heal() {
    const c = this.conn;
    if (!c || c.dead) return;
    c.dead = true;
    // Keep it while a face on screen still comes through it (on a slow network the new pulls can take a while):
    // the face stays as it is rather than going black. Closed once nothing uses it, and after 2 minutes at most.
    this.oldConns.add(c);
    const giveUp = Date.now() + 120000;
    const later = () => setTimeout(() => {
      if (!this.oldConns.has(c)) return;
      if (Date.now() < giveUp && this.onScreenNow().some(p => p.conn === c)) return later();
      this.oldConns.delete(c);
      try { c.pc.close(); } catch (e) { /* ignore */ }
    }, 15000);
    later();
    for (const [id, p] of [...this.pulls]) if (p.conn === c) { clearTimeout(p.timer); this.pulls.delete(id); }
    if (this.pub && this.pub.conn === c) { this.pub = null; if (this.cam && this.peer) this.op(() => this.publishNow()); }
    if (this.scrPub && this.scrPub.conn === c) this.scrPub = null;   // sent up again by sync
    if (this.scrPull && this.scrPull.conn === c) this.scrPull = null;   // pulled again by sync (the old picture stays meanwhile)
    if (this.peer) this.sync();
  }

  // Our camera and mic go up to the server as new tracks (any old ones are closed first).
  republish() {
    this.op(async () => {
      await this.unpublishNow();
      if (this.cam && this.peer) await this.publishNow();
      else this.onPublish();
    });
  }

  async publishNow() {
    if (!this.cam || !this.peer || this.pub) return;
    const conn = await this.ensureConn(), pc = conn.pc;
    const vt = this.cam.getVideoTracks()[0], at = this.cam.getAudioTracks()[0];
    let tv = null, ta = null;
    // Always new slots (the server won't take a new track in a slot it closed before).
    if (vt) {
      // (priority can't go in here: Chrome refuses the whole list. It is set afterwards, see urgent.)
      try { tv = pc.addTransceiver(vt, { direction: 'sendonly', sendEncodings: LAYERS.map(l => ({ ...l })) }); }
      catch (e) { tv = pc.addTransceiver(vt, { direction: 'sendonly', sendEncodings: [{ maxBitrate: LAYERS[0].maxBitrate, maxFramerate: FPS }] }); }
      preferVP8(tv);
    }
    if (at) ta = pc.addTransceiver(at, { direction: 'sendonly' });
    if (!tv && !ta) return;
    await pc.setLocalDescription(await pc.createOffer());
    const name = rnd(), tracks = [];
    if (tv) tracks.push({ location: 'local', mid: tv.mid, trackName: name + '-v' });
    if (ta) tracks.push({ location: 'local', mid: ta.mid, trackName: name + '-a' });
    const d = await api('POST', `/sessions/${conn.sid}/tracks/new`, { sessionDescription: { type: 'offer', sdp: pc.localDescription.sdp }, tracks });
    await pc.setRemoteDescription(d.sessionDescription);
    const bad = (d.tracks || []).find(t => t.errorCode);
    this.pub = { conn, sid: conn.sid, v: tv ? name + '-v' : '', a: ta ? name + '-a' : '', tv, ta, at: Date.now() };
    if (bad) throw new Error('publish: ' + (bad.errorDescription || bad.errorCode));
    for (const t of [tv, ta]) if (t) await urgent(t.sender, t === tv);
    this.onPublish();
  }

  async unpublishNow() {
    const p = this.pub;
    if (!p) return;
    this.pub = null;
    if (p.conn === this.conn && !p.conn.dead) await this.closeMids(p.conn, [p.tv, p.ta], true);
  }

  // Stop some of our tracks on the server (ours going up, or someone's we were pulling). They are parked as
  // inactive rather than stopped: stopping the first one would take the whole connection down with it (it
  // carries the bundle). The server may put a later pull into a parked slot (pullNow turns it back on).
  async closeMids(conn, ts, mine) {
    const pc = conn.pc;
    ts = ts.filter(t => t && t.mid != null && t.direction !== 'inactive' && t.currentDirection !== 'stopped');
    if (!ts.length || conn.dead || pc.signalingState === 'closed') return;
    const mids = ts.map(t => ({ mid: t.mid }));
    for (const t of ts) {
      try { t.direction = 'inactive'; } catch (e) { /* ignore */ }
      if (mine) await t.sender.replaceTrack(null).catch(() => {});
    }
    await pc.setLocalDescription(await pc.createOffer());
    const d = await api('PUT', `/sessions/${conn.sid}/tracks/close`, { tracks: mids, sessionDescription: { type: 'offer', sdp: pc.localDescription.sdp }, force: false });
    if (d.sessionDescription) await pc.setRemoteDescription(d.sessionDescription);
  }

  rid() {
    let n = 0;
    for (const w of this.want.values()) if (w.cam && w.sfu) n++;
    return n <= BIG_UP_TO ? 'f' : 'h';
  }

  async pullNow(info, key, plain) {
    const conn = await this.ensureConn(), pc = conn.pc, rid = this.rid();
    const tracks = [];
    if (info.v) tracks.push({ location: 'remote', sessionId: info.s, trackName: info.v, ...(plain ? {} : { simulcast: { preferredRid: rid, priorityOrdering: 'asciibetical', ridNotAvailable: 'asciibetical' } }) });
    if (info.a) tracks.push({ location: 'remote', sessionId: info.s, trackName: info.a });
    const d = await api('POST', `/sessions/${conn.sid}/tracks/new`, { tracks });
    if (d.requiresImmediateRenegotiation && d.sessionDescription) {
      await pc.setRemoteDescription(d.sessionDescription);
      // The server may put this pull in a slot we parked as inactive (see closeMids): receive on it again.
      for (const t of d.tracks || []) {
        const x = !t.errorCode && pc.getTransceivers().find(y => y.mid === t.mid);
        if (x && x.direction !== 'recvonly') try { x.direction = 'recvonly'; } catch (e) { /* ignore */ }
      }
      await pc.setLocalDescription(await pc.createAnswer());
      await api('PUT', `/sessions/${conn.sid}/renegotiate`, { sessionDescription: { type: 'answer', sdp: pc.localDescription.sdp } });
    }
    const ts = (d.tracks || []).filter(t => !t.errorCode).map(t => pc.getTransceivers().find(x => x.mid === t.mid)).filter(Boolean);
    const bad = (d.tracks || []).find(t => t.errorCode);
    if (bad || !ts.length) {
      if (ts.length) await this.closeMids(conn, ts);
      throw new Error('pull: ' + (bad ? bad.errorDescription || bad.errorCode : 'no tracks'));
    }
    for (const t of ts) {
      const r = t.receiver;
      try { if ('jitterBufferTarget' in r) r.jitterBufferTarget = 0; } catch (e) { /* not supported */ }
    }
    return { key, info, conn, ts, rid, stream: new MediaStream(ts.map(t => t.receiver.track)), got: false };
  }

  startPull(id, info) {
    const key = keyOf(info);
    this.pending.set(id, key);
    this.op(async () => {
      const w = this.want.get(id);
      if (this.pending.get(id) !== key || !this.peer || !w || !w.cam || !w.sfu || keyOf(w.sfu) !== key) {
        if (this.pending.get(id) === key) this.pending.delete(id);
        return;
      }
      let p;
      try { p = await this.pullNow(info, key); }
      catch (e) {
        // The server keeps saying their camera isn't there although they say it is: ask them to send it again.
        const f = this.fails.get(id);
        const n = f && f.key === key ? f.n + 1 : 1;
        this.fails.set(id, { key, n, asked: f && f.key === key ? f.asked : 0 });
        const g = this.fails.get(id);
        if (n >= 3 && Date.now() - g.asked > 30000) { g.asked = Date.now(); this.onNudge(id, key); }
        throw e;
      } finally { if (this.pending.get(id) === key) this.pending.delete(id); }
      this.fails.delete(id);
      const old = this.pulls.get(id);
      this.pulls.set(id, p);
      if (old && old !== this.shown.get(id)) this.closePull(old);
      this.watchPull(id, p);
    });
  }

  watchPull(id, p) {
    const vt = p.stream.getVideoTracks()[0];
    p.arrived = () => {
      if (p.got || p.closed || this.pulls.get(id) !== p) return;
      p.got = true; clearTimeout(p.timer);
      const old = this.shown.get(id);
      this.shown.set(id, p);
      this.streams.set(id, p.stream);
      if (old && old !== p) this.closePull(old);
      this.retireOldConn();
      this.onChange();
    };
    if (!vt || !vt.muted) p.arrived();
    else vt.addEventListener('unmute', p.arrived, { once: true });
    // No picture after a while: give up on this one (the next sync pulls again).
    p.timer = setTimeout(() => { if (!p.got && this.pulls.get(id) === p) { this.pulls.delete(id); this.closePull(p); } }, 20000);
  }

  // The pulls whose pictures are on screen: faces, and the shared screen.
  onScreenNow() { return [...this.shown.values(), ...(this.scrShown ? [this.scrShown] : [])]; }

  // Once nothing on screen comes through an old connection any more, close it.
  retireOldConn() {
    for (const c of [...this.oldConns]) {
      if (this.onScreenNow().some(p => p.conn === c)) continue;
      this.oldConns.delete(c);
      try { c.pc.close(); } catch (e) { /* ignore */ }
    }
  }

  closePull(p) {
    if (!p || p.closed) return;
    p.closed = true; clearTimeout(p.timer);
    if (p.conn !== this.conn || p.conn.dead) return;   // that whole connection is going away
    this.op(() => this.closeMids(p.conn, p.ts));
  }

  // Stop pulling id's camera (they left, or turned it off).
  forget(id) {
    this.pending.delete(id);
    const a = this.pulls.get(id), b = this.shown.get(id);
    this.pulls.delete(id); this.shown.delete(id);
    const had = this.streams.delete(id);
    this.closePull(a); if (b !== a) this.closePull(b);
    if (had) this.onChange();
  }

  // Who is at the table: ids (their PeerJS ids), which of them have the camera on, and where each one's camera is
  // on the server. Called with every game state; with no arguments, it re-checks (every few seconds).
  sync(ids, camIds, sfu) {
    if (ids) {
      const cams = new Set(camIds || []);
      this.want = new Map(ids.map(id => [id, { cam: cams.has(id), sfu: (sfu && sfu[id]) || null }]));
    }
    if (!this.peer) return;
    for (const id of new Set([...this.pulls.keys(), ...this.shown.keys(), ...this.pending.keys()])) {
      const w = this.want.get(id);
      if (!w || !w.cam || !w.sfu) this.forget(id);
    }
    // Our connection died without saying so (a phone that slept, a network that changed): a new one.
    const c = this.conn, now = Date.now();
    if (c && !c.dead) {
      const st = c.pc.connectionState;
      if (st === 'disconnected') c.lost = c.lost || now; else c.lost = 0;
      // One that never got through at all (some browsers, Safari most of all, take a long time to call it failed):
      // a new one after 15 s, waiting longer each time in a row it happens (up to a minute), so a network that
      // can't reach the server at all isn't asked over and over.
      const wait = 15000 * Math.min(4, 2 ** this.stuck);
      const stuck = !c.up && (st === 'new' || st === 'connecting') && c.pc.getTransceivers().length && now - c.born > wait;
      if (st === 'failed' || st === 'closed' || (c.lost && now - c.lost > 8000)) this.heal();
      else if (stuck) { this.stuck++; this.heal(); }
    }
    if (this.cam && !this.pub && !this.publishing) {
      this.publishing = true;
      this.op(() => this.publishNow()).then(() => { this.publishing = false; });
    }
    if (this.screen && !this.scrPub && !this.scrPublishing) {
      this.scrPublishing = true;
      this.op(() => this.publishScreenNow()).then(() => { this.scrPublishing = false; });
    }
    if (this.scrWant && !this.scrPull && !this.scrPending) this.startScreenPull();
    for (const [id, w] of this.want) {
      if (!w.cam || !w.sfu || id === this.peer.id) continue;
      const key = keyOf(w.sfu), p = this.pulls.get(id);
      if ((p && p.key === key) || this.pending.get(id) === key) continue;
      this.startPull(id, w.sfu);
    }
    // Big or small pictures, by how many there are to show.
    const rid = this.rid();
    for (const p of this.pulls.values()) {
      if (p.rid === rid || p.closed || p.conn !== this.conn || !p.info.v) continue;
      p.rid = rid;
      const t = p.ts.find(x => x.receiver.track.kind === 'video');
      if (t) this.op(() => api('PUT', `/sessions/${p.conn.sid}/tracks/update`, { tracks: [{ location: 'remote', sessionId: p.info.s, trackName: p.info.v, mid: t.mid, simulcast: { preferredRid: rid, priorityOrdering: 'asciibetical', ridNotAvailable: 'asciibetical' } }] }));
    }
  }

  /* ---------------- sharing the whole screen ----------------
     Big Z's screen goes up as one more track on the same connection (one sharp layer: text has to be readable),
     and everyone else pulls it like a face. Where it is on the server travels with the referee's share mark. */

  // Ask the browser for the screen (it shows its own picker; the whole screen is offered first). Throws if the
  // person says no or the browser can't.
  async screenOn() {
    const md = navigator.mediaDevices;
    if (!md || !md.getDisplayMedia) throw new Error('This browser cannot share its screen.');
    const stream = await md.getDisplayMedia({
      video: { displaySurface: 'monitor', width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: SCREEN_FPS, max: 30 } },
      audio: false, selfBrowserSurface: 'include', surfaceSwitching: 'include', monitorTypeSurfaces: 'include',
    });
    const t = stream.getVideoTracks()[0];
    if (!t) { for (const k of stream.getTracks()) k.stop(); throw new Error('No screen picture.'); }
    try { t.contentHint = 'detail'; } catch (e) { /* not supported */ }   // sharp text matters more than smooth motion
    if (this.screen) this.screenOff();
    this.screen = stream;
    t.addEventListener('ended', () => { if (this.screen === stream) { this.screenOff(); this.onScreenEnd(); } });
    await this.op(() => this.publishScreenNow());
    return this.screenInfo();
  }

  screenOff() {
    if (this.screen) for (const t of this.screen.getTracks()) t.stop();
    this.screen = null;
    this.op(async () => {
      const p = this.scrPub;
      this.scrPub = null;
      if (p && p.conn === this.conn && !p.conn.dead) await this.closeMids(p.conn, [p.tr], true);
    });
  }

  // Where our shared screen is on the server ({ s, v }), or null.
  screenInfo() { return this.scrPub && this.screen ? { s: this.scrPub.sid, v: this.scrPub.v } : null; }

  async publishScreenNow() {
    if (!this.screen || !this.peer || this.scrPub) return;
    const t = this.screen.getVideoTracks()[0];
    if (!t || t.readyState !== 'live') return;
    const conn = await this.ensureConn(), pc = conn.pc;
    const tr = pc.addTransceiver(t, { direction: 'sendonly', sendEncodings: [{ maxBitrate: SCREEN_BITRATE, maxFramerate: SCREEN_FPS }] });
    preferVP8(tr);
    await pc.setLocalDescription(await pc.createOffer());
    const name = rnd() + '-s';
    const d = await api('POST', `/sessions/${conn.sid}/tracks/new`, { sessionDescription: { type: 'offer', sdp: pc.localDescription.sdp }, tracks: [{ location: 'local', mid: tr.mid, trackName: name }] });
    await pc.setRemoteDescription(d.sessionDescription);
    const bad = (d.tracks || []).find(x => x.errorCode);
    if (bad) throw new Error('screen: ' + (bad.errorDescription || bad.errorCode));
    if (this.screen && this.screen.getVideoTracks()[0] === t) {
      this.scrPub = { conn, sid: conn.sid, v: name, tr, at: Date.now() };
      // on a weak connection: fewer pictures a second rather than blurry text
      try { const p = tr.sender.getParameters(); p.degradationPreference = 'maintain-resolution'; await tr.sender.setParameters(p); } catch (e) { /* not supported */ }
      this.onScreenPub();
    } else await this.closeMids(conn, [tr], true);   // stopped while it was going up
  }

  // Watch the screen someone is sharing (info: { s, v }), or stop watching (null).
  watchScreen(info) {
    const key = info ? info.s + '/' + info.v : '';
    const had = this.scrWant ? this.scrWant.s + '/' + this.scrWant.v : '';
    if (key === had) return;
    this.scrWant = info ? { s: info.s, v: info.v } : null;
    const old = [this.scrPull, this.scrShown];
    this.scrPull = null; this.scrShown = null; this.scrPending = null;
    for (const p of new Set(old)) if (p) this.closePull(p);
    this.onScreen(null);
    if (this.scrWant && this.peer) this.startScreenPull();
  }

  startScreenPull() {
    const want = this.scrWant, key = want.s + '/' + want.v;
    this.scrPending = key;
    this.op(async () => {
      if (this.scrWant !== want || !this.peer) { if (this.scrPending === key) this.scrPending = null; return; }
      let p;
      try { p = await this.pullNow({ s: want.s, v: want.v, a: '' }, key, true); }
      finally { if (this.scrPending === key) this.scrPending = null; }
      if (this.scrWant !== want) return this.closePull(p);
      this.scrPull = p;
      const show = () => {
        if (this.scrPull !== p || p.closed) return;
        const old = this.scrShown;
        this.scrShown = p;
        if (old && old !== p) this.closePull(old);
        this.retireOldConn();
        this.onScreen(p.stream);
      };
      const vt = p.stream.getVideoTracks()[0];
      if (!vt || !vt.muted) show(); else vt.addEventListener('unmute', show, { once: true });
    });
  }

  // Someone can't get our camera from the server (key: the one they tried). If it is still the one we send, send
  // it up again (not more than every 20 seconds, however many ask).
  nudged(key) {
    const info = this.pubInfo();
    if (!info || keyOf(info) !== key || Date.now() - (this.pub.at || 0) < 20000) return;
    this.pub.at = Date.now();
    this.republish();
  }

  // The Reconnect video button: pull id's camera again now (the picture on screen stays until the new one comes).
  reconnect(id) {
    if (!this.peer || this.peer.destroyed || id === this.peer.id) return false;
    const w = this.want.get(id);
    const p = this.pulls.get(id);
    if (p) { this.pulls.delete(id); if (p !== this.shown.get(id)) this.closePull(p); }
    // Nothing on screen from them at all: our own connection may be the trouble.
    if (!this.shown.get(id) && this.conn && this.conn.pc.connectionState !== 'connected') this.heal();
    if (w && w.cam && w.sfu) this.startPull(id, w.sfu);
    return true;
  }

  // A picture that stops moving while the connection still says it is fine: pull it again. And our own camera:
  // if the server stopped getting it, send it up again.
  async checkFrozen() {
    this.checkCamera();
    const c = this.conn, now = Date.now();
    if (!c || c.dead || c.pc.connectionState !== 'connected') return;
    for (const [id, p] of [...this.pulls]) {
      const t = p.ts.find(x => x.receiver.track.kind === 'video'), w = this.want.get(id);
      if (!t || !w || !w.cam || p.conn !== c) { p.framesAt = 0; continue; }
      let frames = -1;
      try { (await t.receiver.getStats()).forEach(r => { if (r.type === 'inbound-rtp') frames = Math.max(frames, r.framesDecoded || 0); }); } catch (e) { continue; }
      if (frames < 0 || this.pulls.get(id) !== p) continue;
      if (frames > 0 && !p.got && p.arrived) p.arrived();   // (a browser that doesn't say 'unmute')
      if (!p.got) continue;
      if (!p.framesAt || frames !== p.frames || document.hidden) { p.frames = frames; p.framesAt = now; continue; }
      if (now - p.framesAt > 5000) { p.framesAt = now; this.reconnect(id); }
    }
    const pub = this.pub;
    if (pub && pub.tv && pub.conn === c && now - pub.at > 10000 && !document.hidden) {   // (hidden: the camera may be paused on purpose)
      let sent = -1;
      try { (await pub.tv.sender.getStats()).forEach(r => { if (r.type === 'outbound-rtp') sent = Math.max(0, sent) + (r.bytesSent || 0); }); } catch (e) { return; }
      if (sent < 0 || this.pub !== pub) return;
      if (pub.sent == null || sent !== pub.sent) { pub.sent = sent; pub.sentAt = now; return; }
      if (now - pub.sentAt > 8000) { pub.sentAt = now; this.republish(); }
    }
  }

  // iPhones pause the camera (rather than stop it) for a phone call or another app using it, and it doesn't always
  // come back: everyone would see our last picture frozen. Paused for 4 s while we're on screen: start it again
  // (three tries, 10 s apart; then leave it until it comes back by itself). Hidden doesn't count: that pause is normal.
  checkCamera() {
    const cam = this.cam, t = cam && cam.getVideoTracks()[0], now = Date.now();
    if (!t || !t.muted || t.readyState !== 'live') { this.camStuckAt = 0; this.camTries = 0; return; }
    if (document.hidden) { this.camStuckAt = 0; return; }
    if (!this.camStuckAt) { this.camStuckAt = now; return; }
    if (now < this.camStuckAt + 4000 || this.camRestarting || this.camTries >= 3) return;
    this.camRestarting = true; this.camTries++;
    this.restartCamera(cam, this.fake)
      .catch(e => console.warn('[video] camera restart:', e && e.message ? e.message : e))
      .finally(() => { this.camRestarting = false; this.camStuckAt = Date.now() + 6000; this.onChange(); });
  }

  // Start the camera again in place of cam, with the microphone as it was (on or muted). Throws, keeping cam, if
  // no camera can be had.
  async restartCamera(cam, fake) {
    const hadMic = cam.getAudioTracks().length > 0, micOn = cam.getAudioTracks().some(t => t.enabled);
    await this.cameraOn(fake);
    for (const k of cam.getTracks()) k.stop();
    if (hadMic) this.setMic(micOn);
  }

  // For Settings > Video check: how each person's picture is doing, from the browser's own counters. Rates are
  // worked out since the last time this was asked (so ask every couple of seconds).
  async report() {
    const c = this.conn, out = [], now = performance.now();
    if (!c) return [...this.want.keys()].map(peer => ({ peer, state: 'none', got: false }));
    const state = c.pc.connectionState;
    // the route to the server
    let relay = null, rtt = null;
    try {
      const st = await c.pc.getStats(), byId = new Map();
      let pair = null;
      st.forEach(r => { byId.set(r.id, r); if (r.type === 'candidate-pair' && r.state === 'succeeded' && (r.nominated || r.selected)) pair = pair || r; });
      st.forEach(r => { if (r.type === 'transport' && r.selectedCandidatePairId) pair = byId.get(r.selectedCandidatePairId) || pair; });
      if (pair) {
        const loc = byId.get(pair.localCandidateId);
        relay = !!(loc && loc.candidateType === 'relay');
        rtt = pair.currentRoundTripTime != null ? Math.round(pair.currentRoundTripTime * 1000) : null;
      }
    } catch (e) { /* no stats */ }
    // ours going up (the same for everyone: the server copies it to each of them)
    const mine = {};
    const pub = this.pub;
    if (pub && pub.tv) {
      try {
        const st = await pub.tv.sender.getStats(), byId = new Map();
        let bytes = 0, top = null;
        st.forEach(r => { byId.set(r.id, r); if (r.type === 'outbound-rtp') { bytes += r.bytesSent || 0; if (!top || (r.frameWidth || 0) > (top.frameWidth || 0)) top = r; } });
        const prev = pub.rep || {}, dt = prev.t ? (now - prev.t) / 1000 : 0;
        if (top) {
          mine.outFps = dt && prev.fe != null ? Math.max(0, (top.framesEncoded - prev.fe) / dt) : null;
          mine.outKbps = dt && prev.bs != null ? Math.max(0, (bytes - prev.bs) / dt) * 8 / 1000 : null;
          mine.outCodec = (byId.get(top.codecId) || {}).mimeType;
          mine.enc = top.encoderImplementation; mine.hwEnc = top.powerEfficientEncoder;
          mine.limit = top.qualityLimitationReason;
          mine.size = top.frameWidth ? top.frameWidth + '×' + top.frameHeight : '';
          pub.rep = { t: now, fe: top.framesEncoded, bs: bytes };
        }
      } catch (e) { /* no stats */ }
    }
    for (const peer of this.want.keys()) {
      const p = this.shown.get(peer) || this.pulls.get(peer);
      const row = { peer, state: p && p.conn !== c ? p.conn.pc.connectionState : state, got: !!(p && p.got), relay, rtt, ...mine };
      const t = p && p.ts.find(x => x.receiver.track.kind === 'video');
      if (t) {
        try {
          const st = await t.receiver.getStats(), byId = new Map();
          let i = null;
          st.forEach(r => { byId.set(r.id, r); if (r.type === 'inbound-rtp') i = r; });
          if (i) {
            const prev = p.rep || {}, dt = prev.t ? (now - prev.t) / 1000 : 0;
            row.inFps = dt && prev.fd != null ? Math.max(0, (i.framesDecoded - prev.fd) / dt) : null;
            row.inKbps = dt && prev.br != null ? Math.max(0, (i.bytesReceived - prev.br) / dt) * 8 / 1000 : null;
            row.inCodec = (byId.get(i.codecId) || {}).mimeType;
            row.dec = i.decoderImplementation; row.hwDec = i.powerEfficientDecoder;
            row.lost = i.packetsReceived ? Math.round(100 * (i.packetsLost || 0) / (i.packetsReceived + (i.packetsLost || 0))) : 0;
            row.freezes = i.freezeCount;
            row.inSize = i.frameWidth ? i.frameWidth + '×' + i.frameHeight : '';
            p.rep = { t: now, fd: i.framesDecoded, br: i.bytesReceived };
          }
        } catch (e) { /* no stats */ }
      }
      out.push(row);
    }
    return out;
  }

  async cameraOn(fake) {
    this.fake = !!fake;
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
    // see the last picture frozen. Start it again; if that can't be done, turn it off.
    const cam = this.cam;
    for (const t of cam.getVideoTracks()) t.addEventListener('ended', () => {
      if (this.cam !== cam) return;
      this.restartCamera(cam, fake).then(() => this.onChange(), () => {
        if (this.cam !== cam) return;
        for (const k of cam.getTracks()) k.stop();
        this.cam = null; this.republish(); this.onChange();
      });
    });
    this.republish();
    return this.cam;
  }

  // What to ask the browser for: the chosen microphone, with echo cancelling and the rest.
  micAsk() { return this.micId ? { ...CAM.audio, deviceId: { exact: this.micId } } : CAM.audio; }
  // The microphone in use right now (its device id), if the camera is on.
  micInUse() {
    const t = this.cam && this.cam.getAudioTracks()[0];
    return t && t.getSettings ? t.getSettings().deviceId || '' : '';
  }

  // Switch to another microphone. With the camera on, the new one replaces the old on the server at once.
  async useMic(id, on) {
    this.micId = id || '';
    if (!this.cam) return;   // used the next time the camera goes on
    const fresh = await navigator.mediaDevices.getUserMedia({ audio: this.micAsk() });
    const t = fresh.getAudioTracks()[0];
    if (!t) return;
    t.enabled = on;
    for (const old of this.cam.getAudioTracks()) old.stop();
    this.cam = new MediaStream([...this.cam.getVideoTracks(), t]);
    const pub = this.pub;
    if (pub && pub.ta) await pub.ta.sender.replaceTrack(t).catch(() => this.republish());
    else this.republish();   // the camera started without a microphone: send both up again
    if (this.onChange) this.onChange();
  }

  cameraOff() {
    if (this.cam) for (const t of this.cam.getTracks()) t.stop();
    this.cam = null;
    this.republish();
  }

  // Leave the table: stop pulling, turn the camera off, close the connection to the server.
  stopAll() {
    for (const id of [...new Set([...this.pulls.keys(), ...this.shown.keys()])]) this.forget(id);
    if (this.screen) for (const t of this.screen.getTracks()) t.stop();
    this.screen = null; this.scrPub = null;
    this.scrWant = null; this.scrPull = null; this.scrShown = null; this.scrPending = null;
    this.onScreen(null);
    clearInterval(this.healT); clearInterval(this.frozenT);
    this.want = new Map();
    this.peer = null;
    if (this.cam) for (const t of this.cam.getTracks()) t.stop();
    this.cam = null;
    const conns = [this.conn, ...this.oldConns];
    this.conn = null; this.oldConns = new Set(); this.pub = null;
    this.camStuckAt = 0; this.camTries = 0;
    this.op(() => { for (const c of conns) if (c) try { c.dead = true; c.pc.close(); } catch (e) { /* ignore */ } });
  }

  setMic(on) {
    if (this.cam) for (const t of this.cam.getAudioTracks()) t.enabled = on;
  }
  hasMic() { return !!(this.cam && this.cam.getAudioTracks().length); }
}

// Faces are sent as VP8 where the browser can: it is compressed in software, which any device manages at this
// size and frame rate. H.264 (what Safari and iPhones pick by default) uses the device's video chip, and some
// can only run a few of those at once.
function preferVP8(t) {
  try {
    const caps = RTCRtpReceiver.getCapabilities && RTCRtpReceiver.getCapabilities('video');
    if (!t || !caps || !t.setCodecPreferences) return;
    const isVP8 = c => /\/vp8$/i.test(c.mimeType);
    t.setCodecPreferences([...caps.codecs.filter(isVP8), ...caps.codecs.filter(c => !isVP8(c))]);
  } catch (e) { /* the browser's own choice, then */ }
}

// Mark our packets as urgent and, for the picture, keep motion smooth on a weak connection (softer rather than
// frozen). Each part is a request the browser may refuse (Safari refuses some), so try them one at a time.
async function urgent(sender, video) {
  const tryOne = async f => {
    try { const p = sender.getParameters(); if (!p.encodings || !p.encodings.length) return; f(p); await sender.setParameters(p); } catch (e) { /* not supported here */ }
  };
  await tryOne(p => { for (const e of p.encodings) { e.priority = 'high'; e.networkPriority = 'high'; } });
  if (video) await tryOne(p => { p.degradationPreference = 'maintain-framerate'; });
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
  const W = 640, H = 480;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  const hue = Math.floor(Math.random() * 360);
  let t = 0;
  setInterval(() => {
    t++;
    const x = Math.sin(t / 10) * 60;
    g.fillStyle = `hsl(${hue},60%,40%)`; g.fillRect(0, 0, W, H);
    g.fillStyle = '#ffe9c9';
    g.beginPath(); g.arc(320 + x, 240, 140, 0, 7); g.fill();
    g.fillStyle = '#222';
    g.beginPath(); g.arc(270 + x, 210, 18, 0, 7); g.arc(370 + x, 210, 18, 0, 7); g.fill();
    g.fillRect(280 + x, 300, 80, 16);
    g.font = '28px sans-serif'; g.fillText(String(t), 20, 40);   // a counter, to see the picture moving
  }, 1000 / FPS);
  const s = cv.captureStream(FPS);
  // a quiet tone as the "microphone", so the sound path is tried too
  try {
    const ac = new (window.AudioContext || window.webkitAudioContext)();
    const o = ac.createOscillator(), gn = ac.createGain(), d = ac.createMediaStreamDestination();
    gn.gain.value = 0.01; o.connect(gn).connect(d); o.start();
    s.addTrack(d.stream.getAudioTracks()[0]);
  } catch (e) { /* video only */ }
  return s;
}
