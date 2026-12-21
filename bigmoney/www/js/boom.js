// Grenades and rockets. Whoever throws or fires one works out the damage when it goes off (and that includes
// themselves); everyone else just sees and hears the same thing, flying the same path from the same start.
import * as THREE from './vendor/three.module.min.js';
import { G } from './state.js';
import { prop } from './avatar.js';
import { sfx } from './audio.js';
import { collide } from './world.js';
import { R, deal, targetsNear } from './range.js';

const NADE = { fuse: 2.3, speed: 13, rad: 6.5, max: 120 }, ROCKET = { speed: 34, life: 3, rad: 5.5, max: 125 };
const live = [], fx = [];
const ray = new THREE.Raycaster();
let puffGeo, puffMat, ballGeo;

// throw one from the eye, a little up, carrying how fast you're moving
export function throwNade() {
  const cam = G.camera, d = new THREE.Vector3();
  cam.getWorldDirection(d);
  const p = cam.getWorldPosition(new THREE.Vector3()).addScaledVector(d, 0.4).add(new THREE.Vector3(0, -0.15, 0));
  const v = d.multiplyScalar(NADE.speed).add(new THREE.Vector3(0, 3.2, 0));
  launch('nade', p, v, true);
  G.send({ t: 'hp', a: 'fx', k: 'nade', p: p.toArray().map(n => +n.toFixed(2)), v: v.toArray().map(n => +n.toFixed(2)) });
}
export function fireRocket(from, dir) {
  const v = dir.clone().normalize().multiplyScalar(ROCKET.speed);
  launch('rpg', from.clone(), v, true);
  G.send({ t: 'hp', a: 'fx', k: 'rpg', p: from.toArray().map(n => +n.toFixed(2)), v: v.toArray().map(n => +n.toFixed(2)) });
}
// someone else's
export function onFx(m) {
  if (m.id === G.myId || !Array.isArray(m.p) || !Array.isArray(m.v)) return;
  if (m.k === 'nade' || m.k === 'rpg') launch(m.k, new THREE.Vector3().fromArray(m.p), new THREE.Vector3().fromArray(m.v), false, m.id);
}

function launch(k, p, v, mine, owner) {
  const o = prop(k === 'nade' ? 'grenade' : 'rocket');
  o.position.copy(p);
  if (k === 'rpg') o.lookAt(p.clone().sub(v));   // lookAt points +z; the rocket's nose is -z
  G.scene.add(o);
  live.push({ k, o, p, v, t: 0, mine, owner, last: 0 });
  sfx(k === 'nade' ? 'throw' : 'rpg');
}

const solid = (x, z) => { const q = { x, z }; collide(q, 0.08); return Math.abs(q.x - x) > 1e-4 || Math.abs(q.z - z) > 1e-4; };

export function updateBoom(dt) {
  for (let i = live.length - 1; i >= 0; i--) {
    const b = live[i];
    b.t += dt;
    if (b.k === 'nade') {
      // a bouncing grenade: gravity, the floor, the walls and furniture, then the fuse
      b.v.y -= 15 * dt;
      const nx = b.p.x + b.v.x * dt, nz = b.p.z + b.v.z * dt;
      if (solid(nx, b.p.z)) { b.v.x *= -0.45; tick(b); } else b.p.x = nx;
      if (solid(b.p.x, nz)) { b.v.z *= -0.45; tick(b); } else b.p.z = nz;
      b.p.y += b.v.y * dt;
      if (b.p.y < 0.07) { b.p.y = 0.07; if (b.v.y < -1.5) tick(b); b.v.y = Math.abs(b.v.y) * 0.35; b.v.x *= 0.62; b.v.z *= 0.62; }
      b.o.position.copy(b.p);
      b.o.rotation.x += Math.hypot(b.v.x, b.v.z) * dt * 3;
      if (b.t >= NADE.fuse) { live.splice(i, 1); G.scene.remove(b.o); explode(b.p, 'nade', b.mine); }
    } else {
      // a rocket flies straight until it touches something
      const step = b.v.clone().multiplyScalar(dt), len = step.length();
      ray.set(b.p, step.clone().normalize()); ray.far = len + 0.1; ray.camera = G.camera;
      const objs = [G.worldRoot, ...[...G.players].filter(([id]) => id !== b.owner).map(([, p]) => p.av.root)];
      if (!b.mine) objs.push(G.me.root);
      const h = b.t > 0.04 ? ray.intersectObjects(objs.filter(Boolean), true).find(h => !h.object.isSprite) : null;
      const meHit = b.mine && b.t > 0.12 && b.p.distanceTo(new THREE.Vector3(G.pos.x, G.pos.y + 1, G.pos.z)) < 0.5;
      if (h || meHit || b.t > ROCKET.life || b.p.y < 0) {
        live.splice(i, 1); G.scene.remove(b.o);
        explode(h ? h.point.addScaledVector(step.normalize(), -0.2) : b.p, 'rpg', b.mine);
        continue;
      }
      b.p.add(step);
      b.o.position.copy(b.p);
      if ((b.last -= dt) <= 0) { b.last = 0.025; puff(b.p, 0.12, '#cfcfcf', 0.7, 0.6); }
    }
  }
  for (let i = fx.length - 1; i >= 0; i--) {
    const f = fx[i];
    f.t += dt;
    const k = f.t / f.life;
    if (f.light) f.light.intensity = Math.max(0, f.i0 * (1 - k * 2.2));
    if (f.ball) { f.o.scale.setScalar(f.s0 + (f.s1 - f.s0) * Math.min(1, k * 2.4)); f.o.material.opacity = Math.max(0, 1 - k * 1.6); }
    if (f.puff) { f.o.position.y += f.rise * dt; f.o.scale.setScalar(f.s0 * (1 + k * 2.2)); f.o.material.opacity = Math.max(0, f.a0 * (1 - k)); }
    if (k >= 1) { G.scene.remove(f.o); if (f.o.material !== puffMat) f.o.material.dispose(); fx.splice(i, 1); }
  }
}
function tick(b) { if (b.t - (b.lastTick || 0) > 0.12) { b.lastTick = b.t; sfx('tink'); } }

function puff(p, s, c, life, a0) {
  if (!puffGeo) { puffGeo = new THREE.SphereGeometry(1, 8, 6); puffMat = null; }
  const m = new THREE.Mesh(puffGeo, new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: a0, depthWrite: false }));
  m.position.copy(p); m.scale.setScalar(s);
  G.scene.add(m);
  fx.push({ o: m, t: 0, life, puff: true, rise: 0.5, s0: s, a0 });
}

function explode(p, k, mine) {
  const C = k === 'nade' ? NADE : ROCKET;
  sfx('boom');
  if (!ballGeo) ballGeo = new THREE.SphereGeometry(1, 16, 12);
  const ball = new THREE.Mesh(ballGeo, new THREE.MeshBasicMaterial({ color: '#ffb040', transparent: true, opacity: 1, depthWrite: false }));
  ball.position.copy(p);
  G.scene.add(ball);
  const light = new THREE.PointLight('#ffa040', 60, 16, 1.6);
  ball.add(light);
  fx.push({ o: ball, t: 0, life: 0.55, ball: true, s0: 0.3, s1: C.rad * 0.45, light, i0: 60 });
  for (let i = 0; i < 9; i++) {
    const q = p.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.6, Math.random() * 1.2, (Math.random() - 0.5) * 1.6));
    puff(q, 0.4 + Math.random() * 0.4, i < 3 ? '#4a4a4a' : '#8a8580', 1.6 + Math.random(), 0.75);
  }
  // shake the screen by how close it was
  const d = p.distanceTo(G.camera.getWorldPosition(new THREE.Vector3()));
  G.shake = Math.max(G.shake || 0, Math.max(0, 1 - d / 18) * 0.9);
  if (!mine) return;
  // damage, falling off with distance, to everyone close enough: you too
  for (const [id, x, y, z] of targetsNear()) {
    const dd = p.distanceTo(new THREE.Vector3(x, y + 0.9, z));
    if (dd >= C.rad) continue;
    const dmg = Math.round(C.max * Math.pow(1 - dd / C.rad, 0.8));
    if (dmg >= 4) deal(id, dmg, false, k);
  }
  for (const t of R.targets) if (!t.dead && p.distanceTo(t.o.position) < C.rad) t.dead = 0.001;
}
