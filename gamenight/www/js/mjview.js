// What Mahjong looks like: everyone's discards and laid-down sets around the table, my tiles along the bottom,
// and the buttons (discard, win, kong, and the claim buttons when someone throws away a tile I could use).
// Everything here only draws; taps become moves in mjTap and go to the referee (mahjong.js) as { t: 'g', a: ... }.
import { kindOf, numOf, suitOf, tileName, WINDS, kongsOf, selfWin } from './mahjong.js';

const seatedOf = S => S.players.filter(p => p.seat);
const meOf = (S, pid) => S.players.find(p => p.pid === pid);

/* ---------------- the tile faces ---------------- */

// Each tile is a little picture: dots and bamboo show their count the way real tiles do, characters show the
// Chinese numeral over 萬. Suit tiles also carry a big plain number in the corner, so they read at a glance.
const PIPS = [
  null,
  [[28, 38]],
  [[28, 18], [28, 58]],
  [[12, 14], [28, 38], [44, 62]],
  [[14, 18], [42, 18], [14, 58], [42, 58]],
  [[14, 16], [42, 16], [28, 38], [14, 60], [42, 60]],
  [[16, 14], [40, 14], [16, 38], [40, 38], [16, 62], [40, 62]],
  [[10, 8], [28, 18], [46, 28], [16, 48], [40, 48], [16, 68], [40, 68]],
  [[16, 8], [40, 8], [16, 28], [40, 28], [16, 48], [40, 48], [16, 68], [40, 68]],
  [[10, 14], [28, 14], [46, 14], [10, 38], [28, 38], [46, 38], [10, 62], [28, 62], [46, 62]],
];
const NUMERALS = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
const HONOR_CH = ['東', '南', '西', '北', '中', '發'];
const CJK = `font-family="'Noto Serif SC','Noto Serif CJK SC','Songti SC','SimSun','Microsoft YaHei',serif"`;
const INK = ['#1b4fae', '#17803a', '#c8102e', '#1d2430'];
const red = '#c8102e', green = '#17803a', blue = '#1b4fae';

function dots(n) {
  const r = n === 1 ? 15 : n <= 4 ? 9 : n <= 6 ? 8 : 7;
  const col = i => (n === 1 ? red : n === 7 && i < 3 ? green : n % 2 && i === Math.floor(n / 2) && n !== 7 ? red : blue);
  return PIPS[n].map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${col(i)}"/><circle cx="${x}" cy="${y}" r="${r * .5}" fill="#fffdf5"/><circle cx="${x}" cy="${y}" r="${r * .22}" fill="${col(i)}"/>`).join('');
}
function bamboo(n) {
  if (n === 1) return `<rect x="21" y="2" width="14" height="72" rx="7" fill="${green}"/><rect x="21" y="34" width="14" height="6" fill="${red}"/><rect x="25" y="8" width="6" height="60" rx="3" fill="#7fd09a" opacity=".5"/>`;
  const h = n <= 6 && n !== 5 ? 18 : 15, w = 8;
  return PIPS[n].map(([x, y], i) => {
    const c = n % 2 && i === Math.floor(n / 2) && n !== 7 ? red : green;
    return `<rect x="${x - w / 2}" y="${y - h / 2}" width="${w}" height="${h}" rx="4" fill="${c}"/><rect x="${x - w / 2}" y="${y - 1}" width="${w}" height="2" fill="#fffdf5" opacity=".7"/>`;
  }).join('');
}
const FACES = [];
function face(k) {
  if (FACES[k]) return FACES[k];
  let body = '', corner = '';
  const su = suitOf(k);
  if (su < 3) {
    const n = numOf(k);
    corner = `<text x="5" y="19" font-size="19" font-weight="700" fill="${INK[su]}" font-family="Atkinson Hyperlegible, Arial, sans-serif">${n}</text>`;
    if (su === 0) body = `<g transform="translate(12,12) scale(.82)">${dots(n)}</g>`;
    else if (su === 1) body = `<g transform="translate(12,12) scale(.82)">${bamboo(n)}</g>`;
    else body = `<text x="36" y="44" font-size="28" text-anchor="middle" fill="#1d2430" ${CJK}>${NUMERALS[n - 1]}</text><text x="34" y="76" font-size="30" text-anchor="middle" fill="${red}" ${CJK}>萬</text>`;
  } else if (k <= 30) {
    corner = `<text x="5" y="19" font-size="17" font-weight="700" fill="#1d2430" font-family="Atkinson Hyperlegible, Arial, sans-serif">${'ESWN'[k - 27]}</text>`;
    body = `<text x="34" y="62" font-size="42" text-anchor="middle" fill="#1d2430" ${CJK}>${HONOR_CH[k - 27]}</text>`;
  } else if (k === 31) body = `<text x="32" y="60" font-size="48" text-anchor="middle" fill="${red}" font-weight="700" ${CJK}>中</text>`;
  else if (k === 32) body = `<text x="32" y="60" font-size="46" text-anchor="middle" fill="${green}" ${CJK}>發</text>`;
  else body = `<rect x="12" y="12" width="40" height="60" rx="5" fill="none" stroke="${blue}" stroke-width="5"/><rect x="19" y="19" width="26" height="46" rx="3" fill="none" stroke="${blue}" stroke-width="2"/>`;
  return (FACES[k] = `<svg viewBox="0 0 64 84" aria-hidden="true">${corner}${body}</svg>`);
}

// One tile. `id` is a tile id (0-135); pass cls for sel / last / ok and so on.
export function mjTile(id, cls = '', attrs = '') {
  const k = kindOf(id);
  return `<span class="mj ${cls}" role="img" aria-label="${tileName(k)}" ${attrs}>${face(k)}</span>`;
}
// A kind (0-33) instead of an id, for the game chooser and the chow buttons.
export const mjKind = (k, cls = '') => mjTile(k * 4, cls);

/* ---------------- the table ---------------- */

const windOf = (h, seats, p) => (seats.indexOf(p) - h.dealer + 4) % 4;

function meldsHTML(ms) {
  return ms.map(m => {
    // a concealed kong shows its two ends face down
    const t = m.t.map((id, i) => (m.conc && (i === 0 || i === 3) ? '<span class="mj back"></span>' : mjTile(id)));
    return `<span class="mj-meld ${m.k}">${t.join('')}</span>`;
  }).join('');
}

export function renderMahjong(box, x) {
  const { A, pid, esc, rackStyle, ic } = x, S = A.S, h = S.mj;
  if (!h || !h.melds) { box.innerHTML = ''; return; }
  const seats = seatedOf(S), n = seats.length;
  const mi = Math.max(0, seats.findIndex(p => p.pid === pid));
  // me at the bottom; the next player (who plays after me) on my right, as at a real table
  const posOf = p => ['s', 'e', 'n', 'w'][(seats.indexOf(p) - mi + n) % n];
  const reveal = h.stage === 'scored' || h.stage === 'drawn';
  const seat = p => {
    const w = windOf(h, seats, p), dealer = w === 0, cur = S.turn === p.pid || (h.stage === 'claim' && h.last && h.last.pid === p.pid);
    const pond = (h.ponds[p.pid] || []).map((id, i, a) => mjTile(id, h.last && h.last.pid === p.pid && i === a.length - 1 && h.stage === 'claim' ? 'last' : '')).join('');
    const hidden = reveal && !(h.win && h.win.pid === p.pid) ? `<div class="mj-show">${(p.hand || []).map(id => mjTile(id)).join('')}</div>` : '';
    const count = (p.hand || []).length;
    return `<div class="mj-seat ${posOf(p)} ${cur ? 'cur' : ''} ${p.pid === pid ? 'mine' : ''}" style="${rackStyle(p.rc)}">
      <div class="mj-name"><b class="mj-wind ${dealer ? 'dealer' : ''}" title="${WINDS[w]} seat${dealer ? ' (dealer)' : ''}">${'ESWN'[w]}</b><span>${p.cpu ? ic('bot') : ''}${esc(p.name)}</span><i title="Score">${h.scores[p.pid] || 0}</i>${p.pid !== pid && !reveal ? `<small class="mj-count" title="Tiles in hand">${count}</small>` : ''}</div>
      ${h.melds[p.pid].length ? `<div class="mj-melds">${meldsHTML(h.melds[p.pid])}</div>` : ''}
      ${hidden}
      <div class="mj-pond">${pond}</div>
    </div>`;
  };
  let mid = '', over = '';
  if (h.stage === 'scored' && h.win) {
    const w = meOf(S, h.win.pid), from = h.win.from && meOf(S, h.win.from);
    over = `<div class="mj-win" style="${rackStyle(w.rc)}">
      <div class="mj-wintitle">${ic('trophy')}<b>${esc(w.name)}</b> Mahjong!</div>
      <div class="mj-winhand">${h.win.hand.map(id => mjTile(id)).join('')}${h.melds[w.pid].length ? `<span class="mj-gap"></span>${meldsHTML(h.melds[w.pid])}` : ''}</div>
      <div class="mj-items">${h.win.items.map(([nm, f]) => `<span>${esc(nm)}${f ? ` <b>${f}</b>` : ''}</span>`).join('')}</div>
      <div class="mj-pts">${h.win.faan} faan · <b>+${h.win.pts}</b>${from ? ` · on ${esc(from.name)}'s discard` : ' · self-drawn'}</div>
    </div>`;
  } else if (h.stage === 'drawn') {
    over = '<div class="mj-win drawn"><div class="mj-wintitle">The wall is empty</div><div class="mj-pts">Nobody wins this hand</div></div>';
  }
  if (!over) {
    const last = h.last && h.stage === 'claim' ? meOf(S, h.last.pid) : null;
    mid = `<div class="mj-wall" title="Tiles left in the wall"><span class="mj back big"></span><b>${h.wall.length}</b><small>left</small></div>
      ${last ? `<div class="mj-thrown">${mjTile(h.last.id, 'big last')}<span class="cc-by" style="${rackStyle(last.rc)}">${esc(last.name)}</span></div>` : ''}`;
  }
  // the line under the table
  let info = '';
  const me = meOf(S, pid), seatedMe = me && me.seat;
  if (h.stage === 'turn') {
    const c = meOf(S, S.turn);
    if (c && c.pid === pid) info = selfWin(S, me) ? 'You can win! Press Mahjong!' : 'Your turn: tap a tile to throw it away';
    else if (c) info = `${esc(c.name)}'s turn`;
  } else if (h.stage === 'claim') {
    const d = meOf(S, h.last.pid), what = tileName(kindOf(h.last.id));
    info = seatedMe && h.opts[pid] && !h.ans[pid] ? `${esc(d.name)} threw away ${what}. Do you want it?` : `Does anyone want ${esc(d.name)}'s ${what}?`;
  } else if (h.stage === 'scored') info = 'Next hand in a moment…';
  else if (h.stage === 'drawn') info = 'Next hand in a moment…';
  const round = `${WINDS[h.wind]} round · Hand ${h.handNo + 1} of ${h.cfg.hands}${+h.cfg.min ? ` · Smallest win ${h.cfg.min} faan` : ''}`;
  box.innerHTML = `<div class="ct-table mahjong">
    <div class="mj-felt">${seats.map(seat).join('')}<div class="mj-mid">${mid}</div>${over ? `<div class="mj-over">${over}</div>` : ''}</div>
    <div class="bj-info">${info}</div>
    <div class="ht-rule">${round}</div>
  </div>`;
}

/* ---------------- my tiles ---------------- */

export function mahjongHand(el, x) {
  const { A, pid } = x, S = A.S, h = S.mj, m = meOf(S, pid);
  if (!h || !m || !m.seat || !Array.isArray(m.hand)) { el.innerHTML = ''; return; }
  const myTurn = h.stage === 'turn' && S.turn === pid;
  const drew = myTurn && h.drew != null && m.hand.includes(h.drew) ? h.drew : null;
  const ids = m.hand.filter(id => id !== drew);
  if (drew != null) ids.push(drew);
  // the tiles a claim would use stand out
  const use = new Set();
  const o = h.stage === 'claim' && h.opts[pid] && !h.ans[pid] ? h.opts[pid] : null;
  if (o && (o.pung || o.kong)) for (const id of m.hand) if (kindOf(id) === kindOf(h.last.id)) use.add(id);
  el.style.setProperty('--n', ids.length);
  el.classList.add('mjhand');
  el.innerHTML = ids.map(id => {
    const cls = [A.mjsel === id ? 'sel' : '', id === drew ? 'drawn' : '', myTurn ? 'ok' : '', use.has(id) ? 'use' : ''].join(' ');
    return `<button class="mjbtn ${id === drew ? 'drawn' : ''}" data-act="mjtile" data-id="${id}" aria-label="${tileName(kindOf(id))}${id === drew ? ' (just drawn)' : ''}">${mjTile(id, cls)}</button>`;
  }).join('');
}

export function mahjongControls(x) {
  const { A, pid, ic, esc } = x, S = A.S, h = S.mj, m = meOf(S, pid);
  if (!h) return '';
  const chip = () => {
    const c = S.players.find(p => p.pid === S.turn);
    return c ? `<span class="turnchip" style="${x.rackStyle(c.rc)}">${c.cpu ? ic('bot') : ''}${c.pid === pid ? 'Your turn' : esc(c.name)}</span>${!c.on ? `<button class="btn" data-act="skip">${ic('skip')}Skip</button>` : ''}` : '';
  };
  if (!m || !m.seat) return `${chip()}<span class="poolchip">Watching this game</span>`;
  if (h.stage === 'claim') {
    const o = h.opts[pid];
    if (!o || h.ans[pid]) return `<span class="poolchip">${o ? 'Waiting for the others…' : 'Waiting…'}</span>`;
    const left = Math.max(0, h.clEnd - S.at);
    const k = kindOf(h.last.id);
    const chows = o.chows.map(([a, b], i) => `<button class="btn draw mjchow" data-act="mjchow" data-i="${i}">Chow <span class="mj-mini">${[a, k, b].sort((p, q) => p - q).map(t => `<span class="${t === k ? 'it' : ''}">${mjKind(t)}</span>`).join('')}</span></button>`).join('');
    return `${o.win ? `<button class="btn on mjwin" data-act="g:win">${ic('trophy')}Mahjong!</button>` : ''}
      ${o.kong ? `<button class="btn go" data-act="g:kong">Kong</button>` : ''}
      ${o.pung ? `<button class="btn go" data-act="g:pung">Pung</button>` : ''}
      ${chows}
      <button class="btn" data-act="g:pass">${ic('skip')}Pass</button>
      <span class="mj-clock" title="Time to decide"><i style="animation-duration:${left}ms"></i></span>`;
  }
  if (h.stage !== 'turn') return `<span class="poolchip">Your score: <b>${h.scores[pid] || 0}</b></span>`;
  if (S.turn !== pid) return chip();
  const sel = A.mjsel != null && m.hand.includes(A.mjsel) ? A.mjsel : null;
  const can = selfWin(S, m);
  const kongs = h.wall.length ? kongsOf(h, m) : [];
  return `${can ? `<button class="btn on mjwin" data-act="g:win">${ic('trophy')}Mahjong!</button>` : ''}
    ${kongs.map(k => `<button class="btn go" data-act="mjkong" data-k="${k}">Kong <span class="mj-mini">${mjKind(k)}</span></button>`).join('')}
    <button class="btn draw" data-act="mjdisc" ${sel == null ? 'disabled' : ''}>${ic('arrow')}Throw away${sel != null ? ` <span class="mj-mini">${mjTile(sel)}</span>` : ''}</button>
    ${sel == null ? '<span class="poolchip">Tap a tile</span>' : ''}`;
}

// A tap on my tiles or one of the buttons: returns a move to send, or null (the selection changed).
export function mjTap(A, pid, act, b) {
  const S = A.S, h = S && S.mj, m = S && meOf(S, pid);
  if (!h || !m) return null;
  const myTurn = h.stage === 'turn' && S.turn === pid;
  if (act === 'mjtile') {
    const id = +b.dataset.id;
    // tap once to choose, again to throw it away
    if (A.mjsel === id && myTurn) { A.mjsel = null; return { a: 'discard', id }; }
    A.mjsel = A.mjsel === id ? null : id;
    return null;
  }
  if (act === 'mjdisc') { const id = A.mjsel; if (id == null || !myTurn || !m.hand.includes(id)) return null; A.mjsel = null; return { a: 'discard', id }; }
  if (act === 'mjkong') return myTurn ? { a: 'kong', k: +b.dataset.k } : null;
  if (act === 'mjchow') return { a: 'chow', i: +b.dataset.i };
  return null;
}
export const MJ_ACTS = ['mjtile', 'mjdisc', 'mjkong', 'mjchow'];
