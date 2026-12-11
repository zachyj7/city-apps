// The range: pick a gun in the armory, try it on the test range, or get in the 1v1 line. Two people in the line are
// teleported into one of the arenas with the same loadout and fight to the death (the room keeps score of the health),
// then both come back out. People can watch from the pressbox. Every gun has its own handling, damage and reload.
import * as THREE from './vendor/three.module.min.js';
import { G, S, save, buff } from './state.js';
import { $, esc, toast, openPanel, closePanel } from './ui.js';
import { prop } from './avatar.js';
import { sfx } from './audio.js';
import { collide } from './world.js';
import { throwNade, fireRocket, updateBoom } from './boom.js';

// sight: height of the sights above the grip; muzzle: how far forward the barrel ends (both in model units)
export const GUNS = {
  pistol: { name: 'Pistol', dmg: 25, model: 'gun_pistol', mag: 'mag_pistol', magAt: [0, -0.04, 0.012], magRx: 0.22, slide: 'slide_pistol', slideAt: [0, 0.07, -0.07],
    cap: 12, cool: 0.13, auto: false, reload: 1.35, hip: 0.02, ads: 0.004, fov: 50, sight: 0.09, kick: 0.035, muzzle: -0.17, vs: 0.95, snd: 'pistol', brass: true,
    blurb: 'Quick to aim and quick to reload. Always on your hip: press 2 or X.' },
  smg: { name: 'SMG', dmg: 17, model: 'gun_smg', mag: 'mag_smg', magAt: [0, 0.03, -0.17], cap: 32, cool: 0.068, auto: true, reload: 1.75, hip: 0.034, ads: 0.006, fov: 52,
    sight: 0.125, kick: 0.012, muzzle: -0.47, vs: 0.72, snd: 'smg', brass: true, blurb: 'Hoses rooms. Thirty-two rounds, light recoil, loose at range.' },
  ar: { name: 'Assault rifle', dmg: 24, model: 'gun_ar', mag: 'mag_ar', magAt: [0, 0.025, -0.15], cap: 30, cool: 0.095, auto: true, reload: 2.0, hip: 0.03, ads: 0.003, fov: 40,
    sight: 0.13, kick: 0.02, muzzle: -0.77, vs: 0.66, snd: 'ar', brass: true, blurb: 'Open iron sights, full auto, accurate down the long lane. The all-rounder.' },
  shotgun: { name: 'Shotgun', dmg: 14, model: 'gun_shotgun', pump: 'pump_shotgun', pumpAt: [0, 0.04, -0.42], cap: 6, cool: 0.78, auto: false, shell: 0.42, pellets: 9,
    hip: 0.06, ads: 0.045, fov: 55, sight: 0.1, kick: 0.08, muzzle: -0.84, vs: 0.66, snd: 'shotgun', blurb: 'Nine pellets a shot. Loads shell by shell, then pumps.' },
  rifle: { name: 'Sniper rifle', dmg: 95, model: 'rifle', mag: 'mag_rifle', magAt: [0, 0.03, -0.14], cap: 5, cool: 1.05, auto: false, reload: 2.4, hip: 0.05, ads: 0, fov: 13,
    scope: true, sight: 0.158, kick: 0.06, muzzle: -1.3, vs: 0.62, snd: 'shot', bolt: true, blurb: 'Scoped bolt action. Quickscope a target for bonus style.' },
  rpg: { name: 'RPG', dmg: 0, model: 'gun_rpg', mag: 'rocket', magAt: [0, 0.1, -0.62], cap: 1, cool: 0.8, auto: false, reload: 2.6, hip: 0.01, ads: 0.002, fov: 52,
    sight: 0.19, kick: 0.16, muzzle: -1.0, flashY: 0.1, vs: 0.6, snd: 'rpg', rocket: true, hipAt: [0.2, -0.2, -0.3], blurb: 'One rocket at a time, big boom. Mind your own feet.' },
};
const ORDER = ['ar', 'smg', 'shotgun', 'rifle', 'rpg', 'pistol'];
const SPEED = 4.6, EYE = 1.62;

export const R = { slots: ['ar', 'pistol'], on: false, spr: 0, nades: 2, nadeIn: 0, yaw: 0, pitch: 0, ads: 0, aim: false, aimAt: 0, cool: 0, kick: 0, held: false, keys: {}, bob: 0, t: 0,
  primary: 'ar', cur: 'ar', ammo: {}, rl: null, swap: 0, mode: 'test', targets: [], fx: [], holes: [],
  // fight: { opp, oppName, map, side, goAt, endAt, hp, oppHp, dead, over } ; watch: the arena being watched
  fight: null, hp: 100, watch: -1 };
export const PVP = { q: [], m: null, top: [], map: -1 };   // the room's 1v1 line as last told
export const test = { fire: () => fire(), nade: () => nade() };   // for scripted tests
let ui, views = {}, flash, ray, rangeMesh, brassGeo, brassMat, holeGeo, holeMat;

export function initRange() {
  ui = $('#rangeui');
  const hold = (id, down, up) => { const b = $(id); b.addEventListener('pointerdown', e => { e.preventDefault(); b.setPointerCapture(e.pointerId); down(); }); if (up) for (const ev of ['pointerup', 'pointercancel']) b.addEventListener(ev, up); };
  hold('#rScope', () => setAim(!R.aim));
  hold('#rFire', () => { R.held = true; fire(); }, () => { R.held = false; });
  hold('#rReload', reload);
  hold('#rSwap', swap);
  hold('#rNade', nade);
  $('#rStart').onclick = () => toStart();
  $('#wRespawn').onclick = respawn;
  $('#wLeave').onclick = stopWatching;
  $('#wSwitch').onclick = () => watch(R.watch === 0 ? 1 : 0);
  $('#rExit').onclick = exitRange;
  const cv = G.canvas;
  cv.addEventListener('mousedown', e => {
    if (!R.on) return;
    if (document.pointerLockElement !== cv) { if (!G.touch && cv.requestPointerLock) cv.requestPointerLock(); return; }
    if (e.button === 0) { R.held = true; fire(); } else if (e.button === 2) setAim(true);
  });
  window.addEventListener('mouseup', e => { if (!R.on) return; if (e.button === 0) R.held = false; else if (e.button === 2) setAim(false); });
  document.addEventListener('mousemove', e => { if ((R.on || G.mode === 'watch') && document.pointerLockElement === cv) rangeLook(e.movementX, e.movementY); });
  cv.addEventListener('contextmenu', e => e.preventDefault());
  ray = new THREE.Raycaster();
  brassGeo = new THREE.CylinderGeometry(0.006, 0.006, 0.022, 6); brassMat = new THREE.MeshStandardMaterial({ color: '#d9a93a', metalness: 0.9, roughness: 0.3 });
  holeGeo = new THREE.CircleGeometry(0.03, 10); holeMat = new THREE.MeshBasicMaterial({ color: '#111', transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
}

export function rangeKey(code, down) {
  R.keys[code] = down;
  if (code === 'KeyQ') setAim(down);
  else if ((code === 'ShiftLeft' || code === 'ShiftRight') && down && R.aim) setAim(false);   // sprinting drops the sights
  if (!down) return;
  if (code === 'KeyR') reload();
  else if (code === 'Digit1') pick(R.slots[0]);
  else if (code === 'Digit2' && R.slots[1]) pick(R.slots[1]);
  else if (code === 'KeyX') swap();
  else if (code === 'KeyT') toStart();
  else if (code === 'KeyG') nade();
  else if (code === 'KeyH') exitRange();
}
export function rangeLook(dx, dy) {
  const k = 0.0026 * (G.camera.fov / 62);
  R.yaw -= dx * k;
  R.pitch = Math.max(-1.35, Math.min(1.35, R.pitch - dy * k));
  if (G.mode === 'watch') R.pitch = Math.max(-1.1, Math.min(0.3, R.pitch));
}
function setAim(v) { if (v && !R.aim) R.aimAt = performance.now(); R.aim = v; }
const gun = () => GUNS[R.cur];

// ------------------------------------------------------------------ the armory
// Your bag holds two guns. Take them here; draw them anywhere (1 or 2, or from the bag).
export function enterRange() {
  const b = openPanel({ title: '🎯 Armory', cls: 'armory' });
  let swapFor = null;
  const draw = () => {
    const bag = S.inv.guns;
    const card = k => { const g = GUNS[k], have = bag.includes(k); return `<button class="gun ${have ? 'on' : ''}" data-g="${k}"><b>${g.name}${have ? ' ✓' : ''}</b><span>${g.blurb}</span>
      <i>${g.rocket ? 'one rocket · explodes' : `${g.cap} rounds · ${g.dmg * (g.pellets || 1)} damage${g.pellets ? ' up close' : ''} · ${g.auto ? 'full auto' : g.pellets ? 'pump' : g.bolt ? 'bolt action' : 'semi'}`}</i></button>`; };
    const slot = i => bag[i] ? `<span class="slot">${i + 1}. <b>${GUNS[bag[i]].name}</b>${swapFor ? `<button class="sm gold" data-swap="${i}">Swap for ${GUNS[swapFor].name}</button>` : `<button class="sm" data-drop="${i}">Put back</button>`}</span>` : `<span class="slot dim">${i + 1}. empty</span>`;
    b.innerHTML = `<p>Your bag holds <b>two guns</b>. Take one and carry it anywhere: press <kbd>1</kbd> or <kbd>2</kbd> to draw it, <kbd>H</kbd> to put it away.
      Two grenades always come along. Careful: anyone can shoot anyone, and you can blow yourself up.</p>
      <div class="bagrow">🎒 ${slot(0)} ${slot(1)}</div>
      ${swapFor ? `<p class="gold">Your bag is full. Swap one out for the ${GUNS[swapFor].name}, or <a href="#" data-cancel>keep what you've got</a>.</p>` : ''}
      <div class="guns">${ORDER.map(card).join('')}</div>
      <p class="dim">Keys: WASD move · Shift sprint · Space jump · click fire · right-click or Q aim · R reload · 1/2 or X swap · G grenade · H put away.</p>
      <div class="row"><button class="big gold" data-go ${bag.length ? '' : 'disabled'}>Draw ${bag[0] ? GUNS[bag[0]].name : 'a gun'}</button></div>`;
    b.querySelectorAll('[data-g]').forEach(x => x.onclick = () => {
      const k = x.dataset.g;
      if (bag.includes(k)) return;
      if (bag.length < 2) { bag.push(k); save(); sfx('rack'); swapFor = null; } else swapFor = k;
      draw();
    });
    b.querySelectorAll('[data-swap]').forEach(x => x.onclick = () => { bag[+x.dataset.swap] = swapFor; swapFor = null; save(); sfx('rack'); draw(); });
    b.querySelectorAll('[data-drop]').forEach(x => x.onclick = () => { bag.splice(+x.dataset.drop, 1); save(); sfx('click'); draw(); });
    const c = b.querySelector('[data-cancel]'); if (c) c.onclick = e => { e.preventDefault(); swapFor = null; draw(); };
    b.querySelector('[data-go]').onclick = () => { closePanel(); drawGun(0); };
  };
  draw();
}
// take a gun out of your bag, wherever you are
export function drawGun(i = 0) {
  const bag = S.inv.guns;
  if (!bag.length || G.dead) return toast('Nothing in your bag to draw. Grab one at the armory.');
  if (G.mode !== 'walk') return;
  R.slots = bag.slice(0, 2);
  begin('free', R.slots[Math.min(i, R.slots.length - 1)]);
}

function begin(mode, gunId) {
  if (!views.pistol) buildViews();
  if (G.mode === 'watch') stopWatching(true);
  R.on = true; R.mode = mode;
  if (mode === 'fight') R.slots = [gunId, 'pistol'];
  for (const k in GUNS) R.ammo[k] = GUNS[k].cap;
  G.mode = 'range'; G.anim = 3;
  G.me.root.visible = false;
  ui.classList.remove('hidden');
  ui.classList.toggle('fighting', mode === 'fight');
  document.body.classList.add('fps');
  rangeMesh = G.worldRoot;
  R.nades = 2; R.nadeIn = 0;
  pick(gunId || R.slots[0], true);
  if (mode === 'free') {
    R.yaw = G.pos.r - Math.PI; R.pitch = 0;
    toStart();
    toast(G.touch ? 'Left stick to move, drag to look. AIM, FIRE, RELOAD, SWAP and 💣 on the right.' : 'Click to lock the mouse. Shift sprints, G throws a grenade, H puts it away.');
  }
}
// the test range's targets stand up whenever you're carrying
function toStart() {
  if (!R.on || R.fight) return;
  clearTargets();
  G.layout.range2.targets.forEach(d => raise(d));
}
function nade() {
  if (!R.on || R.nades <= 0 || frozen() || R.spr > 0.35 || (R.fight && R.fight.over)) return;
  R.nades--; if (!R.fight && !R.nadeIn) R.nadeIn = 15;
  throwNade();
  R.kick = 0.4;
  hud();
}
// what a bullet or a blast can hurt: in a fight, the two of you; anywhere else, everyone who isn't in the 1v1
export function targetsNear() {
  const me = [G.myId, G.pos.x, G.pos.y, G.pos.z], out = [me];
  if (R.fight) { const o = G.players.get(R.fight.opp); if (o) out.push([R.fight.opp, o.x, o.y, o.z]); return out; }
  const busy = PVP.m ? [PVP.m.a, PVP.m.b] : [];
  for (const [id, p] of G.players) if (!busy.includes(id)) { const o = p.av.root.position; out.push([id, o.x, o.y, o.z]); }
  return out;
}
// damage goes to the room, which keeps everyone's health
export function deal(to, dmg, head, g) {
  if (R.fight) { if (to === R.fight.opp || (to === G.myId && (g === 'nade' || g === 'rpg'))) G.send({ t: 'pvp', a: 'hit', to, dmg, head, g }); }
  else G.send({ t: 'hp', a: 'hit', to, dmg, head, g });
}

export function exitRange() {
  if (!R.on) return;
  if (R.fight && !R.fight.over) return;   // no walking out of a fight
  const wasFight = !!R.fight;
  R.on = false;
  if (document.pointerLockElement) { G.unlocking = true; document.exitPointerLock(); setTimeout(() => { G.unlocking = false; }, 300); }
  for (const v of Object.values(views)) G.camera.remove(v.root);
  clearTargets();
  for (const f of R.fx) f.o.parent && f.o.parent.remove(f.o);
  for (const h of R.holes) G.scene.remove(h);
  R.fx = []; R.holes = []; R.fight = null; R.spr = 0;
  myHp();
  G.camera.fov = 62; G.camera.updateProjectionMatrix();
  G.me.root.visible = true;
  G.mode = 'walk'; G.anim = 0;
  G.pos.r = R.yaw + Math.PI; G.cam.yaw = G.pos.r + Math.PI;
  if (wasFight) { const a = G.layout.range2.armory; Object.assign(G.pos, { x: a[0], z: a[1], y: 0 }); }
  ui.classList.add('hidden');
  $('#scope').classList.add('hidden');
  $('#wasted').classList.add('hidden');
  $('#pvphud').classList.add('hidden');
  document.body.classList.remove('fps');
}

// ------------------------------------------------------------------ the 1v1
export function onPvp(m) {
  switch (m.t) {
    case 'pvps': PVP.q = m.q; PVP.m = m.m; PVP.top = m.top; G.onPvpState && G.onPvpState(); break;
    case 'pvpgo': startFight(m); break;
    case 'pvph': if (R.fight) { R.fight.hp = m.hp; hurt(m.dmg, m.head); fightHud(); } break;
    case 'hurt': G.hp = m.hp; R.lastBy = m.from === G.myId ? null : m.fromName; R.lastG = m.g; hurt(m.dmg, m.head); myHp(); if (m.hp <= 0) diedFree(); break;
    case 'hitm': hitMarker(m.head); sfx(m.kill ? 'big' : 'ding'); pop(`${m.kill ? 'TAKEDOWN ' : m.head ? 'HEADSHOT ' : ''}-${m.dmg}`, m.head || m.kill ? 'qs' : ''); break;
    case 'hp': G.hp = m.hp; myHp(); break;
    case 'shot': { const p = G.players.get(m.id); if (p && Math.hypot(p.x - G.pos.x, p.z - G.pos.z) < 35) sfx(GUNS[m.g] ? GUNS[m.g].snd : 'shot'); break; }
    case 'pvphm': if (R.fight) { R.fight.oppHp = m.hp; hitMarker(m.head); sfx(m.kill ? 'big' : 'ding'); pop(`${m.head ? 'HEADSHOT ' : ''}-${m.dmg}`, m.head ? 'qs' : ''); fightHud(); } break;
    case 'pvpshot': if (m.id !== G.myId) sfx(GUNS[m.g] ? GUNS[m.g].snd : 'shot'); break;
    case 'pvpend': endFight(m); break;
  }
}
function startFight(m) {
  const A = G.layout.range2.arenas[m.map], sp = A.spawns[m.side];
  if (G.mode === 'fish' && G.exitFishing) G.exitFishing();
  if (R.on) { R.fight = null; exitRange(); }
  closePanel();
  begin('fight', m.gun);
  clearTargets();
  Object.assign(G.pos, { x: sp[0], z: sp[1], y: 0 });
  R.yaw = sp[2]; R.pitch = 0;
  R.nades = 2; R.nadeIn = 0;
  R.fight = { opp: m.opp, oppName: m.oppName, map: m.map, side: m.side, goAt: performance.now() + m.wait, endAt: performance.now() + m.wait + m.time, hp: 100, oppHp: 100, over: false };
  $('#pvphud').classList.remove('hidden');
  fightHud(); hud();
  sfx('bite');
  toast(`1v1 on ${A.name} against ${m.oppName}. ${GUNS[m.gun].name} and pistol. Good luck!`);
}
const frozen = () => G.dead || (R.fight && (R.fight.dead || performance.now() < R.fight.goAt));
function hurt(dmg, head) {
  const v = $('#hurt'); v.classList.remove('on'); void v.offsetWidth; v.classList.add('on');
  sfx('hit');
  R.kick = Math.min(1.5, R.kick + 0.6);
  if (R.fight && R.fight.hp <= 0) R.fight.dead = true;
}
function endFight(m) {
  const f = R.fight;
  if (!f) return;
  f.over = true;
  const me = G.myId, rec = S.pvp || (S.pvp = { w: 0, l: 0, vs: {} }), vs = rec.vs[f.oppName] || (rec.vs[f.oppName] = { w: 0, l: 0 });
  if (m.win === me) { rec.w++; vs.w++; } else if (m.lose === me) { rec.l++; vs.l++; }
  save();
  if (m.lose === me) return wasted();
  const why = m.why === 'left' ? `${f.oppName} left the fight` : m.why === 'time' ? 'Time!' : m.why === 'self' ? `${f.oppName} blew themself up` : `You took out ${f.oppName}`;
  pop(m.win === me ? `🏆 YOU WIN · ${why} · record ${rec.w}-${rec.l}` : `Draw · ${why}`, 'big');
  if (m.win === me) sfx('big');
  setTimeout(() => { if (R.fight === f) exitRange(); }, 3000);
}
// you died: the world goes red, and a button brings you back at the entrance
function wasted() {
  R.fight.dead = true;
  $('#wasted').classList.remove('hidden');
  $('#wRec').textContent = `Record ${S.pvp.w}-${S.pvp.l} · vs ${R.fight.oppName} ${S.pvp.vs[R.fight.oppName].w}-${S.pvp.vs[R.fight.oppName].l}`;
  if (document.pointerLockElement) { G.unlocking = true; document.exitPointerLock(); setTimeout(() => { G.unlocking = false; }, 300); }
  sfx('lose');
}
// dying anywhere else: drop whatever you were doing, see who did it, come back at the front door
function diedFree() {
  if (G.dead) return;
  G.dead = true;
  if (G.mode === 'fish' && G.exitFishing) G.exitFishing();
  if (G.seat && G.standUp) G.standUp();
  if (G.mode === 'watch') stopWatching();
  closePanel();
  $('#wasted').classList.remove('hidden');
  const how = { nade: 'a grenade', rpg: 'an RPG' }[R.lastG] || (GUNS[R.lastG] ? GUNS[R.lastG].name.toLowerCase() : '');
  $('#wRec').textContent = R.lastBy ? `Taken out by ${R.lastBy}${how ? ' with ' + (how.startsWith('a') ? how : 'the ' + how) : ''}` : 'You blew yourself up';
  if (document.pointerLockElement) { G.unlocking = true; document.exitPointerLock(); setTimeout(() => { G.unlocking = false; }, 300); }
  sfx('lose');
}
function respawn() {
  $('#wasted').classList.add('hidden');
  if (R.fight) { R.fight.over = true; exitRange(); return; }
  G.send({ t: 'hp', a: 'respawn' });
  G.dead = false; G.hp = 100; myHp();
  if (R.on) exitRange();
  Object.assign(G.pos, { x: 0, y: 0, z: 15, r: Math.PI });
  G.cam.yaw = 0;
}
export function myHp() {
  const hp = Math.max(0, Math.round(R.fight ? R.fight.hp : G.hp ?? 100)), el = $('#myhp');
  el.querySelector('em').style.width = hp + '%'; el.querySelector('b').textContent = hp;
  el.classList.toggle('low', hp <= 30);
}
function fightHud() {
  myHp();
  const f = R.fight;
  if (!f) return;
  const bar = (n, hp, cls) => `<div class="hp ${cls}"><span>${n}</span><i><em style="width:${hp}%"></em></i><b>${hp}</b></div>`;
  const left = Math.max(0, Math.ceil((f.endAt - performance.now()) / 1000)), go = Math.ceil((f.goAt - performance.now()) / 1000);
  $('#pvphud').innerHTML = `<div class="clock">${f.over || f.dead ? 'END' : go > 0 ? `<big>${go}</big>` : `${(left / 60) | 0}:${String(left % 60).padStart(2, '0')}`}</div>` + bar(f.oppName, f.oppHp, 'opp');
}

// the panel at the 1v1 line: pick a map, get in line, see who's fighting, watch, see the standings
export function openPvp() {
  const b = openPanel({ title: '⚔️ 1v1 line', cls: 'pvp', close: () => { G.onPvpState = null; } });
  const maps = G.layout.range2.arenas;
  const draw = () => {
    const inLine = PVP.q.findIndex(q => q[0] === G.myId), m = PVP.m, rec = S.pvp || { w: 0, l: 0, vs: {} };
    const mapName = i => i < 0 ? 'Any map' : maps[i].name;
    const vs = Object.entries(rec.vs).sort((a, b) => (b[1].w + b[1].l) - (a[1].w + a[1].l)).slice(0, 6);
    b.innerHTML = `<p>Two people in line with the same map (or "Any") get teleported in with the same random gun and a pistol.
      100 health each, 90 seconds; last one standing wins.</p>
      <div class="maps">${[-1, ...maps.map((_, i) => i)].map(i => `<button class="mapb ${PVP.map === i ? 'on' : ''}" data-map="${i}"><b>${mapName(i)}</b>${i >= 0 ? `<span>${i === 0 ? 'Tight vault, pillars and containers' : 'Desert lot: pipes, tanks and scrap'}</span>` : '<span>Fastest match</span>'}</button>`).join('')}</div>
      <div class="row">${inLine >= 0 ? `<button class="big" data-a="leave">Leave the line (you're #${inLine + 1})</button>` : `<button class="big gold" data-a="join">Get in line · ${mapName(PVP.map)}</button>`}
        ${maps.map((a, i) => `<button class="big" data-watch="${i}">👀 Watch ${a.name}</button>`).join('')}</div>
      <div class="cols"><div><h3>In line</h3>${PVP.q.length ? PVP.q.map(([, n, mp], k) => `<div>${k + 1}. ${esc(n)} <i>${mapName(mp)}</i></div>`).join('') : '<div class="dim">Nobody yet</div>'}
        <h3>Fighting now</h3>${m ? `<div><b>${esc(m.an)}</b> ${m.hp[m.a]}♥ vs ${m.hp[m.b]}♥ <b>${esc(m.bn)}</b> · ${maps[m.map].name}</div>` : '<div class="dim">No one</div>'}</div>
      <div><h3>Your record ${rec.w}–${rec.l}</h3>${vs.length ? vs.map(([n, r]) => `<div>vs ${esc(n)}: ${r.w}–${r.l}</div>`).join('') : '<div class="dim">No fights yet</div>'}
        <h3>Most wins tonight</h3>${PVP.top.length ? PVP.top.map(([n, w, l]) => `<div>${esc(n)} ${w}–${l}</div>`).join('') : '<div class="dim">—</div>'}</div></div>`;
    b.querySelectorAll('[data-map]').forEach(x => x.onclick = () => { PVP.map = +x.dataset.map; if (inLine >= 0) G.send({ t: 'pvp', a: 'join', map: PVP.map }); draw(); });
    const j = b.querySelector('[data-a="join"]'); if (j) j.onclick = () => { G.send({ t: 'pvp', a: 'join', map: PVP.map }); sfx('click'); };
    const l = b.querySelector('[data-a="leave"]'); if (l) l.onclick = () => G.send({ t: 'pvp', a: 'leave' });
    b.querySelectorAll('[data-watch]').forEach(x => x.onclick = () => watch(+x.dataset.watch));
  };
  G.onPvpState = draw;
  G.send({ t: 'pvp', a: 'state' });
  draw();
}

// ------------------------------------------------------------------ watching from the pressbox
export function watch(i) {
  const A = G.layout.range2.arenas[i];
  if (!A || R.on) return;
  closePanel();
  if (G.mode !== 'watch') G.send({ t: 'pvp', a: 'watch', on: true });
  R.watch = i;
  G.mode = 'watch';
  G.me.root.visible = false;
  const [px, , pz] = A.press, [lx, , lz] = A.look;
  R.yaw = Math.atan2(-(lx - px), -(lz - pz)); R.pitch = -0.5;
  $('#watchui').classList.remove('hidden');
  $('#wMap').textContent = A.name;
  document.body.classList.add('watching');
}
export function stopWatching(quiet) {
  if (G.mode !== 'watch') return;
  G.send({ t: 'pvp', a: 'watch', on: false });
  R.watch = -1;
  G.mode = 'walk';
  G.me.root.visible = true;
  $('#watchui').classList.add('hidden');
  document.body.classList.remove('watching');
  G.camera.fov = 62; G.camera.updateProjectionMatrix();
  if (document.pointerLockElement) { G.unlocking = true; document.exitPointerLock(); setTimeout(() => { G.unlocking = false; }, 300); }
}
function updateWatch(dt) {
  const A = G.layout.range2.arenas[R.watch], cam = G.camera;
  cam.position.fromArray(A.press);
  cam.rotation.set(R.pitch, R.yaw, 0, 'YXZ');
  cam.fov = 66; cam.updateProjectionMatrix();
  const m = PVP.m;
  $('#wInfo').innerHTML = m && m.map === R.watch ? `<b>${m.an}</b> ${m.hp[m.a]} ♥ vs ${m.hp[m.b]} ♥ <b>${m.bn}</b>` : m ? `The fight is on the other map` : 'No fight on right now';
}

// ------------------------------------------------------------------ viewmodels
function buildViews() {
  for (const [k, g] of Object.entries(GUNS)) {
    const root = new THREE.Group(), body = prop(g.model);
    root.add(body);
    root.scale.setScalar(g.vs);
    const v = { root, body };
    if (g.mag) { v.mag = prop(g.mag); v.mag.position.fromArray(g.magAt); v.mag.rotation.x = g.magRx || 0; root.add(v.mag); }
    if (g.slide) { v.slide = prop(g.slide); v.slide.position.fromArray(g.slideAt); root.add(v.slide); }
    if (g.pump) { v.pump = prop(g.pump); v.pump.position.fromArray(g.pumpAt); root.add(v.pump); }
    v.flash = new THREE.Mesh(new THREE.SphereGeometry(0.06 / g.vs, 8, 6), new THREE.MeshBasicMaterial({ color: '#ffd27a', transparent: true, opacity: 0, depthWrite: false }));
    v.flash.position.set(0, g.flashY ?? 0.065, g.muzzle);
    v.light = new THREE.PointLight('#ffc070', 0, 4);
    v.flash.add(v.light);
    root.add(v.flash);
    root.visible = false;
    views[k] = v;
  }
}
function pick(k, now) {
  if (!R.on || (k === R.cur && !now)) return;
  if (views[R.cur]) { views[R.cur].root.visible = false; G.camera.remove(views[R.cur].root); }
  R.cur = k; R.rl = null; R.swap = now ? 0 : 1;
  const v = views[k];
  G.camera.add(v.root); v.root.visible = true;
  if (v.mag) v.mag.visible = true;
  if (!now) sfx('rack');
  hud();
}
function swap() { if (R.slots[1]) pick(R.cur === R.slots[0] ? R.slots[1] : R.slots[0]); }

// ------------------------------------------------------------------ shooting
function fire() {
  if (!R.on || R.cool > 0 || R.swap > 0.3 || R.spr > 0.35 || frozen() || (R.fight && R.fight.over)) return;
  const g = gun(), v = views[R.cur];
  if (R.rl) { if (g.pump && R.ammo[R.cur] > 0) R.rl = null; else return; }  // a shell in the tube beats finishing the reload
  if (R.ammo[R.cur] <= 0) { sfx('dry'); R.cool = 0.25; return reload(); }
  R.ammo[R.cur]--;
  R.cool = g.cool; R.kick = 1;
  sfx(g.snd);
  if (g.bolt) setTimeout(() => R.on && sfx('bolt'), 350);
  if (g.pump) setTimeout(() => { if (R.on) { sfx('pump'); eject(true); } }, 300);
  v.flash.material.opacity = 1; v.light.intensity = 6;
  if (g.brass) eject(false);
  G.send(R.fight ? { t: 'pvp', a: 'shot', g: R.cur } : { t: 'hp', a: 'shot', g: R.cur });
  // where it goes
  const scoped = R.ads > 0.9, spread = g.ads + (1 - R.ads) * (g.hip - g.ads) + (moving() ? g.hip * 0.6 : 0);
  const n = g.pellets || 1, hitT = new Set();
  const cam = G.camera, dir0 = new THREE.Vector3();
  cam.getWorldDirection(dir0);
  if (g.rocket) {
    const from = v.flash.getWorldPosition(new THREE.Vector3()), aim = dir0.clone();
    // aim the rocket at whatever is under the crosshair, so it goes where you're looking
    ray.set(cam.getWorldPosition(new THREE.Vector3()), dir0); ray.far = 120; ray.camera = cam;
    const h = ray.intersectObjects([rangeMesh].filter(Boolean), true)[0];
    if (h && h.distance > 1.5) aim.copy(h.point).sub(from).normalize();
    fireRocket(from, aim);
    v.mag.visible = false;
    R.pitch += g.kick; R.autoRl = 0.5;
    return hud();
  }
  const objs = [...R.targets.filter(t => !t.dead && t.up > 0.6).map(t => t.o)];
  if (rangeMesh) objs.push(rangeMesh);
  const bodies = new Map();
  for (const [id] of targetsNear()) { const p = id !== G.myId && G.players.get(id); if (p) { bodies.set(p.av.root, id); objs.push(p.av.root); } }
  let anyHit = false; const dmgs = new Map(); let head = false;
  for (let p = 0; p < n; p++) {
    const d = dir0.clone();
    d.x += (Math.random() - 0.5) * 2 * spread; d.y += (Math.random() - 0.5) * 2 * spread; d.z += (Math.random() - 0.5) * 2 * spread;
    ray.set(cam.getWorldPosition(new THREE.Vector3()), d.normalize());
    ray.camera = cam;   // sprites (name tags, bubbles) need it to be hit-tested
    ray.far = 80;
    const h = ray.intersectObjects(objs, true)[0];
    if (!h) continue;
    let t = null, who = null, root = null;
    for (let o = h.object; o; o = o.parent) { if (o.userData.tgt) { t = o.userData.tgt; break; } if (bodies.has(o)) { who = bodies.get(o); root = o; break; } }
    if (who) {
      if (h.object.isSprite) continue;                    // the name tag isn't a body part
      const hd = h.point.y - root.position.y > 1.42;
      dmgs.set(who, (dmgs.get(who) || 0) + Math.round(g.dmg * (hd ? 1.6 : 1))); head = head || hd;
      continue;
    }
    if (t) { if (!hitT.has(t)) { hitT.add(t); hitTarget(t, h, scoped); anyHit = true; } }
    else hole(h);
  }
  // recoil climbs; the pistol's slide and the rifle's bolt move
  R.pitch += g.kick * (0.6 + Math.random() * 0.4) * (R.ads > 0.5 ? 0.6 : 1);
  R.yaw += (Math.random() - 0.5) * g.kick * 0.5;
  if (anyHit) hitMarker();
  for (const [to, dmg] of dmgs) deal(to, dmg, head, R.cur);
  if (R.ammo[R.cur] === 0 && !g.pump) R.autoRl = 0.28;
  hud();
}
const moving = () => !!(R.keys.KeyW || R.keys.KeyA || R.keys.KeyS || R.keys.KeyD || (G.stick && Math.hypot(G.stick.x, G.stick.y) > 0.2));

function hitTarget(t, h, scoped) {
  t.dead = 0.001;
  sfx('ding');
  const head = h.point.y - t.o.position.y > 1.36;
  const qs = scoped && (performance.now() - R.aimAt) / 1000 < 0.7;
  pop(`${head ? 'Headshot · ' + Math.round(gun().dmg * 1.6 * (gun().pellets || 1)) : 'Hit · ' + gun().dmg * (gun().pellets || 1)}${qs ? ' · QUICKSCOPE' : ''}`, head || qs ? 'qs' : '');
}
function hitMarker(head) { const m = $('#hitm'); m.classList.remove('on'); m.classList.toggle('head', !!head); void m.offsetWidth; m.classList.add('on'); }
function hole(h) {
  if (!h.face) return;
  const m = new THREE.Mesh(holeGeo, holeMat);
  const n = h.face.normal.clone().transformDirection(h.object.matrixWorld);
  m.position.copy(h.point).addScaledVector(n, 0.004);
  m.lookAt(h.point.clone().add(n));
  G.scene.add(m);
  R.holes.push(m);
  if (R.holes.length > 80) G.scene.remove(R.holes.shift());
}
// a spent case (or shotgun shell) flicked out of the right side of the gun
function eject(shell) {
  const v = views[R.cur];
  const o = shell ? prop('shell') : new THREE.Mesh(brassGeo, brassMat);
  if (shell) o.scale.setScalar(0.9);
  o.position.set(0.02, 0.07, -0.05);
  v.root.add(o);
  G.camera.attach(o);
  R.fx.push({ o, v: new THREE.Vector3(1.2 + Math.random() * 0.6, 1.6 + Math.random() * 0.5, 0.3), spin: 20, life: 0.7, cam: true, snd: shell ? 0 : 0.35 });
}

// ------------------------------------------------------------------ reloading
function reload() {
  const g = gun();
  if (!R.on || R.rl || R.ammo[R.cur] >= g.cap || R.swap > 0.3) return;
  const empty = R.ammo[R.cur] === 0;
  R.rl = g.pump ? { t: 0, type: 'shell', next: 0.3, empty, n: 0 } : { t: 0, type: 'mag', dur: g.reload * (empty ? 1 : 0.82), empty, out: false, in: false, rack: false };
  hud();
}
function updateReload(dt) {
  const r = R.rl, g = gun(), v = views[R.cur];
  if (!r) return 0;
  r.t += dt;
  if (r.type === 'shell') {
    // tilt over, thumb shells into the loading port one at a time, pump if it was empty
    if (r.t >= r.next && R.ammo[R.cur] < g.cap && !r.pumping) {
      r.next = r.t + g.shell;
      const s = prop('shell'); s.position.set(0.0, -0.06, -0.05); s.userData.k = 0; v.root.add(s);
      R.fx.push({ o: s, insert: true, life: g.shell * 0.8, t: 0 });
      setTimeout(() => { if (R.rl === r) { R.ammo[R.cur]++; sfx('shell'); R.kick = 0.25; hud(); } }, g.shell * 650);
    }
    if (R.ammo[R.cur] >= g.cap && r.t >= r.next - 0.05 && !r.pumping) {
      if (r.empty) { r.pumping = r.t; setTimeout(() => R.rl === r && sfx('pump'), 120); } else { R.rl = null; hud(); return 0; }
    }
    if (r.pumping && r.t - r.pumping > 0.45) { R.rl = null; hud(); return 0; }
    const pumpT = r.pumping ? (r.t - r.pumping) / 0.45 : 0;
    if (v.pump) v.pump.position.z = g.pumpAt[2] + Math.sin(Math.min(1, pumpT) * Math.PI) * 0.09;
    return Math.min(1, r.t / 0.2) * (r.pumping ? 1 - pumpT : 1) * 0.7;
  }
  const p = r.t / r.dur, home = g.magAt;
  // 1) the old mag drops out and falls away (a rocket launcher has nothing to drop)
  if (g.rocket && !r.out) { r.out = true; v.mag.visible = false; }
  if (p > 0.16 && !r.out) {
    r.out = true; sfx('magout');
    const old = v.mag.clone(); v.root.add(old); old.position.copy(v.mag.position); old.rotation.copy(v.mag.rotation);
    G.camera.attach(old);
    R.fx.push({ o: old, v: new THREE.Vector3(0.1, -0.8, 0.2), spin: 4, life: 0.8, cam: true });
    v.mag.visible = false;
  }
  // 2) a fresh one comes up from below and is seated with a slap
  if (p > 0.3) {
    const q = Math.min(1, (p - 0.3) / 0.28), e = 1 - Math.pow(1 - q, 3);
    v.mag.visible = true;
    if (g.rocket) v.mag.position.set(home[0], home[1], home[2] - 0.5 * (1 - e));
    else v.mag.position.set(home[0], home[1] - 0.4 * (1 - e), home[2] + 0.08 * (1 - e));
  }
  if (p > 0.58 && !r.in) { r.in = true; sfx('magin'); R.kick = 0.45; R.ammo[R.cur] = g.cap; hud(); }
  // 3) charge it (only when it ran dry)
  if (r.empty && p > 0.74 && !r.rack) { r.rack = true; sfx('rack'); R.kick = 0.35; if (v.slide) v.slide.position.z = g.slideAt[2]; }
  if (p >= 1) { R.rl = null; v.mag.position.fromArray(home); hud(); return 0; }
  const tilt = p < 0.15 ? p / 0.15 : p > 0.82 ? Math.max(0, (1 - p) / 0.18) : 1;
  return tilt * tilt * (3 - 2 * tilt);
}

// ------------------------------------------------------------------ targets
function clearTargets() { for (const t of R.targets) G.scene.remove(t.o); R.targets = []; }
function raise(d) {
  const o = prop('tgt_enemy');
  o.position.set(d.x, 0, d.z); o.rotation.y = d.ry; o.rotation.x = -Math.PI / 2;
  const t = { o, x: d.x, z: d.z, up: 0, dead: 0, delay: Math.random() * 0.6 };
  o.traverse(m => { m.userData.tgt = t; });
  o.userData.tgt = t;
  G.scene.add(o);
  R.targets.push(t);
}
function updateTargets(dt) {
  for (const t of R.targets) {
    if (t.delay > 0) { t.delay -= dt; continue; }
    if (t.dead) {
      t.dead += dt;
      t.up = Math.max(0, t.up - dt * 5);
      if (t.dead > 2.2) { t.dead = 0; }   // back up for another go
    } else t.up = Math.min(1, t.up + dt * 6);
    t.o.rotation.x = -Math.PI / 2 * (1 - t.up) * (1 - t.up);
  }
}

// ------------------------------------------------------------------ the frame
export function updateRange(dt) {
  if (G.mode === 'watch') return updateWatch(dt);
  if (!R.on) return;
  if (R.nadeIn > 0 && (R.nadeIn -= dt) <= 0) { R.nades = Math.min(2, R.nades + 1); R.nadeIn = R.nades < 2 ? 15 : 0; hud(); }
  R.t += dt;
  const g = gun(), v = views[R.cur];
  // walk
  const st = G.stick || { x: 0, y: 0 };
  let ix = (R.keys.KeyD ? 1 : 0) - (R.keys.KeyA ? 1 : 0) + st.x, iy = (R.keys.KeyW ? 1 : 0) - (R.keys.KeyS ? 1 : 0) + st.y;
  const len = Math.hypot(ix, iy);
  if (len > 1) { ix /= len; iy /= len; }
  // sprint: Shift (or the stick pushed all the way forward) while moving forward, not aiming, reloading or shooting
  const wantSprint = iy > 0.3 && !R.aim && !R.rl && !R.held && !frozen() && (R.keys.ShiftLeft || R.keys.ShiftRight || st.y > 0.92);
  R.spr = Math.max(0, Math.min(1, R.spr + (wantSprint ? dt * 6 : -dt * 8)));
  const sp = SPEED * (R.ads > 0.5 ? 0.6 : 1) * (1 + 0.55 * R.spr), fx = -Math.sin(R.yaw), fz = -Math.cos(R.yaw);
  if (len > 0.08 && !frozen()) {
    G.pos.x += (fx * iy - fz * ix) * sp * dt; G.pos.z += (fz * iy + fx * ix) * sp * dt;
    collide(G.pos, 0.3);
    R.bob += dt * sp * (2.2 - 0.9 * R.spr);
  }
  G.pos.r = R.yaw + Math.PI;
  if (R.fight && ((R.t * 4) | 0) !== (((R.t - dt) * 4) | 0)) fightHud();
  if (R.fight && R.fight.dead) R.pitch = Math.max(-0.9, R.pitch - dt * 0.6);   // slump to the floor
  // hands and gun
  R.cool = Math.max(0, R.cool - dt);
  R.kick = Math.max(0, R.kick - dt * 6);
  R.swap = Math.max(0, R.swap - dt * 3);
  if (R.autoRl > 0 && (R.autoRl -= dt) <= 0 && R.ammo[R.cur] === 0) reload();
  if (R.held && g.auto) fire();
  const reloading = updateReload(dt);
  const speed = buff('steady') ? 5.2 : 4;
  R.ads = Math.max(0, Math.min(1, R.ads + (R.aim && !R.rl ? dt : -dt) * speed * (g.scope ? 1 : 1.6)));
  const e = R.ads * R.ads * (3 - 2 * R.ads), cam = G.camera;
  const air = G.pos.y > 0.01, bob = len > 0.08 && !air ? 1 - R.spr * 0.45 : 0, by = Math.sin(R.bob * 2) * 0.03 * bob * (1 - e), bx = Math.cos(R.bob) * 0.02 * bob * (1 - e);
  const sway = buff('steady') ? 0 : (g.scope ? 0.004 : 0.0015) + G.buzz * 0.003;
  cam.position.set(G.pos.x, G.pos.y + EYE + by * 0.5, G.pos.z);
  const sh = (G.shake || 0) * 0.05;
  cam.rotation.set(R.pitch + R.kick * g.kick * 0.4 + Math.sin(R.t * 1.9) * sway * e + (Math.random() - 0.5) * sh, R.yaw + Math.sin(R.t * 1.3) * sway * e + (Math.random() - 0.5) * sh, 0, 'YXZ');
  cam.fov = 70 + (g.fov - 70) * e + R.spr * 6; cam.updateProjectionMatrix();
  // relax the recoil climb a little when not firing
  if (R.cool <= 0) R.pitch -= Math.min(0.0, 0);
  const vs = g.vs, hip = g.hipAt || (R.cur === 'pistol' ? [0.14, -0.15, -0.32] : [0.17, -0.2, -0.42]), aim = [0, -g.sight * vs, R.cur === 'pistol' ? -0.3 : -0.24];
  const r = v.root;
  const s = R.spr * R.spr * (3 - 2 * R.spr), pis = R.cur === 'pistol';
  r.position.set(hip[0] + (aim[0] - hip[0]) * e + bx * (1 + 0.3 * s) - s * (pis ? 0.02 : 0.07), hip[1] + (aim[1] - hip[1]) * e + by - reloading * 0.05 - R.swap * 0.3 - s * (pis ? 0.1 : 0.06),
    hip[2] + (aim[2] - hip[2]) * e + R.kick * 0.05 * (1 - e * 0.6) + s * 0.05);
  r.rotation.set(R.kick * 0.12 * (1 - e * 0.85) + reloading * 0.35 - s * (pis ? 0.9 : 0.45), reloading * 0.15 + s * (pis ? 0.2 : 0.85),
    (1 - e) * 0.04 + reloading * 0.55 + s * (pis ? 0.1 : 0.35) + Math.sin(R.bob) * 0.025 * s + (g.bolt && R.cool > 0.2 && R.cool < 0.8 ? Math.sin((0.8 - R.cool) / 0.6 * Math.PI) * 0.25 : 0));
  if (v.slide) v.slide.position.z = g.slideAt[2] + (R.ammo.pistol === 0 && !R.rl ? 0.05 : R.cool > 0.06 ? 0.04 : 0);
  if (v.pump && !R.rl) v.pump.position.z = g.pumpAt[2] + (R.cool > 0.3 && R.cool < 0.65 ? Math.sin((0.65 - R.cool) / 0.35 * Math.PI) * 0.09 : 0);
  v.flash.material.opacity = Math.max(0, v.flash.material.opacity - dt * 16);
  v.light.intensity = Math.max(0, v.light.intensity - dt * 60);
  v.flash.rotation.z = Math.random() * 6;
  const full = g.scope && R.ads > 0.92;
  r.visible = !full;
  $('#scope').classList.toggle('hidden', !full);
  $('#cross').style.setProperty('--s', (8 + (1 - e) * (g.hip * 400) + (len > 0.08 ? 8 : 0)) + 'px');
  $('#cross').classList.toggle('hidden', e > 0.8 || s > 0.5);
  // spent brass, falling mags, shells going in
  for (let i = R.fx.length - 1; i >= 0; i--) {
    const f = R.fx[i];
    f.life -= dt;
    if (f.insert) {
      f.t += dt;
      const q = Math.min(1, f.t / (f.life + f.t));
      f.o.position.set(0, -0.06 + q * 0.08, -0.05 - q * 0.05);
    } else {
      f.v.y -= 6 * dt;
      f.o.position.addScaledVector(f.v, dt);
      f.o.rotation.x += f.spin * dt; f.o.rotation.z += f.spin * 0.7 * dt;
      if (f.snd && f.life < f.snd) { f.snd = 0; sfx('tink'); }
    }
    if (f.life <= 0) { f.o.parent && f.o.parent.remove(f.o); R.fx.splice(i, 1); }
  }
  updateTargets(dt);
}

function hud() {
  if (!R.on) return;
  const g = gun();
  $('#rInfo').innerHTML = `💣 ${R.nades} grenade${R.nades === 1 ? '' : 's'} <kbd>G</kbd>${R.fight ? '' : ' · put away <kbd>H</kbd>'}`;
  $('#rStart').classList.add('hidden');
  $('#rExit').classList.toggle('hidden', !!R.fight);
  $('#rExit').textContent = 'Put it away';
  $('#rNade').textContent = '💣' + R.nades;
  const n = R.ammo[R.cur];
  $('#ammo').innerHTML = `<span class="gn">${g.name}</span><b class="${n === 0 ? 'empty' : n <= g.cap / 4 ? 'low' : ''}">${n}</b><i>/ ${g.cap}</i>
    <div class="pips">${Array.from({ length: Math.min(g.cap, 32) }, (_, i) => `<u class="${i < n ? 'f' : ''}"></u>`).join('')}</div>
    ${R.rl ? '<span class="rl">Reloading…</span>' : n === 0 ? '<span class="rl">Press R</span>' : ''}`;
}
function pop(text, cls = '') {
  const p = document.createElement('div');
  p.className = 'rpop ' + cls; p.textContent = text;
  ui.appendChild(p);
  setTimeout(() => p.remove(), cls === 'big' ? 6000 : 1100);
}
