// All of Dad Trivia's sounds, made on the fly with Web Audio (no sound files). The TV plays all of them except
// `beep`, the one sound a player's phone makes: every press of the buzzer, like a real one.
let ctx = null, master = null;

export function audio() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = 0.5; master.connect(ctx.destination);
  }
  if (ctx.state !== 'running' && ctx.state !== 'closed') ctx.resume().catch(() => {});   // also wakes it after an iPhone sleeps ('interrupted')
  return ctx;
}
export const soundOn = () => !!ctx && ctx.state === 'running';

function tone(freq, start, dur, { type = 'sine', vol = 0.5, to = null, attack = 0.01 } = {}) {
  const c = audio(); if (!c) return;
  const t = c.currentTime + start, o = c.createOscillator(), g = c.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.05);
}

// The player's buzzer: a harsh game-show buzz as loud as the phone will go. Two clashing low tones (a half step apart)
// plus a high rasp, chopped 32 times a second, pushed through distortion and a limiter at full volume.
let shaper = null, limiter = null, loud = null;
function buzzer() {
  const c = audio(); if (!c) return;
  if (!shaper) {
    shaper = c.createWaveShaper();
    const n = 1024, curve = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = i / (n - 1) * 2 - 1; curve[i] = Math.tanh(x * 6); }   // hard clip: loud and raspy
    shaper.curve = curve;
    limiter = c.createDynamicsCompressor();
    limiter.threshold.value = -1; limiter.knee.value = 0; limiter.ratio.value = 20; limiter.attack.value = 0.001; limiter.release.value = 0.05;
    loud = c.createGain(); loud.gain.value = 1;
    shaper.connect(limiter); limiter.connect(loud); loud.connect(c.destination);   // skips the TV's softer master volume
  }
  const t = c.currentTime, dur = 0.55;
  const env = c.createGain();
  env.gain.setValueAtTime(0.0001, t);
  env.gain.exponentialRampToValueAtTime(1, t + 0.004);
  env.gain.setValueAtTime(1, t + dur - 0.06);
  env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  // tremolo: chops the sound into an angry rattle
  const chop = c.createGain(), lfo = c.createOscillator(), depth = c.createGain();
  chop.gain.value = 0.6; lfo.type = 'square'; lfo.frequency.value = 32; depth.gain.value = 0.4;
  lfo.connect(depth); depth.connect(chop.gain);
  for (const [type, f, v] of [['sawtooth', 147, 0.9], ['square', 156, 0.8], ['sawtooth', 74, 0.7], ['square', 1180, 0.18]]) {
    const o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.value = f; g.gain.value = v;
    o.connect(g); g.connect(chop); o.start(t); o.stop(t + dur + 0.02);
  }
  chop.connect(env); env.connect(shaper);
  lfo.start(t); lfo.stop(t + dur + 0.02);
}

export const sounds = {
  open() { tone(220, 0, 0.55, { type: 'triangle', to: 880, vol: 0.35 }); tone(330, 0.05, 0.5, { type: 'sine', to: 1320, vol: 0.2 }); },
  live() { tone(1046, 0, 0.12, { vol: 0.25 }); },
  buzz() { tone(880, 0, 0.18, { type: 'square', vol: 0.25 }); tone(1175, 0.16, 0.35, { type: 'square', vol: 0.25 }); },
  right() { [523, 659, 784, 1046].forEach((f, i) => tone(f, i * 0.09, 0.45, { type: 'triangle', vol: 0.4 })); },
  wrong() { tone(150, 0, 0.6, { type: 'sawtooth', vol: 0.35 }); tone(110, 0, 0.6, { type: 'square', vol: 0.2 }); },
  nobody() { [392, 330, 262].forEach((f, i) => tone(f, i * 0.18, 0.4, { type: 'triangle', vol: 0.35 })); },
  // Daily Double: a volley of laser zaps (pew pew pew…), each one diving from high to low, then a rising flourish
  dd() {
    for (let i = 0; i < 10; i++) {
      const at = i * 0.115, hi = i % 2 ? 1900 : 2600;
      tone(hi, at, 0.15, { type: 'sawtooth', to: 170, vol: 0.3, attack: 0.003 });
      tone(hi * 1.5, at, 0.1, { type: 'square', to: 300, vol: 0.1, attack: 0.003 });
    }
    [523, 784, 1046, 1568].forEach((f, i) => tone(f, 1.25 + i * 0.07, 0.7, { type: 'triangle', vol: 0.3 }));
  },
  final() { [[196, 0], [196, 0.18], [262, 0.36], [392, 0.72]].forEach(([f, t]) => { tone(f, t, 0.6, { type: 'sawtooth', vol: 0.18 }); tone(f * 2, t, 0.6, { type: 'triangle', vol: 0.3 }); }); },
  win() { [523, 523, 523, 698, 880, 784, 880, 1046].forEach((f, i) => { const t = [0, .14, .28, .42, .7, .98, 1.12, 1.26][i]; tone(f, t, i === 7 ? 1.4 : 0.4, { type: 'triangle', vol: 0.4 }); tone(f / 2, t, i === 7 ? 1.4 : 0.4, { type: 'sawtooth', vol: 0.12 }); }); },
  beep() { buzzer(); },
  join() { tone(660, 0, 0.1, { vol: 0.25 }); tone(990, 0.08, 0.15, { vol: 0.25 }); },
};
export const play = name => { try { sounds[name] && sounds[name](); } catch (e) { /* no audio */ } };

// Music while everyone writes in the final round: a tiptoeing plucked tune of our own over a ticking clock, faster at the
// end. finalMusic(seconds left) starts it (or leaves it playing); finalMusic(0) stops it.
let music = null;
const TUNE = [57, 64, 60, 64, 55, 62, 59, 62, 53, 60, 57, 60, 52, 59, 56, 62], BASS = [33, 31, 29, 28];
export function finalMusic(left) {
  if (!left) { if (music) { clearInterval(music.t); music = null; } return; }
  if (music) { music.end = performance.now() + left * 1000; return; }
  const hz = n => 440 * 2 ** ((n - 69) / 12);
  music = { end: performance.now() + left * 1000, i: 0, next: 0 };
  music.t = setInterval(() => {
    const now = performance.now(), rest = music.end - now;
    if (rest <= 0) return finalMusic(0);
    if (now < music.next || !soundOn()) return;
    const i = music.i++, step = rest < 10000 ? 200 : 300;
    music.next = Math.max(now - 60, music.next) + step;
    tone(hz(TUNE[i % 16] + (i % 64 >= 32 ? 12 : 0)), 0, 0.32, { type: 'triangle', vol: 0.26 });
    if (i % 4 === 0) tone(hz(BASS[(i >> 2) % 4] + 12), 0, 0.5, { type: 'triangle', vol: 0.3 });
    if (i % 2 === 0) tone(i % 4 ? 1500 : 2000, 0, 0.03, { type: 'square', vol: 0.05, attack: 0.002 });
  }, 25);
}
