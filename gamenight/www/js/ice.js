// Where players find a route to each other, and where the video server's helper lives.
//
// WORKER is our Cloudflare Worker (gamenight/worker/): it holds the Cloudflare secrets and hands the browser what
// it needs: a short-lived TURN login (GET /ice) and the video server (SFU) calls. Add ?worker=<url> to the address
// to try another one; on localhost it is `wrangler dev` on port 8787.
//
// STUN works when both sides are on ordinary home wifi; phones on cellular sit behind carrier NAT that blocks
// direct connections, so they need a TURN relay to pass data through. The relay is Cloudflare's (from the
// Worker). If the Worker can't be reached, game messages fall back to the old Metered relay so play still works.
const DEPLOYED = 'https://gamenight-video.gamenight-video-worker.workers.dev';   // the address `wrangler deploy` prints (see README)
const qs = new URLSearchParams(location.search);
const LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
export const WORKER = (qs.get('worker') || (LOCAL ? 'http://localhost:8787' : DEPLOYED)).replace(/\/+$/, '');

// ?relay: send video only through the TURN relay (to try what a phone on cellular gets).
export const relayOnly = () => qs.has('relay');

const METERED = [
  { urls: 'stun:stun.l.google.com:19302' },
  {
    urls: ['turn:global.relay.metered.ca:80', 'turn:global.relay.metered.ca:80?transport=tcp', 'turn:global.relay.metered.ca:443', 'turns:global.relay.metered.ca:443?transport=tcp'],
    username: 'fce5722aa351d9206af1d2df', credential: 'bLvpfKx/21TSp+Hi',   // public on purpose: it can only relay
  },
];

let cached = null;
// The TURN login lasts a day; ask again every few hours.
export function iceServers() {
  if (!cached || Date.now() > cached.until) {
    const c = { until: Date.now() + 4 * 3600e3 };
    c.p = fetch(WORKER + '/ice')
      .then(r => (r.ok ? r.json() : Promise.reject(new Error('ice ' + r.status))))
      .then(d => (d.iceServers && d.iceServers.length ? d.iceServers : Promise.reject(new Error('no ice'))))
      .catch(() => { c.until = Date.now() + 30e3; return METERED; });
    cached = c;
  }
  return cached.p;
}
