'use strict';
const $ = id => document.getElementById(id);
const L = window.Lyrics;
const STORE = 'karaoke.songs', KEEP = 30;

// What's on now. `song` is also what gets saved: { id, title, name, timed, lines, offset, at }
let song = null;
let player = null, playerReady = null;
let video = { title: '', channel: '' };
let current = -2;         // line showing as current (-2 = nothing drawn yet)
let holdScroll = 0;       // don't follow the song until this time: the singer is scrolling
let liningUp = false;
let tapping = null;       // while timing plain lyrics: the start times so far
let turn = 0;             // goes up with each video, so late answers for an old one are dropped

/* ---------- Saved songs ---------- */

function saved() {
  try { return JSON.parse(localStorage.getItem(STORE)) || []; } catch (e) { return []; }
}
function save() {
  if (!song || !song.lines.length) return;
  song.at = Date.now();
  const list = [song, ...saved().filter(s => s.id !== song.id)].slice(0, KEEP);
  try { localStorage.setItem(STORE, JSON.stringify(list)); } catch (e) { /* full or blocked: just not remembered */ }
}
function showRecent() {
  const list = saved();
  $('recent').hidden = !list.length;
  $('recentList').replaceChildren(...list.map(s => {
    const li = document.createElement('li'), b = document.createElement('button');
    b.textContent = s.name || s.title || 'Untitled song';
    b.onclick = () => open(s.id, true);
    li.append(b);
    return li;
  }));
}

/* ---------- The video ---------- */

function loadPlayer() {
  if (playerReady) return playerReady;
  playerReady = new Promise((resolve, reject) => {
    const fail = () => {
      playerReady = null;
      reject(new Error("YouTube didn't load. Check your connection, or an ad blocker, and try again."));
    };
    const timer = setTimeout(fail, 20000);
    window.onYouTubeIframeAPIReady = () => {
      player = new YT.Player('player', {
        width: '100%', height: '100%',
        playerVars: { playsinline: 1, rel: 0 },
        events: {
          onReady: () => { clearTimeout(timer); resolve(); },
          onError: e => videoError(e.data),
        },
      });
    };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.onerror = () => { clearTimeout(timer); s.remove(); fail(); };
    document.head.append(s);
  });
  return playerReady;
}

function videoError(code) {
  const text = code === 101 || code === 150
    ? "This video's owner doesn't let it play on other sites. Try another upload of the song, such as a lyric or karaoke version."
    : code === 100 ? 'This video is private or has been removed.'
    : `YouTube couldn't play this video (error ${code}).`;
  $('videoError').textContent = text;
  $('videoError').hidden = false;
}

const wait = ms => new Promise(r => setTimeout(r, ms));

// YouTube fills in the title, then the length, a moment after loading.
async function videoDetails(id, mine) {
  let out = { title: '', channel: '', duration: 0 };
  for (let i = 0, since = 0; i < 50 && mine === turn; i++) {
    const d = player.getVideoData && player.getVideoData();
    if (d && d.video_id === id && d.title) {
      out = { title: d.title, channel: d.author || '', duration: player.getDuration() || 0 };
      if (out.duration || ++since > 8) break;
    }
    await wait(200);
  }
  return out;
}

async function open(id, autoplay) {
  const mine = ++turn;
  stopModes();
  const old = saved().find(s => s.id === id);
  song = old || { id, title: '', name: '', timed: false, lines: [], offset: 0 };
  video = { title: '', channel: '' };
  $('home').hidden = true;
  $('stage').hidden = false;
  $('videoError').hidden = $('urlError').hidden = true;
  $('url').value = 'https://youtu.be/' + id;
  history.replaceState(null, '', '?v=' + id);
  draw();
  if (!old) status('Finding the lyrics…');

  try { await loadPlayer(); } catch (e) {
    if (mine !== turn) return;
    $('videoError').textContent = e.message;
    $('videoError').hidden = false;
    if (!old) status('');
    return;
  }
  if (mine !== turn) return;
  if (autoplay) player.loadVideoById(id); else player.cueVideoById(id);

  const details = await videoDetails(id, mine);
  if (mine !== turn) return;
  video = details;
  song.title = details.title || song.title;
  if (song.lines.length) return save();
  if (!details.title) return noLyrics("Couldn't read this video's title. Search for the song by name.");
  try {
    const found = await L.find(details.title, details.channel, details.duration);
    if (mine !== turn || song.lines.length) return; // chosen by hand meanwhile
    if (found[0] && found[0].sure) use(found[0]);
    else noLyrics("Couldn't find lyrics that match this video.");
  } catch (e) {
    if (mine === turn && !song.lines.length) noLyrics("The lyrics search didn't answer. Try again, or paste your own lyrics.");
  }
}

// The player only reports its position a few times a second, so fill in between reports.
let lastSeen = 0, seenAt = 0;
function now() {
  if (!player || !player.getCurrentTime) return 0;
  const t = player.getCurrentTime() || 0;
  if (t !== lastSeen) { lastSeen = t; seenAt = performance.now(); }
  if (player.getPlayerState() !== 1) return t;
  return t + Math.min((performance.now() - seenAt) / 1000, 0.5) * (player.getPlaybackRate() || 1);
}

/* ---------- The lyrics ---------- */

function use(r) {
  song.name = [r.trackName, r.artistName].filter(Boolean).join(' – ');
  setLyrics(r.syncedLyrics || r.plainLyrics);
}
function setLyrics(text) {
  stopModes();
  const p = L.parse(text);
  Object.assign(song, { timed: p.timed, lines: p.lines, offset: 0 });
  save();
  draw();
}

function status(text, ...buttons) {
  $('status').replaceChildren(text, ...buttons.map(([label, fn]) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = fn;
    return b;
  }));
  $('status').hidden = !text;
}
function noLyrics(text) { status(text, ['Search or paste lyrics', openPicker]); }

function draw() {
  $('songName').textContent = song.name || song.title;
  $('syncTools').hidden = !song.timed;
  $('count').textContent = '';
  $('lines').className = song.timed ? 'timed' : 'plain';
  $('lines').replaceChildren(...song.lines.map((l, i) => {
    const el = document.createElement(song.timed ? 'button' : 'p');
    el.textContent = l.text || '♪';
    el.className = 'line';
    if (song.timed) el.onclick = () => lineTapped(i);
    return el;
  }));
  $('lines').scrollTop = 0;
  current = -2;
  holdScroll = 0;
  showOffset();
  if (song.lines.length && !song.timed) {
    status('These lyrics have no timing, so they won’t follow the song.', ['Time them yourself', startTapping]);
  } else status('');
}

function mark(i) {
  if (i === current) return;
  current = i;
  [...$('lines').children].forEach((el, n) => {
    el.classList.toggle('now', n === i);
    el.classList.toggle('sung', n < i);
    if (n === i) el.setAttribute('aria-current', 'true'); else el.removeAttribute('aria-current');
  });
  follow();
}
function follow() {
  if (performance.now() < holdScroll) return;
  const box = $('lines'), el = box.children[Math.max(current, 0)];
  if (!el) return;
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  box.scrollTo({ top: el.offsetTop - box.clientHeight * 0.4 + el.offsetHeight / 2, behavior: calm ? 'auto' : 'smooth' });
}

function tick() {
  requestAnimationFrame(tick);
  if (!song || !song.timed || tapping) return;
  const t = now() - song.offset;
  const i = L.lineAt(song.lines, t);
  mark(i);
  // Count in when nobody is singing: before the first line and through gaps.
  let count = '';
  if (i < 0 || !song.lines[i].text) {
    const next = song.lines.slice(i + 1).find(l => l.text);
    if (next) count = `Sing in ${Math.max(1, Math.ceil(next.t - t))}`;
  }
  if ($('count').textContent !== count) $('count').textContent = count;
}
requestAnimationFrame(tick);

/* ---------- Timing ---------- */

function showOffset() {
  const o = song.offset;
  $('offset').textContent = (o > 0 ? '+' : o < 0 ? '−' : '') + Math.abs(o).toFixed(1) + 's';
  $('syncHint').textContent = liningUp
    ? 'Now tap the line you hear, right as it starts.'
    : 'Tap any line to jump to it in the video.';
  $('lineUp').textContent = liningUp ? 'Cancel' : 'Line up by tapping';
  $('lineUp').setAttribute('aria-pressed', liningUp);
}
function nudge(by) {
  if (!song || !song.timed) return;
  song.offset = Math.round((song.offset + by) * 10) / 10;
  showOffset();
  save();
}
function lineTapped(i) {
  holdScroll = 0;
  if (liningUp) {
    liningUp = false;
    song.offset = Math.round((now() - song.lines[i].t) * 10) / 10;
    showOffset();
    save();
  } else if (player && player.seekTo) {
    player.seekTo(Math.max(0, song.lines[i].t + song.offset), true);
    player.playVideo();
  }
}

// Timing plain lyrics: play from the top and tap as each line starts.
function startTapping() {
  if (!player || !player.seekTo) return;
  tapping = [];
  status('');
  $('tapBar').hidden = false;
  current = -2;
  mark(0);
  player.seekTo(0, true);
  player.playVideo();
  $('tapNext').focus();
}
function tap() {
  tapping.push(Math.round(now() * 100) / 100);
  if (tapping.length < song.lines.length) return mark(tapping.length);
  song.lines.forEach((l, i) => { l.t = tapping[i]; });
  song.timed = true;
  song.offset = 0;
  stopModes();
  save();
  draw();
}
function tapBack() {
  if (!tapping.length) return;
  tapping.pop();
  const from = tapping.length ? tapping[tapping.length - 1] : 0;
  player.seekTo(from, true);
  mark(tapping.length);
  $('tapNext').focus();
}
function stopModes() {
  tapping = null;
  liningUp = false;
  $('tapBar').hidden = true;
}

/* ---------- Choosing lyrics ---------- */

function openPicker() {
  $('query').value = song.name.replace(' – ', ' ') || L.queries(video.title, video.channel)[0] || '';
  $('results').replaceChildren();
  $('pickStatus').textContent = '';
  // A dialog outside the full-screen stage would be hidden behind it.
  if (document.fullscreenElement) document.exitFullscreen();
  $('picker').showModal();
  if ($('query').value) runSearch();
}
let searchTurn = 0;
async function runSearch() {
  const q = $('query').value.trim(), mine = ++searchTurn;
  if (!q) return;
  $('pickStatus').textContent = 'Searching…';
  $('results').replaceChildren();
  let list;
  try { list = (await L.search(q)).filter(r => r.syncedLyrics || r.plainLyrics); } catch (e) {
    if (mine === searchTurn) $('pickStatus').textContent = "The lyrics search didn't answer. Try again in a moment.";
    return;
  }
  if (mine !== searchTurn) return;
  list.sort((a, b) => !!b.syncedLyrics - !!a.syncedLyrics);
  $('pickStatus').textContent = list.length ? '' : 'No lyrics found. Try just the song name, or paste your own below.';
  $('results').replaceChildren(...list.map(r => {
    const li = document.createElement('li'), b = document.createElement('button');
    const name = document.createElement('b'), info = document.createElement('span');
    const d = Math.round(r.duration || 0);
    name.textContent = r.trackName;
    info.textContent = [r.artistName, r.albumName, d && `${Math.floor(d / 60)}:${String(d % 60).padStart(2, '0')}`,
      r.syncedLyrics ? 'follows the song' : 'no timing'].filter(Boolean).join(' · ');
    b.append(name, info);
    b.onclick = () => { $('picker').close(); use(r); };
    li.append(b);
    return li;
  }));
}

/* ---------- Buttons ---------- */

$('urlForm').onsubmit = e => {
  e.preventDefault();
  const id = L.videoId($('url').value);
  $('urlError').hidden = !!id;
  if (id) { $('url').blur(); open(id, true); }
  else $('urlError').textContent = "That isn't a YouTube video link. It should look like youtube.com/watch?v=… or youtu.be/…";
};
$('url').onfocus = () => $('url').select();
$('change').onclick = openPicker;
$('sooner').onclick = () => nudge(-0.5);
$('later').onclick = () => nudge(0.5);
$('lineUp').onclick = () => { liningUp = !liningUp; showOffset(); };
$('tapNext').onclick = tap;
$('tapBack').onclick = tapBack;
$('tapStop').onclick = () => { stopModes(); draw(); };
$('pickClose').onclick = () => $('picker').close();
$('searchForm').onsubmit = e => { e.preventDefault(); runSearch(); };
$('pasteForm').onsubmit = e => {
  e.preventDefault();
  if (!L.parse($('paste').value).lines.length) return $('paste').focus();
  song.name = song.name || L.cleanTitle(song.title);
  setLyrics($('paste').value);
  $('paste').value = '';
  $('picker').close();
};
for (const ev of ['wheel', 'touchmove']) {
  $('lines').addEventListener(ev, () => { holdScroll = performance.now() + 4000; }, { passive: true });
}
addEventListener('resize', () => { if (song && song.timed) follow(); });
addEventListener('keydown', e => {
  if (/^(INPUT|TEXTAREA)$/.test(e.target.tagName) || $('picker').open || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === '[') nudge(-0.5);
  if (e.key === ']') nudge(0.5);
});
if (document.fullscreenEnabled) {
  $('full').hidden = false;
  $('full').onclick = () => (document.fullscreenElement ? document.exitFullscreen() : $('stage').requestFullscreen());
  document.addEventListener('fullscreenchange', () => {
    $('full').textContent = document.fullscreenElement ? 'Exit full screen' : 'Full screen';
  });
}

showRecent();
const linked = L.videoId(new URLSearchParams(location.search).get('v') || '');
if (linked) open(linked, false);
