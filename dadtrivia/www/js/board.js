// Turning a plain text file of questions into a board.
//
//   # Category name          <- optional: a line starting with # (or ending with :) starts a category
//   Question                 <- one question per line; the host knows the answers
//   Question | Answer        <- or add the answer after a |, and the TV shows it once the question is over
//
// Without any category lines every question still goes on the board. The grid is sized to the number of questions
// (any number up to MAX_CELLS) so it keeps the TV's wide shape: a category with many questions wraps into extra
// columns under one header. Dollar values are dealt at random from VALUES (they don't have to rise with difficulty).

export const VALUES = [100, 200, 300, 400, 500];
export const MAX_CELLS = 200;
const SHAPE = 1.1;   // columns per row that fills a 16:9 TV with tiles about 1.6 times as wide as tall

export function parseQuestions(text) {
  const cats = [], qs = [], skipped = [];
  let cat = -1;
  String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith('//')) return;
    const bar = line.indexOf('|');
    if (bar < 0 && (/^#/.test(line) || /:$/.test(line))) {
      const name = line.replace(/^#+\s*/, '').replace(/:\s*$/, '').trim();
      if (name) { cats.push(name); cat = cats.length - 1; }
      return;
    }
    const q = (bar < 0 ? line : line.slice(0, bar)).trim(), a = bar < 0 ? '' : line.slice(bar + 1).replace(/\|/g, ' ').trim();
    if (!q) { skipped.push(i + 1); return; }
    qs.push({ q, a, cat });
  });
  return { cats, qs, skipped };
}

const shuffle = arr => { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; };
const value = () => VALUES[Math.floor(Math.random() * VALUES.length)];

// Returns { cats (one name per column; a category spread over several columns repeats its name), cells:[{c, r, q, a, v}] } or { error }.
export function makeBoard(text) {
  const { cats, qs, skipped } = parseQuestions(text);
  if (!qs.length) return { error: 'No questions found. Put one question on each line.' };
  const list = qs.slice(0, MAX_CELLS), n = list.length;
  const R = Math.max(1, Math.round(Math.sqrt(n / SHAPE)));   // rows to aim for
  const cells = [], colNames = [];
  const groups = cats.map(name => ({ name, qs: [] }));
  const loose = { name: '', qs: [] };
  for (const q of list) (q.cat < 0 ? loose : groups[q.cat]).qs.push(q);
  const hasCats = groups.some(g => g.qs.length);
  if (hasCats && loose.qs.length) loose.name = 'More';
  // no categories: the whole board is one group, shuffled
  const all = (hasCats ? [...groups, loose] : [{ name: '', qs: shuffle(loose.qs) }]).filter(g => g.qs.length);
  for (const g of all) {
    const k = Math.ceil(g.qs.length / R);           // columns this group needs
    const base = colNames.length, rows = Math.ceil(g.qs.length / k);
    for (let i = 0; i < k; i++) colNames.push(g.name);
    const full = (rows - 1) * k, left = g.qs.length - full, pad = Math.floor((k - left) / 2);   // a short last row sits in the middle
    g.qs.forEach((q, i) => cells.push({ c: base + i % k + (i >= full ? pad : 0), r: Math.floor(i / k), q: q.q, a: q.a, v: value() }));
  }
  return { cats: colNames, cells, skipped, dropped: qs.length - n };
}
