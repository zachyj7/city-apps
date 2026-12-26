// What Mahjong looks like: everyone's discards and laid-down sets around the table, my tiles along the bottom,
// and the buttons (throw away, win, kong, and the claim buttons when someone throws away a tile I could use).
// Everything here only draws; taps become moves in mjTap and go to the referee (mahjong.js) as { t: 'g', a: ... }.
// The words come from mjtext.js, in English or Cantonese (Settings).
import { kindOf, numOf, suitOf, kongsOf, selfWin, advise } from './mahjong.js';
import { t, S as SAY, tileName, handName, windName, isYue, TUT, isTutor, setTutor, pages, firstLook } from './mjtext.js';

const seatedOf = S => S.players.filter(p => p.seat);
const meOf = (S, pid) => S.players.find(p => p.pid === pid);

/* ---------------- the tile faces ----------------
   Drawn here as SVG in the traditional Hong Kong style (no outside artwork): dots are ornate coins in blue,
   green and red; bamboo are jointed sticks, with a bird on the 1; characters are the Chinese numeral over a red
   萬; winds and dragons are their characters, and the white dragon is a blue frame. Suit tiles and winds also
   carry a plain number or letter in the corner so they read at a glance. Each tile is 64 x 84. */
const BLUE = '#1c4e9e', GREEN = '#0f7d46', RED = '#c3192b', INK = '#14213d', IVORY = '#fffcf2';
const CJK = `font-family="'Noto Serif TC','Noto Serif CJK TC','PMingLiU','MingLiU','Songti TC','Noto Serif SC','SimSun',serif"`;
const BOLD = `font-family="'Noto Sans TC','Microsoft JhengHei','PingFang TC','Noto Sans SC','Microsoft YaHei',sans-serif" font-weight="900"`;

// one coin of a dots tile: a colored rim, an ivory band, a ring of petals and a center
function coin(x, y, r, c) {
  const petals = 8, dash = (2 * Math.PI * r * .5 / petals);
  return `<g><circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/><circle cx="${x}" cy="${y}" r="${r * .74}" fill="${IVORY}"/>`
    + `<circle cx="${x}" cy="${y}" r="${r * .5}" fill="none" stroke="${c}" stroke-width="${(r * .26).toFixed(2)}" stroke-dasharray="${(dash * .62).toFixed(2)} ${(dash * .38).toFixed(2)}"/>`
    + `<circle cx="${x}" cy="${y}" r="${r * .24}" fill="${c}"/></g>`;
}
// the big 1 dot: rings of green, red petals and blue around a red heart
const ONE_DOT = `<circle cx="32" cy="42" r="25" fill="${GREEN}"/><circle cx="32" cy="42" r="21.5" fill="${IVORY}"/>`
  + `<circle cx="32" cy="42" r="18" fill="none" stroke="${RED}" stroke-width="5" stroke-dasharray="4.2 3.3"/>`
  + `<circle cx="32" cy="42" r="13" fill="${BLUE}"/><circle cx="32" cy="42" r="9.5" fill="${IVORY}"/>`
  + `<circle cx="32" cy="42" r="7" fill="none" stroke="${GREEN}" stroke-width="2.4" stroke-dasharray="2.2 1.5"/><circle cx="32" cy="42" r="3.6" fill="${RED}"/>`;
const DOTS = [null, null,
  [[32, 23, 12, GREEN], [32, 61, 12, BLUE]],
  [[15, 17, 10, BLUE], [32, 42, 10, RED], [49, 67, 10, GREEN]],
  [[19, 24, 11, BLUE], [45, 24, 11, GREEN], [19, 60, 11, GREEN], [45, 60, 11, BLUE]],
  [[16, 18, 9.5, BLUE], [48, 18, 9.5, GREEN], [32, 42, 9.5, RED], [16, 66, 9.5, GREEN], [48, 66, 9.5, BLUE]],
  [[20, 15, 9, GREEN], [44, 15, 9, GREEN], [20, 45, 9, RED], [44, 45, 9, RED], [20, 68, 9, RED], [44, 68, 9, RED]],
  [[13, 11, 7.5, GREEN], [32, 20, 7.5, GREEN], [51, 29, 7.5, GREEN], [20, 49, 8, RED], [44, 49, 8, RED], [20, 70, 8, RED], [44, 70, 8, RED]],
  [[20, 12, 8.3, BLUE], [44, 12, 8.3, BLUE], [20, 32, 8.3, BLUE], [44, 32, 8.3, BLUE], [20, 52, 8.3, BLUE], [44, 52, 8.3, BLUE], [20, 72, 8.3, BLUE], [44, 72, 8.3, BLUE]],
  [[14, 16, 8.3, BLUE], [32, 16, 8.3, BLUE], [50, 16, 8.3, BLUE], [14, 42, 8.3, RED], [32, 42, 8.3, RED], [50, 42, 8.3, RED], [14, 68, 8.3, GREEN], [32, 68, 8.3, GREEN], [50, 68, 8.3, GREEN]],
];

// one jointed bamboo stick, centered on x, y; rot turns it (for the 8)
function stick(x, y, h, c, rot = 0, w = 9) {
  const top = y - h / 2;
  return `<g transform="rotate(${rot} ${x} ${y})"><rect x="${x - w / 2}" y="${top}" width="${w}" height="${h}" rx="${w / 2}" fill="${c}"/>`
    + `<rect x="${x - w * .14}" y="${top + 2}" width="${w * .26}" height="${h - 4}" rx="${w * .13}" fill="#fff" opacity=".35"/>`
    + `<rect x="${x - w / 2 - .6}" y="${y - .9}" width="${w + 1.2}" height="1.8" rx=".9" fill="${c}" stroke="${IVORY}" stroke-width=".7"/>`
    + `<rect x="${x - w / 2 - .4}" y="${top + 1}" width="${w + .8}" height="1.6" rx=".8" fill="${c}"/><rect x="${x - w / 2 - .4}" y="${top + h - 2.6}" width="${w + .8}" height="1.6" rx=".8" fill="${c}"/></g>`;
}
const BAMBOO = [null, null,
  [[32, 23, 27, BLUE], [32, 61, 27, GREEN]],
  [[32, 23, 27, BLUE], [19, 61, 27, GREEN], [45, 61, 27, GREEN]],
  [[19, 23, 27, BLUE], [45, 23, 27, GREEN], [19, 61, 27, GREEN], [45, 61, 27, BLUE]],
  [[15, 23, 27, GREEN], [49, 23, 27, BLUE], [32, 42, 27, RED], [15, 61, 27, BLUE], [49, 61, 27, GREEN]],
  [[15, 23, 27, GREEN], [32, 23, 27, GREEN], [49, 23, 27, GREEN], [15, 61, 27, BLUE], [32, 61, 27, BLUE], [49, 61, 27, BLUE]],
  [[32, 14, 18, RED], [15, 42, 20, GREEN], [32, 42, 20, BLUE], [49, 42, 20, GREEN], [15, 67, 20, GREEN], [32, 67, 20, BLUE], [49, 67, 20, GREEN]],
  [[13, 23, 27, GREEN, -14], [26, 23, 27, GREEN, 14], [38, 23, 27, GREEN, -14], [51, 23, 27, GREEN, 14],
    [13, 61, 27, BLUE, 14], [26, 61, 27, BLUE, -14], [38, 61, 27, BLUE, 14], [51, 61, 27, BLUE, -14]],
  [[15, 16, 21, BLUE], [32, 16, 21, RED], [49, 16, 21, GREEN], [15, 42, 21, BLUE], [32, 42, 21, RED], [49, 42, 21, GREEN], [15, 68, 21, BLUE], [32, 68, 21, RED], [49, 68, 21, GREEN]],
];
// the 1 of bamboo: the little bird standing on a bamboo stem
const BIRD = `<path d="M12 74 C18 64 22 60 26 56" stroke="${GREEN}" stroke-width="3" fill="none" stroke-linecap="round"/>`
  + `<path d="M24 50 C10 54 6 66 9 76 C14 68 18 62 26 58 Z" fill="${BLUE}"/>`
  + `<path d="M26 52 C14 60 14 70 18 78 C20 70 24 64 30 58 Z" fill="${RED}"/>`
  + `<path d="M28 54 C22 64 24 72 28 78 C28 70 30 64 34 58 Z" fill="${GREEN}"/>`
  + `<ellipse cx="34" cy="44" rx="14" ry="11" transform="rotate(-24 34 44)" fill="${GREEN}"/>`
  + `<path d="M24 44 C30 36 40 36 44 42 C38 42 30 46 26 50 Z" fill="${BLUE}"/>`
  + `<circle cx="46" cy="27" r="7.5" fill="${GREEN}"/><path d="M53 26 L60 28.5 L53 31 Z" fill="#e0901a"/>`
  + `<circle cx="48" cy="25.5" r="2.2" fill="${IVORY}"/><circle cx="48.4" cy="25.5" r="1.1" fill="${INK}"/>`
  + `<path d="M42 21 C42 14 46 11 50 12 C47 15 46 18 47 21 Z" fill="${RED}"/>`
  + `<path d="M34 54 L32 63 M38 53 L39 63" stroke="#e0901a" stroke-width="2" stroke-linecap="round"/>`
  + `<path d="M26 64 L44 64" stroke="${INK}" stroke-width="2.4" stroke-linecap="round" opacity=".7"/>`;

const NUMERAL = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
const HONOR = ['東', '南', '西', '北'];
// the corner index, with an ivory edge so it stays readable where it meets the picture
const corner = (s, c) => `<text x="4.5" y="17" font-size="17" font-weight="700" fill="${c}" stroke="${IVORY}" stroke-width="3" paint-order="stroke" font-family="'Atkinson Hyperlegible', Arial, sans-serif">${s}</text>`;

const FACES = [];
function face(k) {
  if (FACES[k]) return FACES[k];
  let body = '', idx = '';
  const su = suitOf(k), n = numOf(k);
  // dots and bamboo sit a little toward the bottom right, clear of the corner number
  const fit = g => `<g transform="translate(6 9) scale(.86)">${g}</g>`;
  if (su === 0) { body = fit(n === 1 ? ONE_DOT : DOTS[n].map(([x, y, r, c]) => coin(x, y, r, c)).join('')); idx = corner(n, BLUE); }
  else if (su === 1) { body = fit(n === 1 ? BIRD : BAMBOO[n].map(([x, y, h, c, rot]) => stick(x, y, h, c, rot)).join('')); idx = corner(n, GREEN); }
  else if (su === 2) {
    body = `<text x="33" y="39" font-size="31" text-anchor="middle" fill="${INK}" ${BOLD}>${NUMERAL[n - 1]}</text>`
      + `<text x="33" y="76" font-size="36" text-anchor="middle" fill="${RED}" ${CJK} font-weight="700">萬</text>`;
    idx = corner(n, RED);
  } else if (k <= 30) {
    body = `<text x="33" y="62" font-size="46" text-anchor="middle" fill="${INK}" ${BOLD}>${HONOR[k - 27]}</text>`;
    idx = corner('ESWN'[k - 27], INK);
  } else if (k === 31) body = `<text x="32" y="63" font-size="52" text-anchor="middle" fill="${RED}" ${BOLD}>中</text>`;
  else if (k === 32) body = `<text x="32" y="62" font-size="48" text-anchor="middle" fill="${GREEN}" ${CJK} font-weight="700">發</text>`;
  else body = `<rect x="11" y="11" width="42" height="62" rx="4" fill="none" stroke="${BLUE}" stroke-width="5"/><rect x="18.5" y="18.5" width="27" height="47" rx="2" fill="none" stroke="${BLUE}" stroke-width="2"/>`;
  return (FACES[k] = `<svg viewBox="0 0 64 84" aria-hidden="true">${body}${idx}</svg>`);
}

// One tile. `id` is a tile id (0-135); cls adds sel / last / big and so on.
export function mjTile(id, cls = '', attrs = '') {
  const k = kindOf(id);
  return `<span class="mj ${cls}" role="img" aria-label="${tileName(k)}" ${attrs}>${face(k)}</span>`;
}
// A kind (0-33) instead of an id, for the game chooser and the buttons.
export const mjKind = (k, cls = '') => mjTile(k * 4, cls);

/* ---------------- the Tutor ---------------- */

// What the Tutor says now (worked out once for each state the referee sends)
let advMemo = { v: -1, pid: null, a: null };
function adviceFor(S, pid) {
  if (!isTutor()) return null;
  if (advMemo.v === S.v && advMemo.pid === pid) return advMemo.a;
  const me = meOf(S, pid);
  let a = null;
  try { a = me && me.seat ? advise(S, me) : null; } catch (e) { console.error(e); }
  advMemo = { v: S.v, pid, a };
  return a;
}
function tutorLines(a) {
  if (!a) return [];
  if (a.kind === 'win') return [TUT.win()];
  if (a.kind === 'discard') {
    const why = a.lonely ? (a.honor ? TUT.whyHonor() : TUT.whyLonely()) : TUT.whyBest();
    return [TUT.discard(tileName(kindOf(a.id)), why), a.after === 0 && a.waits.length ? TUT.ready(a.waits) : a.after > 0 ? TUT.away(a.after) : ''].filter(Boolean);
  }
  if (a.kind === 'claim') {
    const w = a.ans.a;
    return [w === 'win' ? TUT.claimWin() : w === 'pass' ? TUT.claimPass() : TUT.claimTake(t(w))];
  }
  if (a.kind === 'status' && a.now >= 0) return [a.now === 0 && a.waits.length ? TUT.nowReady(a.waits) : TUT.nowAway(Math.max(1, a.now))];
  return [];
}

// "How to play": a few illustrated pages over the table
function guideHTML(i) {
  const ps = pages(), p = ps[i], last = i === ps.length - 1;
  const rows = p.tiles.map(r => `<div class="mjg-row">${r.map(k => (k == null ? '<span class="mjg-gap"></span>' : mjKind(k))).join('')}</div>`).join('');
  return `<div class="mjg-card" role="dialog" aria-modal="true" aria-label="${TUT.howTo()}">
    <button class="iconbtn mjg-x" data-act="mjguideclose" aria-label="${TUT.close()}">×</button>
    <div class="mjg-step">${ps.map((_, j) => `<i class="${j === i ? 'on' : ''}"></i>`).join('')}</div>
    <h2>${p.title}</h2><p>${p.text}</p>${rows ? `<div class="mjg-tiles">${rows}</div>` : ''}
    <div class="mjg-nav">
      ${i ? `<button class="btn" data-act="mjpage" data-p="${i - 1}">${TUT.back()}</button>` : '<span></span>'}
      ${last ? `${isTutor() ? '' : `<button class="btn on" data-act="mjtutoron">${TUT.turnOn()}</button>`}<button class="btn go" data-act="mjguideclose">${TUT.close()}</button>`
        : `<button class="btn go" data-act="mjpage" data-p="${i + 1}">${TUT.next()}</button>`}
    </div></div>`;
}
export function openGuide(i = 0) {
  let el = document.getElementById('mjGuide');
  if (!el) { el = document.createElement('div'); el.id = 'mjGuide'; el.className = 'mjguide'; document.body.appendChild(el); }
  el.hidden = false;
  el.innerHTML = guideHTML(Math.max(0, Math.min(pages().length - 1, i)));
}
const closeGuide = () => { const el = document.getElementById('mjGuide'); if (el) el.hidden = true; };
const syncTutorSwitch = () => { const sw = document.getElementById('mjTutorOn'); if (sw) sw.checked = isTutor(); };

/* ---------------- the table ---------------- */

const windOf = (h, seats, p) => (seats.indexOf(p) - h.dealer + 4) % 4;
const WIND_MARK = () => (isYue() ? ['東', '南', '西', '北'] : ['E', 'S', 'W', 'N']);

function meldsHTML(ms) {
  return ms.map(m => {
    // a concealed kong shows its two ends face down
    const tl = m.t.map((id, i) => (m.conc && (i === 0 || i === 3) ? '<span class="mj back"></span>' : mjTile(id)));
    return `<span class="mj-meld ${m.k}">${tl.join('')}</span>`;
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
      <div class="mj-name"><b class="mj-wind ${dealer ? 'dealer' : ''}" title="${SAY.seat(w, dealer)}">${WIND_MARK()[w]}</b><span>${p.cpu ? ic('bot') : ''}${esc(p.name)}</span><i title="${t('score')}">${h.scores[p.pid] || 0}</i>${p.pid !== pid && !reveal ? `<small class="mj-count" title="${t('inHand')}">${count}</small>` : ''}</div>
      ${h.melds[p.pid].length ? `<div class="mj-melds">${meldsHTML(h.melds[p.pid])}</div>` : ''}
      ${hidden}
      <div class="mj-pond">${pond}</div>
    </div>`;
  };
  let mid = '', over = '';
  if (h.stage === 'scored' && h.win) {
    const w = meOf(S, h.win.pid), from = h.win.from && meOf(S, h.win.from);
    over = `<div class="mj-win" style="${rackStyle(w.rc)}">
      <div class="mj-wintitle">${ic('trophy')}<span>${esc(SAY.winTitle(w.name))}</span></div>
      <div class="mj-winhand">${h.win.hand.map(id => mjTile(id)).join('')}${h.melds[w.pid].length ? `<span class="mj-gap"></span>${meldsHTML(h.melds[w.pid])}` : ''}</div>
      <div class="mj-items">${h.win.items.map(([nm, f]) => `<span>${esc(handName(nm))}${f ? ` <b>${f}</b>` : ''}</span>`).join('')}</div>
      <div class="mj-pts">${h.win.faan} ${t('faan')} · <b>+${h.win.pts}</b> · ${from ? esc(SAY.onDiscard(from.name)) : t('selfDrawn')}</div>
    </div>`;
  } else if (h.stage === 'drawn') {
    over = `<div class="mj-win drawn"><div class="mj-wintitle">${t('wallEmpty')}</div><div class="mj-pts">${t('nobody')}</div></div>`;
  }
  if (!over) {
    const last = h.last && h.stage === 'claim' ? meOf(S, h.last.pid) : null;
    mid = `<div class="mj-wall" title="${t('tilesLeft')}"><span class="mj back big"></span><b>${h.wall.length}</b><small>${t('left')}</small></div>
      ${last ? `<div class="mj-thrown">${mjTile(h.last.id, 'big last')}<span class="cc-by" style="${rackStyle(last.rc)}">${esc(last.name)}</span></div>` : ''}`;
  }
  // the line under the table
  let info = '';
  const me = meOf(S, pid), seatedMe = me && me.seat;
  if (h.stage === 'turn') {
    const c = meOf(S, S.turn);
    if (c && c.pid === pid) info = selfWin(S, me) ? t('canWin') : t('tapThrow');
    else if (c) info = esc(SAY.turnOf(c.name));
  } else if (h.stage === 'claim') {
    const d = meOf(S, h.last.pid), what = tileName(kindOf(h.last.id));
    info = esc(seatedMe && h.opts[pid] && !h.ans[pid] ? SAY.thrown(d.name, what) : SAY.anyone(d.name, what));
  } else info = t('next');
  const round = SAY.round(h.wind, h.handNo + 1, h.cfg.hands) + (+h.cfg.min ? SAY.smallest(h.cfg.min) : '');
  const tips = seatedMe ? tutorLines(adviceFor(S, pid)) : [];
  const help = `<div class="mj-help"><button class="btn small" data-act="mjhelp">? ${TUT.howTo()}</button>${seatedMe ? `<button class="btn small mjtut ${isTutor() ? 'on' : ''}" data-act="mjtutor" aria-pressed="${isTutor()}">🎓 ${TUT.label()}</button>` : ''}</div>`;
  // the very first Mahjong game on this device: show how to play
  if (firstLook()) setTimeout(() => openGuide(0), 300);
  box.innerHTML = `<div class="ct-table mahjong ${isYue() ? 'yue' : ''}">
    <div class="mj-felt">${seats.map(seat).join('')}<div class="mj-mid">${mid}</div>${over ? `<div class="mj-over">${over}</div>` : ''}</div>
    <div class="bj-info">${info}</div>
    ${tips.length ? `<div class="mj-tutor"><b>🎓 ${TUT.label()}</b>${tips.map(x => `<span>${esc(x)}</span>`).join('')}</div>` : ''}
    <div class="ht-rule">${round}</div>${help}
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
  // the tiles a pung or kong would use stand out
  const use = new Set();
  const o = h.stage === 'claim' && h.opts[pid] && !h.ans[pid] ? h.opts[pid] : null;
  if (o && (o.pung || o.kong)) for (const id of m.hand) if (kindOf(id) === kindOf(h.last.id)) use.add(id);
  const adv = adviceFor(S, pid), hint = adv && adv.kind === 'discard' ? adv.id : null;
  el.style.setProperty('--n', ids.length);
  el.classList.add('mjhand');
  el.innerHTML = ids.map(id => {
    const cls = [A.mjsel === id ? 'sel' : '', id === drew ? 'drawn' : '', use.has(id) ? 'use' : '', id === hint ? 'hint' : ''].join(' ');
    return `<button class="mjbtn ${id === drew ? 'drawn' : ''}" data-act="mjtile" data-id="${id}" aria-label="${tileName(kindOf(id))}${id === drew ? ` (${t('justDrawn')})` : ''}">${mjTile(id, cls)}</button>`;
  }).join('');
}

export function mahjongControls(x) {
  const { A, pid, ic, esc } = x, S = A.S, h = S.mj, m = meOf(S, pid);
  if (!h) return '';
  const chip = () => {
    const c = S.players.find(p => p.pid === S.turn);
    return c ? `<span class="turnchip" style="${x.rackStyle(c.rc)}">${c.cpu ? ic('bot') : ''}${c.pid === pid ? t('yourTurn') : esc(c.name)}</span>${!c.on ? `<button class="btn" data-act="skip">${ic('skip')}${t('skip')}</button>` : ''}` : '';
  };
  if (!m || !m.seat) return `${chip()}<span class="poolchip">${t('watching')}</span>`;
  if (h.stage === 'claim') {
    const o = h.opts[pid];
    if (!o || h.ans[pid]) return `<span class="poolchip">${o ? t('waitOthers') : t('waiting')}</span>`;
    const left = Math.max(0, h.clEnd - S.at);
    const adv = adviceFor(S, pid), best = adv && adv.kind === 'claim' ? adv.ans : null;
    const hc = (a, i) => (best && best.a === a && (a !== 'chow' || best.i === i) ? ' hint' : '');
    const k = kindOf(h.last.id);
    const chows = o.chows.map(([a, b], i) => `<button class="btn draw mjchow${hc('chow', i)}" data-act="mjchow" data-i="${i}">${t('chow')} <span class="mj-mini">${[a, k, b].sort((p, q) => p - q).map(q => `<span class="${q === k ? 'it' : ''}">${mjKind(q)}</span>`).join('')}</span></button>`).join('');
    return `${o.win ? `<button class="btn on mjwin" data-act="g:win">${ic('trophy')}${t('mahjong')}</button>` : ''}
      ${o.kong ? `<button class="btn go${hc('kong')}" data-act="g:kong">${t('kong')} <span class="mj-mini">${mjKind(k)}</span></button>` : ''}
      ${o.pung ? `<button class="btn go${hc('pung')}" data-act="g:pung">${t('pung')} <span class="mj-mini">${mjKind(k)}</span></button>` : ''}
      ${chows}
      <button class="btn${hc('pass')}" data-act="g:pass">${ic('skip')}${t('pass')}</button>
      <span class="mj-clock" title="${t('decide')}"><i style="animation-duration:${left}ms"></i></span>`;
  }
  if (h.stage !== 'turn') return `<span class="poolchip">${t('yourScore')}: <b>${h.scores[pid] || 0}</b></span>`;
  if (S.turn !== pid) return chip();
  const sel = A.mjsel != null && m.hand.includes(A.mjsel) ? A.mjsel : null;
  const can = selfWin(S, m);
  const kongs = h.wall.length ? kongsOf(h, m) : [];
  return `${can ? `<button class="btn on mjwin" data-act="g:win">${ic('trophy')}${t('mahjong')}</button>` : ''}
    ${kongs.map(k => `<button class="btn go" data-act="mjkong" data-k="${k}">${t('kong')} <span class="mj-mini">${mjKind(k)}</span></button>`).join('')}
    <button class="btn draw" data-act="mjdisc" ${sel == null ? 'disabled' : ''}>${ic('arrow')}${t('throw')}${sel != null ? ` <span class="mj-mini">${mjTile(sel)}</span>` : ''}</button>
    ${sel == null ? `<span class="poolchip">${t('tapTile')}</span>` : ''}`;
}

// A tap on my tiles or one of the buttons: returns a move to send, or null (the selection changed).
export function mjTap(A, pid, act, b) {
  // the guide and the Tutor switch work any time
  if (act === 'mjhelp') { openGuide(0); return null; }
  if (act === 'mjpage') { openGuide(+b.dataset.p); return null; }
  if (act === 'mjguideclose') { closeGuide(); return null; }
  if (act === 'mjtutor' || act === 'mjtutoron') { setTutor(act === 'mjtutoron' ? true : !isTutor()); syncTutorSwitch(); if (act === 'mjtutoron') closeGuide(); return null; }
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
export const MJ_ACTS = ['mjtile', 'mjdisc', 'mjkong', 'mjchow', 'mjhelp', 'mjpage', 'mjguideclose', 'mjtutor', 'mjtutoron'];
export { windName };
