// Josh's "L": a big L that floats just above someone's forehead in their webcam picture, for everyone to see.
// Who has an L is in the game state (s.ls, set by the referee after checking Josh's sign-in). Each browser finds
// the face in the picture itself, with Google's MediaPipe face detector (BlazeFace, running on the device: the
// pictures go nowhere), and keeps the L on the forehead as they move. The detector is only downloaded once an
// L is showing. Without a face to follow (camera off, no face found, or the detector couldn't load), the L sits
// at the top of the picture instead.

const MP = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite';
const EVERY = 110;      // ms between looks at each picture (about 9 a second)
const LOST_MS = 1500;   // no face for this long: back to the top of the picture

let detector = null;    // a promise of the MediaPipe FaceDetector, or of null if it can't be had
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

export class LMarks {
  // seatFor(pid): that person's seat element (with its .face), or null
  constructor(seatFor) {
    this.seatFor = seatFor;
    this.ls = {};
    this.track = new Map();   // pid -> { el, x, y, s, seen, last }
    this.stamp = 0;
    this.loop = this.loop.bind(this);
    this.raf = 0;
  }

  update(S) {
    this.ls = (S && S.ls) || {};
    const want = Object.keys(this.ls).filter(pid => S.players.some(p => p.pid === pid));
    for (const [pid, t] of this.track) if (!want.includes(pid)) { t.el.remove(); this.track.delete(pid); }
    for (const pid of want) {
      const seat = this.seatFor(pid), face = seat && seat.querySelector('.face');
      if (!face) continue;
      let t = this.track.get(pid);
      if (!t) { t = { el: null, x: 0.5, y: 0.14, s: 0, seen: 0, last: 0 }; this.track.set(pid, t); }
      if (!t.el) { t.el = document.createElement('div'); t.el.className = 'lmark'; t.el.textContent = 'L'; t.el.setAttribute('aria-label', 'L'); }
      if (t.el.parentNode !== face) face.appendChild(t.el);
      this.place(t, face);
    }
    // (a timer rather than animation frames, which stop whenever the window isn't the one in front)
    if (this.track.size) { getDetector(); if (!this.raf) this.raf = setTimeout(this.loop, EVERY); }
  }

  async loop() {
    this.raf = 0;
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
          this.stamp = Math.max(this.stamp + 1, now);   // timestamps must keep going up, across all the videos
          const r = det.detectForVideo(v, this.stamp);
          const d = r && r.detections && r.detections.sort((a, b) => b.boundingBox.width - a.boundingBox.width)[0];
          if (d) this.found(t, v, face, d.boundingBox);
        } catch (e) { /* a frame that couldn't be read */ }
      }
      if (now - t.seen > LOST_MS) { t.x = 0.5; t.y = 0.14; t.s = 0; }
      this.place(t, face);
    }
    this.raf = setTimeout(this.loop, EVERY);
  }

  // A face at box (in the video's own pixels): the L goes just above it, centred, sized to the face.
  found(t, v, face, box) {
    const vw = v.videoWidth, vh = v.videoHeight, ew = face.clientWidth, eh = face.clientHeight;
    const k = Math.max(ew / vw, eh / vh);                // the picture is cropped to fill the tile (object-fit: cover)
    const ox = (ew - vw * k) / 2, oy = (eh - vh * k) / 2;
    let cx = (box.originX + box.width / 2) * k + ox;
    if (v.classList.contains('mirror')) cx = ew - cx;    // your own picture is shown mirrored
    const top = box.originY * k + oy;                    // BlazeFace's box starts around the eyebrows
    const size = box.width * k * 0.75;
    const ease = t.seen ? 0.45 : 1;                      // a little smoothing, so it doesn't jitter
    t.x += (cx / ew - t.x) * ease;
    t.y += ((top - size * 0.12) / eh - t.y) * ease;      // the bottom of the L sits on the forehead
    t.s += (size - t.s) * ease;
    t.seen = performance.now();
  }

  place(t, face) {
    const eh = face.clientHeight || 60;
    const size = t.s || eh * 0.5;
    const st = t.el.style;
    st.fontSize = Math.round(Math.max(14, size)) + 'px';
    st.left = (t.x * 100).toFixed(2) + '%';
    // (kept inside the picture: a face near the top would push the L off it)
    st.top = (t.s ? Math.max(t.y * 100, (size * 0.9 / eh) * 100) : 4).toFixed(2) + '%';
    st.transform = t.s ? 'translate(-50%, -100%)' : 'translate(-50%, 0)';
  }
}
