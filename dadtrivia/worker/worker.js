import { DAD_HEADERS } from '../www/js/board.js';
// Dad Trivia rooms on Cloudflare. Each room code gets one Durable Object that keeps the board and the scores
// and decides who buzzed first. The TV (Screen), the Host's phone and each Player's phone hold a WebSocket to it.
//
//   GET /room/<CODE>   (WebSocket upgrade)   join that room
//   GET /health                              "ok"
//   anything else                            the game's pages (../www, served by Workers static assets)
//
// Buzzing: phones keep their clocks in step with the room (ping/pong), stamp each buzz with the room's time,
// and the room waits BUZZ_WINDOW ms after a buzz arrives so a slower connection doesn't lose a tie it won.
// Buzzers stay open after the first one: the TV lists everyone in the order they buzzed, and the Host
// (who knows the answers) taps whoever got it right, or Nobody.
//
// Daily Double: one tile, chosen at random when the questions load (and again on Start over), is secretly the Daily Double.
// When it's picked there's no buzzing: the Host taps who picked it, that player wagers from $5 up to their score
// (or up to the board's top value if that's more), then answers alone: right adds the wager, wrong takes it away.

const ALLOWED = [/^https:\/\/games\.thezachjensen\.com$/, /^https:\/\/zachyj7\.github\.io$/, /^http:\/\/localhost(:\d+)?$/, /^http:\/\/127\.0\.0\.1(:\d+)?$/, /^http:\/\/192\.168\.\d+\.\d+(:\d+)?$/];
const MAX_MSG = 65536, MAX_RATE = 40;          // bytes a message, messages a second per device
const MAX_PLAYERS = 6;                          // players in a room (the Screen and Host don't count)
const BUZZ_WINDOW = 120;                        // ms to wait for an earlier-pressed buzz still on its way
const OPEN_DELAY = 900;                         // ms after a question is picked before buzzers go live (the TV's zoom)
const SHOW_ANSWER = 6000;                       // ms the TV shows the answer before going back to the board
const KEEP_ROOM = 3 * 24 * 3600 * 1000;         // a room nobody touches is cleared after this long
// player colors that stand out on the royal blue (no blues)
const COLORS = ['#ff6b6b', '#f1f3f5', '#ffd43b', '#69db7c', '#da77f2', '#ff922b', '#38d9a9', '#f783ac', '#a9e34b', '#ffa8a8', '#e599f7', '#ffa94d'];

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === '/health') return new Response('ok');
    const m = url.pathname.match(/^\/room\/([A-Z]{4})$/);
    if (!m) return env.ASSETS ? env.ASSETS.fetch(req) : new Response('Not found', { status: 404 });
    const origin = req.headers.get('Origin') || '';
    const same = origin && new URL(origin).host === url.host;
    if (!same && !ALLOWED.some(r => r.test(origin))) return new Response('Not allowed', { status: 403 });
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    if (env.JOIN_LIMIT) {
      const { success } = await env.JOIN_LIMIT.limit({ key: req.headers.get('CF-Connecting-IP') || 'x' });
      if (!success) return new Response('Slow down', { status: 429 });
    }
    return env.ROOMS.get(env.ROOMS.idFromName(m[1])).fetch(req);
  },
};

const str = (v, n) => typeof v === 'string' ? v.slice(0, n) : '';
const fresh = () => ({ board: null, players: [], phase: 'board', cur: null, last: null, hist: [] });

// Check a board a Screen or Host sent, so a bad one can't break the room.
function cleanBoard(b) {
  if (!b || !Array.isArray(b.cats) || !Array.isArray(b.cells)) return null;
  if (!b.cats.length || b.cats.length > 60 || b.cells.length > 200 || !b.cells.length) return null;
  let cats = b.cats.map(c => str(c, 80));
  if (cats.every(c => !c)) cats = dadHeaders(cats.length);
  const cells = [];
  for (const c of b.cells) {
    if (!c || !Number.isInteger(c.c) || !Number.isInteger(c.r) || c.c < 0 || c.c >= cats.length || c.r < 0 || c.r > 200) return null;
    // values always rise down each column ($100 on the top row, +$100 a row), and answers are never kept:
    // the host knows them, and the TV never shows one
    cells.push({ id: cells.length, c: c.c, r: c.r, v: (c.r + 1) * 100, q: str(c.q, 600), a: '', done: false });
  }
  return { cats, cells, cols: cats.length, rows: Math.max(...cells.map(c => c.r)) + 1, dd: Math.floor(Math.random() * cells.length) };
}

function dadHeaders(n) {
  const h = DAD_HEADERS.slice();
  for (let i = h.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [h[i], h[j]] = [h[j], h[i]]; }
  return Array.from({ length: n }, (_, i) => h[i % h.length] + (i >= h.length ? ' ' + (Math.floor(i / h.length) + 1) : ''));
}

// A room saved by an older build: same rising values and no answers as a new board.
function upgrade(s) {
  if (s.board) for (const c of s.board.cells) { c.v = (c.r + 1) * 100; c.a = ''; }
  // old boards made without categories have blank headers: give every column a random dad header
  if (s.board && s.board.cats.every(c => !c)) s.board.cats = dadHeaders(s.board.cats.length);
  if (s.last) s.last.a = '';
  if (s.cur) s.cur.a = '';
  return s;
}

export class Room {
  constructor(ctx, env) {
    this.ctx = ctx; this.env = env; this.s = fresh(); this.pending = []; this.timer = null;
    ctx.blockConcurrencyWhile(async () => { const saved = await ctx.storage.get('s');
      this.s = upgrade(saved || fresh());
      if (saved) await ctx.storage.put('s', this.s);   // keep the upgraded board, so its headers stay put
    });
  }

  async fetch(req) {
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ role: null, cid: null, n: 0, win: 0 });
    return new Response(null, { status: 101, webSocket: client });
  }

  send(ws, m) { try { ws.send(JSON.stringify(m)); } catch (e) { /* gone */ } }

  // What each kind of device gets to see: players never get the questions or answers, the TV only the one in play.
  view(role) {
    const s = this.s, b = s.board, cur = s.cur;
    const players = s.players.map(p => ({ id: p.id, name: p.name, score: p.score, color: p.color, on: this.online(p.id) }));
    const base = { t: 'state', phase: s.phase, players, now: Date.now(), hasBoard: !!b, undo: s.hist.length ? (s.hist[s.hist.length - 1].l || 'the last change') : null };
    const cell = cur && b ? b.cells[cur.cell] : null;
    base.cur = cur ? { cell: cur.cell, v: cell && cell.v, openAt: cur.openAt, buzzes: cur.buzzes, dd: cur.dd || null } : null;
    base.last = s.last ? { cell: s.last.cell, pid: s.last.pid, ok: s.last.ok, v: s.last.v, dd: !!s.last.dd } : null;
    if (b) base.ddMax = this.ddMax();
    if (role === 'player') return base;
    if (b) {
      base.board = { cats: b.cats, cols: b.cols, rows: b.rows, cells: b.cells.map(c => role === 'host' ? { id: c.id, c: c.c, r: c.r, v: c.v, q: c.q, done: c.done } : { id: c.id, c: c.c, r: c.r, v: c.v, done: c.done }) };
      if (role === 'screen') {
        if (cell && (!cur.dd || cur.dd.stage === 'q')) base.cur.q = cell.q;   // a Daily Double's question stays hidden until the bet is in
        if (s.last && b.cells[s.last.cell]) { base.last.q = b.cells[s.last.cell].q; base.last.a = b.cells[s.last.cell].a; }
      }
    }
    return base;
  }

  online(pid) { return this.ctx.getWebSockets().some(ws => { const a = ws.deserializeAttachment(); return a && a.role === 'player' && a.cid === pid; }); }

  broadcast() {
    const views = {};
    for (const ws of this.ctx.getWebSockets()) {
      const a = ws.deserializeAttachment();
      if (!a || !a.role) continue;
      views[a.role] = views[a.role] || JSON.stringify(this.view(a.role));
      try { ws.send(views[a.role]); } catch (e) { /* gone */ }
    }
  }

  save() {
    this.ctx.storage.put('s', this.s);
    this.ctx.storage.setAlarm(Date.now() + KEEP_ROOM);
    this.broadcast();
  }

  async alarm() {
    if (this.ctx.getWebSockets().length) return this.ctx.storage.setAlarm(Date.now() + KEEP_ROOM);
    await this.ctx.storage.deleteAll(); this.s = fresh();
  }

  // Remember the room as it is now, so the Host's Undo can put it back. label says what's about to change.
  snap(label) {
    const { hist, ...rest } = this.s;
    hist.push({ l: label, s: JSON.stringify(rest) });
    if (hist.length > 30) hist.shift();
  }

  async webSocketMessage(ws, data) {
    if (typeof data !== 'string' || data.length > MAX_MSG) return;
    const a = ws.deserializeAttachment(), t = Date.now();
    if (t - a.win > 1000) { a.win = t; a.n = 0; }
    if (++a.n > MAX_RATE) return ws.serializeAttachment(a);
    let m;
    try { m = JSON.parse(data); } catch (e) { return; }
    if (!m || typeof m.t !== 'string') return;
    if (m.t === 'ping') return this.send(ws, { t: 'pong', c: m.c, s: Date.now() });

    if (m.t === 'hello') {
      const role = ['screen', 'host', 'player'].includes(m.role) ? m.role : null;
      const cid = str(m.cid, 40);
      if (!role || !cid) return;
      a.role = role; a.cid = cid;
      ws.serializeAttachment(a);
      if (role === 'player') {
        const name = str(m.name, 20).replace(/[<>]/g, '').trim() || 'Player';
        let p = this.s.players.find(p => p.id === cid);
        if (!p) {
          if (this.s.players.length >= MAX_PLAYERS) return this.send(ws, { t: 'full' });
          const used = new Set(this.s.players.map(p => p.color));
          p = { id: cid, name, score: 0, color: COLORS.find(c => !used.has(c)) || COLORS[this.s.players.length % COLORS.length] };
          this.s.players.push(p);
        } else p.name = name;
        return this.save();
      }
      this.broadcast();   // everyone sees who's online
      return;
    }

    const s = this.s, role = a.role;
    if (m.t === 'buzz' && role === 'player') return this.buzz(a.cid, Number(m.at));
    if (role !== 'host' && role !== 'screen') return;

    // the Screen or the Host can load questions and start over; everything else is the Host's job
    if (m.t === 'board') {
      const b = cleanBoard(m.board);
      if (!b) return this.send(ws, { t: 'error', msg: "Those questions couldn't be loaded." });
      if (s.board) this.snap('loading new questions');
      s.board = b; s.phase = 'board'; s.cur = null; s.last = null;
      for (const p of s.players) p.score = 0;
      return this.save();
    }
    if (m.t === 'restart' && s.board) {
      this.snap('starting over');
      for (const c of s.board.cells) c.done = false;
      s.board.dd = Math.floor(Math.random() * s.board.cells.length);
      for (const p of s.players) p.score = 0;
      s.phase = 'board'; s.cur = null; s.last = null;
      return this.save();
    }
    if (role !== 'host') return;
    const b = s.board;

    if (m.t === 'pick' && b) {
      const c = b.cells[m.cell];
      if (!c || c.done) return;
      s.phase = 'q'; s.last = null; this.pending = []; clearTimeout(this.timer); this.timer = null;
      s.cur = { cell: c.id, openAt: Date.now() + OPEN_DELAY, buzzes: [] };
      if (c.id === b.dd) s.cur.dd = { stage: 'who', pid: null, wager: null };
      return this.save();
    }
    const dd = s.phase === 'q' && s.cur && s.cur.dd;
    if (m.t === 'ddwho' && dd && dd.stage !== 'q' && s.players.some(p => p.id === m.pid)) {
      dd.pid = m.pid; dd.stage = 'wager'; dd.wager = null;
      return this.save();
    }
    if (m.t === 'ddwager' && dd && dd.stage === 'wager') {
      const p = s.players.find(p => p.id === dd.pid), w = Number(m.wager);
      if (!p || !Number.isInteger(w) || w < 5 || w > this.ddMax(p)) return;
      dd.wager = w; dd.stage = 'q';
      return this.save();
    }
    if (m.t === 'ddjudge' && dd && dd.stage === 'q') {
      const p = s.players.find(p => p.id === dd.pid);
      if (!p) return;
      this.snap(`${p.name} ${m.ok ? '+' : '−'}$${dd.wager.toLocaleString()} (Daily Double)`);
      p.score += m.ok ? dd.wager : -dd.wager;
      return this.reveal(p.id, !!m.ok, dd.wager, true);
    }
    if (m.t === 'putback' && s.phase === 'q' && s.cur) {
      s.phase = 'board'; s.cur = null; this.pending = [];
      return this.save();
    }
    if (m.t === 'award' && s.phase === 'q' && s.cur && !s.cur.dd) {
      const c = b.cells[s.cur.cell], p = s.players.find(p => p.id === m.pid);
      if (!p) return;
      this.snap(`${p.name} +$${c.v.toLocaleString()}`);
      p.score += c.v;
      return this.reveal(p.id, true);
    }
    if (m.t === 'nobody' && s.phase === 'q' && s.cur) { this.snap('Nobody got it'); return this.reveal(null, false); }
    if (m.t === 'toboard' && s.phase === 'ans') { s.phase = 'board'; s.last = null; return this.save(); }
    if (m.t === 'undo' && s.hist.length) {
      const h = s.hist.pop(), prev = JSON.parse(typeof h === 'string' ? h : h.s);
      this.s = { ...prev, hist: s.hist }; this.pending = [];
      return this.save();
    }
    if (m.t === 'adjust') {
      const p = s.players.find(p => p.id === m.pid), d = Number(m.by);
      if (!p || !Number.isInteger(d) || Math.abs(d) > 1e6) return;
      this.snap(`${p.name} ${d < 0 ? '−' : '+'}$${Math.abs(d).toLocaleString()}`); p.score += d;
      return this.save();
    }
    if (m.t === 'remove') {
      const i = s.players.findIndex(p => p.id === m.pid);
      if (i < 0) return;
      this.snap(`removing ${s.players[i].name}`); s.players.splice(i, 1);
      if (s.cur) s.cur.buzzes = s.cur.buzzes.filter(id => id !== m.pid);
      for (const ws2 of this.ctx.getWebSockets()) { const a2 = ws2.deserializeAttachment(); if (a2 && a2.cid === m.pid && a2.role === 'player') this.send(ws2, { t: 'removed' }); }
      return this.save();
    }
  }

  // The most a player may bet on the Daily Double: their score, or the board's top value if that's more.
  ddMax(p) {
    const top = this.s.board ? Math.max(...this.s.board.cells.map(c => c.v)) : 0;
    return p ? Math.max(p.score, top) : top;
  }

  // The question is over: show the answer on the TV, then go back to the board by itself.
  reveal(pid, ok, v, dd) {
    const s = this.s, c = s.board.cells[s.cur.cell];
    c.done = true;
    s.phase = 'ans'; s.last = { cell: c.id, pid, ok, v: v == null ? c.v : v, dd: !!dd }; s.cur = null; this.pending = [];
    const stamp = Date.now(); s.ansAt = stamp;
    setTimeout(() => { if (this.s.phase === 'ans' && this.s.ansAt === stamp) { this.s.phase = 'board'; this.s.last = null; this.save(); } }, SHOW_ANSWER);
    this.save();
  }

  buzz(pid, at) {
    const s = this.s, cur = s.cur, now = Date.now();
    if (s.phase !== 'q' || !cur || cur.dd || cur.buzzes.includes(pid) || !s.players.some(p => p.id === pid)) return;
    if (this.pending.some(b => b.pid === pid)) return;
    if (!Number.isFinite(at)) at = now;
    at = Math.min(Math.max(at, now - 1500), now);   // a phone can't claim it pressed before it could have, or in the future
    if (at < cur.openAt - 30) return;              // before the buzzers opened
    this.pending.push({ pid, at });
    if (!this.timer) this.timer = setTimeout(() => {
      this.timer = null;
      const cur = this.s.cur;
      if (!this.pending.length || !cur || this.s.phase !== 'q') { this.pending = []; return; }
      this.pending.sort((x, y) => x.at - y.at);
      for (const b of this.pending) if (!cur.buzzes.includes(b.pid)) cur.buzzes.push(b.pid);
      this.pending = [];
      this.save();
    }, BUZZ_WINDOW);
  }

  webSocketClose(ws) { try { ws.serializeAttachment({ role: null }); ws.close(); } catch (e) { /* already */ } this.broadcast(); }
  webSocketError() { this.broadcast(); }
}
