// Turning a plain text file of questions into a board.
//
//   Question                 <- one question per line; no answers, the host knows them
//   (a line written "Question | Answer" still loads; the part after the | is dropped and never shown)
//
// Every question goes on the board, shuffled, in a grid sized to the number of questions (any number up to MAX_CELLS)
// so it keeps the TV's wide shape. Each column gets a random funny header about dads (it doesn't have to match the
// questions), and the dollar values rise down every column: $100 on the top row, $200 on the next, and so on.
// A line starting "Final:" is kept off the board: it's the question for the final round.
// Lines starting with # (old category lines) and // are ignored.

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

export function parseQuestions(text) {
  const qs = [], skipped = []; let final = '';
  String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith('//')) return;
    const bar = line.indexOf('|');
    if (bar < 0 && /^#/.test(line)) return;   // old-style category line: headers are random dad things now
    const q = (bar < 0 ? line : line.slice(0, bar)).trim(), a = bar < 0 ? '' : line.slice(bar + 1).replace(/\|/g, ' ').trim();
    const fin = q.match(/^final(?: question| round)?\s*:\s*(.+)$/i);
    if (fin) { final = fin[1]; return; }
    if (!q) { skipped.push(i + 1); return; }
    qs.push({ q, a });
  });
  return { qs, skipped, final };
}

const shuffle = arr => { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; };

// Returns { cats (one header per column), cells:[{c, r, q, a, v}] } or { error }.
export function makeBoard(text) {
  const { qs, skipped, final } = parseQuestions(text);
  if (!qs.length) return { error: 'No questions found. Put one question on each line.' };
  const list = shuffle(qs.slice(0, MAX_CELLS)), n = list.length;
  const R = Math.max(1, Math.round(Math.sqrt(n / SHAPE)));   // rows to aim for
  const cols = Math.ceil(n / R), rows = Math.ceil(n / cols);
  const full = (rows - 1) * cols, pad = Math.floor((cols - (n - full)) / 2);   // a short last row sits in the middle
  const cells = list.map((q, i) => {
    const r = Math.floor(i / cols);
    return { c: i % cols + (i >= full ? pad : 0), r, q: q.q, a: '', v: (r + 1) * STEP };
  });
  const heads = shuffle(DAD_HEADERS.slice());
  const cats = Array.from({ length: cols }, (_, i) => heads[i % heads.length] + (i >= heads.length ? ' ' + (Math.floor(i / heads.length) + 1) : ''));
  return { cats, cells, final, skipped, dropped: qs.length - n };
}
