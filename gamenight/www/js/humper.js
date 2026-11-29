// Dinglebert Humpershmink mode: a 1970s jukebox for one album, Engelbert Humperdinck's "Legacy of Love" (one
// long YouTube video). Every song has a jukebox code (A1-A14 for CD one, B1-B12 for CD two) and its own stretch
// of the video. Anyone taps a title strip, or punches the code into the keypad and presses SELECT, and that song
// plays straight away for the whole lobby (whatever was on goes back to the front of the queue).

const VIDEO = '-N_C-I8WyJE';
const VIDEO_END = 5271;   // 1:27:51, the end of the video
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// [code, title, start (seconds into the video)]; each song ends where the next one starts
const RAW = [
  ['A1', 'Love Me With All Your Heart', 0], ['A2', 'Am I That Easy To Forget', 205], ['A3', 'Spanish Eyes', 396],
  ['A4', 'There Goes My Everything', 597], ['A5', 'The Last Waltz', 777], ['A6', 'Release Me', 967],
  ['A7', 'A Man Without Love', 1167], ['A8', 'In Time', 1377], ['A9', 'Dommage, Dommage', 1571],
  ['A10', "I'm A Better Man", 1727], ['A11', 'Les Bicyclettes De Belsize', 1899], ['A12', 'Ten Guitars', 2093],
  ['A13', 'This Is My Song', 2254], ['A14', 'My Way', 2455],
  ['B1', 'Quando, Quando, Quando', 2689], ['B2', 'This Moment In Time', 2889], ['B3', 'Winter World Of Love', 3127],
  ['B4', 'The Way It Used To Be', 3334], ['B5', 'Love Is A Many Splendored Thing', 3522], ['B6', "After The Lovin'", 3758],
  ['B7', 'Too Beautiful To Last', 3992], ['B8', 'Sweetheart', 4183], ['B9', 'Another Time, Another Place', 4366],
  ['B10', 'Unchained Melody', 4532], ['B11', 'Too Young', 4766], ['B12', 'Over The Rainbow', 5015],
];
export const TRACKS = RAW.map(([code, title, st], i) => ({ code, title, st, en: i + 1 < RAW.length ? RAW[i + 1][2] : VIDEO_END }));
const byCode = new Map(TRACKS.map(t => [t.code, t]));
const len = t => { const s = t.en - t.st; return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

let fontsAsked = false;
export function loadFonts() {   // the jukebox's own lettering, fetched the first time either jukebox opens
  if (fontsAsked) return;
  fontsAsked = true;
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  // Righteous: the marquee; Jost: the title strips' bold capitals; Stardos Stencil: the selector keys; VT323: the LEDs
  l.href = 'https://fonts.googleapis.com/css2?family=Righteous&family=Jost:wght@600;800&family=Stardos+Stencil:wght@700&family=Special+Elite&family=VT323&display=swap';
  document.head.appendChild(l);
}

export class Humper {
  // juke: the Jukebox (for sending, and for what is playing now)
  constructor(juke) {
    this.juke = juke;
    this.entry = '';     // the code being punched in on the keypad
    this.el = null;
  }

  open() {
    loadFonts();
    if (!this.el) this.build();
    this.entry = '';
    this.el.hidden = false;
    this.update();
    const first = this.el.querySelector('.hsong');
    if (first) first.focus({ preventScroll: true });
  }
  close() { if (this.el) this.el.hidden = true; }
  get isOpen() { return !!(this.el && !this.el.hidden); }

  build() {
    const el = this.el = document.createElement('div');
    el.className = 'humper'; el.hidden = true;
    el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Dinglebert Humpershmink jukebox');
    // Title strips like a real jukebox's: a cream card with two songs (one above the ribbon, one below), the
    // artist on an orange ribbon across the middle, and a record number in the corner. Each row has a side A card
    // on the left and a side B card on the right, with their red code buttons in a column between them.
    const sideA = TRACKS.filter(t => t.code[0] === 'A'), sideB = TRACKS.filter(t => t.code[0] === 'B');
    const pairs = side => { const out = []; for (let i = 0; i < side.length; i += 2) out.push(side.slice(i, i + 2)); return out; };
    const cardsA = pairs(sideA), cardsB = pairs(sideB), rows = Math.max(cardsA.length, cardsB.length);
    // (--n, the title's length, lets each title be as big as its card allows)
    const song = (t, where) => `<button type="button" class="hsong ${where}" style="--n:${t.title.length + 2}" data-code="${t.code}" aria-label="${t.code}: ${esc(t.title)}, ${len(t)}"><span>“${esc(t.title.toUpperCase())}”</span></button>`;
    const card = (pair, side, n) => pair ? `<div class="hcard ${side}">${song(pair[0], 'top')}
        <div class="hband" aria-hidden="true"><span>★ HUMPERSHMINK ★</span></div>
        ${pair[1] ? song(pair[1], 'bot') : '<span class="hsong bot"></span>'}<small class="hlabel" aria-hidden="true">DINGLE ${41000 + n * 37 + (side === 'b' ? 500 : 0)}</small></div>`
      : `<div class="hcard ${side} blank" aria-hidden="true"></div>`;
    const codes = (pair, side) => `<div class="hcodes ${side}">${pair ? pair.map(t => `<button type="button" class="hcode" data-code="${t.code}" aria-label="Play ${t.code}: ${esc(t.title)}">${t.code}</button>`).join('') : ''}</div>`;
    let rowsHTML = '';
    for (let r = 0; r < rows; r++) rowsHTML += `<div class="hrow">${card(cardsA[r], 'a', r)}${codes(cardsA[r], 'a')}${codes(cardsB[r], 'b')}${card(cardsB[r], 'b', r)}</div>`;
    // the selector: letters on top, numbers below, like the stencilled keys on a Seeburg
    const letters = ['A', 'B'], numbers = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];
    const k = x => `<button type="button" class="hkey" data-key="${x}">${x}</button>`;
    el.innerHTML = `
      <button type="button" class="hclose" aria-label="Close the jukebox">✕</button>
      <div class="hcab">
        <div class="harch">
          <div class="hbubbles" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i></div>
          <div class="hmarquee"><span class="hsub">Dinglebert's</span><span class="hname">HUMPERSHMINK</span><span class="hsub">Select-O-Matic · 26 Hits</span></div>
        </div>
        <div class="hbody">
          <div class="hpillar l" aria-hidden="true"></div>
          <div class="hcenter">
            <div class="hglass">
              <div class="hplaque"><span>LEGACY OF LOVE</span></div>
              <div class="hcd" aria-hidden="true"><span>SIDE A · CD ONE</span><span>SIDE B · CD TWO</span></div>
              <div class="hcards">${rowsHTML}</div>
            </div>
            <div class="hpanel">
              <div class="hdisplay" role="status" aria-live="polite">
                <div class="hled"><small>NOW PLAYING</small><b class="hnowcode">--</b></div>
                <div class="hnowtitle">Make a selection</div>
                <div class="hled"><small>SELECTION</small><b class="hentry">__</b></div>
              </div>
              <div class="hkeys">
                <div class="hkeybed">
                  <div class="hkrow letters">${letters.map(k).join('')}<button type="button" class="hkey hreset" data-key="reset" aria-label="Reset">RESET</button></div>
                  <div class="hkrow numbers">${numbers.map(k).join('')}</div>
                </div>
                <div class="hselbar">
                  <span class="hvent" aria-hidden="true"><i class="hscrew"></i></span>
                  <button type="button" class="hselect" data-key="select">SELECT</button>
                  <span class="hvent" aria-hidden="true"><i class="hscrew"></i></span>
                </div>
              </div>
              <div class="hcoin" aria-hidden="true"><span class="hslot"></span><span>25¢ · 5 PLAYS $1 · FREE PLAY TONIGHT</span></div>
            </div>
          </div>
          <div class="hpillar r" aria-hidden="true"></div>
        </div>
        <div class="hgrille" aria-hidden="true"></div>
      </div>`;
    document.body.appendChild(el);
    el.addEventListener('click', e => {
      if (e.target === el || e.target.closest('.hclose')) return this.close();
      const s = e.target.closest('button.hsong, .hcode');
      if (s) return this.play(s.dataset.code);
      const k = e.target.closest('.hkey, .hselect');
      if (k) this.key(k.dataset.key);
    });
    document.addEventListener('keydown', e => {
      if (!this.isOpen) return;
      if (e.key === 'Escape') this.close();
      else if (/^[abAB0-9]$/.test(e.key) && !e.target.closest('input')) this.key(e.key.toUpperCase());
      else if (e.key === 'Enter' && this.entry) { e.preventDefault(); this.key('select'); }
      else if (e.key === 'Backspace') this.key('reset');
    });
  }

  // The keypad: a letter first (A or B), then the number; SELECT plays it.
  key(k) {
    if (k === 'reset') this.entry = '';
    else if (k === 'select') { if (byCode.has(this.entry)) this.play(this.entry); else this.flash('NO SUCH SONG'); return; }
    else if (k === 'A' || k === 'B') this.entry = k;
    else if (/^\d$/.test(k)) {
      if (!this.entry) return this.flash('LETTER FIRST');
      if (this.entry.length < 3 && !(this.entry.length === 2 && this.entry[1] === '0')) this.entry += k;
      if (this.entry.length === 2 && this.entry[1] === '0') this.entry = this.entry[0];   // no song 0
    }
    this.update();
  }

  flash(text) {
    const t = this.el.querySelector('.hnowtitle');
    t.textContent = text; t.classList.add('hwarn');
    clearTimeout(this.flashT);
    this.flashT = setTimeout(() => { t.classList.remove('hwarn'); this.update(); }, 1400);
  }

  play(code) {
    const t = byCode.get(code);
    if (!t) return;
    this.juke.send({ t: 'jukeadd', src: 'yt', ref: VIDEO, title: t.title, st: t.st, en: t.en, code: t.code, now: true });
    this.juke.unlock();
    this.entry = '';
    this.update(t.code);
  }

  // Show what is playing now (and light up its strip).
  update(picked) {
    if (!this.el) return;
    const now = this.juke.S && this.juke.S.juke && this.juke.S.juke.now;
    const cur = now && now.code && now.ref === VIDEO ? now.code : picked || null;
    for (const s of this.el.querySelectorAll('button.hsong, .hcode')) {
      const on = s.dataset.code === cur;
      s.classList.toggle('on', on);
      if (on) s.setAttribute('aria-current', 'true'); else s.removeAttribute('aria-current');
    }
    this.el.querySelector('.hnowcode').textContent = cur || '--';
    const tt = this.el.querySelector('.hnowtitle');
    if (!tt.classList.contains('hwarn')) tt.textContent = cur ? byCode.get(cur).title : now ? `${now.title}` : 'Make a selection';
    this.el.querySelector('.hentry').textContent = (this.entry || '__').padEnd(2, '_');
  }
}
