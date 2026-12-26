// Handwriting for the final round: the pad a player writes on, and the drawing of it on the TV and the Host's iPad.
// Ink is { h, s: [[x, y, x, y, ...], ...] }: one list of points per stroke, on a sheet 1000 wide and h tall.
const PEN = 13, MAX = 11500;   // pen width on that sheet; most numbers in one answer (the room allows 12000)

export const inkEmpty = d => !d || !d.s.length;

// The writing pad. onInk() runs whenever the ink changes.
export function makePad(canvas, onInk) {
  const g = canvas.getContext('2d');
  let ink = { h: 1000, s: [] }, cur = null, pid = null, open = true, k = 1, ox = 0, oy = 0, dpr = 1;
  const count = () => ink.s.reduce((n, l) => n + l.length, 0);
  const line = (l, from = 0) => {
    g.beginPath(); g.moveTo(l[from], l[from + 1]);
    if (l.length === 2) g.lineTo(l[0] + .1, l[1]);
    for (let i = from + 2; i < l.length; i += 2) g.lineTo(l[i], l[i + 1]);
    g.stroke();
  };
  function draw() {
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, canvas.width, canvas.height);
    g.setTransform(k, 0, 0, k, ox, oy);
    g.lineWidth = PEN; g.lineCap = g.lineJoin = 'round'; g.strokeStyle = '#fff';
    ink.s.forEach(l => line(l));
  }
  function fit() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    dpr = Math.min(3, devicePixelRatio || 1);
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    if (!ink.s.length) ink.h = Math.max(100, Math.min(4000, Math.round(h / w * 1000)));
    // turning the phone after writing: the same sheet, shrunk to fit
    k = Math.min(canvas.width / 1000, canvas.height / ink.h);
    ox = (canvas.width - 1000 * k) / 2; oy = (canvas.height - ink.h * k) / 2;
    draw();
  }
  const at = e => {
    const r = canvas.getBoundingClientRect(), c = (v, m) => Math.max(0, Math.min(m, Math.round(v)));
    return [c(((e.clientX - r.left - canvas.clientLeft) * dpr - ox) / k, 1000), c(((e.clientY - r.top - canvas.clientTop) * dpr - oy) / k, ink.h)];
  };
  canvas.addEventListener('pointerdown', e => {
    e.preventDefault();
    if (!open || pid != null || count() > MAX - 4) return;
    pid = e.pointerId; try { canvas.setPointerCapture(pid); } catch (x) { /* fine */ }
    cur = at(e); ink.s.push(cur); line(cur);
  });
  canvas.addEventListener('pointermove', e => {
    if (e.pointerId !== pid || !cur) return;
    e.preventDefault();
    const all = e.getCoalescedEvents ? e.getCoalescedEvents() : [], from = cur.length - 2;
    for (const p of all.length ? all : [e]) {
      const [x, y] = at(p), n = cur.length;
      if (Math.hypot(x - cur[n - 2], y - cur[n - 1]) >= 5 && count() < MAX) cur.push(x, y);
    }
    if (cur.length - 2 > from) line(cur, from);
  });
  const end = e => { if (e.pointerId !== pid) return; pid = null; cur = null; onInk(); };
  canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('touchstart', e => e.preventDefault(), { passive: false });   // no scrolling or zooming while writing
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  if (window.ResizeObserver) new ResizeObserver(fit).observe(canvas); else addEventListener('resize', fit);
  return {
    fit, get ink() { return ink; },
    set(d) { ink = d ? { h: d.h, s: d.s.map(l => l.slice()) } : { h: 1000, s: [] }; cur = null; pid = null; fit(); },
    undo() { ink.s.pop(); cur = null; fit(); onInk(); },
    clear() { ink.s = []; cur = null; fit(); onInk(); },
    lock(v) { open = !v; if (v) { cur = null; pid = null; } },
  };
}

// The ink as an SVG, cropped to what was written so small writing still fills the TV. animate: seconds to write it out.
export function inkSvg(d, animate = 0) {
  if (inkEmpty(d)) return '';
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, total = 0;
  const lens = d.s.map(l => {
    let n = 1;
    for (let i = 0; i < l.length; i += 2) {
      x0 = Math.min(x0, l[i]); x1 = Math.max(x1, l[i]); y0 = Math.min(y0, l[i + 1]); y1 = Math.max(y1, l[i + 1]);
      if (i) n += Math.hypot(l[i] - l[i - 2], l[i + 1] - l[i - 1]);
    }
    total += n; return n;
  });
  // a lone dot shouldn't fill the wall
  const pad = PEN * 2, w = Math.max(320, x1 - x0) + pad * 2, h = Math.max(160, y1 - y0) + pad * 2;
  let t = 0;
  const paths = d.s.map((l, i) => {
    let p = `M${l[0]} ${l[1]}`;
    if (l.length === 2) p += 'l.1 0';
    // smooth: curve through the middle of each pair of points
    for (let j = 2; j < l.length; j += 2) p += j + 2 < l.length ? `Q${l[j]} ${l[j + 1]} ${(l[j] + l[j + 2]) / 2} ${(l[j + 1] + l[j + 3]) / 2}` : `L${l[j]} ${l[j + 1]}`;
    const dur = animate * lens[i] / total, st = animate ? ` class="w" pathLength="1" style="animation-duration:${dur.toFixed(3)}s;animation-delay:${t.toFixed(3)}s"` : '';
    t += dur;
    return `<path d="${p}"${st}/>`;
  }).join('');
  return `<svg class="ink" viewBox="${(x0 + x1 - w) / 2} ${(y0 + y1 - h) / 2} ${w} ${h}" fill="none" stroke="currentColor" stroke-width="${PEN}" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Handwritten answer">${paths}</svg>`;
}
