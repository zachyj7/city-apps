// Hide mode: one click (the 📊 button, always on screen) or Escape at any time covers the game with a plain-looking
// spreadsheet that keeps typing numbers down a column. The tab title changes, sound stops and the game takes no input.
// Escape again, or the "Sheet2" tab at the bottom, brings the casino back.
import { G } from './state.js';

const COLS = 'ABCDEFGHIJKL'.split(''), ROWS = 40;
const LABELS = ['Region', 'Q1', 'Q2', 'Q3', 'Q4', 'Total', 'Var %', 'Owner', 'Notes'];
const REGIONS = ['North', 'South', 'East', 'West', 'Central', 'Online', 'Wholesale', 'Retail', 'Partners', 'Intl'];
const OWNERS = ['J. Park', 'M. Ortiz', 'S. Lee', 'R. Patel', 'K. Brown', 'A. Novak'];
const NOTES = ['on track', 'review w/ finance', 'pending invoice', 'adj. for returns', 'see email', ''];
let el, typer = null, title = '', on = false;

const money = n => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
function build() {
  el = document.createElement('div');
  el.id = 'hide';
  el.className = 'hidden';
  let rows = '';
  for (let r = 1; r <= ROWS; r++) {
    let cells = '';
    for (let c = 0; c < COLS.length; c++) {
      let v = '';
      if (r === 1) v = LABELS[c] || '';
      else if (r <= 26) {
        const q = [0, 1, 2, 3].map(k => 12000 + ((r * 7919 + k * 104729) % 48000));
        if (c === 0) v = REGIONS[(r - 2) % REGIONS.length] + (r > 11 ? ' ' + ((((r - 2) / 10) | 0) + 1) : '');
        else if (c >= 1 && c <= 4) v = money(q[c - 1]);
        else if (c === 5) v = money(q.reduce((a, b) => a + b, 0));
        else if (c === 6) v = (((q[3] - q[0]) / q[0]) * 100).toFixed(1) + '%';
        else if (c === 7) v = OWNERS[r % OWNERS.length];
        else if (c === 8) v = NOTES[r % NOTES.length];
      }
      cells += `<td data-c="${c}" data-r="${r}" class="${r === 1 ? 'h' : c >= 1 && c <= 6 ? 'n' : ''}">${v}</td>`;
    }
    rows += `<tr><th>${r}</th>${cells}</tr>`;
  }
  el.innerHTML = `
    <div class="xbar"><span class="xlogo">▦</span><b>Budget_FY27_rev3.xlsx</b><span class="xsaved">Saved</span><span class="xsp"></span><span class="xuser">JP</span></div>
    <div class="xmenu">${['File', 'Home', 'Insert', 'Page Layout', 'Formulas', 'Data', 'Review', 'View'].map((m, i) => `<span class="${i === 1 ? 'on' : ''}">${m}</span>`).join('')}</div>
    <div class="xtools"><span>Calibri</span><span>11</span><b>B</b><i>I</i><u>U</u><span>⫶</span><span>$</span><span>%</span><span>,</span><span>.00</span><span>Σ AutoSum</span><span>Sort &amp; Filter</span></div>
    <div class="xfx"><span class="xref">G2</span><span class="xfn">fx</span><span class="xform"></span></div>
    <div class="xgrid"><table><thead><tr><th></th>${COLS.map(c => `<th>${c}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>
    <div class="xtabs"><span class="on">Sheet1</span><span data-back>Sheet2</span><span>Summary</span><span class="xadd">+</span><span class="xsp"></span><span>Ready</span><span>100%</span></div>`;
  document.body.appendChild(el);
  el.querySelector('[data-back]').onclick = () => hide(false);
  // clicking a cell selects it and lets you type into it, like the real thing
  el.querySelector('tbody').addEventListener('click', e => {
    const td = e.target.closest('td');
    if (!td) return;
    sel(td);
    td.contentEditable = 'true'; td.focus();
  });
}
function sel(td) {
  el.querySelectorAll('td.sel').forEach(t => { t.classList.remove('sel'); t.contentEditable = 'false'; });
  td.classList.add('sel');
  el.querySelector('.xref').textContent = COLS[+td.dataset.c] + td.dataset.r;
  el.querySelector('.xform').textContent = td.textContent;
}
// someone diligently filling in column F, a cell at a time
function startTyping() {
  let r = 2, txt = '', want = '', i = 0;
  const next = () => {
    const td = el.querySelector(`td[data-c="6"][data-r="${r}"]`);
    if (!td) { r = 2; return; }
    sel(td);
    want = (Math.random() * 18 - 6).toFixed(1) + '%'; txt = ''; i = 0;
  };
  next();
  typer = setInterval(() => {
    const td = el.querySelector('td.sel');
    if (!td || document.activeElement === td) return;   // they clicked a cell themselves: stop typing over them
    if (i < want.length) { txt += want[i++]; td.textContent = txt; el.querySelector('.xform').textContent = '=' + txt; }
    else if (i++ > want.length + 3) { r = r >= 26 ? 2 : r + 1; next(); }
  }, 140 + Math.random() * 80);
}

export const hidden = () => on;
export function hide(v = !on) {
  if (!el) build();
  on = v;
  el.classList.toggle('hidden', !on);
  document.body.classList.toggle('hiding', on);
  if (on) {
    title = document.title; document.title = 'Budget_FY27_rev3.xlsx';
    if (document.pointerLockElement) document.exitPointerLock();
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    if (G.keysDown) for (const k in G.keysDown) G.keysDown[k] = false;
    if (G.stick) { G.stick.x = G.stick.y = 0; }
    startTyping();
  } else {
    document.title = title || 'Big Money';
    clearInterval(typer); typer = null;
  }
}

export function initHide() {
  build();
  const b = document.createElement('button');
  b.id = 'bHide'; b.setAttribute('aria-label', 'Hide the game'); b.title = 'Hide the game (Esc)';
  b.textContent = '🙈';
  b.onclick = e => { e.stopPropagation(); hide(true); };
  document.body.appendChild(b);
  // Escape always toggles it, before any other key handler sees the key
  addEventListener('keydown', e => {
    if (e.key !== 'Escape' && e.code !== 'Escape') { if (on && !e.target.closest?.('#hide')) e.stopImmediatePropagation(); return; }
    e.preventDefault(); e.stopImmediatePropagation();
    if (!e.repeat) hide();
  }, true);
  addEventListener('keyup', e => { if (on) e.stopImmediatePropagation(); }, true);
  // Escape while the mouse is locked (the range) is eaten by the browser: losing the lock that way counts too
  document.addEventListener('pointerlockchange', () => {
    if (!document.pointerLockElement && G.mode === 'range' && !on && !G.unlocking) hide(true);
  });
}
