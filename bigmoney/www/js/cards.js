// Cards are integers 0..51: rank = c % 13 (0 is a two, 12 an ace), suit = floor(c / 13).
export const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
export const SUITS = ['♠', '♥', '♦', '♣'];
export const HAND_NAMES = ['High Card', 'Pair', 'Two Pair', 'Three of a Kind', 'Straight', 'Flush', 'Full House', 'Four of a Kind', 'Straight Flush'];
const CAT = 13 ** 5;

export function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function newDeck(decks = 1) {
  const d = [];
  for (let n = 0; n < decks; n++) for (let c = 0; c < 52; c++) d.push(c);
  return shuffle(d);
}

export function bjTotal(cards) {
  let t = 0, aces = 0;
  for (const c of cards) {
    const r = c % 13;
    if (r === 12) { t += 11; aces++; } else if (r >= 8) t += 10; else t += r + 2;
  }
  while (t > 21 && aces) { t -= 10; aces--; }
  return { t, soft: aces > 0 };
}

export const bjValue = c => { const r = c % 13; return r === 12 ? 11 : r >= 8 ? 10 : r + 2; };
export const bjCanSplit = cs => cs.length === 2 && bjValue(cs[0]) === bjValue(cs[1]);
// "7/17" for a soft hand that could still be either, else the number
export function bjLabel(cards) {
  const v = cards.filter(c => c >= 0);
  if (!v.length) return '';
  const { t, soft } = bjTotal(v);
  if (v.length === 2 && t === 21) return 'BJ';
  return soft && t < 21 ? `${t - 10}/${t}` : String(t);
}

// Side bets. Each returns [name, pays n to 1] or ['', 0].
export function perfectPairs([a, b]) {
  if (a % 13 !== b % 13) return ['', 0];
  const sa = (a / 13) | 0, sb = (b / 13) | 0, red = x => x === 1 || x === 2;
  if (sa === sb) return ['Perfect Pair', 25];
  if (red(sa) === red(sb)) return ['Coloured Pair', 12];
  return ['Mixed Pair', 6];
}
export function twentyOneThree(cs) {
  const r = cs.map(c => c % 13).sort((x, y) => x - y), su = cs.map(c => (c / 13) | 0);
  const flush = su[0] === su[1] && su[1] === su[2];
  const trips = r[0] === r[2];
  const straight = !trips && ((r[2] - r[0] === 2 && r[1] - r[0] === 1) || (r[0] === 0 && r[1] === 1 && r[2] === 12));
  if (trips && flush) return ['Suited Trips', 100];
  if (straight && flush) return ['Straight Flush', 40];
  if (trips) return ['Three of a Kind', 30];
  if (straight) return ['Straight', 10];
  if (flush) return ['Flush', 5];
  return ['', 0];
}

// Basic strategy for this table (6 decks, dealer stands on soft 17, double after split, late surrender).
// up: the dealer's up card. Returns 'hit' | 'stand' | 'double' | 'split' | 'surrender'.
export function bjAdvice(cards, up, can = {}) {
  const d = bjValue(up), { t, soft } = bjTotal(cards), two = cards.length === 2;
  const dbl = x => (two && can.double ? 'double' : x);
  if (two && can.split && bjCanSplit(cards)) {
    const p = bjValue(cards[0]);
    const yes = { 11: true, 8: true, 10: false, 5: false, 9: d !== 7 && d < 10, 7: d <= 7, 6: d <= 6, 4: d === 5 || d === 6, 3: d <= 7, 2: d <= 7 }[p];
    if (yes) return 'split';
  }
  if (two && can.surrender && !soft && ((t === 16 && d >= 9) || (t === 15 && d === 10))) return 'surrender';
  if (soft && t < 21) {
    if (t >= 20) return 'stand';
    if (t === 19) return d === 6 ? dbl('stand') : 'stand';
    if (t === 18) return d <= 6 ? dbl('stand') : d <= 8 ? 'stand' : 'hit';
    if (t === 17) return d >= 3 && d <= 6 ? dbl('hit') : 'hit';
    if (t >= 15) return d >= 4 && d <= 6 ? dbl('hit') : 'hit';
    return d >= 5 && d <= 6 ? dbl('hit') : 'hit';
  }
  if (t >= 17) return 'stand';
  if (t >= 13) return d <= 6 ? 'stand' : 'hit';
  if (t === 12) return d >= 4 && d <= 6 ? 'stand' : 'hit';
  if (t === 11) return dbl('hit');
  if (t === 10) return d <= 9 ? dbl('hit') : 'hit';
  if (t === 9) return d >= 3 && d <= 6 ? dbl('hit') : 'hit';
  return 'hit';
}

// Best poker hand from up to seven cards, as one number: higher wins, equal ties.
export function evalHand(cs) {
  const rc = new Array(13).fill(0), sc = [0, 0, 0, 0], sm = [0, 0, 0, 0];
  let mask = 0;
  for (const c of cs) { const r = c % 13, s = (c / 13) | 0; rc[r]++; sc[s]++; sm[s] |= 1 << r; mask |= 1 << r; }
  const straightHi = m => {
    for (let h = 12; h >= 4; h--) if (((m >> (h - 4)) & 31) === 31) return h;
    return (m & 0x100f) === 0x100f ? 3 : -1;
  };
  const pack = (cat, ks) => { let v = cat; for (let i = 0; i < 5; i++) v = v * 13 + (ks[i] || 0); return v; };
  const kick = (ex, n) => { const o = []; for (let r = 12; r >= 0 && o.length < n; r--) if (rc[r] && !ex.includes(r)) o.push(r); return o; };
  let fs = -1;
  for (let s = 0; s < 4; s++) if (sc[s] >= 5) fs = s;
  if (fs >= 0) { const h = straightHi(sm[fs]); if (h >= 0) return pack(8, [h]); }
  const g = [];
  for (let r = 12; r >= 0; r--) if (rc[r]) g.push([rc[r], r]);
  g.sort((a, b) => b[0] - a[0] || b[1] - a[1]);
  if (!g.length) return 0;
  if (g[0][0] === 4) return pack(7, [g[0][1], ...kick([g[0][1]], 1)]);
  if (g[0][0] === 3 && g[1] && g[1][0] >= 2) return pack(6, [g[0][1], g[1][1]]);
  if (fs >= 0) { const o = []; for (let r = 12; r >= 0 && o.length < 5; r--) if ((sm[fs] >> r) & 1) o.push(r); return pack(5, o); }
  const sh = straightHi(mask);
  if (sh >= 0) return pack(4, [sh]);
  if (g[0][0] === 3) return pack(3, [g[0][1], ...kick([g[0][1]], 2)]);
  if (g[0][0] === 2 && g[1] && g[1][0] === 2) return pack(2, [g[0][1], g[1][1], ...kick([g[0][1], g[1][1]], 1)]);
  if (g[0][0] === 2) return pack(1, [g[0][1], ...kick([g[0][1]], 3)]);
  return pack(0, kick([], 5));
}

export const handCat = v => Math.floor(v / CAT);
export const handName = v => HAND_NAMES[handCat(v)];
