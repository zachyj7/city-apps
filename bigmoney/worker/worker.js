// Big Money rooms on Cloudflare: each room code gets one Durable Object, which runs the Room referee
// (www/js/room.js, the same code a browser used to host) and talks to every player over a WebSocket.
// No one hosts from their own browser any more, so nobody's wifi, phone network or closed tab can break the room.
//
//   GET /room/<code>   (WebSocket upgrade)   join that room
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

// Check the table layout the first player sends, so a bad one can't break the room.
function goodCfg(c) {
  const num = (v, lo, hi) => typeof v === 'number' && v >= lo && v <= hi;
  const id = v => typeof v === 'string' && /^[\w-]{1,24}$/.test(v);
  return c && Array.isArray(c.bj) && Array.isArray(c.pk) && c.bj.length <= 12 && c.pk.length <= 12
    && c.bj.every(t => id(t.id) && num(t.min, 1, 1e6) && num(t.max, 1, 1e7) && num(t.seats, 1, 7))
    && c.pk.every(t => id(t.id) && num(t.sb, 1, 1e6) && num(t.bb, 1, 1e6) && num(t.min, 1, 1e7) && num(t.max, 1, 1e8) && num(t.seats, 2, 9));
}

export class RoomDO {
  constructor(state, env) { this.state = state; this.room = null; this.socks = new Set(); }

  async fetch() {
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
      if (!joined) {
        if (!m || m.t !== 'cfg') return;
        if (!this.room) { if (!goodCfg(m.cfg)) return server.close(1008, 'bad cfg'); this.room = new Room(m.cfg); }
        this.room.add(conn);
        joined = true;
        conn.send({ t: 'ready' });
        return;
      }
      conn.onmsg && conn.onmsg(m);
    });
    const bye = () => {
      if (!this.socks.delete(server)) return;
      conn.onclose && conn.onclose();
      // last one out turns off the lights (and stops the 10-a-second tick, which is what Cloudflare bills)
      if (!this.socks.size && this.room) { this.room.close(); this.room = null; }
    };
    server.addEventListener('close', bye);
    server.addEventListener('error', bye);
    return new Response(null, { status: 101, webSocket: client });
  }
}
