// Blackjack on the felt: cards fly out of the shoe, chips stack in the betting spots, and everything is swept away
// between hands. Every table is drawn for everyone in the room, seated or not. Cards use the atlas Blender renders
// (assets/cards.png); chips are the chip_* models in props.glb.
import * as THREE from './vendor/three.module.min.js';
import { G } from './state.js';
import { prop } from './avatar.js';
import { sfx } from './audio.js';

export const DENOMS = [5000, 1000, 500, 100, 25, 5, 1];
// cards and chips are drawn a size up from life: the table is bigger than a real one, and you see it from a stool
const LIFT = 0.004, STEP = 0.0022;   // cards ride just above the felt
const CW = 0.2, CH = 0.28, CHIP_S = 2.2, CHIP_H = 0.0055 * CHIP_S;
const tables = {};
let atlas = null, cardMat = null;
const geos = {};

function material() {
  if (cardMat) return cardMat;
  atlas = new THREE.TextureLoader().load('assets/cards.png');
  atlas.colorSpace = THREE.SRGBColorSpace;
  atlas.anisotropy = Math.min(8, G.renderer.capabilities.getMaxAnisotropy());
  // pulled toward the camera in the depth test, so a card never flickers into the felt or the card under it
  // Lambert has no specular highlight at all (paper doesn't shine), and the tint keeps the white face from blowing out under the table lights
  cardMat = new THREE.MeshLambertMaterial({ map: atlas, color: 0xc9c2b6, alphaTest: 0.5, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  return cardMat;
}

// A card lying flat, face up, its top toward -z. Face and back are two quads in one geometry.
function cardGeo(c) {
  if (geos[c]) return geos[c];
  const cell = (col, row) => [col / 14, (col + 1) / 14, 1 - (row + 1) / 4, 1 - row / 4];
  const [u0, u1, v0, v1] = c < 0 ? cell(13, 0) : cell(c % 13, (c / 13) | 0);
  const [b0, b1, w0, w1] = cell(13, 0);
  const x = CW / 2, z = CH / 2, t = 0.0006;
  const pos = [-x, t, -z, x, t, -z, -x, t, z, x, t, z, /* back */ -x, 0, -z, x, 0, -z, -x, 0, z, x, 0, z];
  const nrm = [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0];
  const uv = [u0, v1, u1, v1, u0, v0, u1, v0, /* back */ b1, w1, b0, w1, b1, w0, b0, w0];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex([0, 2, 1, 1, 2, 3, 4, 5, 6, 5, 7, 6]);
  return (geos[c] = g);
}

export function chipsFor(amt) {
  const out = [];
  for (const d of DENOMS) while (amt >= d && out.length < 40) { out.push(d); amt -= d; }
  return out;
}
function chipStack(amt) {
  const g = new THREE.Group(), cs = chipsFor(amt);
  cs.forEach((d, i) => {
    const col = Math.floor(i / 14), c = prop('chip_' + d);
    c.scale.setScalar(CHIP_S);
    c.position.set(col * 0.105, CHIP_H / 2 + (i % 14) * CHIP_H, (col % 2) * 0.015);
    c.rotation.y = i * 0.7;
    g.add(c);
  });
  return g;
}

function table(T) {
  if (tables[T.id]) return tables[T.id];
  const group = new THREE.Group();
  group.position.set(T.x, 0, T.z);
  group.rotation.y = T.rot;
  G.scene.add(group);
  const fy = T.feltY || 0.9;
  return (tables[T.id] = {
    T, group, fy, items: new Map(), round: -1,
    shoe: new THREE.Vector3(0.98, fy + 0.13, -0.26), discard: new THREE.Vector3(-0.98, fy + 0.07, -0.27), tray: new THREE.Vector3(0, fy + 0.04, -0.3),
  });
}

// Felt positions, in the table's own frame: seats sit round the curve at angle a, (sin a, cos a) out from the centre.
const at = (a, r, side = 0) => new THREE.Vector3(Math.sin(a) * r + Math.cos(a) * side, 0, Math.cos(a) * r - Math.sin(a) * side);

function want(tb, s) {
  const W = new Map(), T = tb.T, fy = tb.fy;
  const card = (key, c, p, yaw, order, flip = 0) => W.set(key, { kind: 'card', c, p, yaw, order, flip });
  const chips = (key, amt, p) => amt > 0 && W.set(key, { kind: 'chips', amt, p });
  // dealer
  const nd = s.dealer.length;
  s.dealer.forEach((c, i) => {
    const p = new THREE.Vector3((i - (nd - 1) / 2) * 0.22, fy + LIFT, 0.08);
    card(`d${s.round}:${i}`, c, p, 0, i < 2 ? i * 10 + 9 : 100 + i, c < 0 ? Math.PI : 0);
  });
  s.seats.forEach((x, j) => {
    if (!x) return;
    const a = T.seats[j].a, n = x.hands.length, seen = {};
    x.hands.forEach((h, k) => {
      const side = (k - (n - 1) / 2) * 0.31;
      h.cards.forEach((c, i) => {
        seen[c] = (seen[c] || 0) + 1;
        const p = at(a, 0.8 - i * 0.05, side + i * 0.05);
        p.y = fy + LIFT + i * STEP;   // each card sits clearly on top of the one before
        card(`c${s.round}:${j}:${c}:${seen[c]}`, c, p, a, i < 2 && !h.split ? i * 10 + j : 100 + k * 10 + i);
      });
      const lost = s.phase === 'done' && (h.res === 'LOSE' || h.res === 'BUST');
      const bp = n > 1 ? at(a, 1.07, side) : at(a, 1.12);
      bp.y = fy;
      if (!lost && h.st !== 'sur') chips(`b${j}:${k}:${h.bet}`, h.bet, bp);
      const profit = h.st === 'sur' ? h.win : h.win - h.bet;
      if (profit > 0 && (s.phase === 'done' || h.st === 'sur')) { const wp = bp.clone().add(at(a, 0, 0.11)); chips(`w${j}:${k}:${profit}`, profit, wp); }
    });
    if (!x.hands.length && x.bet) { const p = at(a, 1.12); p.y = fy; chips(`b${j}:0:${x.bet}`, x.bet, p); }
    for (const [k, off] of [['pp', -0.15], ['t3', 0.15]]) {
      if (!x[k]) continue;
      const res = (x.side || []).find(r => r.k === k), p = at(a + off, 1.32);
      p.y = fy;
      if (s.phase === 'bet' || (res && res.win)) chips(`${k}${j}:${x[k]}`, x[k], p);
      if (res && res.win) chips(`${k}w${j}:${res.win - x[k]}`, res.win - x[k], p.clone().add(at(a + off, 0, 0.1)));
    }
    if (x.ins > 0 && (s.phase === 'ins' || s.phase === 'done')) { const p = at(a, 0.74); p.y = fy; chips(`i${j}:${x.ins}`, x.ins, p); }
  });
  return W;
}

// Bring a table's pieces in line with a new state from the room.
export function syncBJ3D(s) {
  const T = G.layout && G.layout.bj.find(t => t.id === s.id);
  if (!T || !G.scene) return;
  const tb = table(T), W = want(tb, s), near = G.seat && G.seat.k === 'bj' && G.seat.id === s.id;
  const mat = material();
  // new arrivals, in the order a dealer pitches them
  const fresh = [...W.entries()].filter(([k]) => !tb.items.has(k)).sort((a, b) => (a[1].order || 0) - (b[1].order || 0));
  let delay = 0;
  for (const [k, w] of fresh) {
    let obj;
    if (w.kind === 'card') {
      obj = new THREE.Mesh(cardGeo(w.c), mat);
      obj.position.copy(tb.shoe);
      obj.rotation.set(0, -0.45, Math.PI);
      obj.visible = false;
      tb.items.set(k, { obj, w, wait: delay, flip: w.flip });
      delay += 0.16;
    } else {
      obj = chipStack(w.amt);
      const from = k.includes('w') ? tb.tray : null; // winnings come out of the dealer's tray
      obj.position.copy(from || w.p.clone().add(new THREE.Vector3(0, 0.08, 0)));
      tb.items.set(k, { obj, w, wait: 0 });
    }
    tb.group.add(obj);
  }
  // things that changed in place (the hole card turning over)
  for (const [k, w] of W) {
    const it = tb.items.get(k);
    if (!it || it.gone) continue;
    if (w.kind === 'card' && it.w.c !== w.c) { it.obj.geometry = cardGeo(w.c); it.flip = w.flip; }
    if (w.kind === 'card' && it.w.c < 0 && w.c >= 0) it.flip = 0;
    it.w = w;
  }
  // leavers: cards to the discard rack; chips to the tray when the house wins them, else back to the player
  for (const [k, it] of tb.items) {
    if (W.has(k) || it.gone) continue;
    it.gone = true;
    it.wait = 0;
    if (it.w.kind === 'card') it.to = tb.discard.clone();
    else if (s.phase === 'bet') { const a = it.w.p; it.to = new THREE.Vector3(a.x * 1.7, tb.fy + 0.3, a.z * 1.7); }
    else it.to = tb.tray.clone();
  }
  if (near && fresh.some(([, w]) => w.kind === 'chips')) sfx('chip');
  tb.dealSfx = near ? fresh.filter(([, w]) => w.kind === 'card').length : 0;
}

export function updateBJ3D(dt) {
  const k = 1 - Math.exp(-dt * 11);
  for (const tb of Object.values(tables)) {
    for (const [key, it] of tb.items) {
      if (it.wait > 0) { it.wait -= dt; if (it.wait > 0) continue; }
      const o = it.obj;
      if (it.w.kind === 'card' && !o.visible && !it.gone) { o.visible = true; if (tb.dealSfx) sfx('card'); }
      if (it.gone) {
        o.position.lerp(it.to, k * 0.8);
        if (o.position.distanceTo(it.to) < 0.03) { tb.group.remove(o); tb.items.delete(key); }
        continue;
      }
      o.position.lerp(it.w.p, k);
      if (it.w.kind === 'card') {
        o.rotation.y += (it.w.yaw - o.rotation.y) * k;
        o.rotation.z += ((it.flip || 0) - o.rotation.z) * k;
        // lift while turning over, so the card doesn't cut through the felt
        o.position.y = Math.max(o.position.y, it.w.p.y + Math.abs(Math.sin(o.rotation.z)) * CW * 0.5);
      }
    }
  }
}
