// Big Money rooms on Cloudflare: each room code gets one Durable Object, which runs the Room referee
// (www/js/room.js, the same code a browser used to host) and talks to every player over a WebSocket.
// No one hosts from their own browser any more, so nobody's wifi, phone network or closed tab can break the room.
//
//   GET /room/<code>   (WebSocket upgrade)   join that room
//   GET /lobbies                             rooms someone chose to show on the home screen (JSON)
//   GET /health                              "ok"
//
// The browser sends {t:'cfg', cfg} first (the table layout from layout.json); after that every message is a Room message.
import { Room } from '../www/js/room.js';

const ALLOWED = [/^https:\/\/games\.thezachjensen\.com$/, /^https:\/\/zachyj7\.github\.io$/, /^http:\/\/localhost(:\d+)?$/, /^http:\/\/127\.0\.0\.1(:\d+)?$/];
const MAX_PLAYERS = 40, MAX_MSG = 4096, MAX_RATE = 60;   // messages a second per player

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === '/health') return new Response('ok');
    if (url.pathname === '/lobbies') {
      const origin = req.headers.get('Origin') || '';
      const cors = ALLOWED.some(r => r.test(origin)) ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {};
      const list = await dir(env).fetch('https://dir/list').then(r => r.text());
      return new Response(list, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...cors } });
    }
    const m = url.pathname.match(/^\/room\/([a-z0-9]{1,24})$/);
    if (!m) return new Response('Not found', { status: 404 });
    if (!ALLOWED.some(r => r.test(req.headers.get('Origin') || ''))) return new Response('Not allowed', { status: 403 });
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    if (env.JOIN_LIMIT) {
      const { success } = await env.JOIN_LIMIT.limit({ key: req.headers.get('CF-Connecting-IP') || 'x' });
      if (!success) return new Response('Slow down', { status: 429 });
    }
    return env.ROOMS.get(env.ROOMS.idFromName(m[1])).fetch(req);
  },
};

const dir = env => env.DIR.get(env.DIR.idFromName('main'));
const LISTED_FOR = 75000;   // a listing that stops being refreshed drops off after this long

// The list of open rooms: one copy for the whole game. Rooms re-post every 30 s while they're listed.
export class Directory {
  constructor() { this.rooms = new Map(); }
  async fetch(req) {
    const url = new URL(req.url), t = Date.now();
    for (const [k, v] of this.rooms) if (t - v.at > LISTED_FOR) this.rooms.delete(k);
    if (url.pathname === '/put') { const v = await req.json(); this.rooms.set(v.code, { ...v, at: t }); return new Response('ok'); }
    if (url.pathname === '/del') { const v = await req.json(); this.rooms.delete(v.code); return new Response('ok'); }
    const list = [...this.rooms.values()].sort((a, b) => b.players - a.players).slice(0, 30).map(({ code, name, players }) => ({ code, name, players }));
    return new Response(JSON.stringify(list));
  }
}

// Check the table layout the first player sends, so a bad one can't break the room.
function goodCfg(c) {
  const num = (v, lo, hi) => typeof v === 'number' && v >= lo && v <= hi;
  const id = v => typeof v === 'string' && /^[\w-]{1,24}$/.test(v);
  return c && Array.isArray(c.bj) && Array.isArray(c.pk) && c.bj.length <= 12 && c.pk.length <= 12
    && c.bj.every(t => id(t.id) && num(t.min, 1, 1e6) && num(t.max, 1, 1e7) && num(t.seats, 1, 7))
    && c.pk.every(t => id(t.id) && num(t.sb, 1, 1e6) && num(t.bb, 1, 1e6) && num(t.min, 1, 1e7) && num(t.max, 1, 1e8) && num(t.seats, 2, 9));
}

export class RoomDO {
  constructor(state, env) { this.state = state; this.env = env; this.room = null; this.socks = new Set(); this.listed = null; this.beat = null; }

  // Show (or stop showing) this room on the home screen. Only the player who turned it on keeps it listed.
  list(by, on, name) {
    if (on) this.listed = { by, name: String(name || 'Someone').replace(/[<>&"]/g, '').trim().slice(0, 16) || 'Someone' };
    else if (this.listed && this.listed.by === by) this.listed = null;
    else return;
    this.post();
    clearInterval(this.beat); this.beat = this.listed ? setInterval(() => this.post(), 30000) : null;
  }
  post() {
    const body = this.listed ? { code: this.code, name: this.listed.name, players: this.socks.size } : { code: this.code };
    this.state.waitUntil(dir(this.env).fetch('https://dir/' + (this.listed ? 'put' : 'del'), { method: 'POST', body: JSON.stringify(body) }).catch(() => {}));
  }

  async fetch(req) {
    this.code = new URL(req.url).pathname.split('/').pop();
    if (this.socks.size >= MAX_PLAYERS) return new Response('Room is full', { status: 503 });
    const [client, server] = Object.values(new WebSocketPair());
    server.accept();
    const conn = { send: m => { try { server.send(JSON.stringify(m)); } catch (e) { /* gone */ } } };
    let joined = false, n = 0, win = Date.now();
    this.socks.add(server);
    server.addEventListener('message', ev => {
      if (typeof ev.data !== 'string' || ev.data.length > MAX_MSG) return;
      const t = Date.now();
      if (t - win > 1000) { win = t; n = 0; }
      if (++n > MAX_RATE) return;
      let m;
      try { m = JSON.parse(ev.data); } catch (e) { return; }
      if (m && m.t === 'ping') return conn.send({ t: 'pong', at: m.at });
      if (m && m.t === 'list') { if (joined) this.list(server, !!m.on, m.name); return; }
      if (!joined) {
        if (!m || m.t !== 'cfg') return;
        if (!this.room) { if (!goodCfg(m.cfg)) return server.close(1008, 'bad cfg'); this.room = new Room(m.cfg); }
        this.room.add(conn);
        joined = true;
        conn.send({ t: 'ready' });
        if (this.listed) this.post();
        return;
      }
      conn.onmsg && conn.onmsg(m);
    });
    const bye = () => {
      if (!this.socks.delete(server)) return;
      conn.onclose && conn.onclose();
      if (this.listed) { if (this.listed.by === server) this.list(server, false); else this.post(); }
      // last one out turns off the lights (and stops the 10-a-second tick, which is what Cloudflare bills)
      if (!this.socks.size && this.room) { this.room.close(); this.room = null; }
    };
    server.addEventListener('close', bye);
    server.addEventListener('error', bye);
    return new Response(null, { status: 101, webSocket: client });
  }
}
