// River path (Melbourne only): a shared bike and foot path along both banks of the Yarra (north: Flinders Walk / Birrarung Marr;
// south: the Southbank promenade; x -650 .. 420), drawn as a sealed grey-brown strip with a dashed centre line, laid on the
// RENDERED ground (a downward raycast onto the city grid's deck, kerb islands and parks at build time, not the bare terrain
// height: footpaths sit 0.22 m and park paving 0.26 m above it, which buried the old strip), with a few cyclists riding it
// both ways (left-hand traffic) and walkers near the player's nearest bank.
//
// Reuses: the Yarra outline in js/melbourne-geodata.js (the same bank trace as melbourne-config.js' riverZ), the cyclist
// build of js/controllers.js createCyclistEntity (frame, wheels, bars: here merged into one mesh), js/procedural-rider.js
// (the pedal-stroke rocking and breathing of a seated rider, as the lean/bob of the bike) and js/bikies.js' way of seating a
// person on a bike (js/people.js setRider: the seated clip, hands solved onto grips).
//
// Where it runs, and how it goes round the bridges' ends: js/river-path-line.js.
// Cost: the strip, its paint and the crossings are 3 draw calls; each cyclist is 3 meshes (merged frame + 2 wheels). 4 cyclists on
// Medium/High, 2 on Low-lite. Hidden beyond 250 m; the person is only posed within 110 m.
import { groundIndexFor } from './ground-index.js';
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GEO } from './melbourne-geodata.js';
import { terrainHeight } from './terrain.js';
import { LINE, PATH_BRIDGES, buildPathLine } from './river-path-line.js';
export { buildPathLine };
import { LITE, QUALITY } from './quality.js';
import { RIDER_PROFILES, evaluateRiderMotion } from './procedural-rider.js';

export const CONFIG = {
  x0: LINE.x0, x1: LINE.x1, // the path's extent along the bank (world x)
  lift: 0.12, // above the rendered ground (a real step, so it never depends on polygonOffset, which WebGPU treats differently)
  halfWidth: LINE.halfWidth,
  lane: 0.85, // a rider's offset from the centre line (to the left of travel)
  count: LITE ? 3 : QUALITY === 'low' ? 4 : 6,
  speed: [4.2, 7.0], // m/s
  showDist: 250, poseDist: 110,
  models: ['Male_Adult_04', 'Female_Adult_04', 'Male_Adult_10', 'Female_Adult_06', 'Male_Adult_05'],
  colours: [0xd23a2c, 0x1f7ae0, 0x2a9d5c, 0xf2b01e, 0x8a4fc4]
};

// ---------------------------------------------------------------------------------------------------------------------
// The rendered ground under the path: a downward ray onto the city grid's meshes (deck, kerb islands, park paving), the
// highest hit within 1 m of the terrain (so tree canopies and awnings are ignored); falls back to the terrain height.
function groundSampler(scene) {
  const maxHit = groundIndexFor(scene);
  return (x, z) => {
    const t = terrainHeight(x, z);
    if (!maxHit) return t;
    const h = maxHit(x, z, t, t + 1);
    return h > t ? h : t;
  };
}
/** Mark where the line crosses a street (`street`: no strip there) and fill in y, the height of the path's surface: the
 *  rendered ground (the highest over the path's width and its neighbours, so it never dips under a kerb) plus the strip's lift,
 *  which eases down to the footpath at each crossing; on the crossing itself, the road. */
function setLineHeights(line, ground) {
  const n = line.length, raw = [];
  for (let i = 0; i < n; i++) {
    const a = line[Math.max(0, i - 1)], b = line[Math.min(n - 1, i + 1)], p = line[i];
    const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1, nx = (-dz / l) * CONFIG.halfWidth, nz = (dx / l) * CONFIG.halfWidth;
    p.road = onStreet(p.x, p.z, 0);
    p.street = onStreet(p.x, p.z, CONFIG.halfWidth) || onApproach(p.x, p.z);
    raw.push(p.street ? ground(p.x, p.z) : Math.max(ground(p.x, p.z), ground(p.x + nx, p.z + nz), ground(p.x - nx, p.z - nz)));
  }
  // (a crossing runs from its first carriageway to its last: the strips of median between them are part of it)
  for (let i = 0; i < n; i++) {
    if (!line[i].street) continue;
    let j = i; while (j + 1 < n && line[j + 1].street) j++;
    let k = i, m = j; while (k <= j && !line[k].road) k++; while (m >= i && !line[m].road) m--;
    for (let q = k; q <= m; q++) line[q].road = true;
    i = j;
  }
  let since = 1e9;
  const to = new Array(n).fill(1e9);
  for (let i = 0; i < n; i++) { since = line[i].street ? 0 : since + 1; to[i] = since; }
  since = 1e9;
  for (let i = n - 1; i >= 0; i--) { since = line[i].street ? 0 : since + 1; to[i] = Math.min(to[i], since); }
  for (let i = 0; i < n; i++) {
    if (line[i].street) { line[i].y = raw[i] + 0.02; continue; }
    let h = raw[i];
    if (i > 0 && !line[i - 1].street) h = Math.max(h, raw[i - 1]);
    if (i + 1 < n && !line[i + 1].street) h = Math.max(h, raw[i + 1]);
    line[i].y = h + CONFIG.lift * Math.min(1, 0.25 + (to[i] - 1) * 0.375);
  }
}
/** The path's surface along the line at cumulative length s */
function yAt(line, s) {
  let lo = 0, hi = line.length - 1;
  s = Math.max(0, Math.min(line[hi].cum, s));
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (line[m].cum <= s) lo = m; else hi = m; }
  const a = line[lo], b = line[hi], k = (s - a.cum) / Math.max(1e-6, b.cum - a.cum);
  return a.y + (b.y - a.y) * k;
}

// Where the path meets a street (the bridges' approaches: Queens Bridge St, Swanston St at Princes Bridge...) it gives way
// to a painted crossing flat on the road: a raised strip across the carriageway buried the road, its tram rails and its lane paint (it was drawn over
// the bridges' decks). Near the path: every road (GEO.roads: [name, width, ..., flat points]) and tram track, as segments.
const NEAR_ROADS = (() => {
  const segs = [], x0 = CONFIG.x0 - 60, x1 = CONFIG.x1 + 60;
  const add = (flat, half) => {
    for (let i = 0; i + 3 < flat.length; i += 2) {
      const ax = flat[i], az = flat[i + 1], bx = flat[i + 2], bz = flat[i + 3];
      if (Math.max(ax, bx) < x0 || Math.min(ax, bx) > x1 || Math.max(az, bz) < -200 || Math.min(az, bz) > 1200) continue;
      segs.push(ax, az, bx, bz, half);
    }
  };
  for (const r of GEO.roads || []) if (Array.isArray(r) && Array.isArray(r[5])) add(r[5], Math.max(2.5, (r[1] || 7) / 2));
  for (const t of GEO.tramTracks || []) add(t, 2.2); // (the track and the tram's swept width)
  return segs;
})();
/** On a street's carriageway (or a tram track) at (x, z), widened by `pad` m */
function onStreet(x, z, pad = 0) {
  const S = NEAR_ROADS;
  for (let i = 0; i < S.length; i += 5) {
    const ax = S[i], az = S[i + 1], dx = S[i + 2] - ax, dz = S[i + 3] - az, h = S[i + 4] + pad;
    const L = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L));
    const ex = ax + dx * t - x, ez = az + dz * t - z;
    if (ex * ex + ez * ez < h * h) return true;
  }
  return false;
}
/** On a road bridge's approach (its footpaths' width, off the deck's end): the path stops at the bridge's own footpath */
function onApproach(x, z) {
  for (const b of PATH_BRIDGES) {
    if (!b.road) continue;
    const dx = x - b.ax, dz = z - b.az, s = dx * b.ux + dz * b.uz, o = dx * b.uz - dz * b.ux;
    if (Math.abs(o) < b.half + 0.3 && s > b.s0 - 25 && s < b.s1 + 25) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------------------------------------------------
function buildStrip(line) {
  const n = line.length, pos = [], idx = [], dpos = [], didx = [];
  const open = (i) => i >= 0 && i < n - 1 && !line[i].street && !line[i + 1].street; // (the piece from i to i + 1 is drawn)
  // the path's sides at each point: unit normals, kept from flipping
  const nrm = line.map((_, i) => {
    const a = line[Math.max(0, i - 1)], b = line[Math.min(n - 1, i + 1)], dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1;
    return [-dz / l, dx / l];
  });
  const at = (i, off, dy) => [line[i].x + nrm[i][0] * off, line[i].y + dy, line[i].z + nrm[i][1] * off];
  const quad = (P, I, a, b, c, d) => { const k = P.length / 3; P.push(...a, ...b, ...c, ...d); I.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); };
  const HW = CONFIG.halfWidth, DOWN = -(CONFIG.lift + 0.06);
  for (let i = 0; i < n - 1; i++) {
    if (!open(i)) continue;
    quad(pos, idx, at(i, -HW, 0), at(i, HW, 0), at(i + 1, -HW, 0), at(i + 1, HW, 0));
    // skirts down the two edges to the ground, so the path reads as a raised strip, and a face across each end
    for (const s of [-HW, HW]) quad(pos, idx, at(i, s, 0), at(i, s, DOWN), at(i + 1, s, 0), at(i + 1, s, DOWN));
    if (!open(i - 1)) quad(pos, idx, at(i, -HW, 0), at(i, HW, 0), at(i, -HW, DOWN), at(i, HW, DOWN));
    if (!open(i + 1)) quad(pos, idx, at(i + 1, -HW, 0), at(i + 1, HW, 0), at(i + 1, -HW, DOWN), at(i + 1, HW, DOWN));
    // painted edge lines along both sides, and the dashed centre line (4 m on, 6 m off)
    for (const s of [-1, 1]) quad(dpos, didx, at(i, s * (HW - 0.3), 0.02), at(i, s * (HW - 0.14), 0.02), at(i + 1, s * (HW - 0.3), 0.02), at(i + 1, s * (HW - 0.14), 0.02));
    if (i % 5 < 2) quad(dpos, didx, at(i, -0.08, 0.02), at(i, 0.08, 0.02), at(i + 1, -0.08, 0.02), at(i + 1, 0.08, 0.02));
    // a stop bar where the path meets a crossing
    if (!open(i - 1) && i > 0 || !open(i + 1) && i + 2 < n) {
      const e = !open(i - 1) ? i : i + 1, f = e === i ? 1 : -1, p = line[e], q = line[e + f], l = Math.hypot(q.x - p.x, q.z - p.z) || 1, ux = (q.x - p.x) / l, uz = (q.z - p.z) / l;
      const bar = (off, along) => { const [x, y, z] = at(e, off, 0.02); return [x + ux * along, y + ((q.y - p.y) * along) / l, z + uz * along]; };
      quad(dpos, didx, bar(-HW + 0.3, 0.3), bar(HW - 0.3, 0.3), bar(-HW + 0.3, 0.65), bar(HW - 0.3, 0.65));
    }
  }
  // the crossings: a green lane over the carriageway between two rows of white blocks (laid on the road, over its paint)
  const gpos = [], gidx = [];
  for (let i = 0; i < n - 1; i++) {
    if (!line[i].road || !line[i + 1].road) continue;
    const a = line[i], b = line[i + 1];
    const mix = (off, t, dy) => { const p = at(i, off, dy), q = at(i + 1, off, dy); return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t]; };
    if (Math.abs(a.y - b.y) > 0.12) continue; // (up a kerb: left bare)
    quad(gpos, gidx, mix(-HW + 0.5, 0, 0.015), mix(HW - 0.5, 0, 0.015), mix(-HW + 0.5, 1, 0.015), mix(HW - 0.5, 1, 0.015));
    for (const t of [0.05, 0.55]) for (const s of [-1, 1]) quad(dpos, didx, mix(s * (HW - 0.05), t, 0.02), mix(s * (HW - 0.45), t, 0.02), mix(s * (HW - 0.05), t + 0.25, 0.02), mix(s * (HW - 0.45), t + 0.25, 0.02));
  }
  const mk = (p, i) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(i); g.computeVertexNormals(); return g; };
  const flat = (o) => ({ side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -o, polygonOffsetUnits: -2 * o });
  const strip = new THREE.Mesh(mk(pos, idx), new THREE.MeshStandardNodeMaterial({ color: 0x66686a, roughness: 0.95, side: THREE.DoubleSide }));
  const green = new THREE.Mesh(mk(gpos, gidx), new THREE.MeshStandardNodeMaterial({ color: 0x2f6b45, roughness: 0.9, ...flat(3) }));
  const dash = new THREE.Mesh(mk(dpos, didx), new THREE.MeshStandardNodeMaterial({ color: 0xeee8d4, roughness: 0.9, ...flat(4) }));
  strip.name = 'RiverPathStrip'; green.name = 'RiverPathCrossings'; dash.name = 'RiverPathPaint';
  for (const m of [strip, green, dash]) { m.receiveShadow = true; m.frustumCulled = false; }
  for (const m of [dash, green]) { const a = m.geometry.attributes.normal; for (let i = 0; i < a.count; i++) if (a.getY(i) < 0) a.setXYZ(i, -a.getX(i), -a.getY(i), -a.getZ(i)); } // (paint faces up)
  return gpos.length ? [strip, green, dash] : [strip, dash];
}
const _o = { x: 0, z: 0, dx: 1, dz: 0 };
/** The centre line at cumulative length s (clamped): { x, z, dx, dz } (shared object) */
function pointAt(line, s, o = _o) {
  let lo = 0, hi = line.length - 1;
  s = Math.max(0, Math.min(line[hi].cum, s));
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (line[m].cum <= s) lo = m; else hi = m; }
  const a = line[lo], b = line[hi], k = (s - a.cum) / Math.max(1e-6, b.cum - a.cum), l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
  o.x = a.x + (b.x - a.x) * k; o.z = a.z + (b.z - a.z) * k; o.dx = (b.x - a.x) / l; o.dz = (b.z - a.z) / l;
  return o;
}

// ---------------------------------------------------------------------------------------------------------------------
// The bicycle (as controllers.js createCyclistEntity: forward +z, origin on the ground between the wheels), frame merged
const TIRE = new THREE.MeshStandardNodeMaterial({ color: 0x181a1e, roughness: 0.6 });
const FRAMES = CONFIG.colours.map((c) => new THREE.MeshStandardNodeMaterial({ color: c, roughness: 0.4, metalness: 0.3 }));
const WHEEL = new THREE.TorusGeometry(0.35, 0.04, 6, 18).rotateY(Math.PI / 2);
const FRAME_GEO = (() => {
  const part = (geo, rx, x, y, z) => { geo.rotateX(rx); geo.translate(x, y, z); return geo; };
  return mergeGeometries([
    part(new THREE.CylinderGeometry(0.022, 0.022, 0.72, 6), Math.PI * 0.46, 0, 0.78, 0.04),
    part(new THREE.CylinderGeometry(0.026, 0.026, 0.78, 6), Math.PI * 0.28, 0, 0.58, 0.16),
    part(new THREE.CylinderGeometry(0.022, 0.022, 0.64, 6), -0.22, 0, 0.66, -0.22),
    part(new THREE.CylinderGeometry(0.02, 0.016, 0.68, 6), -0.24, 0, 0.68, 0.48),
    new THREE.CylinderGeometry(0.018, 0.018, 0.48, 6).rotateZ(Math.PI / 2).translate(0, 0.98, 0.4),
    new THREE.CapsuleGeometry(0.045, 0.16, 3, 6).scale(1.15, 1, 0.55).rotateX(Math.PI / 2).translate(0, 0.96, -0.28)
  ]);
})();
/** { group, grips, wheels: [front, rear] } */
export function buildBicycle(seed = 0) {
  const g = new THREE.Group();
  const lean = new THREE.Group(); // (rocks with the pedal stroke)
  g.add(lean);
  const frame = new THREE.Mesh(FRAME_GEO, FRAMES[seed % FRAMES.length]);
  const f = new THREE.Mesh(WHEEL, TIRE), r = new THREE.Mesh(WHEEL, TIRE);
  f.position.set(0, 0.38, 0.58); r.position.set(0, 0.38, -0.58);
  lean.add(frame, f, r);
  const grips = [-1, 1].map((s) => { const o = new THREE.Object3D(); o.position.set(-s * 0.22, 0.98, 0.42); lean.add(o); return o; });
  return { group: g, lean, grips };
}

// ---------------------------------------------------------------------------------------------------------------------
export function createRiverPath({ scene, controllerManager: cm, cast = null }) {
  const root = new THREE.Group();
  root.name = 'RiverPath';
  scene.add(root);
  const ground = groundSampler(scene);
  // one path per bank: -1 the north bank, +1 the south bank (Southbank promenade)
  const banks = [-1, 1].map((side) => {
    const line = buildPathLine(side);
    if (line.length < 4) return null;
    setLineHeights(line, ground);
    root.add(...buildStrip(line));
    return { side, line, total: line[line.length - 1].cum, nearS: 0, nearD: Infinity, cyclists: [] };
  }).filter(Boolean);
  if (!banks.length) return { update() {}, group: root, cyclists: [], walkers: [], line: [] };

  // the riders are split across the banks (3 on lite: 2 + 1; 4: 2 + 2; 6: 3 + 3)
  const cyclists = [];
  for (let i = 0; i < CONFIG.count; i++) {
    const bank = banks[i % banks.length];
    const dir = (i >> 1) % 2 ? -1 : 1;
    const parts = buildBicycle(i);
    parts.group.visible = false;
    root.add(parts.group);
    const c = {
      i, bank, parts, dir, s: ((i + 0.5) / CONFIG.count) * bank.total, speed: CONFIG.speed[0] + Math.random() * (CONFIG.speed[1] - CONFIG.speed[0]),
      key: `rivercyclist${i}`, model: CONFIG.models[i % CONFIG.models.length], phase: Math.random(), breath: Math.random(), heading: null, lean: 0,
      frame: null, posed: false, x: 0, z: 0
    };
    cyclists.push(c);
    bank.cyclists.push(c);
  }
  const SEAT = { y: 1.03, z: -0.3 };
  let t = 0;

  // Walkers: a few people strolling both ways along the edges of whichever bank is nearest the player, kept within a
  // window round the player's place on it (so whenever the player is by the river there are people about)
  const WALK_N = LITE ? 3 : QUALITY === 'low' ? 5 : 7, WIN = 110;
  const walkers = [];
  for (let i = 0; i < WALK_N; i++) {
    walkers.push({
      key: `riverwalker${i}`, model: CONFIG.models[(i + 2) % CONFIG.models.length], dir: i % 2 ? -1 : 1,
      off: (Math.random() * 2 - 1) * WIN, speed: 1.1 + Math.random() * 0.45, edge: 1.35 + Math.random() * 0.35, posed: false
    });
  }
  let nearBank = banks[0], nearT = 0;
  function playerOnPath(pp) {
    for (const b of banks) {
      let bs = 0, bd = Infinity;
      for (const q of b.line) { const d = (q.x - pp.x) ** 2 + (q.z - pp.z) ** 2; if (d < bd) { bd = d; bs = q.cum; } }
      b.nearS = bs; b.nearD = Math.sqrt(bd);
    }
    // (a little hysteresis, so the walkers don't hop across the river as the player stands midway)
    for (const b of banks) if (b.nearD < nearBank.nearD - 15) nearBank = b;
  }
  function updateWalkers(dt, pp) {
    nearT -= dt;
    if (nearT <= 0) { playerOnPath(pp); nearT = 0.5; }
    const other = banks.find((b) => b !== nearBank);
    for (let wi = 0; wi < walkers.length; wi++) {
      const w = walkers[wi];
      // every third walker strolls the bank across the river (so both banks look alive from the water or the air)
      const bank = other && wi % 3 === 2 ? other : nearBank, { line, total, nearS } = bank;
      const near = bank.nearD < (bank === nearBank ? 160 : 260);
      if (!near) { if (w.posed) { cast?.setActor(w.key, null, null); w.posed = false; } continue; }
      w.off += w.dir * w.speed * dt;
      if (w.off > WIN) w.off -= 2 * WIN; else if (w.off < -WIN) w.off += 2 * WIN; // (round again at the window's far side)
      const sAt = Math.max(0, Math.min(total, nearS + w.off));
      const p = pointAt(line, sAt);
      const fx = p.dx * w.dir, fz = p.dz * w.dir;
      const x = p.x + fz * w.edge, z = p.z - fx * w.edge; // keep left, on the path's edge
      cast?.setActor(w.key, w.model, { x, y: yAt(line, sAt), z, heading: Math.atan2(fx, fz), speed: w.speed, ease: 3 }, 'idle');
      w.posed = true;
    }
  }

  function update(dt) {
    dt = Math.min(dt, 0.1);
    t += dt;
    const pp = cm.getActiveEntity().position;
    updateWalkers(dt, pp);
    for (const c of cyclists) {
      const { line, total, nearS, nearD } = c.bank;
      c.s += c.dir * c.speed * dt;
      if (c.s > total) c.s -= total; else if (c.s < 0) c.s += total; // (the far end: round again, out of sight)
      // with the player by this bank, keep its riders within 150 m of them along the path (round again past that)
      if (nearD < 260) { const w = 150, r = c.s - nearS; if (Math.abs(r) > w) c.s = Math.max(0, Math.min(total, nearS + ((((r + w) % (2 * w)) + 2 * w) % (2 * w)) - w)); }
      const p = pointAt(line, c.s);
      const fx = p.dx * c.dir, fz = p.dz * c.dir; // the way it faces
      const x = p.x + fz * CONFIG.lane, z = p.z - fx * CONFIG.lane; // to the left of travel (right of travel is x - dz, z + dx)
      const d = Math.hypot(x - pp.x, z - pp.z);
      const show = d < CONFIG.showDist;
      const g = c.parts.group;
      if (!show) { if (g.visible) { g.visible = false; cast?.setRider(c.key, null, null); c.posed = false; } continue; }
      g.visible = true;
      const hd = Math.atan2(fx, fz);
      if (c.heading === null) c.heading = hd;
      const dyaw = Math.atan2(Math.sin(hd - c.heading), Math.cos(hd - c.heading));
      c.heading += dyaw * Math.min(1, dt * 6);
      const hF = yAt(line, c.s + c.dir * 0.6), hB = yAt(line, c.s - c.dir * 0.6);
      g.position.set(x, (hF + hB) / 2, z);
      g.rotation.set(-Math.atan2(hF - hB, 1.2), c.heading, 0, 'YXZ');
      // the pedal stroke rocks the bike a little (js/procedural-rider.js)
      const cadence = 50 + c.speed * 5;
      c.phase = (c.phase + dt * cadence / 60) % 1;
      c.breath = (c.breath + dt * 0.3) % 1;
      c.frame = evaluateRiderMotion(RIDER_PROFILES.seated, c.phase, c.breath, cadence, 0.7, 0.01, 0.006, c.frame || undefined);
      c.parts.lean.rotation.z = c.frame.bikeLean * 0.8 + Math.max(-0.3, Math.min(0.3, (-dyaw / Math.max(dt, 1e-3)) * 0.04));
      c.parts.lean.position.y = c.frame.y;
      g.updateMatrixWorld(true);
      if (d < CONFIG.poseDist) { cast?.setRider(c.key, c.model, { parent: g, seat: SEAT, grips: c.parts.grips, dt, plain: true }); c.posed = true; }
      else if (c.posed) { cast?.setRider(c.key, null, null); c.posed = false; }
    }
  }
  return {
    update, group: root, cyclists, walkers, banks, line: banks[0].line,
    /** For checks: a point on the path beside rider i (x, z, heading) */
    cyclistPos(i = 0) { const c = cyclists[i]; return c && { x: c.parts.group.position.x, z: c.parts.group.position.z, heading: c.heading, shown: c.parts.group.visible }; }
  };
}
