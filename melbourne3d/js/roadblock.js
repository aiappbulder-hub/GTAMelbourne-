// Police roadblocks with spike strips, at three stars or more (js/wanted.js dispatch table).
//
// Two police cars are parked across the road ahead of the player on his likely route (the traffic's road network, found
// from where he is heading), with a gap between them; a spike strip lies across the whole road a few metres before them.
// Driving over the strip shreds the tyres (controllers.js: `car.flat`): half the top speed, half the grip, a shimmy.
// Officers stand behind the cars (js/police.js spawnOfficer) and, at three stars, fire. One roadblock at a time (two at five
// stars on High), pulled up when the player is far behind it or the level is gone.
//
// Idea and layout after Leonida's Roadblock.ts (MIT, Copyright (c) 2026 BridgeMind), see melbourne3d/CREDITS.md.
import * as THREE from 'three/webgpu';
import { createPursuer } from './pursuit.js';
import { createRoadIndex } from './police-search.js';
import { dispatchFor } from './police-dispatch.js';

export const ROADBLOCK_TUNING = {
  minStars: 3, // (the dispatch table, js/police-dispatch.js, decides how many; this is the floor)
  ahead: [140, 220], // metres ahead of the player the block goes
  stale: 260, // metres from the player: pulled up
  retryEvery: 14, // seconds between tries
  spikeHalfDepth: 1.3, // the strip's reach along the road (m) for the tyre check
  minSpeed: 3, // slower than this the car rolls over it (no pop)
  flatSeconds: 120
};

export function createRoadblocks({ scene, controllerManager, trafficSystem, wanted, police, missionSystem = null }) {
  const T = { ...ROADBLOCK_TUNING };
  const roads = trafficSystem.network ? createRoadIndex(trafficSystem.network) : null;
  const blocks = [];
  let cooldown = 6;
  const maxBlocks = (stars) => dispatchFor(stars).roadblocks;
  const officersPer = dispatchFor(0).officersPerBlock; // (a phone or Low: one officer a block)
  const stripMat = new THREE.MeshStandardNodeMaterial({ color: 0x25272b, roughness: 0.7, metalness: 0.5 });
  const spikeMat = new THREE.MeshStandardNodeMaterial({ color: 0xc9ced4, roughness: 0.35, metalness: 0.9 });
  const coneGeo = new THREE.ConeGeometry(0.06, 0.2, 5);
  const player = () => controllerManager.getActiveEntity();
  const ground = (x, z) => controllerManager.getGroundHeight?.(x, z, 'car') ?? 0;

  function makeStrip(cx, cz, r, half) {
    const g = new THREE.Group();
    const base = new THREE.Mesh(new THREE.BoxGeometry(half * 2, 0.06, 0.7), stripMat);
    g.add(base);
    const n = Math.max(6, Math.floor(half * 2 / 0.4));
    const cones = new THREE.InstancedMesh(coneGeo, spikeMat, n * 2);
    const m = new THREE.Matrix4();
    let k = 0;
    for (let i = 0; i < n; i++) for (const dz of [-0.17, 0.17]) { m.makeTranslation(-half + ((i + 0.5) / n) * half * 2, 0.16, dz); cones.setMatrixAt(k++, m); }
    g.add(cones);
    g.position.set(cx, ground(cx, cz) + 0.04, cz);
    g.rotation.y = Math.atan2(-r.z, r.x); // (the box's long axis is local +x)
    scene.add(g);
    return g;
  }

  /** Find a road ahead and build a block on it. Returns the block (or null) */
  function place(job = false) { // (job: a story's own roadblock: no strip, and it stands whatever the stars are)
    if (!roads) return null;
    const e = player(), P = e.position, h = e.heading || 0;
    const f = { x: Math.sin(h), z: Math.cos(h) };
    const dist = T.ahead[0] + Math.random() * (T.ahead[1] - T.ahead[0]);
    const hit = roads.nearest(P.x + f.x * dist, P.z + f.z * dist, null, 60, 40);
    if (!hit || hit.d > 60) return null;
    const edge = hit.e, s = Math.max(14, Math.min(edge.len - 14, hit.s));
    const c = roads.at(edge, s), dir = { x: edge.dx, z: edge.dz }, r = { x: edge.rx, z: edge.rz };
    // the whole road: from the edge's centre line, not its lane
    const cc = { x: edge.sx + edge.dx * s, z: edge.sz + edge.dz * s };
    const half = Math.max(4, Math.min(11, edge.half || 6));
    // not on top of the player or another block, and ahead of him
    if ((cc.x - P.x) * f.x + (cc.z - P.z) * f.z < 60) return null;
    if (blocks.some((b) => Math.hypot(b.x - cc.x, b.z - cc.z) < 80)) return null;
    const appr = (P.x - cc.x) * dir.x + (P.z - cc.z) * dir.z >= 0 ? 1 : -1; // the side he arrives from
    const across = Math.atan2(r.x, r.z);
    const b = { x: cc.x, z: cc.z, dx: dir.x, dz: dir.z, rx: r.x, rz: r.z, half, cars: [], officers: [], strip: null, popped: false, t: 0 };
    for (const side of [-1, 1]) {
      const lat = side * Math.max(2.9, half * 0.5);
      const p = createPursuer({ scene, controllerManager, traffic: () => trafficSystem });
      p.start({ x: cc.x + r.x * lat, z: cc.z + r.z * lat, heading: across + (side > 0 ? 0 : Math.PI) + side * 0.18, file: 'police', color: 0xf4f6f8, wait: true });
      p.park();
      b.cars.push(p);
    }
    const sx = cc.x + dir.x * appr * 6, sz = cc.z + dir.z * appr * 6;
    b.stripX = sx; b.stripZ = sz;
    b.appr = appr;
    b.job = job;
    if (job) b.popped = true; else b.strip = makeStrip(sx, sz, r, half);
    // officers behind the cars (the far side), standing, facing the player
    for (let i = 0; i < officersPer; i++) {
      const lat = (i ? 1 : -1) * 2.2, ox = cc.x - dir.x * appr * 3.5 + r.x * lat, oz = cc.z - dir.z * appr * 3.5 + r.z * lat;
      const g = police?.spawnOfficer?.(ox, oz, Math.atan2(dir.x * appr, dir.z * appr), i);
      if (g) b.officers.push(g);
    }
    blocks.push(b);
    return b;
  }
  function remove(b) {
    for (const p of b.cars) p.stop();
    for (const g of b.officers) if (!g.dead) police?.removeOfficer?.(g);
    if (b.strip) { scene.remove(b.strip); b.strip.traverse((o) => { if (o.isInstancedMesh) o.dispose?.(); }); }
    blocks.splice(blocks.indexOf(b), 1);
  }

  function checkStrip(b) {
    const e = controllerManager.entities.car;
    if (!e || controllerManager.activeMode !== 'car' || b.popped) return;
    const q = player().position;
    const rx = q.x - b.stripX, rz = q.z - b.stripZ;
    const along = rx * b.dx + rz * b.dz, perp = rx * b.rx + rz * b.rz;
    if (Math.abs(along) > T.spikeHalfDepth || Math.abs(perp) > b.half) return;
    if (Math.abs(e.speed || 0) < T.minSpeed) return;
    popTyres(e);
    b.popped = true;
  }
  function popTyres(e) {
    e.flat = { t: T.flatSeconds, ph: 0 };
    missionSystem?.sub?.('Spike strip! Your tyres are shredded.', 3);
  }

  function update(dt) {
    const stars = wanted.stars;
    const e = player(), P = e.position;
    for (let i = blocks.length - 1; i >= 0; i--) {
      const b = blocks[i];
      b.t += dt;
      const d = Math.hypot(P.x - b.x, P.z - b.z);
      if ((!b.job && stars < T.minStars) || d > T.stale) { remove(b); continue; }
      for (const p of b.cars) { p.update(dt); police?.dress?.(p); }
      checkStrip(b);
      const near = d < 60;
      for (const g of b.officers) {
        if (g.dead && !g.reported && !b.job) { g.reported = true; wanted.crime('cop', g.x, g.z); }
        if (g.dead || !g.cop) continue;
        g.cop.fire = near && (b.job || stars >= 3) && !P.dead;
        if (b.job) g.dmgScale = 0.2;
        g.cop.face = Math.atan2(P.x - g.x, P.z - g.z);
        g.cop.move = 0;
      }
    }
    if (stars < T.minStars || wanted.state !== 'active') { cooldown = Math.max(cooldown, 4); return; }
    cooldown -= dt;
    if (cooldown <= 0 && blocks.length < maxBlocks(stars) && controllerManager.activeMode === 'car' && Math.abs(e.speed || 0) > 6 && !missionSystem?.onJob) {
      cooldown = T.retryEvery;
      place();
    }
  }
  function reset() {
    for (const b of [...blocks]) remove(b);
    cooldown = 8;
    const c = controllerManager.entities.car;
    if (c) c.flat = null; // (a respray or the end of the chase: the tyres are fixed)
  }
  return {
    update,
    reset,
    tuning: T,
    /** Cars and officers that can see (wanted.js sight lines) */
    observers() { const out = []; for (const b of blocks) { for (const p of b.cars) if (p.active) out.push({ x: p.position.x, z: p.position.z, range: 90 }); for (const g of b.officers) if (!g.dead) out.push({ x: g.x, z: g.z, range: 60 }); } return out; },
    cars() { return blocks.flatMap((b) => b.cars); },
    boxes() { return blocks.flatMap((b) => b.cars.map((p) => p.box())).filter(Boolean); },
    get blocks() { return blocks; },
    /** For checks: place one now (needs a road ahead); returns where the strip is and the road's direction */
    force(job = false) {
      let b = blocks[0] || null;
      for (let i = 0; i < 12 && !b; i++) b = place(job);
      return b ? { x: b.x, z: b.z, stripX: b.stripX, stripZ: b.stripZ, dx: -b.dx * b.appr, dz: -b.dz * b.appr, half: b.half, cars: b.cars.length, officers: b.officers.length } : null;
    },
    pop: popTyres,
    debug() { return blocks.map((b) => ({ x: Math.round(b.x), z: Math.round(b.z), cars: b.cars.map((p) => p.active), officers: b.officers.length, popped: b.popped })); }
  };
}
