// Mahjong: the referee side, Hong Kong style, for four players (computers fill empty seats).
// 136 tiles, no flowers: dots, bamboo and characters 1-9, four winds and three dragons, four of each.
// Everyone holds 13 tiles. On your turn you draw one, then discard one (or win on it). Anyone may claim a
// discard: to win, to make a pung (three alike) or a kong (four alike); only the next player may make a chow
// (a run of three in one suit). Winning beats a pung or kong, which beats a chow; between two wins, the one
// next in turn after the discarder takes it. A kong draws an extra tile from the back of the wall.
// A winning hand is four sets and a pair (or seven pairs, or the thirteen orphans). It is worth faan from the
// usual Hong Kong list (capped at 13); the host may ask for a smallest winning hand. The winner scores its
// faan (at least 1). After the chosen number of hands, the highest score wins.
//
// Tiles are 0-135; kind = id >> 2 (0-8 dots, 9-17 bamboo, 18-26 characters, 27-30 east/south/west/north,
// 31-33 red/green/white dragons).

export const kindOf = id => id >> 2;
export const suitOf = k => (k < 27 ? Math.floor(k / 9) : 3);
export const numOf = k => (k % 9) + 1;
export const isHonor = k => k >= 27;
export const isTerminal = k => k < 27 && (k % 9 === 0 || k % 9 === 8);
const ORPHANS = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];
const SUITS = ['Dots', 'Bamboo', 'Characters'];
export const WINDS = ['East', 'South', 'West', 'North'];
const DRAGONS = ['Red', 'Green', 'White'];
export function tileName(k) {
  if (k < 27) return `${numOf(k)} ${SUITS[suitOf(k)]}`;
  if (k < 31) return `${WINDS[k - 27]} Wind`;
  return `${DRAGONS[k - 31]} Dragon`;
}

function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
const seated = s => s.players.filter(p => p.seat);
export const sortTiles = ids => ids.slice().sort((a, b) => a - b);
function counts(ids) { const c = new Array(34).fill(0); for (const id of ids) c[kindOf(id)]++; return c; }

/* ---------------- what a hand is worth ---------------- */

// How many tiles short of ready ("shanten"): -1 means the hand is complete. `sets` is how many melds are
// already laid down. Takes the best of the normal shape, seven pairs and the thirteen orphans.
export function shanten(c, sets) {
  let best = 8;
  const dfs = (i, m, t, p) => {
    while (i < 34 && !c[i]) i++;
    if (i === 34) { best = Math.min(best, 8 - 2 * m - Math.min(t, 4 - m) - p); return; }
    if (c[i] >= 3) { c[i] -= 3; dfs(i, m + 1, t, p); c[i] += 3; }
    const sq = i < 27 && i % 9 <= 6;
    if (sq && c[i + 1] && c[i + 2]) { c[i]--; c[i + 1]--; c[i + 2]--; dfs(i, m + 1, t, p); c[i]++; c[i + 1]++; c[i + 2]++; }
    if (c[i] >= 2) {
      c[i] -= 2;
      if (!p) dfs(i, m, t, 1);
      if (m + t < 4) dfs(i, m, t + 1, p);
      c[i] += 2;
    }
    if (m + t < 4 && i < 27) {
      if (i % 9 <= 7 && c[i + 1]) { c[i]--; c[i + 1]--; dfs(i, m, t + 1, p); c[i]++; c[i + 1]++; }
      if (i % 9 <= 6 && c[i + 2]) { c[i]--; c[i + 2]--; dfs(i, m, t + 1, p); c[i]++; c[i + 2]++; }
    }
    c[i]--; dfs(i, m, t, p); c[i]++;
  };
  dfs(0, sets, 0, 0);
  if (!sets) {
    let pairs = 0, kinds = 0, orph = 0, orphPair = 0;
    for (let k = 0; k < 34; k++) { if (c[k]) kinds++; if (c[k] >= 2) pairs++; }
    for (const k of ORPHANS) { if (c[k]) orph++; if (c[k] >= 2) orphPair = 1; }
    best = Math.min(best, 6 - pairs + Math.max(0, 7 - kinds), 13 - orph - orphPair);
  }
  return best;
}

// Every way to split the concealed tiles into sets and one pair: [{ pair, sets: [{ t: 'pung'|'chow', k }] }]
function splits(c) {
  const out = [];
  const setsOnly = (acc, pair) => {
    let i = 0; while (i < 34 && !c[i]) i++;
    if (i === 34) { out.push({ pair, sets: acc.slice() }); return; }
    if (c[i] >= 3) { c[i] -= 3; acc.push({ t: 'pung', k: i }); setsOnly(acc, pair); acc.pop(); c[i] += 3; }
    if (i < 27 && i % 9 <= 6 && c[i + 1] && c[i + 2]) {
      c[i]--; c[i + 1]--; c[i + 2]--; acc.push({ t: 'chow', k: i }); setsOnly(acc, pair); acc.pop(); c[i]++; c[i + 1]++; c[i + 2]++;
    }
  };
  for (let k = 0; k < 34; k++) if (c[k] >= 2) { c[k] -= 2; setsOnly([], k); c[k] += 2; }
  return out;
}

const meldKind = m => kindOf(m.t[0]);
const meldIsRun = m => m.k === 'chow';

// The faan this hand would score, or null if it isn't a winning hand. ctx: { self, kongDraw, lastTile,
// seat (0-3), wind (0-3, the prevailing wind) }. Returns { faan, items: [[name, faan], ...] }.
export function value(concealed, melds, ctx) {
  const c = counts(concealed);
  const open = melds.filter(m => !m.conc).length;
  const all = counts([...concealed, ...melds.flatMap(m => m.t)]);
  const usedKinds = [...all.keys()].filter(k => all[k]);
  const suits = new Set(usedKinds.filter(k => k < 27).map(suitOf)), honors = usedKinds.some(isHonor);
  const base = [];
  if (ctx.self) base.push(['Self-drawn', 1]);
  if (!open) base.push(['Concealed hand', 1]);
  if (ctx.kongDraw) base.push(['Win on a kong tile', 1]);
  if (ctx.lastTile) base.push(['Last tile of the wall', 1]);
  const flush = suits.size === 1 && !honors ? ['Full flush', 7] : suits.size === 1 && honors ? ['Half flush', 3] : null;
  let best = null;
  const take = (items, limit) => {
    const faan = limit ? 13 : Math.min(13, items.reduce((n, x) => n + x[1], 0));
    if (!best || faan > best.faan) best = { faan, items: limit ? [limit] : items.length ? items : [['Chicken hand', 0]] };
  };
  // the thirteen orphans and seven pairs (only with nothing laid down)
  if (!melds.length && concealed.length === 14) {
    if (ORPHANS.every(k => c[k]) && ORPHANS.reduce((n, k) => n + c[k], 0) === 14) take([], ['Thirteen orphans', 13]);
    if (c.filter(n => n === 2).length === 7) {
      if (usedKinds.every(isHonor)) take([], ['All honors', 13]);
      else take([...base, ['Seven pairs', 4], ...(flush ? [flush] : [])]);
    }
  }
  for (const sp of splits(c)) {
    const sets = [...sp.sets.map(x => ({ run: x.t === 'chow', k: x.k, conc: true })),
      ...melds.map(m => ({ run: meldIsRun(m), k: meldKind(m), conc: !!m.conc }))];
    if (sets.length !== 4) continue;
    const pungs = sets.filter(x => !x.run), runs = sets.filter(x => x.run);
    const dragonP = pungs.filter(x => x.k >= 31).length, windP = pungs.filter(x => x.k >= 27 && x.k <= 30).length;
    // limit hands
    if (usedKinds.every(isHonor)) { take([], ['All honors', 13]); continue; }
    if (usedKinds.every(isTerminal)) { take([], ['All terminals', 13]); continue; }
    if (windP === 4) { take([], ['Big four winds', 13]); continue; }
    if (windP === 3 && sp.pair >= 27 && sp.pair <= 30) { take([], ['Small four winds', 13]); continue; }
    // four concealed pungs: a pung finished by someone else's discard isn't concealed
    const concP = pungs.filter(x => x.conc).length;
    if (pungs.length === 4 && concP === 4 && (ctx.self || !sp.sets.some(x => x.t === 'pung' && x.k === ctx.winK))) { take([], ['Four concealed pungs', 13]); continue; }
    const items = base.slice();
    if (dragonP === 3) items.push(['Big three dragons', 8]);
    else if (dragonP === 2 && sp.pair >= 31) items.push(['Small three dragons', 5]);
    else for (const x of pungs) if (x.k >= 31) items.push([`${DRAGONS[x.k - 31]} Dragon pung`, 1]);
    for (const x of pungs) {
      if (x.k === 27 + ctx.seat) items.push(['Seat wind', 1]);
      if (x.k === 27 + ctx.wind) items.push(['Prevailing wind', 1]);
    }
    if (pungs.length === 4) items.push(['All pungs', 3]);
    const pairScores = sp.pair >= 31 || sp.pair === 27 + ctx.seat || sp.pair === 27 + ctx.wind;
    if (runs.length === 4 && !pairScores) items.push(['All chows', 1]);
    if (flush) items.push(flush);
    take(items);
  }
  return best;
}

// Can this player win with these tiles, and is it worth enough?
function winValue(h, room, p, concealed, extra) {
  const c = counts(concealed);
  const melds = h.melds[p.pid];
  if (shanten(c, melds.length) !== -1) return null;
  const seats = seated(room.s), i = seats.findIndex(q => q.pid === p.pid);
  const v = value(concealed, melds, { ...extra, seat: (i - h.dealer + 4) % 4, wind: h.wind });
  return v && v.faan >= (+h.cfg.min || 0) ? v : null;
}

/* ---------------- the referee ---------------- */

export const MAHJONG = {
  start(room, seats, cfg) {
    const s = room.s;
    s.mj = { cfg, scores: {}, handNo: 0, dealer: 0, wind: 0, why: null };
    for (const q of seats) s.mj.scores[q.pid] = 0;
    deal(room);
    room.note(`Mahjong! ${cfg.hands} hands; the highest score wins.`);
  },

  act(room, p, m) {
    const s = room.s, h = s.mj;
    if (!h || !p.seat) return;
    if (h.stage === 'claim') {
      if (!h.opts[p.pid] || h.ans[p.pid]) return;
      const o = h.opts[p.pid];
      if (m.a === 'pass') h.ans[p.pid] = { a: 'pass' };
      else if (m.a === 'win' && o.win) h.ans[p.pid] = { a: 'win' };
      else if (m.a === 'pung' && o.pung) h.ans[p.pid] = { a: 'pung' };
      else if (m.a === 'kong' && o.kong) h.ans[p.pid] = { a: 'kong' };
      else if (m.a === 'chow' && o.chows[Math.floor(+m.i)]) h.ans[p.pid] = { a: 'chow', i: Math.floor(+m.i) };
      else return;
      return settleClaims(room, false);
    }
    if (h.stage !== 'turn' || s.turn !== p.pid) return;
    if (m.a === 'discard') {
      const id = Math.floor(+m.id);
      if (!p.hand.includes(id)) return;
      return discard(room, p, id);
    }
    if (m.a === 'win') {
      const v = winValue(h, room, p, p.hand, { self: true, kongDraw: h.kd, lastTile: !h.wall.length });
      if (!v) return;
      return win(room, p, null, v);
    }
    if (m.a === 'kong') {
      const k = Math.floor(+m.k);
      if (!kongsOf(h, p).includes(k)) return;
      return selfKong(room, p, k);
    }
  },

  auto(s) {
    const h = s.mj;
    if (!h || s.phase !== 'play') return null;
    if (h.stage === 'scored' || h.stage === 'drawn') return { key: 'next:' + h.handNo, ms: h.stage === 'scored' ? 11000 : 6000 };
    if (h.stage === 'claim') {
      const cpu = Object.keys(h.opts).find(pid => !h.ans[pid] && (s.players.find(q => q.pid === pid) || {}).cpu);
      if (cpu) return { key: 'cpuclaim:' + s.turnNo + ':' + cpu, ms: 500 + Math.random() * 500 };
      return { key: 'claimend:' + s.turnNo, ms: Math.max(0, h.clEnd - Date.now()) };
    }
    const p = s.players.find(q => q.pid === s.turn);
    return p && p.cpu ? { key: 'cpu:' + s.turnNo, ms: 900 + Math.random() * 700 } : null;
  },
  run(room, key) {
    const s = room.s, h = s.mj, t = MAHJONG.auto(s);
    if (!t || t.key !== key) return;
    if (h.stage === 'scored' || h.stage === 'drawn') return nextHand(room);
    if (key.startsWith('cpuclaim:')) {
      const pid = key.split(':')[2], p = room.player(pid);
      h.ans[pid] = cpuClaim(h, room, p);
      return settleClaims(room, false);
    }
    if (key.startsWith('claimend:')) return settleClaims(room, true);
    cpuTurn(room, room.player(s.turn));
  },
  // someone is away: play their turn for them (and pass on any claim)
  skip(room, cur) {
    const s = room.s, h = s.mj;
    if (!h) return;
    if (h.stage === 'claim') return settleClaims(room, true);
    if (h.stage === 'turn' && cur) cpuTurn(room, cur, 'medium');
  },
  end(room) { if (room.s.mj) { room.s.mj.why = 'The host ended the game'; room.s.mj.ended = true; } room.finish(null); },
};

function deal(room) {
  const s = room.s, h = s.mj, seats = seated(s);
  const wall = shuffle(Array.from({ length: 136 }, (_, i) => i));
  for (const q of seats) { q.hand = sortTiles(wall.splice(0, 13)); }
  Object.assign(h, {
    wall, stage: 'turn', melds: {}, ponds: {}, last: null, drew: null, kd: false, opts: {}, ans: {}, clEnd: 0, clMs: 0,
    win: null, handPts: null, wind: Math.floor(h.handNo / 4) % 4,
  });
  for (const q of seats) { h.melds[q.pid] = []; h.ponds[q.pid] = []; }
  const first = seats[h.dealer % seats.length];
  s.turn = first.pid;
  draw(room, first, false);
  s.turnNo++;
  room.push();
}

// The player whose turn it is takes a tile: from the front of the wall, or (after a kong) from the back.
function draw(room, p, kong) {
  const h = room.s.mj;
  if (!h.wall.length) return wallEmpty(room);
  const id = kong ? h.wall.pop() : h.wall.shift();
  p.hand = sortTiles([...p.hand, id]);
  h.drew = id; h.kd = kong; h.stage = 'turn';
  return true;
}

function wallEmpty(room) {
  const s = room.s, h = s.mj;
  h.stage = 'drawn'; s.turn = null; h.drew = null;
  room.note('The wall is empty: nobody wins this hand');
  s.turnNo++;
  return false;
}

// The kongs this player could declare on their own turn: four alike in hand, or the fourth tile of a pung
// they laid down.
export function kongsOf(h, p) {
  const c = counts(p.hand), out = [];
  for (let k = 0; k < 34; k++) if (c[k] === 4) out.push(k);
  for (const m of h.melds[p.pid] || []) if (m.k === 'pung' && c[meldKind(m)]) out.push(meldKind(m));
  return out;
}

function selfKong(room, p, k) {
  const s = room.s, h = s.mj;
  const pung = h.melds[p.pid].find(m => m.k === 'pung' && meldKind(m) === k);
  const mine = p.hand.filter(id => kindOf(id) === k);
  p.hand = p.hand.filter(id => kindOf(id) !== k);
  if (pung) { pung.k = 'kong'; pung.t.push(...mine); }
  else h.melds[p.pid].push({ k: 'kong', t: mine, conc: true });
  room.note(`${p.name} made a kong of ${tileName(k)}s`);
  s.ann = { pid: p.pid, name: p.name, rc: p.rc, kind: 'mj', text: `${p.name} made a kong of ${tileName(k)}s`, sub: 'Kong!', mj: { w: 'kong', k }, k: s.v + 1 };
  s.turnNo++;
  if (draw(room, p, true) === false) return room.push();
  room.push();
}

function discard(room, p, id) {
  const s = room.s, h = s.mj, seats = seated(s);
  p.hand.splice(p.hand.indexOf(id), 1);
  h.ponds[p.pid].push(id);
  h.last = { pid: p.pid, id, n: (h.last ? h.last.n : 0) + 1 };
  h.drew = null; h.kd = false;
  s.turnNo++;
  // who could claim it
  const k = kindOf(id), di = seats.indexOf(p);
  h.opts = {}; h.ans = {};
  for (let j = 1; j < seats.length; j++) {
    const q = seats[(di + j) % seats.length], c = counts(q.hand), o = { win: false, pung: c[k] >= 2, kong: c[k] >= 3, chows: [] };
    o.win = !!winValue(h, room, q, [...q.hand, id], { self: false, lastTile: !h.wall.length, winK: k });
    if (j === 1 && k < 27) {
      const n = k % 9;
      for (const [a, b] of [[-2, -1], [-1, 1], [1, 2]]) {
        if (n + a < 0 || n + b > 8) continue;
        if (c[k + a] && c[k + b]) o.chows.push([k + a, k + b]);
      }
    }
    if (!h.wall.length) { o.pung = o.kong = false; o.chows = []; }   // the last discard can only be won on
    if (o.win || o.pung || o.kong || o.chows.length) h.opts[q.pid] = o;
  }
  if (!Object.keys(h.opts).length) return nextTurn(room, p);
  h.stage = 'claim'; s.turn = null;
  h.clMs = (+h.cfg.claim || 10) * 1000; h.clEnd = Date.now() + h.clMs;
  room.push();
}

function nextTurn(room, from) {
  const s = room.s, h = s.mj, seats = seated(s);
  if (!h.wall.length) { wallEmpty(room); return room.push(); }
  const nx = seats[(seats.indexOf(from) + 1) % seats.length];
  s.turn = nx.pid; h.opts = {}; h.ans = {};
  draw(room, nx, false);
  s.turnNo++;
  room.push();
}

// Everyone who could claim has answered (or time ran out): the best claim takes the tile.
function settleClaims(room, timeUp) {
  const s = room.s, h = s.mj, seats = seated(s);
  if (h.stage !== 'claim') return;
  const pids = Object.keys(h.opts);
  if (!timeUp && pids.some(pid => !h.ans[pid])) return room.push();
  const from = room.player(h.last.pid), di = seats.indexOf(from);
  const order = [1, 2, 3].map(j => seats[(di + j) % seats.length]).filter(q => q && h.ans[q.pid] && h.ans[q.pid].a !== 'pass');
  const pick = order.find(q => h.ans[q.pid].a === 'win') || order.find(q => ['pung', 'kong'].includes(h.ans[q.pid].a)) || order.find(q => h.ans[q.pid].a === 'chow');
  const id = h.last.id, k = kindOf(id);
  const ans = pick && h.ans[pick.pid];
  h.opts = {}; h.ans = {};
  if (!pick) return nextTurn(room, from);
  h.ponds[from.pid].pop();
  s.turnNo++;
  if (ans.a === 'win') {
    const v = winValue(h, room, pick, [...pick.hand, id], { self: false, lastTile: !h.wall.length, winK: k });
    pick.hand = sortTiles([...pick.hand, id]);
    return win(room, pick, from, v);
  }
  let take;
  if (ans.a === 'chow') {
    const [a, b] = optChow(pick, k, ans.i);
    take = [pick.hand.find(x => kindOf(x) === a), pick.hand.find(x => kindOf(x) === b)];
  } else take = pick.hand.filter(x => kindOf(x) === k).slice(0, ans.a === 'kong' ? 3 : 2);
  pick.hand = pick.hand.filter(x => !take.includes(x));
  const t = ans.a === 'chow' ? sortTiles([...take, id]) : [...take, id];
  h.melds[pick.pid].push({ k: ans.a, t, from: from.pid });
  const word = { chow: 'Chow', pung: 'Pung', kong: 'Kong' }[ans.a];
  room.note(`${pick.name} took ${from.name}'s ${tileName(k)}: ${word}!`);
  s.ann = { pid: pick.pid, name: pick.name, rc: pick.rc, kind: 'mj', text: `${pick.name} took ${from.name}'s ${tileName(k)}`, sub: word + '!', mj: { w: ans.a, k, from: from.name }, k: s.v + 1 };
  s.turn = pick.pid;
  h.stage = 'turn'; h.drew = null; h.kd = false;
  if (ans.a === 'kong' && draw(room, pick, true) === false) return room.push();
  room.push();
}
function optChow(p, k, i) {
  const c = counts(p.hand), n = k % 9, out = [];
  for (const [a, b] of [[-2, -1], [-1, 1], [1, 2]]) if (n + a >= 0 && n + b <= 8 && c[k + a] && c[k + b]) out.push([k + a, k + b]);
  return out[i] || out[0];
}

function win(room, p, from, v) {
  const s = room.s, h = s.mj;
  const pts = Math.max(1, v.faan);
  h.scores[p.pid] = (h.scores[p.pid] || 0) + pts;
  h.win = { pid: p.pid, from: from ? from.pid : null, faan: v.faan, items: v.items, pts, hand: sortTiles(p.hand) };
  h.stage = 'scored'; s.turn = null; h.drew = null;
  room.note(`${p.name} wins the hand${from ? ` on ${from.name}'s discard` : ', self-drawn'}: ${v.faan} faan`);
  s.ann = { pid: p.pid, name: p.name, rc: p.rc, kind: 'mj', text: `${p.name} wins the hand`, sub: 'Mahjong!', mj: { w: 'win' }, k: s.v + 1 };
  s.turnNo++;
  room.push();
}

function nextHand(room) {
  const s = room.s, h = s.mj, seats = seated(s);
  h.handNo++;
  if (h.handNo >= (+h.cfg.hands || 4)) {
    const order = seats.slice().sort((a, b) => h.scores[b.pid] - h.scores[a.pid]);
    h.why = 'Final scores: ' + order.map(q => `${q.name} ${h.scores[q.pid]}`).join(', ');
    h.final = order.map(q => [q.name, h.scores[q.pid]]);   // for the screens that say it in Cantonese
    const tie = order.length > 1 && h.scores[order[0].pid] === h.scores[order[1].pid];
    return room.finish(tie ? null : order[0]);
  }
  h.dealer = (h.dealer + 1) % seats.length;
  deal(room);
}

/* ---------------- computer players ---------------- */

// The tile to let go: the one that leaves the hand closest to ready. Harder players then keep the most tiles
// that would help; easier ones throw away lonely honors and ends first, or sometimes just anything.
export function cpuDiscard(hand, sets, level) {
  if (level === 'easy' && Math.random() < 0.35) return hand[Math.floor(Math.random() * hand.length)];
  const c = counts(hand), kinds = [...new Set(hand.map(kindOf))];
  let best = null;
  for (const k of kinds) {
    c[k]--;
    const sh = shanten(c, sets);
    let score = -sh * 1000;
    if (level === 'hard') {
      let n = 0;
      for (let x = 0; x < 34; x++) { if (c[x] >= 4) continue; c[x]++; if (shanten(c, sets) < sh) n += 4 - c[x] + 1; c[x]--; }
      score += n * 3;
    }
    // a lonely honor or end tile is the least useful
    const near = d => (k < 27 && (k % 9) + d >= 0 && (k % 9) + d <= 8 ? c[k + d] : 0);
    const lonely = c[k] === 0 && !near(-1) && !near(1) && !near(-2) && !near(2);
    score += (lonely ? 20 : 0) + (isHonor(k) ? 6 : isTerminal(k) ? 4 : (k % 9 === 1 || k % 9 === 7) ? 2 : 0);
    c[k]++;
    if (!best || score > best.score) best = { k, score };
  }
  return hand.find(id => kindOf(id) === best.k);
}

function bestAfter(hand, sets) {
  const c = counts(hand);
  let best = 9;
  for (const k of new Set(hand.map(kindOf))) { c[k]--; best = Math.min(best, shanten(c, sets)); c[k]++; }
  return best;
}

function cpuClaim(h, room, p) {
  const o = h.opts[p.pid], lvl = p.cpu || 'medium';
  if (!o) return { a: 'pass' };
  if (o.win) return { a: 'win' };
  const id = h.last.id, k = kindOf(id), sets = h.melds[p.pid].length;
  const now = shanten(counts(p.hand), sets);
  const better = take => bestAfter(p.hand.filter(x => !take.includes(x)), sets + 1) < now;
  if (o.kong && lvl !== 'easy') return { a: 'kong' };
  if (o.pung) {
    const two = p.hand.filter(x => kindOf(x) === k).slice(0, 2);
    const scoring = k >= 31 || k === 27 + h.wind || k === 27 + (seated(room.s).indexOf(p) - h.dealer + 4) % 4;
    if (better(two) && (lvl !== 'easy' || Math.random() < 0.6)) return { a: 'pung' };
    if (scoring && lvl === 'easy') return { a: 'pung' };
  }
  for (let i = 0; i < o.chows.length; i++) {
    const [a, b] = o.chows[i];
    const take = [p.hand.find(x => kindOf(x) === a), p.hand.find(x => kindOf(x) === b)];
    if (better(take) && (lvl === 'easy' ? Math.random() < 0.4 : lvl === 'hard' || now <= 2)) return { a: 'chow', i };
  }
  return { a: 'pass' };
}

function cpuTurn(room, p, level) {
  const h = room.s.mj, lvl = level || p.cpu || 'medium';
  const v = winValue(h, room, p, p.hand, { self: true, kongDraw: h.kd, lastTile: !h.wall.length });
  if (v) return win(room, p, null, v);
  const kongs = kongsOf(h, p);
  if (kongs.length && lvl !== 'easy' && h.wall.length) return selfKong(room, p, kongs[0]);
  discard(room, p, cpuDiscard(p.hand, h.melds[p.pid].length, lvl));
}

// For the screens: could this player win right now on the tile they drew?
export function selfWin(s, p) {
  const h = s.mj;
  if (!h || h.stage !== 'turn' || s.turn !== p.pid) return null;
  return winValue(h, { s }, p, p.hand, { self: true, kongDraw: h.kd, lastTile: !h.wall.length });
}

// For the Tutor (mjview.js): what a good player would do now, and why. On my turn: the tile to throw away,
// whether it is a lonely tile, how far the hand is from ready afterwards, and the tiles that would then win.
// When I may claim a tile: whether to take it. Otherwise: how my hand stands.
export function advise(s, p) {
  const h = s.mj;
  if (!h || !p || !p.seat || !Array.isArray(p.hand)) return null;
  const sets = (h.melds[p.pid] || []).length;
  const waitsOf = hand => {
    const c = counts(hand), out = [];
    for (let k = 0; k < 34; k++) { if (c[k] >= 4) continue; c[k]++; if (shanten(c, sets) === -1) out.push(k); c[k]--; }
    return out;
  };
  if (h.stage === 'turn' && s.turn === p.pid) {
    if (selfWin(s, p)) return { kind: 'win' };
    const id = cpuDiscard(p.hand, sets, 'hard'), k = kindOf(id);
    const rest = p.hand.filter(x => x !== id), c = counts(rest);
    const near = d => (k < 27 && (k % 9) + d >= 0 && (k % 9) + d <= 8 ? c[k + d] : 0);
    const lonely = !c[k] && !near(-1) && !near(1) && !near(-2) && !near(2);
    const after = shanten(c, sets);
    return { kind: 'discard', id, lonely, honor: isHonor(k), after, waits: after === 0 ? waitsOf(rest) : [] };
  }
  if (h.stage === 'claim' && h.opts[p.pid] && !h.ans[p.pid]) return { kind: 'claim', ans: cpuClaim(h, { s }, { ...p, cpu: 'hard' }) };
  if (h.stage === 'turn' || h.stage === 'claim') {
    const now = shanten(counts(p.hand), sets);
    return { kind: 'status', now, waits: now === 0 ? waitsOf(p.hand) : [] };
  }
  return null;
}
