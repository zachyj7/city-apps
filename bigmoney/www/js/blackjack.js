// The blackjack screen you get when you sit down: chips to build a bet, the two side bets, the play buttons
// (with keyboard keys and optional basic-strategy hints), results, and your own stats and hand history.
// The Room in room.js deals and pays; this only shows its state and sends choices.
import { G, S, save, bjFresh } from './state.js';
import { $, fmt, esc, card, chip, toast, openPanel, closePanel } from './ui.js';
import { bjTotal, bjLabel, bjAdvice, bjCanSplit } from './cards.js';
import { sfx } from './audio.js';
import { DENOMS } from './bj3d.js';

const el = () => $('#bjui');
const U = { spot: 'bet', stake: { bet: 0, pp: 0, t3: 0 }, undo: [], last: null, counted: -1, seen: new Set(), auto: -1, shown: -1 };
const ACTS = [['hit', 'Hit', 'H'], ['stand', 'Stand', 'S'], ['double', 'Double', 'D'], ['split', 'Split', 'P'], ['surrender', 'Surrender', 'R']];
const st = () => G.seat && G.seat.k === 'bj' && G.bj[G.seat.id];
const mine = s => s && s.seats[G.seat.i];
const send = (a, x = {}) => G.send({ t: 'bj', tb: G.seat.id, a, ...x });
const sideMax = s => Math.floor(s.max / 4);

export function initBlackjack() {
  el().addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    if (b.dataset.chip) addChip(+b.dataset.chip);
    else if (b.dataset.spot) { U.spot = b.dataset.spot; sfx('click'); render(); }
    else if (b.dataset.a) act(b.dataset.a);
    else if (b.dataset.b) menu(b.dataset.b);
  });
  addEventListener('keydown', e => {
    if (!st() || G.mode !== 'seat' || e.repeat) return;
    const a = document.activeElement;
    if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA')) return;
    const k = { KeyH: 'hit', KeyS: 'stand', KeyD: 'double', KeyP: 'split', KeyR: 'surrender', Space: 'deal', KeyC: 'clear', KeyZ: 'undo', KeyY: 'insyes', KeyN: 'insno' }[e.code];
    if (!k) return;
    e.preventDefault();
    const btn = el().querySelector(`[data-a="${k === 'deal' ? (el().querySelector('[data-a="deal"]') ? 'deal' : 'rebet') : k}"]`);
    if (btn && !btn.disabled) btn.click();
  });
  setInterval(() => {
    const t = el().querySelector('[data-dl]');
    if (!t) return;
    const left = Math.max(0, (+t.dataset.dl - Date.now()) / 1000), tot = +t.dataset.tot || 20;
    t.style.setProperty('--p', Math.min(1, left / tot));
    t.querySelector('b').textContent = Math.ceil(left);
  }, 200);
}

// ------------------------------------------------------------------ betting
function stakeTotal() { return U.stake.bet + U.stake.pp + U.stake.t3; }
function addChip(v) {
  const s = st(); if (!s) return;
  const cap = U.spot === 'bet' ? s.max : sideMax(s);
  if (U.stake[U.spot] + v > cap) return toast(`${U.spot === 'bet' ? 'Table' : 'Side bet'} maximum is ${fmt(cap)}`, 'bad');
  if (stakeTotal() + v > S.money) return toast('Not enough money', 'bad');
  U.undo.push([U.spot, v]);
  U.stake[U.spot] += v;
  sfx('chip');
  render();
}
function placeBet(x) {
  const s = st(), me = mine(s);
  if (!s || s.phase !== 'bet' || me.bet) return;
  if (x.bet < s.min) return toast(`Minimum bet is ${fmt(s.min)}`, 'bad');
  if (x.bet + x.pp + x.t3 > S.money) return toast('Not enough money', 'bad');
  U.last = { ...x };
  send('bet', { amt: x.bet, pp: x.pp, t3: x.t3 });
  U.stake = { bet: 0, pp: 0, t3: 0 }; U.undo = []; U.spot = 'bet';
  sfx('chip');
}

function act(a) {
  const s = st(); if (!s) return;
  sfx('click');
  switch (a) {
    case 'deal': return placeBet(U.stake);
    case 'rebet': return U.last && placeBet(U.last);
    case 'double2': if (U.last) placeBet({ bet: Math.min(s.max, U.last.bet * 2), pp: Math.min(sideMax(s), U.last.pp * 2), t3: Math.min(sideMax(s), U.last.t3 * 2) }); return;
    case 'clear': U.stake = { bet: 0, pp: 0, t3: 0 }; U.undo = []; return render();
    case 'undo': { const u = U.undo.pop(); if (u) U.stake[u[0]] -= u[1]; return render(); }
    case 'auto': S.bjOpts.auto = !S.bjOpts.auto; save(); return render();
    case 'unbet': return send('unbet');
    case 'insyes': return send('ins', { amt: 1 });
    case 'insno': return send('ins', { amt: 0 });
    case 'leave': return send('leave');
    default: return send(a);
  }
}

function menu(b) {
  if (b === 'hints') { S.bjOpts.hints = !S.bjOpts.hints; save(); toast(S.bjOpts.hints ? 'Strategy hints on: the best play glows' : 'Hints off'); return render(); }
  if (b === 'stats') return openStats();
  if (b === 'rules') return openRules();
  if (b === 'leave') return act('leave');
}
// Panels over the table: keep the player seated when they close.
const panel = o => openPanel({ ...o, close: () => { if (G.seat) G.mode = 'seat'; } });

// ------------------------------------------------------------------ state from the room
export function onBJState(s, old) {
  if (!G.seat || G.seat.k !== 'bj' || G.seat.id !== s.id) return;
  const me = mine(s);
  if (!me) return;
  // a new round: forget which cards were already animated
  if (!old || old.round !== s.round) U.seen.clear();
  if (s.shuffled && s.shuffled === s.round && U.shown !== s.round && s.phase !== 'bet') { U.shown = s.round; toast('🔀 Fresh shoe: six new decks'); sfx('shuffle'); }
  // auto rebet at the start of each betting round
  if (s.phase === 'bet' && !me.bet && S.bjOpts.auto && U.last && U.auto !== s.round) {
    U.auto = s.round;
    if (U.last.bet + U.last.pp + U.last.t3 <= S.money) setTimeout(() => { const n = st(); if (n && n.phase === 'bet' && !mine(n).bet) placeBet(U.last); }, 600);
  }
  if (s.phase === 'done' && me.hands.length && U.counted !== s.round) { U.counted = s.round; record(s, me); }
  if (old && old.phase === 'ins' && s.phase !== 'ins' && s.dealer[1] >= 0 && me.ins > 0) toast(`Insurance pays ${fmt(me.ins * 3)}`, 'good');
  if (old && !old.seats[G.seat.i]?.side?.length && me.side && me.side.some(x => x.win)) {
    for (const x of me.side) if (x.win) toast(`🎉 ${x.name}! Side bet pays ${fmt(x.win)}`, 'good');
    sfx('win');
  }
  render();
}

// Book a finished hand into the player's stats and history.
function record(s, me) {
  const B = S.bj, net = me.net;
  B.rounds++;
  for (const h of me.hands) {
    B.hands++;
    if (h.res === 'WIN' || h.res === 'BLACKJACK') B.wins++;
    else if (h.res === 'PUSH') B.pushes++;
    else B.losses++;
    if (h.res === 'BLACKJACK') B.bjs++;
    if (h.dbl) { B.doubles++; if (h.res === 'WIN') B.dblWins++; }
    if (h.res === 'SURRENDER') B.surr++;
  }
  if (me.hands.length > 1) B.splits++;
  B.sideWins += (me.side || []).filter(x => x.win).length;
  B.net += net;
  B.best = Math.max(B.best, net);
  B.streak = net > 0 ? Math.max(1, B.streak + 1) : net < 0 ? Math.min(-1, B.streak - 1) : B.streak;
  B.bestStreak = Math.max(B.bestStreak, B.streak);
  S.bjHist.unshift({ d: s.dealer, h: me.hands.map(h => [h.cards, h.res, h.bet]), net, at: Date.now() });
  S.bjHist.length = Math.min(S.bjHist.length, 30);
  save();
  const top = me.hands.some(h => h.res === 'BLACKJACK');
  sfx(top ? 'big' : net > 0 ? 'win' : net < 0 ? 'lose' : 'click');
  if (top && G.fx) G.fx.confetti && G.fx.confetti();
}

// ------------------------------------------------------------------ drawing
function timer(s, tot) {
  return s.tl ? `<span class="ring" data-dl="${s.at + s.tl}" data-tot="${tot}" style="--p:1"><b>${Math.ceil(s.tl / 1000)}</b></span>` : '';
}
function badge(cards, cls = '') {
  const l = bjLabel(cards);
  if (!l) return '';
  const t = bjTotal(cards.filter(c => c >= 0)).t;
  return `<span class="tot ${cls} ${l === 'BJ' ? 'bj' : t > 21 ? 'bust' : ''}">${l === 'BJ' ? 'Blackjack' : l}</span>`;
}
const RES = { WIN: 'Win', BLACKJACK: 'Blackjack!', PUSH: 'Push', LOSE: 'Lose', BUST: 'Bust', SURRENDER: 'Surrendered' };

function render() {
  const s = st();
  if (!s) return;
  const i = G.seat.i, me = s.seats[i];
  if (!me) return;
  el().innerHTML = top(s) + dealer(s) + others(s, i) + `<div class="bj-bottom">${hands(s, me)}<div class="bj-ctl">${controls(s, me)}</div><button data-b="leave" class="x bj-leave">Leave</button></div>`;
}

function top(s) {
  const left = s.shoe / (s.shoeOf || 312);
  return `<div class="bj-top">
    <div class="bj-title"><b>Blackjack</b><span>${fmt(s.min)} – ${fmt(s.max)} · 3:2 · dealer stands on 17</span></div>
    <div class="shoe" title="Cards left in the shoe: ${s.shoe}"><span>Shoe</span><i><em style="width:${Math.round(left * 100)}%"></em><u style="left:25%"></u></i></div>
    <button data-b="hints" class="tb ${S.bjOpts.hints ? 'on' : ''}" title="Strategy hints">💡</button>
    <button data-b="stats" class="tb" title="Your stats and history">📊</button>
    <button data-b="rules" class="tb" title="Rules and payouts">?</button></div>`;
}

function dealer(s) {
  const d = s.dealer, msg = s.msg || (s.phase === 'bet' ? 'Place your bets' : s.phase === 'dealer' ? 'Dealer draws…' : '');
  return `<div class="bj-dealer">
    ${msg ? `<div class="bubble">${esc(msg)}</div>` : ''}
    ${d.length ? `<div class="dtot">Dealer ${badge(d, 'dl')}</div>` : ''}</div>`;
}

function others(s, i) {
  const o = s.seats.map((x, j) => x && j !== i ? x : null).filter(Boolean);
  if (!o.length) return '';
  return `<div class="bj-others">${o.map(x => {
    const j = s.seats.indexOf(x);
    return `<div class="op ${s.turn === j ? 'turn' : ''}"><div class="nm">${esc(x.name)}</div>
      ${x.hands.map(h => `<div class="mini">${badge(h.cards)} ${h.res ? `<span class="res ${h.res}">${RES[h.res]}</span>` : ''}</div>`).join('')
        || `<div class="dim">${x.bet ? 'bet ' + fmt(x.bet) : 'watching'}</div>`}</div>`;
  }).join('')}</div>`;
}

function hands(s, me) {
  if (!me.hands.length) return '';
  return `<div class="bj-hands">${me.hands.map((h, k) => {
    const active = s.phase === 'play' && s.turn === G.seat.i && s.hand === k;
    const win = h.res === 'SURRENDER' ? 0 : h.win - h.bet; // profit, not the stake coming back
    return `<div class="bj-hand ${active ? 'active' : ''} ${h.res ? 'r-' + h.res : ''}">
      <div class="meta">${badge(h.cards)}<span class="stake">${chip(h.bet, 'sm')}${fmt(h.bet)}${h.dbl ? ' <em>×2</em>' : ''}</span></div>
      ${h.res ? `<div class="res ${h.res}">${RES[h.res]}${win > 0 ? ' +' + fmt(win) : h.res === 'SURRENDER' ? ' ' + fmt(h.win) + ' back' : ''}</div>` : ''}</div>`;
  }).join('')}</div>`;
}

function controls(s, me) {
  const tl = timer(s, s.phase === 'play' ? 20 : s.phase === 'ins' ? 9 : 12);
  if (s.phase === 'bet') {
    if (me.bet) return `<div class="msg">Bet in: ${fmt(me.bet)}${me.pp ? ` · PP ${fmt(me.pp)}` : ''}${me.t3 ? ` · 21+3 ${fmt(me.t3)}` : ''}. Waiting for the deal ${tl}</div>
      <div class="row"><button class="big" data-a="unbet">Take it back</button></div>`;
    const x = U.stake, chips = DENOMS.slice().reverse().filter(v => v <= s.max && v >= Math.min(5, s.min));
    const spot = (k, lab) => `<button class="spot ${U.spot === k ? 'on' : ''} ${k}" data-spot="${k}"><span>${lab}</span><b>${x[k] ? fmt(x[k]) : '—'}</b></button>`;
    return `<div class="spots">${spot('pp', 'Perfect Pairs')}${spot('bet', 'Main bet')}${spot('t3', '21+3')}</div>
      <div class="rack">${chips.map(v => `<button class="chipbtn" data-chip="${v}" ${v > S.money - stakeTotal() ? 'disabled' : ''}>${chip(v)}</button>`).join('')}</div>
      <div class="row">
        <button class="sm" data-a="undo" ${U.undo.length ? '' : 'disabled'}>Undo <kbd>Z</kbd></button>
        <button class="sm" data-a="clear" ${stakeTotal() ? '' : 'disabled'}>Clear</button>
        ${U.last ? `<button class="sm" data-a="rebet">Rebet ${fmt(U.last.bet + U.last.pp + U.last.t3)}</button><button class="sm" data-a="double2">2×</button>` : ''}
        <button class="sm tog ${S.bjOpts.auto ? 'on' : ''}" data-a="auto" title="Bet the same again every hand">Auto</button>
        <button class="big gold" data-a="deal" ${x.bet >= s.min ? '' : 'disabled'}>Deal ${x.bet ? fmt(stakeTotal()) : ''} <kbd>Space</kbd></button> ${tl}
      </div>`;
  }
  if (!me.hands.length) return `<div class="msg dim">Sitting this hand out. You're in on the next one. ${tl}</div>`;
  if (s.phase === 'ins') {
    if (me.ins >= 0) return `<div class="msg">${me.ins ? `Insured for ${fmt(me.ins)}.` : 'No insurance.'} The dealer will check for blackjack. ${tl}</div>`;
    const c = Math.floor(me.bet / 2);
    return `<div class="msg">The dealer shows an ace. Insure against blackjack for ${fmt(c)}? It pays 2 to 1. ${tl}</div>
      <div class="row"><button class="big gold" data-a="insyes" ${c > S.money ? 'disabled' : ''}>Insure ${fmt(c)} <kbd>Y</kbd></button><button class="big" data-a="insno">No thanks <kbd>N</kbd></button></div>`;
  }
  if (s.phase === 'play' && s.turn === G.seat.i) {
    const h = me.hands[s.hand], up = s.dealer[0];
    const can = { hit: true, stand: true, double: h.cards.length === 2 && !h.aces && h.bet <= S.money,
      split: bjCanSplit(h.cards) && me.hands.length < 4 && !h.aces && h.bet <= S.money, surrender: h.cards.length === 2 && me.hands.length === 1 };
    const tip = S.bjOpts.hints ? bjAdvice(h.cards, up, can) : '';
    return `<div class="msg">${me.hands.length > 1 ? `Hand ${s.hand + 1} of ${me.hands.length}: ` : ''}<b>${bjLabel(h.cards)}</b> against the dealer's ${bjLabel([up])}. ${tip ? `<span class="tipnote">Book says <b>${tip}</b></span>` : ''} ${tl}</div>
      <div class="row acts">${ACTS.filter(([a]) => a !== 'surrender' || can.surrender).map(([a, lab, key]) => `<button class="big act ${a} ${tip === a ? 'tip' : ''}" data-a="${a}" ${can[a] ? '' : 'disabled'}>${lab} <kbd>${key}</kbd></button>`).join('')}</div>`;
  }
  if (s.phase === 'play') return `<div class="msg dim">Waiting for ${esc((s.seats[s.turn] || {}).name || 'the next player')}… ${tl}</div>`;
  if (s.phase === 'dealer') return '<div class="msg dim">The dealer plays…</div>';
  // done
  const net = me.net, side = (me.side || []).filter(x => x.win);
  return `<div class="banner ${net > 0 ? 'up' : net < 0 ? 'down' : 'even'}">${net > 0 ? `You win ${fmt(net)}` : net < 0 ? `You lose ${fmt(-net)}` : 'Push: your money back'}</div>
    ${side.length ? `<div class="msg">${side.map(x => `${esc(x.name)} +${fmt(x.win)}`).join(' · ')}</div>` : ''}
    <div class="msg dim">Next hand in a moment… ${tl}</div>`;
}

// ------------------------------------------------------------------ panels
function openStats() {
  const B = S.bj, pct = n => B.hands ? Math.round(n / B.hands * 100) + '%' : '—';
  const b = panel({ title: '📊 Your blackjack', cls: 'bjstats' });
  b.innerHTML = `<div class="statgrid">
    ${[['Hands', B.hands], ['Won', `${B.wins} <i>${pct(B.wins)}</i>`], ['Lost', `${B.losses} <i>${pct(B.losses)}</i>`], ['Pushes', B.pushes],
       ['Blackjacks', B.bjs], ['Doubles won', `${B.dblWins} / ${B.doubles}`], ['Splits', B.splits], ['Side bets hit', B.sideWins],
       ['Net', `<span class="${B.net >= 0 ? 'up' : 'down'}">${fmt(B.net)}</span>`], ['Best hand', fmt(B.best)], ['Best streak', B.bestStreak === 1 ? '1 win' : B.bestStreak + ' wins'],
       ['Streak now', B.streak > 0 ? `${B.streak} won` : B.streak < 0 ? `${-B.streak} lost` : '—']].map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('')}
  </div>
  <h3>Last hands</h3>
  <div class="hist">${S.bjHist.length ? S.bjHist.map(r => `<div class="hrow">
    <span class="dl">${r.d.map(c => card(c, 'xs')).join('')}</span>
    <span class="hs">${r.h.map(([cs, res]) => `<span class="hh">${cs.map(c => card(c, 'xs')).join('')}<i class="res ${res}">${RES[res] || res}</i></span>`).join('')}</span>
    <b class="${r.net > 0 ? 'up' : r.net < 0 ? 'down' : ''}">${r.net > 0 ? '+' : ''}${fmt(r.net)}</b></div>`).join('') : '<p class="dim">No hands yet.</p>'}</div>
  <div class="row"><button class="chip" data-reset>Reset stats</button></div>`;
  b.querySelector('[data-reset]').onclick = () => {
    if (!confirm('Reset your blackjack stats and history?')) return;
    S.bj = bjFresh(); S.bjHist = []; save(); closePanel(); openStats();
  };
}

function openRules() {
  const b = panel({ title: '♠ How this table plays', cls: 'bjrules' });
  b.innerHTML = `<ul>
    <li>Six decks, reshuffled when the cut card comes out (about three quarters of the way through).</li>
    <li>The dealer stands on all 17s and checks for blackjack under an ace or a ten.</li>
    <li><b>Double</b> on any first two cards, after splitting too. <b>Split</b> pairs up to four hands. Split aces get one card each.</li>
    <li><b>Surrender</b> your first two cards to get half your bet back.</li>
    <li><b>Insurance</b> is offered when the dealer shows an ace. It costs half your bet and pays 2 to 1.</li>
  </ul>
  <table class="pays"><tr><th colspan="2">Main bet</th></tr><tr><td>Blackjack</td><td>3 to 2</td></tr><tr><td>Win</td><td>1 to 1</td></tr><tr><td>Insurance</td><td>2 to 1</td></tr>
    <tr><th colspan="2">Perfect Pairs (your first two cards)</th></tr><tr><td>Perfect pair (same suit)</td><td>25 to 1</td></tr><tr><td>Coloured pair</td><td>12 to 1</td></tr><tr><td>Mixed pair</td><td>6 to 1</td></tr>
    <tr><th colspan="2">21+3 (your two cards and the dealer's up card)</th></tr><tr><td>Suited trips</td><td>100 to 1</td></tr><tr><td>Straight flush</td><td>40 to 1</td></tr><tr><td>Three of a kind</td><td>30 to 1</td></tr><tr><td>Straight</td><td>10 to 1</td></tr><tr><td>Flush</td><td>5 to 1</td></tr></table>
  <p class="dim">Keys: <kbd>H</kbd> hit, <kbd>S</kbd> stand, <kbd>D</kbd> double, <kbd>P</kbd> split, <kbd>R</kbd> surrender, <kbd>Space</kbd> deal or rebet, <kbd>Z</kbd> undo a chip.
  Side bets go up to a quarter of the table maximum.</p>`;
}

export function showBJ(on) {
  el().classList.toggle('hidden', !on);
  if (!on) { el().innerHTML = ''; U.stake = { bet: 0, pp: 0, t3: 0 }; U.undo = []; }
}
