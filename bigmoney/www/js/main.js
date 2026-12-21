import * as THREE from './vendor/three.module.min.js';
import { G, S, save, addMoney, buff } from './state.js';
import { $, fmt, esc, toast, closePanel, panelOpen } from './ui.js';
import { unlock, sfx } from './audio.js';
import { loadWorld, collide, inWall } from './world.js';
import { initNPCs, updateNPCs, npcCrowd } from './npcs.js';
import { initHide, hide } from './hide.js';
initHide();
import { makeAvatar } from './avatar.js';
import { Net, lobbiesUrl } from './net.js';
import { openSlots } from './slots.js';
import { initTables, onBJ, onPK, onHole, tablesLost, openBJ, openPK, standUp } from './tables.js';
import { updateBJ3D } from './bj3d.js';
import { openBar, openShop, openCashier, openMenu } from './bar.js';
import { initRange, enterRange, exitRange, updateRange, rangeKey, rangeLook, R as RANGE, onPvp, openPvp, stopWatching, myHp, test as rangeTest } from './range.js';
import { updateBoom, onFx } from './boom.js';
import { openInv } from './inventory.js';
import { drawGun } from './range.js';
import { initFishing, enterFishing, exitFishing, updateFishing, fishKey, openTackle, fishTest } from './fishing.js';

// ------------------------------------------------------------------ renderer
const canvas = G.canvas = $('#gl');
G.touch = matchMedia('(pointer: coarse)').matches;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !G.touch, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, G.touch ? 1.5 : 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
G.renderer = renderer;
const scene = G.scene = new THREE.Scene();
scene.background = new THREE.Color('#07040a');
scene.fog = new THREE.Fog('#07040a', 40, 110);
const camera = G.camera = new THREE.PerspectiveCamera(62, 1, 0.1, 140);
scene.add(camera);
function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();

// ------------------------------------------------------------------ title
const q = new URLSearchParams(location.search);
$('#name').value = S.name || '';
$('#room').value = (q.get('room') || 'lobby').slice(0, 20);
$('#play').onclick = async () => {
  unlock();
  S.name = $('#name').value.trim().slice(0, 16) || 'Guest' + ((Math.random() * 900 + 100) | 0);
  G.roomCode = ($('#room').value.trim().toLowerCase().replace(/[^a-z0-9]/g, '') || 'lobby').slice(0, 20);
  save();
  $('#play').disabled = true;
  try {
    await loadWorld((i, f) => { $('#load').textContent = `Loading the casino… ${Math.round((i + f) * 50)}%`; });
  } catch (e) { $('#load').textContent = 'Could not load the casino. Check your connection and reload.'; console.error(e); return; }
  begin();
};
// Open rooms: anyone who turned on "Show this room on the home screen" and is in their room right now.
async function showLobbies() {
  if ($('#title').classList.contains('hidden')) return;
  const url = lobbiesUrl();
  if (url) try {
    const list = await fetch(url).then(r => r.json());
    $('#lobbies').classList.toggle('hidden', !list.length);
    $('#lobbylist').innerHTML = list.map(r => `<button class="lobby" data-code="${esc(r.code)}"><span><b>${esc(r.name)}'s room</b><small>${esc(r.code)}</small></span><span class="n">${r.players} 👤</span><span class="join">Join</span></button>`).join('');
    $('#lobbylist').querySelectorAll('[data-code]').forEach(x => x.onclick = () => { $('#room').value = x.dataset.code; $('#play').click(); });
  } catch (e) { /* offline: no list */ }
  setTimeout(showLobbies, 8000);
}
showLobbies();
$('#name').addEventListener('keydown', e => { if (e.key === 'Enter') $('#play').click(); });

function begin() {
  G.me = makeAvatar(S.look, '');
  scene.add(G.me.root);
  G.fx = { confetti };
  initTables(); initRange(); initFishing(); initNPCs();
  // anything left on a table when the last session ended comes home
  const back = S.pend.bj + S.pend.pk;
  if (back > 0) { S.pend.bj = S.pend.pk = 0; addMoney(back, true); setTimeout(() => toast(`${fmt(back)} from your last table was returned.`), 1500); }
  const L = G.layout;
  G.net = new Net(G.roomCode, { bj: L.bj.map(t => ({ id: t.id, min: t.min, max: t.max, seats: t.seats.length })), pk: L.pk.map(t => ({ id: t.id, sb: t.sb, bb: t.bb, min: t.min, max: t.max, seats: t.seats.length })) },
    { onOpen: () => { G.send({ t: 'hello', name: S.name, look: S.look }); if (S.showRoom) G.send({ t: 'list', on: true, name: S.name }); }, onMsg, onLost, onStatus });
  G.send = m => G.net.send(m);
  G.net.start();
  G.mode = 'walk';
  $('#title').classList.add('hidden');
  $('#hud').classList.remove('hidden');
  if (G.touch) document.body.classList.add('touch');
  showMoney();
  toast(`Welcome to Big Money, ${S.name}!`, 'good');
}

// ------------------------------------------------------------------ multiplayer
function onStatus(s) {
  G.netLabel = { server: G.net && G.net.rtt ? `online · ${G.net.rtt} ms` : 'online', host: 'online (hosting)', client: 'online', solo: 'offline, retrying', stuck: "can't reach the room, retrying", joining: 'joining…', reconnecting: 'reconnecting…', connecting: 'connecting…' }[s] || s;
  $('#net').textContent = `${G.roomCode} · ${G.players.size + 1} 👤 · ${G.netLabel}`;
}
function dropPlayer(id) {
  const p = G.players.get(id);
  if (!p) return;
  scene.remove(p.av.root); p.av.dispose(); G.players.delete(id);
}
function onLost() {
  for (const id of [...G.players.keys()]) dropPlayer(id);
  G.myId = null;
  tablesLost();
  if (RANGE.fight) { RANGE.fight.over = true; exitRange(); }
}
function addPlayer(d) {
  if (d.id === G.myId || G.players.has(d.id)) return;
  const av = makeAvatar(d.look, d.name);
  av.root.position.set(d.x, d.y, d.z); av.root.rotation.y = d.r;
  scene.add(av.root);
  G.players.set(d.id, { av, name: d.name, x: d.x, y: d.y, z: d.z, r: d.r, a: d.a | 0, sp: 0 });
}
function onMsg(m) {
  switch (m.t) {
    case 'welcome':
      G.myId = m.id;
      for (const id of [...G.players.keys()]) dropPlayer(id);
      m.players.forEach(addPlayer); m.bj.forEach(onBJ); m.pk.forEach(onPK);
      break;
    case 'join': addPlayer(m.p); chatLine(`${esc(m.p.name)} walked in`, 'sys'); break;
    case 'left': { const p = G.players.get(m.id); if (p) chatLine(`${esc(p.name)} left`, 'sys'); dropPlayer(m.id); break; }
    case 'ps': for (const [id, x, y, z, r, a] of m.p) { const p = G.players.get(id); if (p) Object.assign(p, { x, y, z, r, a }); } break;
    case 'pl': { const p = G.players.get(m.id); if (p) { p.av.setLook(m.look); if (m.name !== p.name) { p.name = m.name; p.av.setName(m.name); } } break; }
    case 'chat': chatLine(`<b>${esc(m.name)}</b>${esc(m.m)}`, m.id === G.myId ? 'me' : ''); showBubble(m.id, m.m); break;
    case 'pay': addMoney(m.amt, m.amt < 0); if (m.why === 'round') toast('🥂 Someone bought a round: +$25', 'good'); break;
    case 'note': toast(m.m); break;
    case 'bjs': onBJ(m.s); break;
    case 'pvps': case 'pvpgo': case 'pvph': case 'pvphm': case 'pvpshot': case 'pvpend': case 'hurt': case 'hitm': case 'hp': case 'shot': onPvp(m); break;
    case 'fx': onFx(m); break;
    case 'kill': chatLine(m.self ? `💥 <b>${esc(m.v)}</b> blew themself up` : `💀 <b>${esc(m.k)}</b> took out <b>${esc(m.v)}</b>${m.g === 'rpg' ? ' with an RPG' : m.g === 'nade' ? ' with a grenade' : ''}`, 'sys'); break;
    case 'pvpres':
      if (m.k === 'start') chatLine(`⚔️ <b>${esc(m.a)}</b> vs <b>${esc(m.b)}</b> in the 1v1 arena`, 'sys');
      else if (m.w) chatLine(`🏆 <b>${esc(m.w)}</b> beat <b>${esc(m.l)}</b>${m.k === 'left' ? ' (they left)' : m.k === 'time' ? ' on time' : ''}`, 'sys');
      else chatLine(`🤝 <b>${esc(m.a)}</b> and <b>${esc(m.b)}</b> drew`, 'sys');
      break;
    case 'pks': onPK(m.s); break;
    case 'pkh': onHole(m); break;
    case 'ev': {
      const p = G.players.get(m.id), who = m.id === G.myId ? 'You' : esc(m.name);
      if (m.k === 'say') chatLine(`🎉 <b>${who}</b> ${esc(String(m.v).slice(0, 120))}`, 'sys');
      else if (m.k === 'confetti' && p) { confetti(p.x, p.z); chatLine(`🍾 <b>${who}</b> popped champagne`, 'sys'); }
      else if (m.k === 'round') chatLine(`🥂 <b>${who}</b> bought a round for the house`, 'sys');
      else if (m.k === 'emote' && p && EMOTES[m.v | 0]) { const em = EMOTES[m.v | 0]; if (em.a) p.emote = { a: em.a, until: Date.now() + (em.a === 4 || em.a === 13 ? 5000 : 3000) }; p.av.pop(em.e); }
      break;
    }
  }
  if (m.t === 'welcome' || m.t === 'join' || m.t === 'left') onStatus(G.net.state);
}

// ------------------------------------------------------------------ chat, emotes, HUD
let unread = 0;
const chatOpen = () => $('#chatbox').classList.contains('open');
function chatLine(html, cls = '') {
  const d = document.createElement('div');
  d.className = 'cl ' + cls; d.innerHTML = html;
  const log = $('#chatlog');
  log.appendChild(d);
  while (log.children.length > 60) log.firstChild.remove();
  // when closed only the last few lines show, and they fade after a while
  [...log.children].forEach((c, i, a) => { if (i < a.length - 6) c.classList.add('old'); });
  setTimeout(() => d.classList.add('old'), 15000);
  log.scrollTop = log.scrollHeight;
  if (!chatOpen() && cls !== 'sys' && G.touch) { unread++; $('#unread').textContent = unread; $('#unread').classList.remove('hidden'); }
}
function openChat() {
  $('#chatbox').classList.add('open');
  unread = 0; $('#unread').classList.add('hidden');
  $('#chatlog').scrollTop = 1e6;
  $('#chatin').focus();
}
function closeChat() { $('#chatbox').classList.remove('open'); $('#chatin').blur(); }
$('#chatform').addEventListener('submit', e => {
  e.preventDefault();
  const i = $('#chatin'), v = i.value.trim();
  if (v) G.send({ t: 'chat', m: v });
  i.value = '';
  closeChat();
});
$('#chatin').addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); closeChat(); } });
$('#chatin').addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== $('#chatin') && !$('#chatin').value) $('#chatbox').classList.remove('open'); }, 150));
const QUICK = ['Hey! 👋', 'GG', 'Nice! 🔥', 'Blackjack?', 'Poker?', 'Over here!', 'brb', 'Lol 😂', 'Let\'s go! 💰'];
$('#quick').innerHTML = QUICK.map(q => `<button type="button">${q}</button>`).join('');
$('#quick').addEventListener('pointerdown', e => e.preventDefault());   // keep the keyboard up
$('#quick').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { G.send({ t: 'chat', m: b.textContent }); closeChat(); } });
$('#bChat').onclick = () => (chatOpen() ? closeChat() : openChat());
$('#bMenu').onclick = () => { if (G.mode === 'walk' || G.mode === 'ui') openMenu(); };

// a: the body animation (0 for none), e: the emoji that floats up
export const EMOTES = [
  { a: 5, e: '👋', n: 'Wave' }, { a: 4, e: '💃', n: 'Dance' }, { a: 6, e: '👏', n: 'Clap' }, { a: 7, e: '🙌', n: 'Cheer' },
  { a: 8, e: '😂', n: 'Laugh' }, { a: 10, e: '👍', n: 'Thumbs up' }, { a: 9, e: '👉', n: 'Point' }, { a: 11, e: '🙇', n: 'Bow' },
  { a: 12, e: '🤦', n: 'Facepalm' }, { a: 13, e: '🕺', n: 'Shuffle' }, { a: 0, e: '❤️', n: 'Love' }, { a: 0, e: '💰', n: 'Money' },
  { a: 0, e: '😮', n: 'Wow' }, { a: 0, e: '😭', n: 'Cry' }, { a: 0, e: '🔥', n: 'Fire' }, { a: 0, e: '🍀', n: 'Luck' },
];
const tray = $('#emotes');
tray.innerHTML = EMOTES.map((m, i) => `<button data-i="${i}"><big>${m.e}</big>${m.n}${i < 10 ? `<kbd>${(i + 1) % 10}</kbd>` : ''}</button>`).join('');
tray.addEventListener('click', e => { const b = e.target.closest('[data-i]'); if (b) { emote(+b.dataset.i); tray.classList.add('hidden'); } });
$('#bEmote').onclick = () => tray.classList.toggle('hidden');
function emote(i) {
  const m = EMOTES[i];
  if (!m) return;
  if (m.a) G.emote = { a: m.a, until: Date.now() + (m.a === 4 || m.a === 13 ? 5000 : 3000) };
  G.me.pop(m.e);
  G.send({ t: 'ev', k: 'emote', v: i });
}
function showBubble(id, text) {
  const av = id === G.myId ? G.me : G.players.get(id)?.av;
  if (av) av.say(text);
}

function showMoney() { $('#money').textContent = fmt(S.money); }
G.onMoney.push((n, quiet) => {
  showMoney();
  if (quiet && n < 0) return;
  const d = document.createElement('div');
  d.className = 'delta ' + (n > 0 ? 'up' : 'down'); d.textContent = (n > 0 ? '+' : '') + fmt(n).replace('$-', '-$');
  $('#moneywrap').appendChild(d);
  setTimeout(() => d.remove(), 1400);
});
setInterval(() => {
  const now = Date.now(), names = { lucky: '🍺 Lucky', angler: '🍻 Bites', steady: '☕ Steady', aura: '🍸 Glow' };
  $('#buffs').innerHTML = Object.keys(names).filter(k => G.buffs[k] > now).map(k => `<span>${names[k]} ${Math.ceil((G.buffs[k] - now) / 60000)}m</span>`).join('');
  if (G.buzz > 0) G.buzz = Math.max(0, G.buzz - 0.02);
}, 1000);

// ------------------------------------------------------------------ input
const keys = {};
const stick = { x: 0, y: 0, id: -1 };
G.stick = stick;
G.keysDown = keys;
G.exitFishing = () => exitFishing();
G.standUp = () => standUp();
G.hp = 100;
const typing = () => { const a = document.activeElement; return a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA'); };
addEventListener('keydown', e => {
  if (G.mode === 'title') return;
  if (typing()) { if (e.key === 'Escape') document.activeElement.blur(); return; }
  if (e.code === 'Enter') { e.preventDefault(); openChat(); return; }
  if (G.mode === 'walk' && !e.repeat) {
    if (e.code === 'KeyG') { tray.classList.toggle('hidden'); return; }
    if (!tray.classList.contains('hidden') && /^Digit\d$/.test(e.code)) { emote((+e.code.slice(5) + 9) % 10); tray.classList.add('hidden'); return; }
    if (e.code === 'Escape' && !tray.classList.contains('hidden')) { tray.classList.add('hidden'); return; }
    if ((e.code === 'Digit1' || e.code === 'Digit2') && !panelOpen()) { drawGun(e.code === 'Digit1' ? 0 : 1); return; }
  }
  if (e.code === 'KeyI' && !e.repeat && (G.mode === 'walk' || G.mode === 'range' || G.mode === 'fish')) {
    if (panelOpen()) closePanel(); else { if (document.pointerLockElement) { G.unlocking = true; document.exitPointerLock(); setTimeout(() => { G.unlocking = false; }, 300); } openInv(); }
    return;
  }
  if (G.mode === 'watch') return;
  if (e.code === 'Space' && (G.mode === 'walk' || G.mode === 'range' || G.mode === 'fish') && !panelOpen()) { e.preventDefault(); jump(); }
  if (G.mode === 'range') return rangeKey(e.code, true);
  if (G.mode === 'fish') { if (!e.repeat) fishKey(e.code, true); return; }
  keys[e.code] = true;
  if (e.repeat) return;
  if (e.code === 'KeyE') interact();
  else if (e.code === 'Escape') { if (panelOpen()) closePanel(); else if (G.seat) G.send({ t: G.seat.k, tb: G.seat.id, a: 'leave' }); }
  else if (e.code === 'KeyM' || e.code === 'Tab') { e.preventDefault(); openMenu(); }
});
addEventListener('keyup', e => {
  keys[e.code] = false;
  if (G.mode === 'range') rangeKey(e.code, false);
  else if (G.mode === 'fish') fishKey(e.code, false);
});
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });

let look = null;
canvas.addEventListener('pointerdown', e => {
  unlock();
  if (G.mode === 'watch' && e.pointerType === 'mouse' && !G.touch && canvas.requestPointerLock) { canvas.requestPointerLock(); return; }
  if (look || (G.mode === 'range' && e.pointerType === 'mouse')) return;
  look = { id: e.pointerId, x: e.clientX, y: e.clientY };
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', e => {
  if (!look || e.pointerId !== look.id) return;
  const dx = e.clientX - look.x, dy = e.clientY - look.y;
  look.x = e.clientX; look.y = e.clientY;
  if (G.mode === 'range' || G.mode === 'watch') return rangeLook(dx * 1.6, dy * 1.6);
  G.cam.yaw -= dx * 0.006;
  G.cam.pitch = Math.max(-0.1, Math.min(1.25, G.cam.pitch + dy * 0.005));
});
for (const ev of ['pointerup', 'pointercancel']) canvas.addEventListener(ev, e => { if (look && e.pointerId === look.id) look = null; });
canvas.addEventListener('wheel', e => { G.cam.dist = Math.max(G.camFocus ? 1.5 : 2.8, Math.min(11, G.cam.dist + e.deltaY * 0.006)); e.preventDefault(); }, { passive: false });

const st = $('#stick'), knob = $('#knob');
function stickMove(e) {
  const r = st.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2, m = r.width / 2;
  let dx = (e.clientX - cx) / m, dy = (e.clientY - cy) / m;
  const d = Math.hypot(dx, dy);
  if (d > 1) { dx /= d; dy /= d; }
  stick.x = dx; stick.y = -dy;
  knob.style.transform = `translate(${dx * m * 0.6}px, ${dy * m * 0.6}px)`;
}
st.addEventListener('pointerdown', e => { e.preventDefault(); unlock(); stick.id = e.pointerId; st.setPointerCapture(e.pointerId); stickMove(e); });
st.addEventListener('pointermove', e => { if (e.pointerId === stick.id) stickMove(e); });
for (const ev of ['pointerup', 'pointercancel']) st.addEventListener(ev, e => { if (e.pointerId === stick.id) { stick.id = -1; stick.x = stick.y = 0; knob.style.transform = ''; } });

// ------------------------------------------------------------------ interaction
const LABEL = {
  slot: () => '🎰 Play slots', bar: () => '🍸 Order a drink', shop: () => '👔 Browse the Style Shop', cashier: () => '💵 Talk to the cashier',
  range: () => '🎯 Armory', pvp: () => '⚔️ 1v1 line', fish: () => '🎣 Fish here', tackle: () => '🎣 Tackle shop upgrades',
  bj: it => { const t = G.layout.bj.find(x => x.id === it.id); return `🃏 Sit at blackjack (${fmt(t.min)} min)`; },
  pk: it => { const t = G.layout.pk.find(x => x.id === it.id); return `♠ Sit at poker (${fmt(t.sb)}/${fmt(t.bb)})`; },
};
const DO = { slot: openSlots, bar: openBar, shop: () => openShop(true), cashier: openCashier, range: enterRange, pvp: openPvp, fish: enterFishing, tackle: openTackle, bj: openBJ, pk: openPK };
let near = null;
function findNear() {
  let best = null, bd = 1e9;
  for (const it of G.layout.interact) {
    const d = Math.hypot(it.x - G.pos.x, it.z - G.pos.z);
    if (d < it.r && d / it.r < bd) { bd = d / it.r; best = it; }
  }
  if (best !== near) {
    near = best;
    const p = $('#prompt');
    p.classList.toggle('hidden', !best);
    if (best) p.innerHTML = LABEL[best.t](best) + (G.touch ? '' : ' <kbd>E</kbd>');
  }
}
function interact() { if (G.mode === 'walk' && near && !G.dead) { sfx('click'); DO[near.t](near); } }
$('#prompt').onclick = interact;

// ------------------------------------------------------------------ confetti
const bits = [];
const bitGeo = new THREE.PlaneGeometry(0.09, 0.14);
function confetti(x, z) {
  sfx('big');
  for (let i = 0; i < 90; i++) {
    const m = new THREE.Mesh(bitGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color().setHSL(Math.random(), 0.9, 0.6), side: THREE.DoubleSide }));
    m.position.set(x, 1.6, z);
    const a = Math.random() * 6.28, s = 1 + Math.random() * 3;
    bits.push({ m, vx: Math.cos(a) * s, vy: 3 + Math.random() * 4, vz: Math.sin(a) * s, t: 0 });
    scene.add(m);
  }
}

// ------------------------------------------------------------------ frame
const angLerp = (a, b, t) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return a + d * t; };
const camPos = new THREE.Vector3();
let sendIn = 0, mySpeed = 0, T = 0, auraMesh = null;
function aura(root, on) {
  if (!!root.userData.aura === on) return;
  if (on) {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.62, 28), new THREE.MeshBasicMaterial({ color: '#ffc23a', transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
    m.rotation.x = -Math.PI / 2; m.position.y = 0.05; root.add(m); root.userData.aura = m;
  } else { root.remove(root.userData.aura); root.userData.aura = null; }
}

// jumping: Space (or the jump button) anywhere you're on your feet: walking, on the range, fishing
let vy = 0, jumpOn = null;
function jump() { if (G.pos.y <= 0.001 && !(RANGE.fight && (RANGE.fight.dead || RANGE.fight.over))) { vy = 5.4; sfx('click'); } }
G.jump = jump;
function update(dt) {
  T += dt;
  const P = G.pos, now = Date.now();
  if (G.touch) { const on = G.mode === 'walk' || G.mode === 'range' || G.mode === 'fish'; if (jumpOn !== on) { jumpOn = on; $('#bJump').classList.toggle('hidden', !on); } }
  if (P.y > 0 || vy > 0) {
    if (G.mode !== 'walk' && G.mode !== 'range' && G.mode !== 'fish') { P.y = 0; vy = 0; }
    else { vy -= 17 * dt; P.y += vy * dt; if (P.y <= 0) { P.y = 0; vy = 0; } }
  }
  mySpeed = 0;
  if (G.mode === 'walk' && !G.dead) {
    let ix = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0) + stick.x;
    let iy = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0) + stick.y;
    let len = Math.hypot(ix, iy);
    if (len > 1) { ix /= len; iy /= len; len = 1; }
    if (len > 0.08) {
      const y = G.cam.yaw + Math.sin(T * 1.7) * G.buzz * 0.05;
      const dx = Math.cos(y) * ix - Math.sin(y) * iy, dz = -Math.sin(y) * ix - Math.cos(y) * iy;
      mySpeed = (keys.ShiftLeft || keys.ShiftRight ? 5.6 : 3.6) * len;
      P.x += dx * mySpeed * dt; P.z += dz * mySpeed * dt;
      P.r = angLerp(P.r, Math.atan2(dx, dz), Math.min(1, dt * 12));
      collide(P, 0.35);
      if (G.emote) G.emote = null;
    }
    findNear();
  } else if (near) { near = null; $('#prompt').classList.add('hidden'); }

  // me
  const emo = G.emote && G.emote.until > now ? G.emote.a : 0;
  const anim = G.anim || emo;
  const drinking = (G.drinkUntil || 0) > now && !G.anim;
  if (G.mode !== 'fish' && G.mode !== 'range') G.me.hold(drinking ? 'drink' : '');
  G.me.root.position.set(P.x, P.y, P.z);
  G.me.root.rotation.y = P.r;
  G.me.update(dt, mySpeed, anim);
  aura(G.me.root, buff('aura'));

  // everyone else
  for (const p of G.players.values()) {
    const o = p.av.root.position, k = Math.min(1, dt * 10);
    const d = Math.hypot(p.x - o.x, p.z - o.z);
    p.sp = d > 0.03 ? Math.min(5, d * 10) : 0;
    if (d > 6) o.set(p.x, p.y, p.z); else { o.x += (p.x - o.x) * k; o.y += (p.y - o.y) * k; o.z += (p.z - o.z) * k; }
    p.av.root.rotation.y = angLerp(p.av.root.rotation.y, p.r, k);
    const a = p.a & 15, e = p.emote && p.emote.until > now ? p.emote.a : 0;
    p.av.hold(a === 2 ? 'rod' : a === 3 ? 'rifle' : p.a & 32 ? 'drink' : '');
    p.av.update(dt, p.sp, a || e);
    aura(p.av.root, !!(p.a & 16));
  }
  for (const n of G.npcs) n.update(dt, 0, n.pose || 0);
  updateNPCs(dt);

  sendIn -= dt;
  if (sendIn <= 0 && G.myId) { sendIn = 0.1; G.send({ t: 'pos', x: +P.x.toFixed(2), y: +P.y.toFixed(2), z: +P.z.toFixed(2), r: +P.r.toFixed(2), a: anim | (buff('aura') ? 16 : 0) | (drinking ? 32 : 0) }); }

  // camera
  if (G.mode === 'range' || G.mode === 'watch') updateRange(dt);
  else {
    const C = G.cam, F = G.camFocus || P, ty = G.camFocus ? F.y : P.y + (G.seat ? 1.25 : 1.5);
    const cp = Math.cos(C.pitch), sx = Math.sin(C.yaw) * cp, sy = Math.sin(C.pitch), sz = Math.cos(C.yaw) * cp;
    let d = C.dist;
    for (let s = 0.4; s <= C.dist; s += 0.3) if (inWall(F.x + sx * s, F.z + sz * s)) { d = Math.max(0.5, s - 0.35); break; }
    const top = P.x > 22.3 ? 4.5 : P.x < -22.3 ? 8.4 : 6.4;
    if (ty + sy * d > top) d = Math.max(0.5, (top - ty) / sy);
    camPos.set(F.x + sx * d, ty + sy * d, F.z + sz * d);
    camera.position.lerp(camPos, Math.min(1, dt * 14));
    const wob = G.buzz * 0.012;
    camera.lookAt(F.x + Math.sin(T * 1.1) * wob * 3, ty + Math.sin(T * 0.8) * wob, F.z);
    camera.rotation.z += Math.sin(T * 0.9) * wob;
    if (G.shake) { camera.rotation.x += (Math.random() - 0.5) * G.shake * 0.05; camera.rotation.y += (Math.random() - 0.5) * G.shake * 0.05; }
  }
  updateFishing(dt);
  updateBJ3D(dt);
  updateBoom(dt);
  G.shake = Math.max(0, (G.shake || 0) - dt * 1.6);

  // set dressing
  if (G.dollar) G.dollar.rotation.y += dt * 0.8;
  if (G.waterTex) { G.waterTex.offset.x = T * 0.012; G.waterTex.offset.y = Math.sin(T * 0.3) * 0.02; }
  for (let i = bits.length - 1; i >= 0; i--) {
    const b = bits[i];
    b.t += dt; b.vy -= 7 * dt;
    b.m.position.x += b.vx * dt; b.m.position.y = Math.max(0.03, b.m.position.y + b.vy * dt); b.m.position.z += b.vz * dt;
    b.m.rotation.x += dt * 9; b.m.rotation.y += dt * 7;
    if (b.t > 3.2) { scene.remove(b.m); b.m.material.dispose(); bits.splice(i, 1); }
  }
}

let last = performance.now();
function frame(t) {
  const dt = Math.min(0.05, (t - last) / 1000);
  last = t;
  if (G.mode !== 'title') update(dt);
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// For scripted play-tests: the hidden preview pane throttles animation frames, so let a test step time itself.
myHp();
$('#bInv').onclick = () => openInv();
if (G.touch) { const j = $('#bJump'); j.classList.remove('hidden'); j.addEventListener('pointerdown', e => { e.preventDefault(); jump(); }); }
window.BM = { G, S, keys, hide, jump, rangeTest, fishTest, pvpOpen: openPvp, interact, range: RANGE, npcs: npcCrowd, exitRange, exitFishing, standUp, tick(n = 1, dt = 1 / 30) { for (let i = 0; i < n; i++) update(dt); renderer.render(scene, camera); } };
