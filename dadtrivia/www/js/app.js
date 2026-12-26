// Dad Trivia: one page, three roles. The TV (Screen) shows the board and plays the sounds, the Host's phone picks
// questions and says right or wrong, and each Player's phone is a buzzer. They all talk to one room on Cloudflare.
import { makeBoard, splitChoices } from './board.js';
import { readQuestionsFile } from './readfile.js';
import { audio, play, soundOn, finalMusic } from './sound.js';
import { makePad, inkSvg, inkEmpty } from './ink.js';

const $ = id => document.getElementById(id);
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const money = v => (v < 0 ? '−$' : '$') + Math.abs(v).toLocaleString();
const params = new URLSearchParams(location.search);
const DEPLOYED = 'https://dadtrivia.gamenight-video-worker.workers.dev';
// Test build: the host gets a "Use the dummy questions" button (the 38 in sample.txt).
// Set TEST_BUILD to false for game night (or open the page with ?test to get it back).
const TEST_BUILD = true || params.has('test');
if (!TEST_BUILD) document.documentElement.classList.add('notest');   // hides the dummy-questions buttons

// Where the room server is: the same address when the Worker serves the page (or wrangler dev), else the deployed Worker.
function serverBase() {
  if (params.get('worker')) return params.get('worker');
  const h = location.hostname;
  if (h.endsWith('workers.dev') || h === 'localhost' || h === '127.0.0.1' || /^192\.168\./.test(h)) return location.origin;
  return DEPLOYED;
}

// `?p=2` gives a tab its own saved identity, so one computer can test several players
const PFX = 'dt-' + (params.get('p') ? params.get('p') + '-' : '');
const store = {
  get(k, d) { try { const v = localStorage.getItem(PFX + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(PFX + k, JSON.stringify(v)); } catch (e) { /* private mode */ } },
};
const cid = store.get('cid') || (() => { const v = Math.random().toString(36).slice(2) + Date.now().toString(36); store.set('cid', v); return v; })();

// ---------- connection ----------
// Staying in the game: the device's id (cid), role, room and name are saved, so a refresh, a sleeping phone or a
// Wi-Fi blip puts it straight back in its seat; the room keeps every score by that id. A heartbeat notices a
// connection that died quietly (common when a phone sleeps) and a new one is opened right away.
const net = {
  ws: null, room: null, hello: null, onstate: null, tries: 0, off: null, best: Infinity, samples: [], timer: null, heard: 0,
  open(room, hello) {
    this.room = room; this.hello = hello; this.connect();
    clearInterval(this.beat);
    this.beat = setInterval(() => this.check(), 2000);
  },
  connect() {
    clearTimeout(this.retry); clearTimeout(this.giveUp);
    if (this.ws) { const old = this.ws; old.onopen = old.onclose = old.onmessage = old.onerror = null; try { old.close(); } catch (e) { /* already */ } }
    const url = serverBase().replace(/^http/, 'ws') + '/room/' + this.room;
    let ws;
    try { ws = this.ws = new WebSocket(url); } catch (e) { return this.later(); }
    this.giveUp = setTimeout(() => { if (this.ws === ws && ws.readyState !== 1) this.later(); }, 5000);   // stuck connecting
    ws.onopen = () => {
      clearTimeout(this.giveUp);
      this.tries = 0; this.heard = performance.now(); $('conn').classList.add('hide');
      ws.send(JSON.stringify(this.hello));
      this.sync();
    };
    ws.onmessage = ev => {
      this.heard = performance.now();
      let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
      if (m.t === 'pong') return this.pong(m);
      if (m.t === 'state') {
        if (this.off == null) this.off = m.now - performance.now();
        const l = store.get('last'); if (l && Date.now() - l.at > 60000) store.set('last', { ...l, at: Date.now() });
        return this.onstate && this.onstate(m);
      }
      if (m.t === 'ink') { inks[m.pid] = m.d; return S && this.onstate && this.onstate(S); }
      if (m.t === 'mine') return finalMine(m);
      if (m.t === 'error') return alertSheet(m.msg);
      if (m.t === 'removed') { this.room = null; store.set('last', null); return alertSheet('The host took you out of this game.', () => location.replace(location.pathname)); }
      if (m.t === 'full') { this.room = null; store.set('last', null); return alertSheet('This game already has 6 players.', () => location.replace(location.pathname)); }
    };
    ws.onclose = () => { if (this.ws === ws) this.later(); };
  },
  later() {
    if (!this.room) return;
    clearTimeout(this.retry);
    $('conn').classList.remove('hide');
    this.retry = setTimeout(() => this.connect(), Math.min(3000, 250 * 2 ** this.tries++));
  },
  // a burst of pings to set the clock (again after waking: a sleeping phone's clock can drift)
  sync() { this.samples = []; for (let i = 0; i < 6; i++) setTimeout(() => this.ping(), i * 120); },
  // every 2 s: ping now and then; if nothing has come back for a while the connection is dead, so open a new one
  check() {
    if (!this.room || !this.ws || this.ws.readyState !== 1) return;
    const quiet = performance.now() - this.heard;
    if (quiet > 9000) return this.connect();
    if (quiet > 4000) this.ping();
  },
  // the phone woke up, came back online or the tab came to the front
  wake() {
    if (!this.room) return;
    this.tries = 0;
    if (!this.ws || this.ws.readyState > 1) return this.connect();
    const asked = performance.now();
    this.sync();
    setTimeout(() => { if (this.room && this.heard < asked) this.connect(); }, 2500);
  },
  send(m) { if (this.ws && this.ws.readyState === 1) { this.ws.send(JSON.stringify(m)); return true; } return false; },
  ping() { this.send({ t: 'ping', c: performance.now() }); },
  // keep the best (fastest round trip) of the recent samples: the room's clock = performance.now() + off
  pong(m) {
    const now = performance.now(), rtt = now - m.c;
    this.samples.push({ rtt, off: m.s + rtt / 2 - now });
    if (this.samples.length > 10) this.samples.shift();
    const b = this.samples.reduce((x, y) => (y.rtt < x.rtt ? y : x));
    this.off = b.off; this.best = b.rtt;
  },
  now() { return performance.now() + (this.off || 0); },
};
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { net.wake(); keepAwake(); } });
addEventListener('online', () => net.wake());
addEventListener('pageshow', e => { if (e.persisted) net.wake(); });
addEventListener('focus', () => net.wake());

// keep the screen on while playing
let lock = null;
async function keepAwake() { try { if (navigator.wakeLock && !lock) { lock = await navigator.wakeLock.request('screen'); lock.onrelease = () => { lock = null; }; } } catch (e) { /* not allowed */ } }

// ---------- pages ----------
function show(id) {
  document.querySelectorAll('.page').forEach(p => p.classList.toggle('on', p.id === id));
}
let role = null;

function start(r, room, name) {
  role = r;
  $('backBtn').classList.remove('hide');
  store.set('last', { role: r, room, at: Date.now() });
  history.replaceState(null, '', location.pathname + '?room=' + room + (params.get('p') ? '&p=' + params.get('p') : ''));
  keepAwake();
  if (r === 'screen') { show('screen'); screenInit(room); net.open(room, { t: 'hello', role: 'screen', cid }); net.onstate = screenState; }
  if (r === 'host') { show('host'); $('hostCode').textContent = room; net.open(room, { t: 'hello', role: 'host', cid }); net.onstate = hostState; }
  if (r === 'player') { show('player'); playerInit(name); net.open(room, { t: 'hello', role: 'player', cid, name }); net.onstate = playerState; }
}

const newCode = () => Array.from({ length: 4 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[Math.floor(Math.random() * 23)]).join('');

document.querySelectorAll('.role').forEach(b => b.onclick = () => {
  const r = b.dataset.role;
  if (r === 'screen') {
    audio();   // this tap lets the TV play sounds
    const code = params.get('room') || store.get('screenRoom') || newCode();
    store.set('screenRoom', code);
    return start('screen', code);
  }
  joinRole = r;
  $('joinTitle').textContent = r === 'host' ? 'Host the game' : 'Join as a player';
  $('nameRow').classList.toggle('hide', r !== 'player');
  $('codeIn').value = (params.get('room') || store.get('lastRoom') || '').toUpperCase();
  $('nameIn').value = store.get('name', '');
  $('joinErr').textContent = '';
  show('join');
  setTimeout(() => ($('codeIn').value.length === 4 && r === 'player' ? $('nameIn') : $('codeIn')).focus(), 50);
});
let joinRole = null;
document.querySelectorAll('[data-go="home"]').forEach(b => b.onclick = () => show('home'));
$('codeIn').oninput = () => { $('codeIn').value = $('codeIn').value.toUpperCase().replace(/[^A-Z]/g, ''); };
$('codeIn').onkeydown = $('nameIn').onkeydown = e => { if (e.key === 'Enter') $('joinGo').click(); };
$('joinGo').onclick = () => {
  const code = $('codeIn').value.trim().toUpperCase(), name = $('nameIn').value.trim();
  if (!/^[A-Z]{4}$/.test(code)) { $('joinErr').textContent = 'Type the 4-letter code shown on the TV.'; return; }
  if (joinRole === 'player') audio();   // this tap lets the buzzer beep straight away
  if (joinRole === 'player' && !name) { $('joinErr').textContent = 'Type your name.'; $('nameIn').focus(); return; }
  store.set('lastRoom', code);
  if (name) store.set('name', name);
  start(joinRole, code, name);
};

// ---------- sheets (menus, messages) ----------
function sheet(html, wire) {
  $('sheetIn').innerHTML = html; $('sheet').classList.remove('hide');
  wire && wire($('sheetIn'));
}
const closeSheet = () => $('sheet').classList.add('hide');
$('sheet').onclick = e => { if (e.target === $('sheet')) closeSheet(); };
function alertSheet(msg, then) {
  sheet(`<h3>${esc(msg)}</h3><button class="big go" id="okBtn">OK</button>`, el => el.querySelector('#okBtn').onclick = () => { closeSheet(); then && then(); });
}
// Back button (every role): hold it for a second, then pick what this device should be. Same game, same code.
(() => {
  const b = $('backBtn'); let t = null, hintT = null;
  const stop = () => { clearTimeout(t); t = null; b.classList.remove('holding'); };
  b.addEventListener('pointerdown', e => {
    e.preventDefault(); e.stopPropagation(); stop(); void b.offsetWidth;
    b.classList.add('holding');
    t = setTimeout(() => { stop(); switchRole(); }, 900);
  });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => b.addEventListener(ev, () => {
    if (t) { stop(); $('backHint').classList.remove('hide'); clearTimeout(hintT); hintT = setTimeout(() => $('backHint').classList.add('hide'), 1500); }
  }));
  b.addEventListener('contextmenu', e => e.preventDefault());
  b.addEventListener('dblclick', e => e.stopPropagation());
})();
function switchRole() {
  const opt = (r, icon, label) => `<button class="big${r === role ? ' cur' : ''}" data-to="${r}">${icon} ${label}${r === role ? ' (now)' : ''}</button>`;
  sheet(`<div class="switchsheet" style="display:flex;flex-direction:column;gap:12px"><h3>Switch this device to…</h3><p>Same game, code ${esc(net.room || '')}.</p>
    ${opt('screen', '📺', 'TV Screen')}${opt('host', '🎤', 'Host')}${opt('player', '🔔', 'Player')}
    <button class="big" id="swOut">Leave this game</button><button class="big go" id="swNo">Cancel</button></div>`, el => {
    el.querySelectorAll('[data-to]').forEach(x => x.onclick = () => switchTo(x.dataset.to));
    el.querySelector('#swOut').onclick = leave;
    el.querySelector('#swNo').onclick = closeSheet;
  });
}
function switchTo(r) {
  closeSheet();
  if (r === role) return;
  const room = net.room || (store.get('last') || {}).room || store.get('lastRoom'), keep = params.get('p') ? '&p=' + params.get('p') : '';
  if (!room) return leave();
  net.room = null; if (net.ws) { net.ws.onclose = null; net.ws.close(); }
  if (r === 'screen') store.set('screenRoom', room);
  if (r === 'player' && !store.get('name')) { store.set('last', null); store.set('lastRoom', room); location.replace(location.pathname + '?room=' + room + keep + '&join=player'); return; }
  store.set('last', { role: r, room, at: Date.now() });
  location.replace(location.pathname + '?room=' + room + keep);
}
function leave() { store.set('last', null); net.room = null; net.ws && (net.ws.onclose = null, net.ws.close()); location.replace(location.pathname + (params.get('p') ? '?p=' + params.get('p') : '')); }

// ---------- loading questions (Screen or Host) ----------
function sendBoard(text, done) {
  const b = makeBoard(text);
  if (b.error) return alertSheet(b.error);
  const go = () => { net.send({ t: 'board', board: { cats: b.cats, cells: b.cells, final: b.final } }); closeSheet(); done && done(); };
  const notes = [];
  if (b.skipped.length) notes.push(`${b.skipped.length} line(s) had nothing before the | and were skipped (line ${b.skipped.slice(0, 5).join(', ')}${b.skipped.length > 5 ? '…' : ''}).`);
  if (b.dropped) notes.push(`${b.dropped} question(s) didn't fit on the board.`);
  const replacing = S && S.hasBoard;
  if (!notes.length && !replacing) return go();
  sheet(`<h3>${b.cells.length} questions</h3>${notes.map(n => `<p>${esc(n)}</p>`).join('')}
    ${replacing ? '<p>This replaces the current board and sets everyone\'s score back to $0.</p>' : ''}
    <button class="big go" id="useIt">Use these questions</button><button class="big" id="noUse">Cancel</button>`,
  el => { el.querySelector('#useIt').onclick = go; el.querySelector('#noUse').onclick = closeSheet; });
}
function loadQuestions(how) {
  if (how === 'file') { $('fileIn').value = ''; $('fileIn').click(); }
  if (how === 'sample') fetch('sample.txt', { cache: 'no-store' }).then(r => r.text()).then(t => sendBoard(t)).catch(() => alertSheet("Couldn't load the sample questions."));
  if (how === 'paste') sheet(`<h3>Paste your questions</h3><p>One question per line. No answers needed.</p>
    <textarea id="pasteIn" placeholder="What color was Dad's first car?&#10;What was Dad's first truck?&#10;..."></textarea>
    <button class="big go" id="pasteGo">Use these questions</button><button class="big" id="pasteNo">Cancel</button>`, el => {
    el.querySelector('#pasteGo').onclick = () => sendBoard(el.querySelector('#pasteIn').value);
    el.querySelector('#pasteNo').onclick = closeSheet;
  });
}
document.querySelectorAll('[data-load]').forEach(b => b.onclick = () => loadQuestions(b.dataset.load));
$('fileIn').onchange = () => {
  const f = $('fileIn').files[0]; if (!f) return;
  readQuestionsFile(f).then(t => sendBoard(t)).catch(e => alertSheet(e.message));
};

// ---------- the board grid (TV and host) ----------
function drawBoard(el, board, { onTap, live } = {}) {
  const hasCats = board.cats.some(c => c);
  el.style.gridTemplateColumns = `repeat(${board.cols}, minmax(0,1fr))`;
  el.style.gridTemplateRows = `${hasCats ? 'minmax(0,.9fr) ' : ''}repeat(${board.rows}, minmax(0,1fr))`;
  let html = '';
  // a category spread over several columns gets one header across them
  if (hasCats) for (let i = 0; i < board.cats.length;) {
    let j = i + 1; while (j < board.cats.length && board.cats[j] === board.cats[i]) j++;
    html += `<div class="cat" style="grid-column:${i + 1} / ${j + 1};grid-row:1">${esc(board.cats[i])}</div>`;
    i = j;
  }
  const off = hasCats ? 2 : 1, tag = onTap ? 'button' : 'div';
  for (const c of board.cells) html += `<${tag} class="tile${c.done ? ' done' : ''}${live === c.id ? ' live' : ''}" data-id="${c.id}" style="grid-column:${c.c + 1};grid-row:${c.r + off}">${c.done ? '' : money(c.v)}</${tag}>`;
  // blank blue squares where a short row has no question, so the grid stays whole
  const taken = new Set(board.cells.map(c => c.c + ',' + c.r));
  for (let r = 0; r < board.rows; r++) for (let c = 0; c < board.cols; c++) if (!taken.has(c + ',' + r)) html += `<div class="tile done blank" style="grid-column:${c + 1};grid-row:${r + off}"></div>`;
  el.innerHTML = html;
  if (onTap) el.querySelectorAll('.tile:not(.done)').forEach(t => t.onclick = () => onTap(+t.dataset.id));
  fitBoard(el);
}
// size the dollar amounts and headers to the tiles, however many there are
function fitBoard(el) {
  const t = el.querySelector('.tile'), h = el.querySelector('.cat');
  if (!t || !t.offsetWidth) return;
  const w = t.offsetWidth, ht = t.offsetHeight;
  el.style.setProperty('--tilefs', Math.max(10, Math.min(w * 0.27, ht * 0.5)) + 'px');
  if (h) {
    // each header on its own: as big as its longest word and its number of words allow
    const hh = h.offsetHeight;
    el.querySelectorAll('.cat').forEach(c => {
      const words = c.textContent.trim().split(/\s+/), long = Math.max(1, ...words.map(x => x.length));
      const lines = Math.min(words.length, 3);
      c.style.fontSize = Math.max(9, Math.min((c.offsetWidth - 8) / long * 1.45, hh / (lines * 1.25 + 0.4), w * 0.24)) + 'px';
    });
  }
}
const fitObs = window.ResizeObserver ? new ResizeObserver(es => es.forEach(e => fitBoard(e.target))) : null;
if (fitObs) { fitObs.observe(document.getElementById('scrBoard')); fitObs.observe(document.getElementById('hostBoard')); }

let S = null;   // the latest room state
const pById = id => S && S.players.find(p => p.id === id);
const pill = p => `<span class="pill" style="background:${p ? p.color : '#ccc'}">${esc(p ? p.name : '?')}</span>`;

// ---------- TV ----------
let zoomCell = null, prev = null, qrDrawn = false, joinShown = false;
function screenInit(room) {
  const url = location.origin + location.pathname + '?room=' + room;
  $('scrCode').textContent = room;
  $('scrUrl').textContent = url.replace(/^https?:\/\//, '').replace(/\?room=.*/, '');
  const qr = () => {
    if (qrDrawn || !window.qrcode) return;
    const q = window.qrcode(0, 'M'); q.addData(url); q.make();
    $('scrQr').innerHTML = q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); qrDrawn = true;
  };
  qr(); if (!qrDrawn) window.addEventListener('load', qr);
  const full = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});
  $('scrSound').onclick = () => { audio(); setTimeout(updateSoundBtn, 100); play('join'); };
  // the TV shows only the tiles, so its menu opens on a double-click (or the M key)
  const menu = () => sheet(`<h3>TV menu</h3>
    <button class="big go" id="mFull">⛶ Full screen on / off</button>
    <button class="big" id="mJoin">Show the join code</button>
    <button class="big" id="mRestart">Start over (same questions, scores to $0)</button>
    <button class="big" id="mNew">New game code</button>
    <button class="big" id="mLeave">Leave (choose a different role)</button>
    <button class="big" id="mClose">Close</button>`, el => {
    el.querySelector('#mFull').onclick = () => { closeSheet(); full(); };
    el.querySelector('#mJoin').onclick = () => { closeSheet(); joinShown = true; $('scrJoin').classList.remove('hide'); };
    el.querySelector('#mRestart').onclick = () => { net.send({ t: 'restart' }); closeSheet(); };
    el.querySelector('#mNew').onclick = () => { store.set('screenRoom', newCode()); store.set('last', { role: 'screen', room: store.get('screenRoom'), at: Date.now() }); location.replace(location.pathname + '?room=' + store.get('screenRoom')); };
    el.querySelector('#mLeave').onclick = () => { store.set('screenRoom', null); leave(); };
    el.querySelector('#mClose').onclick = closeSheet;
  });
  $('screen').addEventListener('dblclick', menu);
  addEventListener('keydown', e => { if (role === 'screen' && (e.key === 'm' || e.key === 'M')) menu(); if (role === 'screen' && (e.key === 'f' || e.key === 'F')) full(); });
  $('scrJoin').onclick = () => { joinShown = false; $('scrJoin').classList.add('hide'); };
  updateSoundBtn();
  document.addEventListener('pointerdown', () => { if (role === 'screen' && !soundOn()) { audio(); setTimeout(updateSoundBtn, 100); } });
}
function updateSoundBtn() { $('scrSound').classList.toggle('hide', soundOn()); }

function screenState(s) {
  const was = prev; prev = s; S = s;
  updateSoundBtn();
  $('scrSetup').classList.toggle('hide', s.hasBoard);
  $('scrBoard').classList.toggle('hide', !s.hasBoard);
  if (s.players.length && was && !was.players.length) joinShown = false;   // first player is in: just the tiles from now on
  $('scrJoin').classList.toggle('hide', !(!s.hasBoard || !s.players.length || joinShown));   // up from the start, so the host can join too
  $('scrWait').classList.toggle('hide', s.hasBoard);
  if (s.board) drawBoard($('scrBoard'), s.board);
  // scores
  const list = s.players.length ? [...s.players].sort((a, b) => b.score - a.score) : [];
  const order = s.phase === 'q' && s.cur ? s.cur.buzzes : [];
  $('scrScores').classList.toggle('hide', !s.hasBoard || !list.length);
  $('scrScores').innerHTML = list.length ? list.map(p => { const k = order.indexOf(p.id); return `<div class="score${p.on ? '' : ' off'}${p.score < 0 ? ' neg' : ''}${k === 0 ? ' buzz' : ''}"${k >= 0 ? ` style="border-color:${p.color}"` : ''}><span class="who"><span class="dot" style="background:${p.color}"></span><span class="nm">${esc(p.name)}</span></span><span class="pts">${money(p.score)}</span></div>`; }).join('')
    : '';
  if (was && s.players.length > was.players.length) play('join');

  screenFinal(s, was);

  // question zoom
  const cellId = s.phase === 'q' ? s.cur.cell : s.phase === 'ans' && s.last ? s.last.cell : null;
  if (cellId != null && zoomCell !== cellId) zoomOpen(cellId, s);
  if (cellId == null && zoomCell != null) zoomClose();
  if (cellId == null) return;
  const cell = s.board && s.board.cells[cellId];
  const ci = cell ? cell.c : 0;
  const dd = s.phase === 'q' ? s.cur.dd : null, isDD = !!dd || (s.phase === 'ans' && s.last.dd);
  $('zoom').classList.toggle('dd', isDD);
  const zb = $('zBuzz');
  if (dd && dd.stage !== 'q') {
    // Daily Double, before the bet is in: no question yet
    $('zCat').textContent = (s.board && s.board.cats[ci]) || '';
    $('zQ').innerHTML = '<div class="zdd">Daily Double!</div>'; $('zOpts').innerHTML = '';
    $('zA').textContent = '';
    const p = pById(dd.pid);
    zb.innerHTML = p ? `<span class="pill big" style="background:${p.color}">${esc(p.name)} is betting…</span>` : '';
    if (!was || !was.cur || was.cur.cell !== s.cur.cell) setTimeout(() => play('dd'), 300);
    return;
  }
  $('zCat').textContent = [(s.board && s.board.cats[ci]) || '', isDD ? 'Daily Double' : money(s.phase === 'q' ? s.cur.v : s.last.v)].filter(Boolean).join('  ·  ');
  const { q, choices } = splitChoices(s.phase === 'q' ? s.cur.q : s.last.q);
  $('zQ').textContent = q;
  $('zOpts').innerHTML = choices.map(o => `<div><b>${o.k}</b><span>${esc(o.t)}</span></div>`).join('');
  // long questions get smaller letters so everything stays on the TV
  $('zoom').style.setProperty('--zq', (q.length > 220 ? 4.4 : q.length > 140 ? 5.4 : q.length > 80 ? 6.2 : 7) - (choices.length ? .8 : 0) + 'vmin');
  $('zA').textContent = '';   // the TV never shows an answer
  if (dd) {
    const p = pById(dd.pid);
    zb.innerHTML = p ? `<span class="pill big" style="background:${p.color}">${esc(p.name)} bets ${money(dd.wager)}</span>` : '';
    if (was && was.cur && was.cur.dd && was.cur.dd.stage !== 'q') play('open');
  } else if (s.phase === 'q') {
    // everyone who buzzed, in order: the first one big, then the rest
    const ps = s.cur.buzzes.map(pById).filter(Boolean);
    zb.innerHTML = ps.map((p, i) => `<span class="pill ${i ? 'next' : 'big'}" style="background:${p.color}">${i ? ORD[i] + ' ' : '🔔 '}${esc(p.name)}</span>`).join('');
    const before = was && was.phase === 'q' && was.cur && was.cur.cell === s.cur.cell ? was.cur.buzzes.length : 0;
    if (ps.length && !before) play('buzz');
    else if (ps.length > before) play('live');
  } else {
    const p = pById(s.last.pid);
    zb.innerHTML = s.last.ok && p ? `<span class="pill good">✓ ${esc(p.name)} +${money(s.last.v)}</span>`
      : s.last.dd && p ? `<span class="pill bad">✗ ${esc(p.name)} −${money(s.last.v)}</span>` : '<span class="note">Nobody got it</span>';
    if (!was || was.phase !== 'ans') { play(s.last.ok ? 'right' : s.last.dd ? 'wrong' : 'nobody'); if (!s.last.ok && s.last.dd) shake(); }
  }
}
const ORD = ['1st', '2nd', '3rd', '4th', '5th', '6th'];
function shake() { const z = $('zoom'); z.classList.remove('shake'); void z.offsetWidth; z.classList.add('shake'); }

function zoomOpen(cellId, s) {
  zoomCell = cellId;
  const z = $('zoom'), tile = $('scrBoard').querySelector(`[data-id="${cellId}"]`);
  const r = tile ? tile.getBoundingClientRect() : { left: innerWidth / 2, top: innerHeight / 2, width: 0, height: 0 };
  z.style.transition = 'none';
  Object.assign(z.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px', borderRadius: '1vmin', opacity: 1 });
  z.classList.remove('hide', 'full');
  void z.offsetWidth;
  z.style.transition = '';
  Object.assign(z.style, { left: '0px', top: '0px', width: innerWidth + 'px', height: innerHeight + 'px', borderRadius: '0' });
  setTimeout(() => z.classList.add('full'), 450);
  if (s.phase === 'q' && !s.cur.dd) play('open');
}
function zoomClose() {
  const z = $('zoom'); zoomCell = null;
  z.classList.remove('full'); z.style.opacity = 0;
  setTimeout(() => { if (zoomCell == null) z.classList.add('hide'); }, 400);
}
addEventListener('resize', () => { if (zoomCell != null) Object.assign($('zoom').style, { width: innerWidth + 'px', height: innerHeight + 'px' }); });

// ---------- Host ----------
function hostState(s) {
  S = s;
  $('hostSetup').classList.toggle('hide', s.hasBoard);
  const inQ = s.phase === 'q' && s.cur;
  const fin = s.phase === 'final' && s.fin;
  hostFinal(s);
  $('hostBoardView').classList.toggle('hide', !s.hasBoard || inQ || !!fin);
  $('hostQ').classList.toggle('on', !!inQ);
  if (s.board && !inQ && !fin) drawBoard($('hostBoard'), s.board, { onTap: id => net.send({ t: 'pick', cell: id }) });
  const tip = $('hostTip');
  if (s.phase === 'ans' && s.last) {
    const p = pById(s.last.pid);
    tip.textContent = s.last.ok && p ? `✓ ${p.name} +${money(s.last.v)}. Tap the next question.`
      : s.last.dd && p ? `✗ ${p.name} −${money(s.last.v)}. Tap the next question.` : 'Nobody got it. Tap the next question.';
    tip.classList.add('ans');
  } else { tip.textContent = s.players.length ? 'Tap the question the player picks.' : 'Waiting for players to join on their phones…'; tip.classList.remove('ans'); }
  $('hostScores').innerHTML = [...s.players].sort((a, b) => b.score - a.score).map(p =>
    `<button class="hscore${p.on ? '' : ' off'}${p.score < 0 ? ' neg' : ''}" data-pid="${p.id}"><span class="dot" style="background:${p.color}"></span><span class="nm">${esc(p.name)}</span><span class="pts">${money(p.score)}</span></button>`).join('');
  $('hostScores').querySelectorAll('[data-pid]').forEach(b => b.onclick = () => fixPlayer(b.dataset.pid));
  // the board is played out: the final round is the next thing to tap
  const over = !!(s.canFinal && s.players.length && s.board && s.board.cells.every(c => c.done));
  $('hostToFinal').classList.toggle('hide', !over); tip.classList.toggle('hide', over);
  $('hostUndo').classList.toggle('hide', !s.undo);
  if (s.undo) $('hostUndo').textContent = `↶ Undo: ${s.undo}`;
  if (!inQ) return;
  const cell = s.board.cells[s.cur.cell];
  const dd = s.cur.dd, ddp = dd && pById(dd.pid);
  $('hqCat').innerHTML = dd ? '<span class="ddtag">★ DAILY DOUBLE</span>' : esc([s.board.cats[cell.c], money(cell.v)].filter(Boolean).join(' · '));
  const hq = splitChoices(!dd || dd.stage === 'q' ? cell.q : '');
  $('hqQ').innerHTML = esc(hq.q) + (hq.choices.length ? `<div class="hqopts">${hq.choices.map(o => `<div><b>${o.k}</b> ${esc(o.t)}</div>`).join('')}</div>` : '');
  $('hqAsk').textContent = !dd ? 'Who got it right?' : dd.stage === 'who' || !ddp ? 'Who picked it?' : dd.stage === 'wager' ? `How much does ${ddp.name} bet?` : `Did ${ddp.name} get it right?`;
  const showPlayers = !dd || dd.stage === 'who' || !ddp;
  $('hqPlayers').classList.toggle('hide', !showPlayers);
  $('hqNobody').classList.toggle('hide', !!dd);
  $('hqWager').classList.toggle('hide', !(dd && dd.stage === 'wager' && ddp));
  $('hqJudge').classList.toggle('hide', !(dd && dd.stage === 'q' && ddp));
  $('hqBack').classList.toggle('hide', !!dd && dd.stage === 'q');
  if (dd && dd.stage === 'wager' && ddp) {
    const max = Math.max(ddp.score, s.ddMax || 0);
    if (wager.pid !== ddp.id || wager.cell !== s.cur.cell) Object.assign(wager, { pid: ddp.id, cell: s.cur.cell, amt: Math.min(max, Math.max(5, cell.v)) });
    wager.max = max; drawWager();
  }
  // one big button per player, always in the same order so nothing moves under her finger; a badge shows who buzzed
  const box = $('hqPlayers'), key = s.players.map(p => p.id + p.name + p.color).join();
  if (box.dataset.key !== key) {
    box.dataset.key = key;
    box.classList.toggle('one', s.players.length === 1);
    box.classList.toggle('two', s.players.length === 2 || s.players.length === 4);
    box.innerHTML = s.players.map(p => `<button class="hqp" data-pid="${p.id}" style="background:${p.color}"><span>${esc(p.name)}</span><small class="hide"></small></button>`).join('')
      || '<p class="tip">No players have joined yet.</p>';
    box.querySelectorAll('[data-pid]').forEach(b => b.onclick = () => net.send(S.cur && S.cur.dd ? { t: 'ddwho', pid: b.dataset.pid } : { t: 'award', pid: b.dataset.pid }));
  }
  box.querySelectorAll('[data-pid]').forEach(b => {
    const k = s.cur.buzzes.indexOf(b.dataset.pid), p = pById(b.dataset.pid), tag = b.querySelector('small');
    tag.textContent = k >= 0 ? `🔔 ${ORD[k]}` : ''; tag.classList.toggle('hide', k < 0);
    b.classList.toggle('off', !!p && !p.on && k < 0);
  });
  const nb = s.cur.buzzes.length;
  if (nb && nb > (hostState.nb || 0) && navigator.vibrate) navigator.vibrate(60);
  hostState.nb = nb;
}
$('hqNobody').onclick = () => net.send({ t: 'nobody' });
// Daily Double bet: $5 up to the player's score, or the board's top value if that's more
const wager = { pid: null, cell: null, amt: 0, max: 0 };
function drawWager() { $('wAmt').textContent = money(wager.amt); $('wMax').textContent = `All: ${money(wager.max)}`; }
document.querySelectorAll('[data-w]').forEach(b => b.onclick = () => {
  const w = b.dataset.w;
  wager.amt = w === 'min' ? 5 : w === 'max' ? wager.max : Math.min(wager.max, Math.max(5, Math.round((wager.amt + +w) / 100) * 100 || 5));
  drawWager();
});
$('wGo').onclick = () => net.send({ t: 'ddwager', wager: wager.amt });
$('hqRight').onclick = () => net.send({ t: 'ddjudge', ok: true });
$('hqWrong').onclick = () => net.send({ t: 'ddjudge', ok: false });
$('hqBack').onclick = () => net.send({ t: 'putback' });
$('hostUndo').onclick = askUndo;
$('hostToFinal').onclick = startFinal;
function askUndo() { sheet(`<h3>Take back ${esc(S.undo)}?</h3><p>Everything goes back to how it was just before.</p>
  <button class="big go" id="uYes">↶ Yes, undo it</button><button class="big" id="uNo">No, keep it</button>`, el => {
  el.querySelector('#uYes').onclick = () => { net.send({ t: 'undo' }); closeSheet(); };
  el.querySelector('#uNo').onclick = closeSheet;
}); }
function fixPlayer(pid) {
  const p = pById(pid); if (!p) return;
  const steps = [100, 200, 500];
  sheet(`<h3>${esc(p.name)}: ${money(p.score)}</h3><p>Fix this player's score</p>
    <div class="adj">${steps.map(v => `<button class="big" data-by="${v}">+${v}</button>`).join('')}</div>
    <div class="adj">${steps.map(v => `<button class="big" data-by="${-v}">−${v}</button>`).join('')}</div>
    <button class="big" id="pRemove">Remove ${esc(p.name)} from the game</button>
    <button class="big go" id="pDone">Done</button>`, el => {
    el.querySelectorAll('[data-by]').forEach(b => b.onclick = () => { net.send({ t: 'adjust', pid, by: +b.dataset.by }); setTimeout(() => fixPlayer(pid), 250); });
    el.querySelector('#pRemove').onclick = () => sheet(`<h3>Remove ${esc(p.name)}?</h3><button class="big go" id="rYes">Remove</button><button class="big" id="rNo">Cancel</button>`, e2 => {
      e2.querySelector('#rYes').onclick = () => { net.send({ t: 'remove', pid }); closeSheet(); };
      e2.querySelector('#rNo').onclick = closeSheet;
    });
    el.querySelector('#pDone').onclick = closeSheet;
  });
}
$('hostMenu').onclick = () => sheet(`<h3>Host menu</h3>
  <p><b>Questions</b> (loading new ones resets every score to $0)</p>
  <button class="big" data-load="file">📄 Open a different questions file</button>
  ${TEST_BUILD ? '<button class="big" data-load="sample">Use the dummy questions</button>' : ''}
  <button class="big" data-load="paste">Paste questions</button>
  <button class="big go" id="mJoin">Show the join code</button>
  ${S && S.canFinal && S.hasBoard && S.phase !== 'final' ? '<button class="big" id="mFinal">🏁 Start the final round</button>' : ''}
  <button class="big" id="mRestart">Start over (same questions, scores to $0)</button>
  <p>Tap a player's name under the board to fix their score.</p>
  <button class="big" id="mLeave">Leave (choose a different role)</button>
  <button class="big go" id="mClose">Close</button>`, el => {
  el.querySelectorAll('[data-load]').forEach(b => b.onclick = () => loadQuestions(b.dataset.load));
  el.querySelector('#mRestart').onclick = () => sheet(`<h3>Start over?</h3><p>All questions come back and every score goes to $0.</p><button class="big go" id="sYes">Start over</button><button class="big" id="sNo">Cancel</button>`, e2 => {
    e2.querySelector('#sYes').onclick = () => { net.send({ t: 'restart' }); closeSheet(); };
    e2.querySelector('#sNo').onclick = closeSheet;
  });
  el.querySelector('#mLeave').onclick = leave;
  el.querySelector('#mClose').onclick = closeSheet;
  el.querySelector('#mJoin').onclick = showJoin;
  if (el.querySelector('#mFinal')) el.querySelector('#mFinal').onclick = startFinal;
});
// the code (and a QR code) so more players can join from their phones
function showJoin() {
  const url = location.origin + location.pathname + '?room=' + net.room;
  let svg = '';
  if (window.qrcode) { const q = window.qrcode(0, 'M'); q.addData(url); q.make(); svg = q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); }
  sheet(`<div class="joinsheet"><h3>Players: scan this with your phone</h3><div class="qr">${svg}</div>
    <p>or go to <b>${esc(url.replace(/^https?:\/\//, '').replace(/\?room=.*/, ''))}</b></p><div>Code <b class="code">${esc(net.room)}</b></div>
    <button class="big go" id="jDone">Done</button></div>`, el => el.querySelector('#jDone').onclick = closeSheet);
}

// ---------- Player ----------
let me = { name: '' }, pressed = null, openTimer = null;
function playerInit(name) {
  me.name = name;
  const btn = $('buzzer');
  // buzz on the first touch, not on release: that's the fastest the browser will tell us
  // the buzz goes out first, then the phone beeps on every press (counted or not), like a real buzzer
  btn.addEventListener('pointerdown', e => {
    e.preventDefault();
    try { buzz(); } finally { audio(); play('beep'); pressFx(btn); }
  }, { passive: false });
  btn.addEventListener('touchstart', e => e.preventDefault(), { passive: false });
  // Phones only switch sound on when a finger lifts (not when it lands), and they switch it off again after a reload or
  // sleep. So every lift anywhere on the page switches it back on, keeping the next press's buzz loud and instant.
  for (const ev of ['pointerup', 'touchend', 'click']) document.addEventListener(ev, () => audio(), { passive: true });
  btn.addEventListener('contextmenu', e => e.preventDefault());
}
// every press visibly pushes the button in and vibrates, counted or not, like a real buzzer
function pressFx(btn) {
  btn.classList.remove('hit'); void btn.offsetWidth; btn.classList.add('hit');
  if (navigator.vibrate) navigator.vibrate(30);
}
function canBuzz(s) {
  return s && s.phase === 'q' && s.cur && !s.cur.buzzes.includes(cid) && net.now() >= s.cur.openAt - 20;
}
function buzz() {
  if (!canBuzz(S) || pressed === S.cur.cell) return;
  const at = net.now();
  if (!net.send({ t: 'buzz', at })) { setBuzzer('ready', 'Hold on…', 'Reconnecting — buzz again in a second'); net.wake(); return; }
  pressed = S.cur.cell;
  setBuzzer('pressed', 'Buzzed!', '');
}
// The player's screen is just their score and this button; its color and word say what's going on.
function setBuzzer(cls, txt) {
  $('buzzer').className = 'buzzer ' + cls;
  $('buzzTxt').textContent = txt;
}
function playerState(s) {
  S = s;
  const p = pById(cid);
  if (p) { $('pScore').textContent = money(p.score); $('pScore').style.color = p.score < 0 ? '#ff8a8a' : ''; }
  clearTimeout(openTimer);
  if (playerFinal(s)) return;
  if (s.phase === 'q' && s.cur && s.cur.dd) {
    const dd = s.cur.dd, p = pById(dd.pid);
    if (dd.pid === cid) return setBuzzer('first', 'Daily Double!');
    return setBuzzer('out', 'Wait');
  }
  if (s.phase === 'q' && s.cur) {
    const k = s.cur.buzzes.indexOf(cid);
    if (k === 0) { setBuzzer('first', "You're first!", 'Say your answer out loud'); if (pressed !== 'won' && navigator.vibrate) navigator.vibrate([60, 40, 60]); pressed = 'won'; return; }
    if (k > 0) return setBuzzer('out', ORD[k]);
    if (pressed === s.cur.cell) return setBuzzer('pressed', 'Buzzed!', '');
    const wait = s.cur.openAt - net.now();
    if (wait > 20) {
      setBuzzer('ready', 'Get ready…', `For ${money(s.cur.v)}`);
      openTimer = setTimeout(() => playerState(S), wait);
      return;
    }
    return setBuzzer('open', 'BUZZ!', `For ${money(s.cur.v)}`);
  }
  pressed = null;
  if (s.phase === 'ans' && s.last) {
    const w = pById(s.last.pid);
    if (s.last.ok && s.last.pid === cid) return setBuzzer('first', `+${money(s.last.v)}`, 'Nice one!');
    return setBuzzer('out', 'Wait', s.last.ok && w ? `${w.name} got it` : 'Nobody got it');
  }
  setBuzzer('out', 'Wait', s.hasBoard ? 'Waiting for the next question' : 'Waiting for the game to start');
}

// ---------- the final round ----------
// Everyone bets on their phone, then handwrites an answer while the clock runs; the Host shows the answers on the TV one
// at a time, lowest score first, and says who was right.
const inks = {};   // handwriting shown so far, by player (TV and Host)
let inksOf = null;
function freshInks(f) { if (f && f.stage === 'bet' && inksOf !== f.id) { inksOf = f.id; for (const k of Object.keys(inks)) delete inks[k]; } }
const finLeft = f => Math.max(0, Math.ceil((f.endAt - net.now()) / 1000));
const finP = f => pById(f.order && f.order[f.at]);
const byScore = s => [...s.players].sort((a, b) => b.score - a.score);
setInterval(() => {
  const f = S && S.phase === 'final' && S.fin; if (!f || f.stage !== 'write') return;
  document.querySelectorAll('.finclock').forEach(e => { e.textContent = finLeft(f); e.classList.toggle('low', finLeft(f) <= 10); });
  if (role === 'player') playerFinal(S);
}, 250);

// TV
let finKey = '';
function screenFinal(s, was) {
  const f = s.phase === 'final' && s.fin, el = $('scrFinal');
  el.classList.toggle('hide', !f); freshInks(f);
  if (!f) { finKey = ''; finalMusic(0); return; }
  $('scrJoin').classList.add('hide');
  const left = f.stage === 'write' ? f.endAt - net.now() : 0;
  finalMusic(left > 500 ? left / 1000 : 0);
  const p = finP(f), res = p && f.res[p.id], ready = f.stage === 'bet' ? f.bet : f.sent;
  // the ink gets there on its own, just before the state that shows it
  const key = [f.stage, f.at, f.shown, !!res, f.shown && p && inks[p.id] === undefined].join();
  if (key !== finKey) {
    const first = !finKey, before = finKey; finKey = key;
    if (f.stage === 'bet') {
      el.innerHTML = '<div class="zdd">Final Round!</div><p class="ftip">Place your bets on your phones</p><div class="fcards"></div>';
      if (was || !first) play('final');
    } else if (f.stage === 'write') {
      el.innerHTML = `<div class="finclock"></div><div class="zq">${esc(f.q)}</div><p class="ftip">Write your answer on your phone</p><div class="fcards"></div>`;
      el.querySelector('.finclock').textContent = finLeft(f);
    } else if (f.stage === 'reveal' && p) {
      const ink = inks[p.id];
      el.innerHTML = `<div class="fq">${esc(f.q)}</div><div class="fname" style="background:${p.color}">${esc(p.name)}</div>
        <div class="fpaper">${!f.shown ? '<span class="fwait">?</span>' : inkEmpty(ink) ? '<span class="fwait none">No answer</span>' : inkSvg(ink, res ? 0 : 2)}</div>
        <div class="fres">${res ? `<span class="pill ${res.ok ? 'good' : 'bad'}">${res.ok ? '✓ +' : '✗ −'}${money(res.bet)}</span><span class="ftot">${money(p.score)}</span>` : ''}</div>`;
      if (res && !first) { play(res.ok ? 'right' : 'wrong'); } else if (f.shown && !before.startsWith('reveal,' + f.at + ',true')) play('open');
      else if (!f.shown && before.startsWith('write')) play('buzz');
    } else {
      const list = byScore(s), top = list.length ? list[0].score : 0, win = list.filter(x => x.score === top);
      el.innerHTML = `<div class="ftrophy">🏆</div><div class="zdd">${win.length > 1 ? "It's a tie!" : `${esc(win[0] ? win[0].name : 'Nobody')} wins!`}</div>
        <div class="fcards done">${list.map(x => `<div class="fcard${x.score === top ? ' win' : ''}"><b><span class="dot" style="background:${x.color}"></span>${esc(x.name)}</b><div class="mini">${inkSvg(inks[x.id])}</div><span class="pts">${money(x.score)}</span></div>`).join('')}</div>`;
      if (!first) play('win');
    }
  }
  if (f.stage === 'bet' || f.stage === 'write') {
    el.querySelector('.fcards').innerHTML = byScore(s).map(x => { const ok = ready.includes(x.id);
      return `<div class="fcard${ok ? ' ok' : ''}"><b><span class="dot" style="background:${x.color}"></span>${esc(x.name)}</b><span class="pts">${money(x.score)}</span><small>${ok ? (f.stage === 'bet' ? '✓ Bet is in' : '✓ Done') : (f.stage === 'bet' ? 'Betting…' : 'Writing…')}</small></div>`; }).join('');
    if (was && was.fin && was.fin.stage === f.stage && ready.length > (f.stage === 'bet' ? was.fin.bet : was.fin.sent).length) play('live');
  }
}

// Host
function startFinal() {
  if (!S.players.length) return alertSheet('Players need to join on their phones first.');
  const left = S.board.cells.filter(c => !c.done).length;
  sheet(`<h3>🏁 The final round</h3>
    <p>Everyone bets, then writes an answer on their phone. Type the question here. It stays hidden until the bets are in.</p>
    ${left ? `<p><b>${left} question${left > 1 ? 's are' : ' is'} still on the board.</b> You can come back to ${left > 1 ? 'them' : 'it'} after.</p>` : ''}
    <textarea id="finQ" class="finq" maxlength="600" placeholder="The final question"></textarea>
    <button class="big go" id="finGo">Start the final round</button><button class="big" id="finNo">Not yet</button>`, el => {
    el.querySelector('#finQ').value = S.finalQ || '';
    el.querySelector('#finGo').onclick = () => { const q = el.querySelector('#finQ').value.trim(); if (!q) return el.querySelector('#finQ').focus(); net.send({ t: 'finstart', q }); closeSheet(); };
    el.querySelector('#finNo').onclick = closeSheet;
  });
}
let hostFinHtml = '';
function hostFinal(s) {
  const f = s.phase === 'final' && s.fin, el = $('hostFin');
  el.classList.toggle('hide', !f); freshInks(f);
  if (!f) { hostFinHtml = ''; return; }
  const p = finP(f), res = p && f.res[p.id], judged = Object.keys(f.res).length;
  const chips = ids => `<div class="hchips">${s.players.map(x => `<span class="hchip${ids.includes(x.id) ? ' ok' : ''}"><span class="dot" style="background:${x.color}"></span>${esc(x.name)} ${ids.includes(x.id) ? '✓' : '…'}</span>`).join('')}</div>`;
  let h = `<div class="hqcat">🏁 Final round</div><div class="hqq">${esc(f.q)}</div>`;
  if (f.stage === 'bet') {
    const no = s.players.filter(x => !f.bet.includes(x.id));
    h += `<p class="tip">${no.length ? 'Everyone is betting on their phone.' : 'All the bets are in!'}</p>${chips(f.bet)}
      <button class="big ${no.length ? '' : 'go'}" data-f="finask">Show the question and start the clock</button>
      ${no.length ? `<p class="hnote">No bet yet: ${esc(no.map(x => x.name).join(', '))}. They'd play for $0.</p>` : ''}
      <button class="mid ghostbtn" data-f="cancel">Go back to the board</button>`;
  } else if (f.stage === 'write') {
    h += `<div class="finclock">${finLeft(f)}</div><p class="tip">Read it out loud. They're writing.</p>${chips(f.sent)}
      <button class="big" data-f="fintime">Time's up now</button><button class="mid ghostbtn" data-f="cancel">Go back to the board</button>`;
  } else if (f.stage === 'reveal' && p) {
    const nx = pById(f.order[f.at + 1]);
    if (!f.shown) h += `<button class="big go huge" data-f="finshow">Show ${esc(p.name)}'s answer</button>`;
    else {
      h += `<p class="tip">${esc(p.name)} wrote:</p><div class="fpaper">${inkEmpty(inks[p.id]) ? '<span class="fwait none">No answer</span>' : inkSvg(inks[p.id])}</div>`;
      h += res ? `<p class="tip ans">${res.ok ? '✓ +' : '✗ −'}${money(res.bet)}. ${esc(p.name)} has ${money(p.score)}.</p><button class="big go huge" data-f="finnext">${nx ? `Next: ${esc(nx.name)}` : '🏆 Show the winner'}</button>`
        : `<div class="judge"><button class="right" data-f="right">✓<span>Right</span></button><button class="wrong" data-f="wrong">✗<span>Wrong</span></button></div>`;
    }
  } else {
    h += `<p class="tip">That's the game!</p><div class="hscores">${byScore(s).map(x => `<div class="hscore"><span class="dot" style="background:${x.color}"></span><span class="nm">${esc(x.name)}</span><span class="pts">${money(x.score)}</span></div>`).join('')}</div>
      <button class="big" data-f="finexit">Back to the board</button>`;
  }
  if (judged && s.undo) h += `<button class="big undo" data-f="undo">↶ Undo: ${esc(s.undo)}</button>`;
  if (h === hostFinHtml) return;   // nothing changed: leave the buttons alone under her finger
  hostFinHtml = h; el.innerHTML = h;
  el.querySelectorAll('[data-f]').forEach(b => b.onclick = () => {
    const t = b.dataset.f, pid = p && p.id;
    if (t === 'undo') return askUndo();
    if (t === 'right' || t === 'wrong') return net.send({ t: 'finjudge', pid, ok: t === 'right' });
    if (t === 'cancel') return sheet(`<h3>Leave the final round?</h3><p>The bets and answers are thrown away. Scores stay as they are.</p><button class="big go" id="cNo">Keep going</button><button class="big" id="cYes">Go back to the board</button>`, e2 => {
      e2.querySelector('#cYes').onclick = () => { net.send({ t: 'finexit' }); closeSheet(); }; e2.querySelector('#cNo').onclick = closeSheet; });
    net.send({ t, pid });
  });
}

// Player: a bet, then the writing pad
const mine = { id: null, bet: null, editing: false, amt: 0, done: false };
let pad = null, inkT = null, inkAt = 0;
function finalMine(m, quiet) {
  if (m.id !== mine.id) {   // a new final round, or this page was reloaded in the middle of one
    Object.assign(mine, { id: m.id, amt: 0, done: false });
    getPad().set(m.d);
  }
  mine.bet = m.bet; mine.editing = false;
  if (m.bet != null) mine.amt = m.bet;
  if (S && !quiet) playerState(S);
}
function getPad() { return pad || (pad = makePad($('pad'), () => { mine.done = false; sendInk(); if (S) playerFinal(S); })); }
// send the ink as it's written (at most twice a second), so it's all there when time runs out
function sendInk(now) {
  clearTimeout(inkT);
  const wait = now ? 0 : Math.max(0, inkAt + 500 - Date.now());
  const go = () => { inkAt = Date.now(); if (!net.send({ t: 'finink', id: mine.id, d: pad.ink, done: mine.done })) inkT = setTimeout(go, 500); };
  if (wait) inkT = setTimeout(go, wait); else go();
}
const betMax = s => { const p = pById(cid); return Math.max(p ? p.score : 0, s.ddMax || 0); };
function drawBet() {
  const max = betMax(S);
  mine.amt = Math.max(0, Math.min(max, mine.amt));
  $('fbAmt').textContent = money(mine.amt); $('fbMax').textContent = `All: ${money(max)}`;
  $('fbSlide').max = max; $('fbSlide').value = mine.amt;
}
$('fbSlide').oninput = () => { const v = +$('fbSlide').value, max = betMax(S); mine.amt = v >= max ? max : Math.round(v / 100) * 100; $('fbAmt').textContent = money(mine.amt); };
document.querySelectorAll('[data-fb]').forEach(b => b.onclick = () => {
  const w = b.dataset.fb, max = betMax(S);
  mine.amt = w === 'min' ? 0 : w === 'max' ? max : Math.round((mine.amt + +w) / 100) * 100;
  drawBet();
});
$('fbGo').onclick = () => { if (!net.send({ t: 'finbet', bet: mine.amt })) net.wake(); };
$('pwUndo').onclick = () => getPad().undo();
$('pwClear').onclick = () => getPad().clear();
$('pwDone').onclick = () => { mine.done = !mine.done; sendInk(true); playerFinal(S); };
let wasWriting = false;
// true when the final round has the phone's screen (or says what the buzzer shows)
function playerFinal(s) {
  if (s.fin && s.fin.id !== mine.id) finalMine({ id: s.fin.id, bet: null, d: null }, true);   // a new final round
  const f = s.phase === 'final' && s.fin, left = f && f.stage === 'write' ? f.endAt - net.now() : 0;
  const betting = !!f && f.stage === 'bet' && (mine.bet == null || mine.editing), writing = !!f && f.stage === 'write' && left > 0;
  const betWas = $('pBet').classList.contains('hide');
  $('pBet').classList.toggle('hide', !betting); $('pWrite').classList.toggle('hide', !writing); $('buzzer').classList.toggle('hide', betting || writing);
  if (betting && (betWas || +$('fbSlide').max !== betMax(s))) drawBet();
  if (writing) {
    getPad();
    if (!wasWriting) { pad.fit(); mine.done = f.sent.includes(cid); }
    pad.lock(mine.done);
    $('pad').classList.toggle('sent', mine.done);
    $('pwMsg').textContent = mine.done ? 'Your answer is in!' : 'Write your answer';
    $('pwDone').textContent = mine.done ? 'Change it' : 'Done';
    $('pwUndo').classList.toggle('hide', mine.done); $('pwClear').classList.toggle('hide', mine.done);
    $('pwClock').textContent = Math.ceil(left / 1000); $('pwClock').classList.toggle('low', left < 10000);
  } else if (wasWriting && pad) { pad.lock(true); if (f) sendInk(true); }   // time: send whatever is on the pad
  wasWriting = writing;
  if (!f) return false;
  if (betting || writing) return true;
  if (f.stage === 'bet') setBuzzer('ready bet', `Bet: ${money(mine.bet)}`);
  else if (f.stage === 'write') setBuzzer('out', "Time's up!");
  else if (f.stage === 'done') { const top = Math.max(...s.players.map(p => p.score)), p = pById(cid); setBuzzer(p && p.score === top ? 'first' : 'out', p && p.score === top ? 'You win! 🏆' : 'Good game!'); }
  else { const r = f.res[cid]; setBuzzer(r ? (r.ok ? 'first' : 'out') : 'ready', r ? `${r.ok ? '+' : '−'}${money(r.bet)}` : 'Look at the TV'); }
  return true;
}
// tapping "Bet: $500" goes back to change it, until the question is up
$('buzzer').addEventListener('click', () => { if (S && S.phase === 'final' && S.fin.stage === 'bet' && mine.bet != null) { mine.editing = true; playerFinal(S); } });

// ---------- start up: come back to the same role after a reload ----------
const last = store.get('last');
const room = (params.get('room') || '').toUpperCase();
if (last && Date.now() - last.at < 24 * 3600e3 && (!room || room === last.room)) {
  if (last.role === 'player' && store.get('name')) start('player', last.room, store.get('name'));
  else if (last.role !== 'player') start(last.role, last.room);
  else show('home');
} else if (params.get('join') === 'player') document.querySelector('[data-role=player]').click();
else show('home');

window.DT = { net, get S() { return S; }, cid };
