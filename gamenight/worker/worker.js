// Game Night video helper: a tiny Cloudflare Worker that holds the Realtime secrets and passes the browser's
// requests on to Cloudflare's SFU (the server that carries everyone's webcams) and TURN service.
// The browser never sees a secret: it only talks to this Worker, and only from the Game Night site
// (games.thezachjensen.com, or its old address zachyj7.github.io) or localhost.
//
//   GET  /ice                          -> { iceServers: [...] }  short-lived TURN login (for video and game data)
//   POST /sessions/new                 -> SFU: a new session (one per player's browser)
//   POST /sessions/:id/tracks/new      -> SFU: publish our camera+mic, or pull someone else's
//   PUT  /sessions/:id/renegotiate     -> SFU: our answer to the SFU's offer
//   PUT  /sessions/:id/tracks/close    -> SFU: stop tracks
//   PUT  /sessions/:id/tracks/update   -> SFU: pick another simulcast layer
//   GET  /sessions/:id                 -> SFU: session state (for debugging)
//
// Secrets (wrangler secret put ..., or .dev.vars for `wrangler dev`): CF_APP_ID, CF_APP_SECRET, TURN_KEY_ID, TURN_KEY_TOKEN.

const API = 'https://rtc.live.cloudflare.com/v1';
const ALLOWED = [/^https:\/\/games\.thezachjensen\.com$/, /^https:\/\/zachyj7\.github\.io$/, /^http:\/\/localhost(:\d+)?$/, /^http:\/\/127\.0\.0\.1(:\d+)?$/];
const ROUTES = [
  ['POST', /^\/sessions\/new$/, () => 'sessions/new'],
  ['POST', /^\/sessions\/([\w-]{1,128})\/tracks\/new$/, m => `sessions/${m[1]}/tracks/new`],
  ['PUT', /^\/sessions\/([\w-]{1,128})\/renegotiate$/, m => `sessions/${m[1]}/renegotiate`],
  ['PUT', /^\/sessions\/([\w-]{1,128})\/tracks\/close$/, m => `sessions/${m[1]}/tracks/close`],
  ['PUT', /^\/sessions\/([\w-]{1,128})\/tracks\/update$/, m => `sessions/${m[1]}/tracks/update`],
  ['GET', /^\/sessions\/([\w-]{1,128})$/, m => `sessions/${m[1]}`],
];

export default {
  async fetch(req, env) {
    const origin = req.headers.get('Origin') || '';
    if (!ALLOWED.some(r => r.test(origin))) return new Response('Not allowed', { status: 403 });
    const cors = {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '86400',
      Vary: 'Origin',
    };
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
    const path = new URL(req.url).pathname.replace(/\/+$/, '');
    // The Origin check above only stops other web pages: a script can send any Origin it likes. So each address
    // also gets a budget (wrangler.toml), far above what a family table uses, to keep the bill from being run up.
    const ip = req.headers.get('CF-Connecting-IP') || 'unknown';
    const limiter = path === '/ice' ? env.ICE_LIMIT : env.SFU_LIMIT;
    if (limiter && !(await limiter.limit({ key: ip })).success) return json({ error: 'slow down' }, 429);

    if (req.method === 'GET' && path === '/ice') {
      const r = await fetch(`${API}/turn/keys/${env.TURN_KEY_ID}/credentials/generate-ice-servers`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${env.TURN_KEY_TOKEN}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ttl: 8 * 3600 }),   // long enough for an evening; the page asks again every 4 hours
      });
      if (!r.ok) return json({ error: 'turn', status: r.status }, 502);
      const d = await r.json();
      // Port 53 is blocked by browsers and only makes ICE wait for a timeout.
      const iceServers = (d.iceServers || []).map(s => ({ ...s, urls: [].concat(s.urls).filter(u => !/:53(\?|$)/.test(u)) })).filter(s => s.urls.length);
      return json({ iceServers });
    }

    for (const [method, re, to] of ROUTES) {
      const m = path.match(re);
      if (!m || req.method !== method) continue;
      const body = method === 'GET' ? undefined : await req.text();
      if (body && body.length > 256e3) return json({ error: 'too big' }, 413);
      const r = await fetch(`${API}/apps/${env.CF_APP_ID}/${to(m)}`, {
        method,
        headers: { Authorization: `Bearer ${env.CF_APP_SECRET}`, 'Content-Type': 'application/json' },
        body: body || undefined,
      });
      return new Response(await r.text(), { status: r.status, headers: { ...cors, 'Content-Type': 'application/json' } });
    }
    return json({ error: 'not found' }, 404);
  },
};
