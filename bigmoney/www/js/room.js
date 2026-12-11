// The casino floor's referee. One copy runs for a room, in the browser of whoever is hosting.
// It never touches the page: connections are plain objects with send(), so it also runs in Node for tests.
import { newDeck, bjTotal, bjCanSplit, perfectPairs, twentyOneThree, evalHand, handName, handCat } from './cards.js';

const now = () => Date.now();
const BOTS = ['Lucky Lou', 'Diamond Dee', 'Big Tony', 'River Rae', 'All-In Al', 'Chip Charlie', 'Queenie', 'Slow Roll Sal'];
const BJ_DECKS = 6, BJ_TURN = 20000;
const bjHand = (cards, bet) => ({ cards, bet, st: 'play', dbl: false, split: false, aces: false, res: '', win: 0 });
const bjSeat = p => ({ pid: p.pid || p.id, name: p.name, bet: 0, pp: 0, t3: 0, ins: -1, hands: [], st: 'wait', win: 0, net: 0, side: [] });
// 1v1: everyone gets the same random loadout; damage is checked against these caps (a headshot is x1.6, shotgun pellets add up)
const PVP_GUNS = ['ar', 'smg', 'shotgun', 'rifle'], PVP_MAPS = 2, PVP_HP = 100, PVP_COUNT = 3500, PVP_TIME = 90000;
const PVP_MAX = { pistol: 40, smg: 30, ar: 40, shotgun: 210, rifle: 160, nade: 130, rpg: 140 };
const BOOM = { nade: 1, rpg: 1 };   // explosives can hurt the one who set them off
const num = (a, n = 3) => Array.isArray(a) && a.length === n && a.every(v => Number.isFinite(+v) && Math.abs(+v) < 1e4) ? a.map(v => +(+v).toFixed(2)) : null;
const clean = (s, n) => String(s || '').replace(/[<>\n\r]/g, '').trim().slice(0, n);

export class Room {
  constructor(cfg) {
    this.P = new Map();
    this.n = 1;
    this.bj = {};
    this.pk = {};
    for (const c of cfg.bj) this.bj[c.id] = { id: c.id, min: c.min, max: c.max, seats: Array(c.seats).fill(null), dealer: [], hole: true, phase: 'bet', turn: -1, hand: 0, dl: 0, deck: newDeck(BJ_DECKS), round: 0, shuffled: 0, msg: '' };
    for (const c of cfg.pk) this.pk[c.id] = { id: c.id, sb: c.sb, bb: c.bb, min: c.min, max: c.max, seats: Array(c.seats).fill(null), board: [], pot: 0, btn: -1, turn: -1, phase: 'idle', cur: 0, minR: c.bb, dl: 0, deck: [], msg: '', auto: false, reveal: false, botAt: 0 };
    this.pvp = { q: [], m: null, rec: {}, pref: {} };   // pref: the map each person in line asked for, -1 = any
    this.lastPos = 0;
    this.lastPing = 0;
    this.iv = setInterval(() => this.tick(), 100);
  }

  close() { clearInterval(this.iv); }

  // ---------------------------------------------------------------- people
  add(conn) {
    const p = { id: 'p' + this.n++, conn, name: 'Guest', look: null, x: 0, y: 0, z: 15, r: 0, a: 0, in: false, seat: null, seen: now(), hp: 100, dead: false, hurtAt: 0, hitAt: {} };
    this.P.set(p.id, p);
    conn.onmsg = m => { p.seen = now(); try { this.onMsg(p, m); } catch (e) { console.error('room', e); } };
    conn.onclose = () => this.drop(p);
    return p;
  }

  drop(p) {
    if (!this.P.has(p.id)) return;
    this.P.delete(p.id);
    if (p.seat) {
      if (p.seat.k === 'bj') this.bjLeave(this.bj[p.seat.tb], p.seat.i);
      else this.pkLeave(this.pk[p.seat.tb], p.seat.i);
    }
    this.pvp.q = this.pvp.q.filter(id => id !== p.id);
    const m = this.pvp.m;
    if (m && (m.a === p.id || m.b === p.id)) this.pvpEnd(m.a === p.id ? m.b : m.a, p.id, 'left');
    else this.pvpPub();
    if (p.in) this.bcast({ t: 'left', id: p.id });
  }

  send(pid, m) { const p = this.P.get(pid); if (p) try { p.conn.send(m); } catch (e) { /* gone */ } }
  bcast(m, except) { for (const p of this.P.values()) if (p.in && p.id !== except) try { p.conn.send(m); } catch (e) { /* gone */ } }
  pay(pid, amt, why) { if (amt) this.send(pid, { t: 'pay', amt, why }); }
  pub(p) { return { id: p.id, name: p.name, look: p.look, x: p.x, y: p.y, z: p.z, r: p.r, a: p.a }; }

  onMsg(p, m) {
    if (!m || typeof m !== 'object') return;
    if (m.t === 'hello') {
      p.name = clean(m.name, 16) || 'Guest';
      p.look = m.look || null;
      const first = !p.in;
      p.in = true;
      p.conn.send({ t: 'welcome', id: p.id, players: [...this.P.values()].filter(o => o.in && o !== p).map(o => this.pub(o)),
        bj: Object.values(this.bj).map(t => this.bjPub(t)), pk: Object.values(this.pk).map(t => this.pkPub(t)) });
      if (first) this.bcast({ t: 'join', p: this.pub(p) }, p.id);
      return;
    }
    if (!p.in) return;
    switch (m.t) {
      case 'pos': p.x = +m.x || 0; p.y = +m.y || 0; p.z = +m.z || 0; p.r = +m.r || 0; p.a = m.a | 0; break;
      case 'look': p.look = m.look; if (m.name) p.name = clean(m.name, 16) || p.name; this.bcast({ t: 'pl', id: p.id, name: p.name, look: p.look }, p.id); break;
      case 'chat': { const s = clean(m.m, 140); if (s) this.bcast({ t: 'chat', id: p.id, name: p.name, m: s }); break; }
      case 'ev': this.bcast({ t: 'ev', id: p.id, name: p.name, k: clean(m.k, 20), v: m.v }, p.id); break;
      case 'round': for (const o of this.P.values()) if (o.in && o !== p) this.pay(o.id, 25, 'round'); this.bcast({ t: 'ev', id: p.id, name: p.name, k: 'round' }); break;
      case 'bj': this.bjMsg(p, m); break;
      case 'pk': this.pkMsg(p, m); break;
      case 'pvp': this.pvpMsg(p, m); break;
      case 'hp': this.hpMsg(p, m); break;
    }
  }

  // ---------------------------------------------------------------- 1v1
  pvpPub(to) {
    const name = id => (this.P.get(id) || {}).name || '?', m = this.pvp.m;
    const top = Object.entries(this.pvp.rec).sort((a, b) => b[1].w - a[1].w).slice(0, 5).map(([n, r]) => [n, r.w, r.l]);
    const msg = { t: 'pvps', q: this.pvp.q.map(id => [id, name(id), this.pvp.pref[id] ?? -1]),
      m: m && { a: m.a, b: m.b, an: name(m.a), bn: name(m.b), hp: m.hp, map: m.map, gun: m.gun, phase: m.phase }, top };
    if (to) this.send(to, msg); else this.bcast(msg);
  }
  pvpMsg(p, m) {
    const P = this.pvp, M = P.m, fighter = M && (M.a === p.id || M.b === p.id);
    switch (m.a) {
      case 'join': {
        const mp = Number.isInteger(m.map) && m.map >= 0 && m.map < PVP_MAPS ? m.map : -1;
        P.pref[p.id] = mp;
        if (!P.q.includes(p.id) && !fighter) P.q.push(p.id);
        this.pvpPub(); break;
      }
      case 'leave': P.q = P.q.filter(id => id !== p.id); this.pvpPub(); break;
      case 'state': this.pvpPub(p.id); break;
      case 'shot': if (fighter) for (const o of this.P.values()) if (o.in && o.id !== p.id && (o.id === M.a || o.id === M.b || o.watch)) this.send(o.id, { t: 'pvpshot', id: p.id, g: clean(m.g, 8) }); break;
      case 'watch': p.watch = !!m.on; break;
      case 'hit': {
        if (!fighter || M.phase !== 'fight') return;
        const self = m.to === p.id && BOOM[m.g], tgt = self ? p.id : M.a === p.id ? M.b : M.a, cap = PVP_MAX[m.g] || 0, t = now(), key = p.id + '>' + tgt;
        if (m.to !== tgt || !cap || t - (M.last[key] || 0) < 55) return;
        M.last[key] = t;
        const dmg = Math.max(0, Math.min(cap, Math.round(+m.dmg || 0)));
        if (!dmg) return;
        M.hp[tgt] = Math.max(0, M.hp[tgt] - dmg);
        this.send(tgt, { t: 'pvph', from: p.id, dmg, hp: M.hp[tgt], head: !!m.head });
        if (!self) this.send(p.id, { t: 'pvphm', hp: M.hp[tgt], dmg, head: !!m.head, kill: M.hp[tgt] <= 0 });
        if (M.hp[tgt] <= 0) this.pvpEnd(self ? (M.a === p.id ? M.b : M.a) : p.id, tgt, self ? 'self' : 'kill'); else this.pvpPub();
        break;
      }
    }
  }
  // Health everywhere else. Anyone can shoot anyone who isn't in the 1v1; the room keeps the score, so nobody heals themselves.
  hpMsg(p, m) {
    const M = this.pvp.m, fighting = id => !!M && (M.a === id || M.b === id), t = now();
    switch (m.a) {
      case 'hit': {
        const tgt = this.P.get(m.to), cap = PVP_MAX[m.g] || 0;
        if (!tgt || !tgt.in || tgt.dead || p.dead || !cap || fighting(p.id) || fighting(tgt.id)) return;
        if (tgt === p && !BOOM[m.g]) return;
        if (t - (p.hitAt[tgt.id] || 0) < 55) return;
        p.hitAt[tgt.id] = t;
        const dmg = Math.max(0, Math.min(cap, Math.round(+m.dmg || 0)));
        if (!dmg) return;
        tgt.hp = Math.max(0, tgt.hp - dmg); tgt.hurtAt = t;
        const g = clean(m.g, 8);
        this.send(tgt.id, { t: 'hurt', from: p.id, fromName: p.name, dmg, hp: tgt.hp, head: !!m.head, g });
        if (tgt !== p) this.send(p.id, { t: 'hitm', hp: tgt.hp, dmg, head: !!m.head, kill: tgt.hp <= 0 });
        if (tgt.hp <= 0) { tgt.dead = true; this.bcast({ t: 'kill', k: p.name, v: tgt.name, g, self: tgt === p }); }
        break;
      }
      case 'respawn': if (p.dead) { p.dead = false; p.hp = 100; this.send(p.id, { t: 'hp', hp: 100 }); } break;
      case 'shot': this.bcast({ t: 'shot', id: p.id, g: clean(m.g, 8) }, p.id); break;
      case 'fx': {
        const at = num(m.p), v = num(m.v);
        if (at && v && (m.k === 'nade' || m.k === 'rpg')) this.bcast({ t: 'fx', id: p.id, k: m.k, p: at, v }, p.id);
        break;
      }
    }
  }
  hpTick(t) {
    // back to full slowly once nobody has hurt you for a few seconds
    if (t - (this.lastRegen || 0) < 500) return;
    this.lastRegen = t;
    for (const p of this.P.values()) if (p.in && !p.dead && p.hp < 100 && t - p.hurtAt > 6000) { p.hp = Math.min(100, p.hp + 8); this.send(p.id, { t: 'hp', hp: p.hp }); }
  }
  pvpTick(t) {
    const P = this.pvp;
    if (P.m) {
      if (P.m.phase === 'count' && t >= P.m.go) { P.m.phase = 'fight'; this.pvpPub(); }
      else if (P.m.phase === 'fight' && t >= P.m.go + PVP_TIME) {
        const { a, b, hp } = P.m;
        if (hp[a] === hp[b]) this.pvpEnd(null, null, 'time', [a, b]); else this.pvpEnd(hp[a] > hp[b] ? a : b, hp[a] > hp[b] ? b : a, 'time');
      }
      return;
    }
    // two people in line who aren't busy at a table: in they go
    const ready = P.q.filter(id => { const p = this.P.get(id); return p && p.in && !p.seat; });
    // the first pair (in line order) whose map choices agree; "any" goes with anything
    let a = null, b = null;
    for (let i = 0; i < ready.length && !a; i++) for (let j = i + 1; j < ready.length; j++) {
      const x = P.pref[ready[i]] ?? -1, y = P.pref[ready[j]] ?? -1;
      if (x < 0 || y < 0 || x === y) { a = ready[i]; b = ready[j]; break; }
    }
    if (!a) return;
    P.q = P.q.filter(id => id !== a && id !== b);
    const pa = P.pref[a] ?? -1, pb = P.pref[b] ?? -1;
    const gun = PVP_GUNS[(Math.random() * PVP_GUNS.length) | 0], map = pa >= 0 ? pa : pb >= 0 ? pb : (Math.random() * PVP_MAPS) | 0;
    P.m = { a, b, hp: { [a]: PVP_HP, [b]: PVP_HP }, gun, map, phase: 'count', go: t + PVP_COUNT, last: {} };
    const nm = id => this.P.get(id).name;
    this.send(a, { t: 'pvpgo', side: 0, map, gun, opp: b, oppName: nm(b), wait: PVP_COUNT, time: PVP_TIME });
    this.send(b, { t: 'pvpgo', side: 1, map, gun, opp: a, oppName: nm(a), wait: PVP_COUNT, time: PVP_TIME });
    this.bcast({ t: 'pvpres', k: 'start', a: nm(a), b: nm(b) });
    this.pvpPub();
  }
  pvpEnd(win, lose, why, draw) {
    const P = this.pvp, M = P.m;
    if (!M) return;
    P.m = null;
    const nm = id => (this.P.get(id) || {}).name || 'Someone';
    if (win) {
      const rw = P.rec[nm(win)] || (P.rec[nm(win)] = { w: 0, l: 0 }), rl = P.rec[nm(lose)] || (P.rec[nm(lose)] = { w: 0, l: 0 });
      rw.w++; rl.l++;
    }
    const msg = { t: 'pvpend', win, lose, why, wn: win && nm(win), ln: lose && nm(lose) };
    for (const id of [M.a, M.b]) this.send(id, msg);
    this.bcast({ t: 'pvpres', k: why, w: msg.wn, l: msg.ln, a: nm(M.a), b: nm(M.b) });
    this.pvpPub();
  }

  tick() {
    const t = now();
    if (t - this.lastPos >= 100 && this.P.size > 1) {
      this.lastPos = t;
      this.bcast({ t: 'ps', p: [...this.P.values()].filter(p => p.in).map(p => [p.id, p.x, p.y, p.z, p.r, p.a]) });
    }
    if (t - this.lastPing >= 2000) {
      this.lastPing = t;
      this.bcast({ t: 'ping' });
      for (const p of [...this.P.values()]) if (!p.conn.local && t - p.seen > 20000) this.drop(p);
    }
    for (const tb of Object.values(this.bj)) this.bjTick(tb, t);
    for (const tb of Object.values(this.pk)) this.pkTick(tb, t);
    this.pvpTick(t);
    this.hpTick(t);
  }

  // ---------------------------------------------------------------- blackjack
  // Six decks, cut card at three quarters. Dealer stands on all 17s and peeks for blackjack under an ace or a ten.
  // Double on any two cards (after splits too), split to four hands (split aces get one card), late surrender,
  // insurance 2:1, and two side bets paid on the deal: Perfect Pairs and 21+3.
  bjPub(t) {
    const hide = t.hole && t.dealer.length > 1;
    return { id: t.id, min: t.min, max: t.max, phase: t.phase, turn: t.turn, hand: t.hand, round: t.round, tl: t.dl ? Math.max(0, t.dl - now()) : 0,
      shoe: t.deck.length, shoeOf: BJ_DECKS * 52, shuffled: t.shuffled, msg: t.msg,
      dealer: hide ? [t.dealer[0], -1] : t.dealer.slice(),
      seats: t.seats.map(s => s && { pid: s.pid, name: s.name, bet: s.bet, pp: s.pp, t3: s.t3, ins: s.ins, st: s.st, win: s.win, net: s.net, side: s.side,
        hands: s.hands.map(h => ({ cards: h.cards.slice(), bet: h.bet, st: h.st, dbl: h.dbl, split: h.split, res: h.res, win: h.win })) }) };
  }
  bjSend(t) { this.bcast({ t: 'bjs', s: this.bjPub(t) }); }
  draw(t) { if (!t.deck.length) { t.deck = newDeck(BJ_DECKS); t.shuffled = t.round; } return t.deck.pop(); }

  bjMsg(p, m) {
    const t = this.bj[m.tb];
    if (!t) return;
    const si = t.seats.findIndex(s => s && s.pid === p.id), s = si >= 0 ? t.seats[si] : null;
    const h = s && t.phase === 'play' && t.turn === si ? s.hands[t.hand] : null;
    const side = v => Math.max(0, Math.min(Math.floor(t.max / 4), Math.floor(+v || 0)));
    switch (m.a) {
      case 'sit': {
        if (s || p.seat) return;
        let i = m.seat | 0;
        if (i < 0 || i >= t.seats.length || t.seats[i]) i = t.seats.findIndex(x => !x);
        if (i < 0) return this.send(p.id, { t: 'note', m: 'That table is full.' });
        t.seats[i] = bjSeat(p);
        p.seat = { k: 'bj', tb: t.id, i };
        break;
      }
      case 'leave': if (!s) return; this.bjLeave(t, si); return;
      case 'bet': {
        if (!s || t.phase !== 'bet' || s.bet > 0) return;
        const amt = Math.min(t.max, Math.max(t.min, Math.floor(+m.amt || 0))), pp = side(m.pp), t3 = side(m.t3);
        Object.assign(s, { bet: amt, pp, t3, st: 'ready' });
        this.pay(p.id, -(amt + pp + t3), 'bj');
        if (!t.dl) t.dl = now() + 12000;
        if (t.seats.every(x => !x || x.bet > 0)) t.dl = Math.min(t.dl, now() + 1200);
        break;
      }
      case 'unbet': {
        if (!s || t.phase !== 'bet' || !s.bet) return;
        this.pay(p.id, s.bet + s.pp + s.t3, 'bjback');
        Object.assign(s, { bet: 0, pp: 0, t3: 0, st: 'wait' });
        if (!t.seats.some(x => x && x.bet > 0)) t.dl = 0;
        break;
      }
      case 'ins': {
        if (!s || t.phase !== 'ins' || !s.hands.length || s.ins >= 0) return;
        s.ins = m.amt ? Math.floor(s.bet / 2) : 0;
        if (s.ins) this.pay(p.id, -s.ins, 'bj');
        if (t.seats.every(x => !x || !x.hands.length || x.ins >= 0)) t.dl = Math.min(t.dl, now() + 400);
        break;
      }
      case 'hit': {
        if (!h || h.st !== 'play') return;
        h.cards.push(this.draw(t));
        const v = bjTotal(h.cards).t;
        if (v > 21) { h.st = 'bust'; this.bjNext(t); } else if (v === 21) { h.st = 'stand'; this.bjNext(t); } else t.dl = now() + BJ_TURN;
        break;
      }
      case 'stand': if (!h || h.st !== 'play') return; h.st = 'stand'; this.bjNext(t); break;
      case 'double': {
        if (!h || h.st !== 'play' || h.cards.length !== 2 || h.aces) return;
        this.pay(p.id, -h.bet, 'bj');
        h.bet *= 2; h.dbl = true;
        h.cards.push(this.draw(t));
        h.st = bjTotal(h.cards).t > 21 ? 'bust' : 'stand';
        this.bjNext(t);
        break;
      }
      case 'split': {
        if (!h || h.st !== 'play' || !bjCanSplit(h.cards) || s.hands.length >= 4 || h.aces) return;
        this.pay(p.id, -h.bet, 'bj');
        const aces = h.cards[0] % 13 === 12;
        const nh = bjHand([h.cards.pop()], h.bet);
        h.split = nh.split = true;
        h.cards.push(this.draw(t)); nh.cards.push(this.draw(t));
        s.hands.splice(t.hand + 1, 0, nh);
        if (aces) { h.aces = nh.aces = true; h.st = nh.st = 'stand'; this.bjNext(t); break; }
        t.dl = now() + BJ_TURN;
        if (bjTotal(h.cards).t === 21) { h.st = 'stand'; this.bjNext(t); }
        break;
      }
      case 'surrender': {
        if (!h || h.st !== 'play' || h.cards.length !== 2 || s.hands.length !== 1) return;
        h.st = 'sur'; h.win = Math.floor(h.bet / 2);
        this.pay(p.id, h.win, 'bjwin');
        this.bjNext(t);
        break;
      }
      default: return;
    }
    this.bjSend(t);
  }

  bjLeave(t, i) {
    const s = t.seats[i];
    if (!s) return;
    const p = this.P.get(s.pid);
    if (p) p.seat = null;
    t.seats[i] = null;
    if (t.phase === 'bet') {
      if (s.bet > 0) this.pay(s.pid, s.bet + s.pp + s.t3, 'bjback');
      if (!t.seats.some(x => x && x.bet > 0)) t.dl = 0;
    } else if (t.phase === 'play' && t.turn === i) { t.hand = 99; this.bjNext(t); }
    this.bjSend(t);
  }

  bjDeal(t) {
    const live = t.seats.filter(s => s && s.bet > 0);
    if (!live.length) { t.dl = 0; return; }
    t.round++;
    if (t.deck.length < BJ_DECKS * 52 / 4) { t.deck = newDeck(BJ_DECKS); t.shuffled = t.round; }
    for (const s of live) { s.hands = [bjHand([], s.bet)]; s.ins = -1; s.st = 'in'; }
    // two rounds, the way a dealer pitches them: everyone, then the dealer
    t.dealer = [];
    for (let r = 0; r < 2; r++) { for (const s of live) s.hands[0].cards.push(this.draw(t)); t.dealer.push(this.draw(t)); }
    const up = t.dealer[0];
    for (const s of live) {
      const h = s.hands[0];
      if (bjTotal(h.cards).t === 21) h.st = 'bj';
      s.side = [];
      if (s.pp) { const [k, n] = perfectPairs(h.cards); s.side.push({ k: 'pp', name: k || 'Perfect Pairs', win: n ? s.pp * (n + 1) : 0 }); }
      if (s.t3) { const [k, n] = twentyOneThree([...h.cards, up]); s.side.push({ k: 't3', name: k || '21+3', win: n ? s.t3 * (n + 1) : 0 }); }
      const sw = s.side.reduce((a, x) => a + x.win, 0);
      if (sw) this.pay(s.pid, sw, 'bjwin');
      s.win += sw;
    }
    t.hole = true; t.turn = -1; t.hand = 0;
    if (up % 13 === 12) { t.phase = 'ins'; t.msg = 'Insurance?'; t.dl = now() + 9000; return; }
    this.bjPeek(t);
  }

  // After insurance (or straight away under a ten): does the dealer have blackjack?
  bjPeek(t) {
    const live = t.seats.filter(s => s && s.hands.length);
    for (const s of live) if (s.ins < 0) s.ins = 0;
    const tenOrAce = t.dealer[0] % 13 >= 8;
    if (tenOrAce && bjTotal(t.dealer).t === 21) {
      for (const s of live) if (s.ins > 0) { this.pay(s.pid, s.ins * 3, 'bjwin'); s.win += s.ins * 3; }
      t.hole = false; t.msg = 'Dealer has blackjack';
      return this.bjResolve(t);
    }
    if (t.dealer[0] % 13 === 12) t.msg = 'No blackjack. Play on';
    else t.msg = '';
    t.phase = 'play'; t.turn = -1; t.hand = 0;
    this.bjNext(t);
  }

  // Move to the next hand that still needs a decision: the rest of this seat's split hands, then the next seat.
  bjNext(t) {
    let i = t.turn < 0 ? 0 : t.turn, k = t.turn < 0 ? 0 : t.hand + 1;
    for (; i < t.seats.length; i++, k = 0) {
      const s = t.seats[i];
      if (!s) continue;
      for (; k < s.hands.length; k++) if (s.hands[k].st === 'play') { t.turn = i; t.hand = k; t.dl = now() + BJ_TURN; return; }
    }
    t.turn = -1; t.hand = 0; t.phase = 'dealer'; t.hole = false; t.dl = now() + 900;
  }

  bjTick(t, n) {
    if (!t.dl || n < t.dl) return;
    if (t.phase === 'bet') this.bjDeal(t);
    else if (t.phase === 'ins') this.bjPeek(t);
    else if (t.phase === 'play') { const s = t.seats[t.turn], h = s && s.hands[t.hand]; if (h && h.st === 'play') h.st = 'stand'; this.bjNext(t); }
    else if (t.phase === 'dealer') {
      const waiting = t.seats.some(s => s && s.hands.some(h => h.st === 'stand'));
      const d = bjTotal(t.dealer).t;
      if (waiting && d < 17) { t.dealer.push(this.draw(t)); t.dl = n + 850; t.msg = ''; } else this.bjResolve(t);
    } else if (t.phase === 'done') {
      for (const s of t.seats) if (s) Object.assign(s, bjSeat(s));
      Object.assign(t, { dealer: [], hole: true, phase: 'bet', dl: 0, turn: -1, hand: 0, msg: '' });
    }
    this.bjSend(t);
  }

  bjResolve(t) {
    const d = bjTotal(t.dealer).t, dbj = t.dealer.length === 2 && d === 21;
    if (!t.msg) t.msg = d > 21 ? 'Dealer busts' : `Dealer has ${d}`;
    for (const s of t.seats) {
      if (!s || !s.hands.length) continue;
      let paid = 0;
      for (const h of s.hands) {
        const v = bjTotal(h.cards).t;
        let win = 0;
        if (h.st === 'sur') { h.res = 'SURRENDER'; continue; }
        if (h.st === 'bj') win = dbj ? h.bet : Math.floor(h.bet * 2.5);
        else if (h.st === 'bust') win = 0;
        else if (dbj) win = 0;
        else if (d > 21 || v > d) win = h.bet * 2;
        else if (v === d) win = h.bet;
        h.win = win;
        h.res = h.st === 'bj' && !dbj ? 'BLACKJACK' : h.st === 'bust' ? 'BUST' : win > h.bet ? 'WIN' : win === h.bet ? 'PUSH' : 'LOSE';
        h.st = 'done';
        paid += win;
      }
      if (paid) this.pay(s.pid, paid, 'bjwin');
      s.win += paid + s.hands.reduce((a, h) => a + (h.res === 'SURRENDER' ? h.win : 0), 0);
      const staked = s.hands.reduce((a, h) => a + h.bet, 0) + s.pp + s.t3 + Math.max(0, s.ins);
      s.net = s.win - staked;
      s.st = 'done';
    }
    t.phase = 'done'; t.turn = -1; t.hole = false; t.dl = now() + 5200;
  }

  // ---------------------------------------------------------------- poker (no-limit hold'em)
  pkPub(t) {
    return { id: t.id, sb: t.sb, bb: t.bb, min: t.min, max: t.max, phase: t.phase, turn: t.turn, btn: t.btn, board: t.board.slice(), pot: t.pot, cur: t.cur, minR: t.minR,
      tl: t.dl ? Math.max(0, t.dl - now()) : 0, msg: t.msg,
      seats: t.seats.map(s => s && { pid: s.pid, name: s.name, stack: s.stack, bet: s.bet, tot: s.total, in: s.in, folded: s.folded, allin: s.allin, bot: !!s.bot, gone: !!s.gone,
        last: s.last || '', res: s.res || '', cards: t.phase === 'show' && t.reveal && s.in && !s.folded ? s.cards.slice() : null }) };
  }
  pkSend(t) { this.bcast({ t: 'pks', s: this.pkPub(t) }); }
  pkLive(t) { return ['pre', 'flop', 'turn', 'river'].includes(t.phase); }

  pkMsg(p, m) {
    const t = this.pk[m.tb];
    if (!t) return;
    const si = t.seats.findIndex(s => s && s.pid === p.id && !s.gone), s = si >= 0 ? t.seats[si] : null;
    switch (m.a) {
      case 'sit': {
        if (s || p.seat) return;
        const buy = Math.min(t.max, Math.max(t.min, Math.floor(+m.buy || 0)));
        let i = m.seat | 0;
        if (i < 0 || i >= t.seats.length || t.seats[i]) i = t.seats.findIndex(x => !x);
        if (i < 0) {   // bump a house player who isn't in a hand
          i = t.seats.findIndex(x => x.bot && !(this.pkLive(t) && x.in));
          if (i < 0) return this.send(p.id, { t: 'note', m: 'That table is full.' });
        }
        t.seats[i] = { pid: p.id, name: p.name, stack: buy, bet: 0, total: 0, cards: [], in: false, folded: false, allin: false, acted: false };
        p.seat = { k: 'pk', tb: t.id, i };
        this.pay(p.id, -buy, 'pkin');
        if (t.phase === 'idle') t.dl = Math.min(t.dl || Infinity, now() + 1500);
        break;
      }
      case 'leave': if (!s) return; this.pkLeave(t, si); return;
      case 'buy': {
        if (!s || (this.pkLive(t) && s.in)) return;
        const add = Math.min(Math.floor(+m.amt || 0), t.max - s.stack);
        if (add > 0) { s.stack += add; this.pay(p.id, -add, 'pkin'); }
        break;
      }
      case 'fold': case 'call': case 'raise':
        if (!s || !this.pkLive(t) || t.turn !== si) return;
        this.pkAct(t, si, m.a, m.amt);
        return;
      default: return;
    }
    this.pkSend(t);
  }

  pkLeave(t, i) {
    const s = t.seats[i];
    if (!s || s.gone) return;
    const p = this.P.get(s.pid);
    if (p) p.seat = null;
    this.pay(s.pid, s.stack, 'pkout');
    if (this.pkLive(t) && s.in) {
      s.stack = 0; s.gone = true;
      if (!s.folded) {
        if (t.turn === i) return this.pkAct(t, i, 'fold');
        s.folded = true;
        if (t.seats.filter(x => x && x.in && !x.folded).length === 1) return this.pkEnd(t);
      }
    } else t.seats[i] = null;
    this.pkSend(t);
  }

  pkBots(t) {
    const humans = t.seats.filter(s => s && !s.bot).length;
    const want = humans ? Math.max(0, 4 - humans) : 0;
    let bots = t.seats.filter(s => s && s.bot).length;
    for (let i = t.seats.length - 1; i >= 0 && bots > want; i--) if (t.seats[i] && t.seats[i].bot) { t.seats[i] = null; bots--; }
    while (bots < want) {
      const free = t.seats.map((s, i) => s ? -1 : i).filter(i => i >= 0);
      if (!free.length) break;
      const used = t.seats.filter(Boolean).map(s => s.name);
      const names = BOTS.filter(n => !used.includes(n));
      t.seats[free[Math.floor(Math.random() * free.length)]] = { pid: 'bot' + this.n++, name: names[Math.floor(Math.random() * names.length)] || 'House', bot: true,
        stack: t.bb * 100, bet: 0, total: 0, cards: [], in: false, folded: false, allin: false, acted: false };
      bots++;
    }
  }

  pkStart(t) {
    const n = t.seats.length;
    const ok = i => t.seats[i] && t.seats[i].stack > 0;
    const nx = i => { for (let k = 1; k <= n; k++) { const j = (i + k + n) % n; if (ok(j)) return j; } return -1; };
    const count = t.seats.filter((s, i) => ok(i)).length;
    t.btn = nx(t.btn);
    t.deck = newDeck(1);
    for (const s of t.seats) if (s) Object.assign(s, { in: s.stack > 0, folded: false, allin: false, acted: false, bet: 0, total: 0, res: '', last: '', cards: s.stack > 0 ? [t.deck.pop(), t.deck.pop()] : [] });
    const sbI = count === 2 ? t.btn : nx(t.btn), bbI = nx(sbI);
    const post = (i, a) => { const s = t.seats[i], c = Math.min(a, s.stack); s.stack -= c; s.bet += c; s.total += c; if (!s.stack) s.allin = true; };
    post(sbI, t.sb); post(bbI, t.bb);
    Object.assign(t, { cur: t.bb, minR: t.bb, pot: 0, board: [], phase: 'pre', msg: '', auto: false, reveal: false, turn: -1 });
    for (const s of t.seats) if (s && s.in && !s.bot) this.send(s.pid, { t: 'pkh', tb: t.id, cards: s.cards });
    if (!this.pkNext(t, bbI)) return this.pkStreet(t);
    this.pkSend(t);
  }

  pkNext(t, from) {
    const n = t.seats.length;
    for (let k = 1; k <= n; k++) {
      const j = (from + k) % n, s = t.seats[j];
      if (s && s.in && !s.folded && !s.allin && (!s.acted || s.bet < t.cur)) {
        t.turn = j; t.dl = now() + 25000;
        if (s.bot) t.botAt = now() + 900 + Math.random() * 1500;
        return true;
      }
    }
    return false;
  }

  pkAct(t, i, a, amt) {
    const s = t.seats[i];
    const call = () => { const c = Math.min(t.cur - s.bet, s.stack); s.stack -= c; s.bet += c; s.total += c; s.last = c > 0 ? 'call' : 'check'; };
    if (a === 'fold') { s.folded = true; s.last = 'fold'; }
    else if (a === 'raise') {
      const max = s.bet + s.stack;
      let to = Math.min(Math.floor(+amt || 0), max);
      to = Math.max(to, Math.min(max, t.cur + t.minR));
      if (to <= t.cur) call();
      else {
        const add = to - s.bet;
        s.stack -= add; s.bet = to; s.total += add;
        if (to - t.cur >= t.minR) t.minR = to - t.cur;
        s.last = t.cur > 0 ? 'raise' : 'bet';
        t.cur = to;
        for (const o of t.seats) if (o && o !== s) o.acted = false;
      }
    } else call();
    if (!s.stack && !s.folded) { s.allin = true; s.last = 'all in'; }
    s.acted = true;
    if (t.seats.filter(x => x && x.in && !x.folded).length === 1) return this.pkEnd(t);
    if (!this.pkNext(t, i)) return this.pkStreet(t);
    this.pkSend(t);
  }

  pkStreet(t) {
    for (const s of t.seats) if (s) { t.pot += s.bet; s.bet = 0; s.acted = false; if (s.last !== 'fold' && s.last !== 'all in') s.last = ''; }
    t.cur = 0; t.minR = t.bb; t.turn = -1; t.auto = false;
    if (t.phase === 'river') return this.pkEnd(t);
    if (t.phase === 'pre') { t.phase = 'flop'; t.board.push(t.deck.pop(), t.deck.pop(), t.deck.pop()); }
    else { t.phase = t.phase === 'flop' ? 'turn' : 'river'; t.board.push(t.deck.pop()); }
    const can = t.seats.filter(s => s && s.in && !s.folded && !s.allin).length;
    if (can <= 1 || !this.pkNext(t, t.btn)) { t.auto = true; t.dl = now() + 1400; }
    this.pkSend(t);
  }

  pkEnd(t) {
    for (const s of t.seats) if (s) { t.pot += s.bet; s.bet = 0; }
    const cont = t.seats.map((s, i) => s && s.total > 0 ? { i, s } : null).filter(Boolean);
    const live = cont.filter(c => !c.s.folded);
    t.reveal = live.length > 1;
    for (const c of live) c.ev = t.reveal ? evalHand([...c.s.cards, ...t.board]) : 0;
    const levels = [...new Set(live.map(c => c.s.total))].sort((a, b) => a - b);
    const won = {};
    let prev = 0;
    for (const lv of levels) {
      let pot = 0;
      for (const c of cont) pot += Math.max(0, Math.min(c.s.total, lv) - prev);
      const el = live.filter(c => c.s.total >= lv), best = Math.max(...el.map(c => c.ev)), ws = el.filter(c => c.ev === best);
      const share = Math.floor(pot / ws.length);
      ws.forEach((w, k) => { won[w.i] = (won[w.i] || 0) + share + (k === 0 ? pot - share * ws.length : 0); });
      prev = lv;
    }
    // chips nobody left in the hand can win (everyone contesting that side pot folded) go back to whoever put them in
    for (const c of cont) if (c.s.folded && c.s.total > prev) { const back = c.s.total - prev; if (c.s.gone) this.pay(c.s.pid, back, 'pkout'); else c.s.stack += back; }
    const parts = [];
    for (const c of live) {
      const w = won[c.i] || 0;
      c.s.stack += w;
      // "won" only counts what came from other players, so an uncalled bet coming back isn't a win
      if (w > c.s.total) { c.s.res = '+$' + (w - c.s.total) + (t.reveal ? ' · ' + handName(c.ev) : ''); parts.push(c.s.name + ' wins $' + w + (t.reveal ? ' with ' + handName(c.ev) : '')); }
      else if (t.reveal) c.s.res = handName(c.ev);
    }
    t.msg = parts.join(' · ');
    t.phase = 'show'; t.turn = -1; t.auto = false; t.dl = now() + (t.reveal ? 6000 : 2600);
    this.pkSend(t);
  }

  pkClean(t) {
    t.seats.forEach((s, i) => {
      if (!s) return;
      if (s.gone) { t.seats[i] = null; return; }
      if (s.stack <= 0) {
        if (!s.bot) { const p = this.P.get(s.pid); if (p) p.seat = null; this.send(s.pid, { t: 'note', m: 'You busted out. Buy back in any time.' }); }
        t.seats[i] = null; return;
      }
      Object.assign(s, { in: false, folded: false, allin: false, acted: false, bet: 0, total: 0, cards: [], res: '', last: '' });
    });
    Object.assign(t, { board: [], pot: 0, cur: 0, phase: 'idle', turn: -1, msg: '', reveal: false, dl: now() + 2200 });
    this.pkSend(t);
  }

  pkTick(t, n) {
    if (this.pkLive(t)) {
      if (t.auto) { if (n >= t.dl) this.pkStreet(t); return; }
      const s = t.seats[t.turn];
      if (!s) return;
      if (s.bot) { if (n >= t.botAt) { const [a, amt] = this.botMove(t, s); this.pkAct(t, t.turn, a, amt); } } else if (n >= t.dl) this.pkAct(t, t.turn, s.bet >= t.cur ? 'call' : 'fold');
    } else if (t.phase === 'show') { if (n >= t.dl) this.pkClean(t); } else if (n >= t.dl) {
      const before = JSON.stringify(t.seats.map(s => s && s.pid));
      this.pkBots(t);
      const humans = t.seats.some(s => s && !s.bot);
      if (humans && t.seats.filter(s => s && s.stack > 0).length >= 2) return this.pkStart(t);
      t.dl = n + 1000;
      if (before !== JSON.stringify(t.seats.map(s => s && s.pid))) this.pkSend(t);
    }
  }

  botMove(t, s) {
    const toCall = t.cur - s.bet, pot = t.pot + t.seats.reduce((a, x) => a + (x ? x.bet : 0), 0);
    let str;
    if (!t.board.length) {
      const [a, b] = s.cards.map(c => c % 13).sort((x, y) => y - x);
      const suited = ((s.cards[0] / 13) | 0) === ((s.cards[1] / 13) | 0);
      if (a === b) str = 0.6 + a / 12 * 0.4;
      else str = 0.12 + (a + b) / 24 * 0.45 + (suited ? 0.07 : 0) + (a - b === 1 ? 0.05 : 0) + (a >= 10 ? 0.1 : 0);
    } else {
      const cat = handCat(evalHand([...s.cards, ...t.board])), bcat = handCat(evalHand(t.board));
      str = cat === bcat ? 0.16 + Math.max(...s.cards.map(c => c % 13)) / 12 * 0.14 : [0.18, 0.5, 0.7, 0.8, 0.87, 0.91, 0.96, 0.99, 1][cat];
    }
    str += (Math.random() - 0.5) * 0.16;
    const size = f => t.cur + Math.max(t.minR, Math.round(pot * f / t.bb) * t.bb);
    if (toCall <= 0) return str > 0.62 || Math.random() < 0.1 ? ['raise', size(0.4 + Math.random() * 0.35)] : ['call'];
    if (str > 0.86 && Math.random() < 0.6) return ['raise', size(0.7)];
    if (str > toCall / (pot + toCall) + 0.14 && (toCall < s.stack * 0.4 || str > 0.72)) return ['call'];
    if (toCall <= t.bb && str > 0.25) return ['call'];
    return ['fold'];
  }
}
