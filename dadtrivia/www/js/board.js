// Turning a text file of questions into a board.
//
//   GARAGE STORIES           <- a category: a line in capitals (or starting with #). Optional
//   1. (2 points) Question   <- one question per line; the number and any note about points are optional and never shown
//   A. Choice                <- multiple choice: the choices go on the lines right under their question
//   Final: Question          <- kept off the board: it's the question for the final round
//   // note                  <- ignored
//
// If the questions are numbered, other lines (scoring rules, notes) are ignored too. There are no answers, the host knows
// them; a line written "Question | Answer" still loads, but the part after the | is dropped and never shown.
//
// With categories, each one gets a column (or a few side by side, if it's long), lowest points at the top. Without, the
// questions are shuffled and each column gets a random funny header about dads. Either way the dollar values rise down
// every column: $100 on the top row, $200 on the next, and so on. A question's choices travel inside its text, one per
// line; splitChoices() takes them apart again for the screen.

export const STEP = 100;
export const MAX_CELLS = 200;
const SHAPE = 1.1;   // columns per row that fills a 16:9 TV with tiles about 1.6 times as wide as tall

// Column headers: random things about dads. Short, so they fit on a tile.
export const DAD_HEADERS = [
  'Dad Jokes', 'Thermostat Police', 'Socks & Sandals', 'Ask Your Mother', 'Asleep in the Recliner',
  'Hi Hungry, I\'m Dad', 'Who Left the Lights On?', 'The Shortcut', 'Cargo Shorts', 'Back in My Day',
  'Garage Treasures', 'Remote Control Hog', 'Grill Talk', 'Lawn Stripes', 'Duct Tape Fixes',
  'Weather Channel Fan', 'Hardware Store Trips', 'Are We There Yet?', 'Oldies Station', 'Dad Bod',
  'Sunday Naps', 'Pull My Finger', 'Leftovers Again', 'World-Class Snoring', 'Tucked-In Shirts',
  'Coffee, Black', 'Car Talk', 'Fanny Packs', 'Bad Puns', 'Was That a Tip?', 'Fix It Myself',
  'Dad Dancing', 'Stock in the Electric Co.', 'Mower Rides',
  'Measure Twice', 'Sit Up Straight', 'Not Lost, Exploring', 'Dad Sneakers', 'Gone Fishin\'',
];

const NUM = /^\d{1,3}\s*[.)]\s*/, CHOICE = /^([A-H])\s*[.)]\s+/;
const isCaps = l => /[A-Z]{2}/.test(l) && !/[a-z?]/.test(l) && l.length <= 60;
const POINTS = /\s*\([^()]*\bpoints?\b[^()]*\)/gi;   // "(2 points)", "(1 point for each correct city)"

export function parseQuestions(text) {
  const lines = String(text || '').replace(/^\uFEFF/, '').split(/\r\n?|[\n\u2028\u2029]/).map(l => l.replace(/[\s\u00a0]+/g, ' ').trim());
  const real = lines.filter(l => l && !l.startsWith('//'));
  const numbered = real.filter(l => NUM.test(l)).length >= 2;
  const caps = real.filter(isCaps).length < real.length / 2;   // a file typed all in capitals has no headings
  const qs = [], skipped = []; let final = '', cat = '', last = null;
  lines.forEach((line, i) => {
    if (!line || line.startsWith('//')) return;
    const c = line.match(CHOICE);
    if (c && last && c[1].charCodeAt(0) === 65 + last.choices.length) { last.choices.push(line.replace(CHOICE, '')); return; }
    if (line.startsWith('#')) { cat = line.replace(/^#+\s*/, '').replace(/^category:?\s*/i, ''); last = null; return; }
    const fin = line.replace(NUM, '').match(/^final(?: question| round)?\s*:\s*(.+)$/i);
    if (fin) { final = fin[1].split('|')[0].trim(); last = null; return; }
    if (caps && isCaps(line) && !NUM.test(line)) { cat = line; last = null; return; }
    if (numbered && !NUM.test(line)) return;
    const bar = line.indexOf('|'), raw = (bar < 0 ? line : line.slice(0, bar)).replace(NUM, '');
    const note = raw.match(/^\((?:up to )?(\d+) points?\b/i);
    const q = raw.replace(POINTS, '').replace(/^\s*(?:tricky )?multiple choice\s*:\s*/i, '').trim();
    if (!q) { skipped.push(i + 1); return; }
    qs.push(last = { q, cat, pts: note ? +note[1] : 0, choices: [] });
  });
  // one lone "A." wasn't multiple choice after all
  for (const q of qs) if (q.choices.length === 1) { q.q += ' A. ' + q.choices[0]; q.choices = []; }
  return { qs, skipped, final };
}

const packed = q => [q.q, ...q.choices.map((c, i) => `${String.fromCharCode(65 + i)}. ${c}`)].join('\n');
export function splitChoices(text) {
  const [q, ...rest] = String(text || '').split('\n'), ok = rest.length > 1 && rest.every(l => CHOICE.test(l));
  return ok ? { q, choices: rest.map(l => ({ k: l[0], t: l.replace(CHOICE, '') })) } : { q: String(text || ''), choices: [] };
}

const shuffle = arr => { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; };

// Returns { cats (one header per column), cells:[{c, r, q, a, v}] } or { error }.
export function makeBoard(text) {
  const { qs, skipped, final } = parseQuestions(text);
  if (!qs.length) return { error: 'No questions found. Put one question on each line.' };
  const extra = { final, skipped, dropped: Math.max(0, qs.length - MAX_CELLS) };
  if (qs.some(q => q.cat)) return { ...byCategory(qs.slice(0, MAX_CELLS)), ...extra };
  const list = shuffle(qs.slice(0, MAX_CELLS)), n = list.length;
  const R = Math.max(1, Math.round(Math.sqrt(n / SHAPE)));   // rows to aim for
  const cols = Math.ceil(n / R), rows = Math.ceil(n / cols);
  const full = (rows - 1) * cols, pad = Math.floor((cols - (n - full)) / 2);   // a short last row sits in the middle
  const cells = list.map((q, i) => {
    const r = Math.floor(i / cols);
    return { c: i % cols + (i >= full ? pad : 0), r, q: packed(q), a: '', v: (r + 1) * STEP };
  });
  const heads = shuffle(DAD_HEADERS.slice());
  const cats = Array.from({ length: cols }, (_, i) => heads[i % heads.length] + (i >= heads.length ? ' ' + (Math.floor(i / heads.length) + 1) : ''));
  return { cats, cells, ...extra };
}

// A column per category, or a few side by side under one header when it's long: as many rows as gives a good shape for the
// TV without leaving many blanks.
function byCategory(qs) {
  const groups = new Map();
  for (const q of qs) { const k = q.cat || 'More about Dad'; groups.set(k, [...(groups.get(k) || []), q]); }
  const sizes = [...groups.values()].map(g => g.length), colsAt = R => sizes.reduce((n, s) => n + Math.ceil(s / R), 0);
  let R = 1, best = Infinity;
  for (let r = 1; r <= Math.max(...sizes); r++) {
    const cols = colsAt(r), score = Math.abs(Math.log(cols / r / 1.4)) + (cols * r - qs.length) / qs.length;
    if (cols <= 60 && score < best) { best = score; R = r; }
  }
  const cats = [], cells = [];
  for (const [name, g] of groups) {
    const k = Math.ceil(g.length / R), at = cats.length;
    g.map((q, i) => ({ q, i })).sort((a, b) => a.q.pts - b.q.pts || a.i - b.i)   // easier ones up top
      .forEach(({ q }, i) => { const r = Math.floor(i / k); cells.push({ c: at + i % k, r, q: packed(q), a: '', v: (r + 1) * STEP }); });
    for (let i = 0; i < k; i++) cats.push(name);
  }
  return { cats, cells };
}
