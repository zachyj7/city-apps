// The jukebox: music for the whole lobby. Anyone pastes a YouTube or Spotify link and it joins the queue that
// the referee keeps (s.juke, see room.js). Every browser plays the song that is on itself, through the official
// YouTube and Spotify embedded players, in step with the time the referee started it. Anyone can skip a song,
// take one off the queue, or pause for everyone; each person can switch the music off on their own device and
// set its volume (YouTube only: Spotify's player has no volume control, so that is the device's volume).
//
// Spotify plays whole songs only to people signed in to Spotify in that browser; everyone else hears a
// 30-second preview. The referee waits for the longest player before moving on (see jukedur in room.js).

import { Humper, loadFonts } from './humper.js';

const $ = s => document.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ic = n => `<svg class="ic" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const store = {
  get(k, d) { try { const v = localStorage.getItem('jg-' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('jg-' + k, JSON.stringify(v)); } catch (e) { /* private window */ } },
};
const DRIFT = 2500;   // a player this far (ms) from where the song should be is moved back into step

/* ---------------- links ---------------- */

// What a pasted link is: { src: 'yt', ref: videoId } or { src: 'sp', ref: 'track:<id>' }, or { err } saying why not.
export function parseLink(text) {
  const t = String(text || '').trim();
  if (!t) return { err: 'Paste a YouTube or Spotify link.' };
  const sp = t.match(/spotify(?:\.com)?[:/]+(?:intl-[a-z-]+\/)?(?:embed\/)?(track|episode|album|playlist|show|artist)[:/]([A-Za-z0-9]{22})/i);
  if (sp) {
    const kind = sp[1].toLowerCase();
    if (kind === 'track' || kind === 'episode') return { src: 'sp', ref: `${kind}:${sp[2]}` };
    return { err: `That is a Spotify ${kind}. Add songs one at a time: open a song and use Share, Copy song link.` };
  }
  let u = null;
  try { u = new URL(/^[a-z]+:\/\//i.test(t) ? t : 'https://' + t); } catch (e) { /* not a link */ }
  if (u && /(^|\.)(youtube\.com|youtube-nocookie\.com|youtu\.be)$/i.test(u.hostname)) {
    const parts = u.pathname.split('/').filter(Boolean);
    let id = null;
    if (/youtu\.be$/i.test(u.hostname)) id = parts[0];
    else if (u.searchParams.get('v')) id = u.searchParams.get('v');
    else if (['shorts', 'embed', 'live', 'v'].includes(parts[0])) id = parts[1];
    if (id && /^[A-Za-z0-9_-]{11}$/.test(id)) return { src: 'yt', ref: id };
    if (u.searchParams.get('list')) return { err: 'That is a YouTube playlist. Add videos one at a time.' };
    return { err: 'That YouTube link has no video in it.' };
  }
  return { err: 'Only YouTube and Spotify links work here.' };
}
const linkOf = (src, ref) => (src === 'yt' ? `https://www.youtube.com/watch?v=${ref}` : `https://open.spotify.com/${ref.replace(':', '/')}`);

// The song's title, from YouTube's or Spotify's public oEmbed (no key needed).
async function titleOf(src, ref) {
  const api = src === 'yt' ? 'https://www.youtube.com/oembed?format=json&url=' : 'https://open.spotify.com/oembed?url=';
  try {
    const r = await fetch(api + encodeURIComponent(linkOf(src, ref)));
    if (!r.ok) return '';
    const j = await r.json();
    return String(j.title || '') + (src === 'yt' && j.author_name && !String(j.title || '').includes(j.author_name) ? ` · ${j.author_name}` : '');
  } catch (e) { return ''; }
}

/* ---------------- the two players' scripts (each loaded once, when first needed) ---------------- */

let ytApi = null, spApi = null;
function loadScript(src) { const s = document.createElement('script'); s.src = src; s.async = true; document.head.appendChild(s); }
function youTube() {
  if (!ytApi) ytApi = new Promise(res => {
    if (window.YT && window.YT.Player) return res(window.YT);
    const was = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { if (was) was(); res(window.YT); };
    loadScript('https://www.youtube.com/iframe_api');
  });
  return ytApi;
}
function spotify() {
  if (!spApi) spApi = new Promise(res => {
    window.onSpotifyIframeApiReady = api => res(api);
    loadScript('https://open.spotify.com/embed/iframe-api/v1');
  });
  return spApi;
}

/* ---------------- the jukebox ---------------- */

export class Jukebox {
  // send: sends a message to the referee; toast: a short notice on screen
  constructor({ send, toast }) {
    this.send = send; this.toast = toast;
    this.S = null; this.off = 0;          // the referee's clock minus ours
    this.on = !store.get('jmute', false); // music plays on every device unless that device mutes it
    this.vol = store.get('jvol', 70);
    this.cur = null;                      // the song loaded in the player: { id, src, ref, yt | sp, ended }
    this.blocked = false;                 // the browser wants a tap before it plays sound
    this.open = false;
    this.humper = new Humper(this);
    this.wire();
    setInterval(() => this.tick(), 2000);
  }

  refNow() { return Date.now() + this.off; }
  elapsed(now) { return Math.max(0, (now.paused || this.refNow()) - now.at); }
  // where in the video the song should be (ms): a song cut from a longer video starts partway in
  vpos(now) { return (now.st || 0) * 1000 + this.elapsed(now); }

  // A new snapshot from the referee.
  state(S) {
    this.S = S;
    if (S && S.at) this.off = S.at - Date.now();
    this.sync();
    this.render();
    if (this.humper.isOpen) this.humper.update();
  }

  stop() { this.S = null; this.unload(); this.show(false); this.humper.close(); this.render(); }

  /* -- the player: load the song that is on, keep it in step -- */
  sync() {
    const J = this.S && this.S.juke, now = J && J.now;
    if (!now || !this.on) { this.unload(); return; }
    if (!this.cur || this.cur.id !== now.id) { this.load(now); return; }
    this.keepInStep();
  }

  unload() {
    const c = this.cur;
    this.cur = null; this.blocked = false;
    if (!c) return;
    try { if (c.yt) c.yt.destroy(); if (c.sp) c.sp.destroy(); } catch (e) { /* already gone */ }
    $('#jukePlayer').innerHTML = '';
  }

  load(now) {
    this.unload();
    const c = this.cur = { id: now.id, src: now.src, ref: now.ref, ended: false, durSent: 0 };
    const box = $('#jukePlayer');
    box.className = 'jplayer ' + now.src;
    box.innerHTML = '<div></div>';
    const el = box.firstChild;
    if (now.src === 'yt') {
      youTube().then(YT => {
        if (this.cur !== c) return;
        c.yt = new YT.Player(el, {
          videoId: now.ref, width: '100%', height: '100%',
          playerVars: { autoplay: 1, playsinline: 1, rel: 0, modestbranding: 1, start: Math.floor(this.vpos(now) / 1000), ...(now.en != null ? { end: now.en } : {}) },
          events: {
            onReady: () => { if (this.cur !== c) return; c.ready = true; c.yt.setVolume(this.vol); this.keepInStep(true); this.checkBlocked(c); },
            onStateChange: e => {
              if (this.cur !== c) return;
              if (e.data === 1) { this.blocked = false; this.renderNow(); this.reportDur(c, c.yt.getDuration() * 1000); }
              if (e.data === 0) this.ended(c);
            },
            onError: e => { if (this.cur !== c) return; if ([2, 5, 100, 101, 150].includes(e.data)) { this.toast(`YouTube won't play “${now.title}” here, so it was skipped.`); this.ended(c); } },
          },
        });
      });
    } else {
      spotify().then(api => {
        if (this.cur !== c) return;
        api.createController(el, { uri: 'spotify:' + now.ref, width: '100%', height: 152 }, ctrl => {
          if (this.cur !== c) { ctrl.destroy(); return; }
          c.sp = ctrl;
          ctrl.addListener('ready', () => { if (this.cur !== c) return; c.ready = true; this.keepInStep(true); this.checkBlocked(c); });
          ctrl.addListener('playback_update', e => {
            if (this.cur !== c) return;
            const d = e.data || {};
            c.pos = d.position; c.dur = d.duration; c.paused = d.isPaused; c.at = Date.now();
            if (!d.isPaused && d.position > 0) { if (this.blocked) { this.blocked = false; this.renderNow(); } c.started = true; }
            if (d.duration) this.reportDur(c, d.duration);
            if (c.started && d.duration && d.position >= d.duration - 400) this.ended(c);
          });
        });
      });
    }
  }

  // Where the song should be, and the player put there (and paused or playing, as everyone is).
  keepInStep(first) {
    const c = this.cur, now = this.S && this.S.juke && this.S.juke.now;
    if (!c || !c.ready || !now || now.id !== c.id) return;
    const want = this.elapsed(now);
    if (c.yt) {
      const p = c.yt;
      if (now.paused) { if (p.getPlayerState() === 1) p.pauseVideo(); return; }
      // a song cut from a longer video is over at its end time, whatever the player is doing
      if (now.en != null && want >= now.dur) { if (p.getPlayerState() === 1) p.pauseVideo(); this.ended(c); return; }
      const at = this.vpos(now);
      if (Math.abs(p.getCurrentTime() * 1000 - at) > DRIFT) p.seekTo(at / 1000, true);
      if (first || p.getPlayerState() === 2) p.playVideo();
    } else if (c.sp) {
      const p = c.sp;
      if (now.paused) { if (c.paused === false) p.pause(); return; }
      if (first) { p.play(); if (want > DRIFT) setTimeout(() => { if (this.cur === c) p.seek(want / 1000); }, 600); return; }
      // the preview stops at 30 s for people not signed in to Spotify: leave it stopped then
      const pos = c.pos == null ? null : c.pos + (c.paused ? 0 : Date.now() - c.at);
      if (c.dur && want > c.dur) return;
      if (pos != null && Math.abs(pos - want) > DRIFT * 2) p.seek(want / 1000);
      if (c.paused) p.resume();
    }
  }

  // Most browsers won't play sound until the page has been tapped: if it hasn't started, ask for a tap.
  checkBlocked(c) {
    setTimeout(() => {
      if (this.cur !== c) return;
      const now = this.S && this.S.juke && this.S.juke.now;
      if (!now || now.paused) return;
      const playing = c.yt ? c.yt.getPlayerState() === 1 : c.started;
      if (!playing) { this.blocked = true; this.renderNow(); }
    }, 3000);
  }

  reportDur(c, ms) {
    const now = this.S && this.S.juke && this.S.juke.now;
    if (now && now.id === c.id && now.en != null) return;   // its length is already known
    if (!ms || !isFinite(ms) || Math.abs(ms - c.durSent) < 1500) return;
    c.durSent = ms;
    this.send({ t: 'jukedur', id: c.id, dur: Math.round(ms) });
  }
  ended(c) {
    if (c.ended) return;
    c.ended = true;
    this.send({ t: 'jukeend', id: c.id });
  }
  tick() { if (this.cur) this.keepInStep(); this.renderTime(); }

  /* -- the panel -- */
  wire() {
    $('#jukeMute').checked = !this.on;
    // The browser held the sound back until the page is tapped: any tap or key anywhere starts it.
    for (const ev of ['pointerdown', 'keydown']) document.addEventListener(ev, () => { if (this.blocked) this.unlock(); }, true);
    $('#jukeBtn').addEventListener('click', e => { e.stopPropagation(); this.show(!this.open); });
    $('#jukeClose').addEventListener('click', () => this.show(false));
    document.addEventListener('pointerdown', e => { if (this.open && !(e.target.closest && e.target.closest('#jukeBox, #jukeBtn'))) this.show(false); });
    $('#jukeForm').addEventListener('submit', async e => {
      e.preventDefault();
      const inp = $('#jukeUrl'), msg = $('#jukeMsg');
      const l = parseLink(inp.value);
      if (l.err) { msg.textContent = l.err; msg.className = 'jmsg bad'; return; }
      msg.textContent = 'Adding…'; msg.className = 'jmsg';
      const title = await titleOf(l.src, l.ref);
      this.send({ t: 'jukeadd', src: l.src, ref: l.ref, title });
      inp.value = '';
      msg.textContent = `Added${title ? ` “${title}”` : ''}.`;
      this.unlock();
    });
    $('#jukeBox').addEventListener('click', e => {
      const b = e.target.closest('[data-j]');
      if (!b) return;
      const now = this.S && this.S.juke && this.S.juke.now, a = b.dataset.j;
      this.unlock();
      if (a === 'skip' && now) this.send({ t: 'jukeskip', id: now.id });
      else if (a === 'pause' && now) this.send({ t: 'jukepause', id: now.id, on: !now.paused });
      else if (a === 'rm') this.send({ t: 'jukerm', id: b.dataset.id });
      else if (a === 'up') this.send({ t: 'jukeup', id: b.dataset.id });
      else if (a === 'tap') this.unlock(true);
      else if (a === 'dingle') this.dingle();
    });
    $('#jukeBox').addEventListener('change', e => {
      if (e.target.id === 'jukeMute') { this.on = !e.target.checked; store.set('jmute', !this.on); this.sync(); this.render(); }
    });
    $('#jukeBox').addEventListener('input', e => {
      if (e.target.id !== 'jukeVol') return;
      this.vol = +e.target.value; store.set('jvol', this.vol);
      if (this.cur && this.cur.yt && this.cur.ready) this.cur.yt.setVolume(this.vol);
    });
  }

  // Dinglebert Humpershmink mode: the 1970s jukebox for the Engelbert Humperdinck album (js/humper.js).
  dingle() { this.show(false); this.humper.open(); }

  // A tap in the panel counts as the go-ahead to play sound: start the player if it was waiting for one.
  unlock(force) {
    const c = this.cur;
    if (!c || !c.ready || !(this.blocked || force)) return;
    const now = this.S && this.S.juke && this.S.juke.now;
    if (!now || now.paused) return;
    if (c.yt) { c.yt.seekTo(this.vpos(now) / 1000, true); c.yt.playVideo(); }
    if (c.sp) { c.sp.play(); setTimeout(() => { if (this.cur === c) c.sp.seek(this.elapsed(now) / 1000); }, 600); }
  }

  show(open) {
    this.open = !!open && !!this.S;
    $('#jukeBox').classList.toggle('jclosed', !this.open);   // (kept in the page while closed: the player keeps playing)
    $('#jukeBox').setAttribute('aria-hidden', String(!this.open));
    $('#jukeBtn').setAttribute('aria-expanded', String(this.open));
    $('#jukeBtn').classList.toggle('on', this.open);
    if (this.open) { loadFonts(); this.render(); }
  }

  render() {
    const J = this.S && this.S.juke, now = J && J.now;
    const btn = $('#jukeBtn');
    btn.classList.toggle('playing', !!(now && !now.paused && this.on));
    btn.title = now ? `Jukebox: ${now.title}` : 'Jukebox';
    this.renderNow();
    const q = J ? J.q : [];
    $('#jukeQ').innerHTML = q.length
      ? `<div class="jqhead">Up next</div><ol class="jqlist">${q.map((x, i) => `<li>${this.songHTML(x)}<span class="jqbtns">${i ? `<button class="iconbtn" data-j="up" data-id="${esc(x.id)}" title="Play next" aria-label="Play next">${ic('up')}</button>` : ''}<button class="iconbtn" data-j="rm" data-id="${esc(x.id)}" title="Take off the queue" aria-label="Take off the queue">${ic('close')}</button></span></li>`).join('')}</ol>`
      : `<p class="jqempty">${now ? 'Nothing up next. Add another song!' : ''}</p>`;
  }
  songHTML(x) {
    if (x.code) return `<span class="jsrc jcode" title="Humpershmink jukebox ${esc(x.code)}">${esc(x.code)}</span><span class="jsong"><b>${esc(x.title)}</b><small><i class="jdot" style="background:${esc(dotColor(x.rc))}"></i>${esc(x.by)}</small></span>`;
    return `<span class="jsrc ${x.src}" title="${x.src === 'yt' ? 'YouTube' : 'Spotify'}">${x.src === 'yt' ? '▶' : '●'}</span><span class="jsong"><b>${esc(x.title)}</b><small><i class="jdot" style="background:${esc(dotColor(x.rc))}"></i>${esc(x.by)}</small></span>`;
  }
  renderNow() {
    const J = this.S && this.S.juke, now = J && J.now, box = $('#jukeNow');
    if (!box) return;
    if (!now) {
      box.innerHTML = `<p class="jidle">${ic('music')}Nothing playing. Paste a YouTube or Spotify link below and everyone in the lobby hears it.</p>`;
      $('#jukePlayer').hidden = true;
      return;
    }
    $('#jukePlayer').hidden = !this.on;
    box.innerHTML = `<div class="jnow">${this.songHTML(now)}<span class="jtime" id="jukeTime"></span></div>
      ${this.on && this.blocked ? `<button class="btn go jtap" data-j="tap">${ic('sound')}<span>Tap to hear the music</span></button>` : ''}
      <div class="jctl">
        <button class="btn" data-j="pause">${ic(now.paused ? 'play' : 'pause')}<span>${now.paused ? 'Play' : 'Pause'}</span></button>
        <button class="btn" data-j="skip">${ic('skip')}<span>Skip</span></button>
        <label class="jvol" title="${now.src === 'sp' ? 'Spotify has no volume control here: use your device volume' : 'Music volume on this device'}">${ic('sound')}<input type="range" id="jukeVol" min="0" max="100" value="${this.vol}" ${now.src === 'sp' ? 'disabled' : ''} aria-label="Music volume"></label>
      </div>`;
    this.renderTime();
  }
  renderTime() {
    const el = $('#jukeTime'), now = this.S && this.S.juke && this.S.juke.now;
    if (!el || !now) return;
    const t = ms => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
    el.textContent = t(this.elapsed(now)) + (now.dur ? ` / ${t(now.dur)}` : '') + (now.paused ? ' · paused' : '');
  }
}

const DOTS = { yellow: '#f4c430', red: '#e23b3b', blue: '#2f6fe0', green: '#25a35a', pink: '#f06aa8', purple: '#8b5cf6', black: '#333', white: '#eee' };
const dotColor = rc => (/^#[0-9a-f]{6}$/i.test(rc || '') ? rc : DOTS[rc] || '#999');
