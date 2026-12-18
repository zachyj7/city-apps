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
  dd() { [392, 523, 659, 784, 1046, 784, 1046].forEach((f, i) => tone(f, i * 0.11, 0.5, { type: 'square', vol: 0.22 })); tone(98, 0, 1.2, { type: 'sawtooth', vol: 0.2 }); },
  beep() { buzzer(); },
  join() { tone(660, 0, 0.1, { vol: 0.25 }); tone(990, 0.08, 0.15, { vol: 0.25 }); },
};
export const play = name => { try { sounds[name] && sounds[name](); } catch (e) { /* no audio */ } };
