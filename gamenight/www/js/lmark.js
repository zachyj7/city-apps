// Things that ride on someone's head in their webcam picture, for everyone to see:
//  - Josh's "L": a big L just above the forehead of whoever is signed in as Josh (game state s.ls, set by the
//    referee after checking the sign-in).
//  - The winner's crown: a gold crown on top of the head of whoever just won a game, for two minutes (game
//    state s.crowns, set and taken down again by the referee).
// Each browser finds the face in the picture itself, with Google's MediaPipe face detector (BlazeFace, running
// on the device: the pictures go nowhere), and keeps the mark on the head as they move. The detector is only
// downloaded once a mark is showing. Without a face to follow (camera off, no face found, or the detector
// couldn't load), the mark sits at the top of the picture instead.

const MP = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite';
const EVERY = 110;      // ms between looks at each picture (about 9 a second)
const LOST_MS = 1500;   // no face for this long: back to the top of the picture

let detector = null;    // a promise of the MediaPipe FaceDetector, or of null if it can't be had
let stamp = 0;          // the detector's timestamps must keep going up, across all the videos and all the marks
function getDetector() {
  if (!detector) detector = (async () => {
    try {
      const { FilesetResolver, FaceDetector } = await import(/* webpackIgnore: true */ `${MP}/vision_bundle.mjs`);
      const files = await FilesetResolver.forVisionTasks(`${MP}/wasm`);
      const make = delegate => FaceDetector.createFromOptions(files, { baseOptions: { modelAssetPath: MODEL, delegate }, runningMode: 'VIDEO', minDetectionConfidence: 0.4 });
      try { return await make('GPU'); } catch (e) { return await make('CPU'); }
    } catch (e) { console.warn('Face tracking is not available here:', e); return null; }
  })();
  return detector;
}

const CROWN_SVG = `<svg viewBox="0 0 100 70" aria-hidden="true">
  <defs>
    <linearGradient id="crown-gold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff1a8"/><stop offset=".45" stop-color="#ffcf33"/><stop offset="1" stop-color="#b98a00"/></linearGradient>
  </defs>
  <path d="M8 60 L4 16 L28 38 L50 6 L72 38 L96 16 L92 60 Z" fill="url(#crown-gold)" stroke="#6b4b00" stroke-width="3.5" stroke-linejoin="round"/>
  <rect x="7" y="56" width="86" height="11" rx="3" fill="url(#crown-gold)" stroke="#6b4b00" stroke-width="3.5"/>
  <circle cx="4" cy="15" r="5" fill="#ffe58a" stroke="#6b4b00" stroke-width="2.5"/>
  <circle cx="50" cy="6" r="5.5" fill="#ffe58a" stroke="#6b4b00" stroke-width="2.5"/>
  <circle cx="96" cy="15" r="5" fill="#ffe58a" stroke="#6b4b00" stroke-width="2.5"/>
  <circle cx="50" cy="44" r="6" fill="#e0213a" stroke="#6b4b00" stroke-width="2"/>
  <circle cx="27" cy="50" r="4.2" fill="#2f7bff" stroke="#6b4b00" stroke-width="2"/>
  <circle cx="73" cy="50" r="4.2" fill="#22b36b" stroke="#6b4b00" stroke-width="2"/>
</svg>`;

// opt: key (which part of the game state lists who has one), cls + label + fill(el) (how it looks),
// scale (its size, in face widths), lift (gap between the top of BlazeFace's box and its bottom, in face
// widths), h (its height, in its own font sizes), extra(pid) (more lift, in face widths, say to sit above an L).
class FaceMarks {
  constructor(seatFor, opt) {
    this.seatFor = seatFor;
    this.opt = opt;
    this.track = new Map();   // pid -> { el, x, y, s, lift, seen, last }
    this.loop = this.loop.bind(this);
    this.timer = 0;
  }

  update(S) {
    const has = (S && S[this.opt.key]) || {};
    const want = Object.keys(has).filter(pid => S.players.some(p => p.pid === pid));
    for (const [pid, t] of this.track) if (!want.includes(pid)) { t.el.remove(); this.track.delete(pid); }
    for (const pid of want) {
      const seat = this.seatFor(pid), face = seat && seat.querySelector('.face');
      if (!face) continue;
      let t = this.track.get(pid);
      if (!t) { t = { pid, el: null, x: 0.5, y: 0.14, s: 0, seen: 0, last: 0 }; this.track.set(pid, t); }
      if (!t.el) { t.el = document.createElement('div'); t.el.className = this.opt.cls; t.el.setAttribute('aria-label', this.opt.label); this.opt.fill(t.el); }
      if (t.el.parentNode !== face) face.appendChild(t.el);
      this.place(t, face);
    }
    // (a timer rather than animation frames, which stop whenever the window isn't the one in front)
    if (this.track.size) { getDetector(); if (!this.timer) this.timer = setTimeout(this.loop, EVERY); }
  }

  async loop() {
    this.timer = 0;
    if (!this.track.size) return;
    const det = await getDetector();
    const now = performance.now();
    for (const t of this.track.values()) {
      const face = t.el.parentNode;
      if (!face) continue;
      const v = face.querySelector('video');
      if (det && v && v.readyState >= 2 && v.videoWidth && now - t.last >= EVERY) {
        t.last = now;
        try {
          stamp = Math.max(stamp + 1, now);
          const r = det.detectForVideo(v, stamp);
          const d = r && r.detections && r.detections.sort((a, b) => b.boundingBox.width - a.boundingBox.width)[0];
          if (d) this.found(t, v, face, d.boundingBox);
        } catch (e) { /* a frame that couldn't be read */ }
      }
      if (now - t.seen > LOST_MS) { t.x = 0.5; t.y = 0.14; t.s = 0; }
      this.place(t, face);
    }
    if (this.track.size) this.timer = setTimeout(this.loop, EVERY);
  }

  // A face at box (in the video's own pixels): the mark goes above it, centred, sized to the face.
  found(t, v, face, box) {
    const vw = v.videoWidth, vh = v.videoHeight, ew = face.clientWidth, eh = face.clientHeight;
    const k = Math.max(ew / vw, eh / vh);                // the picture is cropped to fill the tile (object-fit: cover)
    const ox = (ew - vw * k) / 2, oy = (eh - vh * k) / 2;
    let cx = (box.originX + box.width / 2) * k + ox;
    if (v.classList.contains('mirror')) cx = ew - cx;    // your own picture is shown mirrored
    const top = box.originY * k + oy;                    // BlazeFace's box starts around the eyebrows
    const fw = box.width * k;
    const size = fw * this.opt.scale;
    const lift = fw * (this.opt.lift + (this.opt.extra ? this.opt.extra(t.pid) : 0));
    const ease = t.seen ? 0.45 : 1;                      // a little smoothing, so it doesn't jitter
    t.x += (cx / ew - t.x) * ease;
    t.y += ((top - lift) / eh - t.y) * ease;             // the bottom of the mark sits this far above the box
    t.s += (size - t.s) * ease;
    t.seen = performance.now();
  }

  place(t, face) {
    const eh = face.clientHeight || 60;
    const size = t.s || eh * 0.5 * this.opt.scale / 0.75;
    const st = t.el.style;
    st.fontSize = Math.round(Math.max(14, size)) + 'px';
    st.left = (t.x * 100).toFixed(2) + '%';
    // (kept inside the picture: a face near the top would push the mark off it)
    st.top = (t.s ? Math.max(t.y * 100, (size * this.opt.h / eh) * 100) : 4).toFixed(2) + '%';
    st.transform = t.s ? 'translate(-50%, -100%)' : 'translate(-50%, 0)';
  }
}

// Josh's L: its bottom just above the eyebrows.
export class LMarks extends FaceMarks {
  constructor(seatFor) {
    super(seatFor, { key: 'ls', cls: 'lmark', label: 'L', fill: el => { el.textContent = 'L'; }, scale: 0.75, lift: 0.09, h: 0.9 });
  }
}

// The winner's crown: on top of the head (or on top of the L, for Josh). getS() is the current game state.
export class Crowns extends FaceMarks {
  constructor(seatFor, getS) {
    super(seatFor, {
      key: 'crowns', cls: 'crownmark', label: 'Winner’s crown', fill: el => { el.innerHTML = CROWN_SVG; },
      scale: 1.05, lift: 0.42, h: 0.72,
      extra: pid => { const S = getS(); return S && S.ls && S.ls[pid] ? 0.45 : 0; },
    });
  }
}
