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
  if (ctx.state === 'suspended') ctx.resume();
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

export const sounds = {
  open() { tone(220, 0, 0.55, { type: 'triangle', to: 880, vol: 0.35 }); tone(330, 0.05, 0.5, { type: 'sine', to: 1320, vol: 0.2 }); },
  live() { tone(1046, 0, 0.12, { vol: 0.25 }); },
  buzz() { tone(880, 0, 0.18, { type: 'square', vol: 0.25 }); tone(1175, 0.16, 0.35, { type: 'square', vol: 0.25 }); },
  right() { [523, 659, 784, 1046].forEach((f, i) => tone(f, i * 0.09, 0.45, { type: 'triangle', vol: 0.4 })); },
  wrong() { tone(150, 0, 0.6, { type: 'sawtooth', vol: 0.35 }); tone(110, 0, 0.6, { type: 'square', vol: 0.2 }); },
  nobody() { [392, 330, 262].forEach((f, i) => tone(f, i * 0.18, 0.4, { type: 'triangle', vol: 0.35 })); },
  dd() { [392, 523, 659, 784, 1046, 784, 1046].forEach((f, i) => tone(f, i * 0.11, 0.5, { type: 'square', vol: 0.22 })); tone(98, 0, 1.2, { type: 'sawtooth', vol: 0.2 }); },
  beep() { tone(1040, 0, 0.13, { type: 'square', vol: 0.3, attack: 0.003 }); },
  join() { tone(660, 0, 0.1, { vol: 0.25 }); tone(990, 0.08, 0.15, { vol: 0.25 }); },
};
export const play = name => { try { sounds[name] && sounds[name](); } catch (e) { /* no audio */ } };
