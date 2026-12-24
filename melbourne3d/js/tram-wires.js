// The trams' overhead wire and what holds it up. The wire used to copy every OSM track way point for point: nothing held
// it, and at junctions the turning curves, crossovers and doubled ways piled into loops. Now the track ways are joined into
// runs; each run is hung from supports about every 60 m (closer round a bend) with straight contact wire between them.
// A support is a span wire across the street from a pole on each footpath (or the wall of a building standing there, or
// a street light that is already there), shared by both tracks. Wire is only drawn between supports.
import * as THREE from 'three/webgpu';
import { positionWorld, cameraPosition, length, float, smoothstep } from 'three/tsl';
import { terrainHeight } from './terrain.js';
import { freewayClearance } from './freeway-footprint.js';
import { ROADS, blockAt } from './city-config.js';
import { REAL_BUILDINGS } from './city-buildings.js';
import { STREET_POLE_CELLS } from './street-details.js';
import { createRoadMiddle } from './road-middle.js';

const WIRE_Y = 5.6, SPAN_Y = 5.95, POLE_H = 6.5;
// (Real spans are nearer 30 m; at that, every street was a cage of lines. Half as many still reads as a tram street.)
const SPACING = 62, REACH = 24, MAX_GAP = 86, SHORTEST = 90;

/** Wire as the eye sees it: a line is always a pixel wide, so it is drawn fainter with distance instead of thinner, and is gone by `far` metres */
export function fineWire(color, near, from, far) {
  const m = new THREE.LineBasicNodeMaterial({ color, transparent: true, depthWrite: false });
  const d = length(positionWorld.sub(cameraPosition));
  m.opacityNode = float(near).mul(float(1).sub(smoothstep(from, far, d)).pow(1.6));
  return m;
}
function grid(cell) {
  const m = new Map();
  return {
    add(x0, z0, x1, z1, item) {
      for (let i = Math.floor(x0 / cell); i <= Math.floor(x1 / cell); i++) for (let j = Math.floor(z0 / cell); j <= Math.floor(z1 / cell); j++) {
        const k = i * 100000 + j;
        (m.get(k) || m.set(k, []).get(k)).push(item);
      }
    },
    at: (x, z) => m.get(Math.floor(x / cell) * 100000 + Math.floor(z / cell)) || []
  };
}
const segDist = (x, z, ax, az, bx, bz) => {
  const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1e-9)));
  return Math.hypot(ax + t * dx - x, az + t * dz - z);
};
const inside = (pts, x, z) => {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) if ((pts[i].z > z) !== (pts[j].z > z) && x < ((pts[j].x - pts[i].x) * (z - pts[i].z)) / (pts[j].z - pts[i].z) + pts[i].x) c = !c;
  return c;
};

/** Joins the ways (flat [x, z, ...]) end to end where one carries straight on from another. */
export function joinRuns(ways) {
  const list = ways.map((f) => { const p = []; for (let i = 0; i < f.length; i += 2) p.push([f[i], f[i + 1]]); return p; }).filter((p) => p.length > 1);
  const key = (p) => Math.round(p[0]) + ',' + Math.round(p[1]);
  const ends = new Map();
  list.forEach((p, i) => { for (const e of [p[0], p[p.length - 1]]) { const k = key(e); (ends.get(k) || ends.set(k, []).get(k)).push(i); } });
  const used = new Set(), runs = [];
  const dir = (a, b) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
  const grow = (run) => {
    for (;;) {
      const tip = run[run.length - 1], d = dir(run[run.length - 2], tip);
      let best = null, bd = 0.8;
      for (const j of ends.get(key(tip)) || []) {
        if (used.has(j)) continue;
        const p = key(list[j][0]) === key(tip) ? list[j] : [...list[j]].reverse();
        const e = dir(p[0], p[1]), c = d[0] * e[0] + d[1] * e[1];
        if (c > bd) { bd = c; best = [j, p]; }
      }
      if (!best) return run;
      used.add(best[0]);
      run.push(...best[1].slice(1));
    }
  };
  // (the longest ways first, so a main line isn't led off down a turning curve)
  const len = (p) => p.reduce((s, q, i) => (i ? s + Math.hypot(q[0] - p[i - 1][0], q[1] - p[i - 1][1]) : 0), 0);
  [...list.keys()].sort((a, b) => len(list[b]) - len(list[a])).forEach((i) => {
    if (used.has(i)) return;
    used.add(i);
    runs.push(grow(grow([...list[i]]).reverse()));
  });
  return runs.map((r) => ({ pts: r, len: len(r) }));
}

export function buildTramWires(group, ways, network = null) {
  const mid = createRoadMiddle(network, ways); // (no pole stands in the middle of a road: the span reaches on to the footpath)
  const runs = joinRuns(ways);
  const tracks = grid(32), walls = grid(32), roads = grid(32), supports = grid(32), poleAt = grid(16), hung = grid(32);
  for (const r of runs) for (let i = 0; i + 1 < r.pts.length; i++) {
    const [ax, az] = r.pts[i], [bx, bz] = r.pts[i + 1];
    tracks.add(Math.min(ax, bx) - 2, Math.min(az, bz) - 2, Math.max(ax, bx) + 2, Math.max(az, bz) + 2, [ax, az, bx, bz]);
  }
  for (const b of REAL_BUILDINGS) if (b.height >= 6) walls.add(b.minX, b.minZ, b.maxX, b.maxZ, b);
  for (const r of ROADS) for (let i = 0; i + 1 < r.pts.length; i++) {
    const a = r.pts[i], b = r.pts[i + 1], p = r.w / 2;
    roads.add(Math.min(a.x, b.x) - p, Math.min(a.z, b.z) - p, Math.max(a.x, b.x) + p, Math.max(a.z, b.z) + p, [a.x, a.z, b.x, b.z, p]);
  }
  const inWall = (x, z) => walls.at(x, z).some((b) => x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ && b.polygons.some((p) => inside(p.outer, x, z)));
  const onTrack = (x, z) => tracks.at(x, z).some((s) => segDist(x, z, ...s) < 1.8);
  const onRoad = (x, z) => roads.at(x, z).some((s) => segDist(x, z, s[0], s[1], s[2], s[3]) < s[4] - 0.3);
  const streetPole = (x, z) => {
    const m = STREET_POLE_CELLS.map, C = STREET_POLE_CELLS.cell;
    if (!m) return null;
    for (let i = Math.floor((x - 3) / C); i <= Math.floor((x + 3) / C); i++) for (let j = Math.floor((z - 3) / C); j <= Math.floor((z + 3) / C); j++) {
      for (const p of m.get(i + ',' + j) || []) if (Math.hypot(p.x - x, p.z - z) < 3) return p;
    }
    return null;
  };

  const poles = [], wires = [], stats = { runs: runs.length, supports: 0, poles: 0, onWalls: 0, onLamps: 0, spans: 0, unhung: 0 };
  const line = (ax, ay, az, bx, by, bz) => wires.push(ax, ay + terrainHeight(ax, az), az, bx, by + terrainHeight(bx, bz), bz);
  // where a span wire from (x, z) towards (nx, nz) can end: a wall, or a pole on the footpath just off the road
  function anchor(x, z, nx, nz) {
    let kerb = null;
    for (let d = 2.2; d <= REACH; d += 0.4) {
      const px = x + nx * d, pz = z + nz * d;
      if (inWall(px, pz)) return kerb || { x: px, z: pz, wall: true };
      if (kerb) { if (d - kerb.d > 3) return kerb; continue; }
      if (blockAt(px, pz) && !onRoad(px, pz) && !onTrack(px, pz) && !mid.middle(px + nx * 0.5, pz + nz * 0.5)) {
        const qx = px + nx * 0.5, qz = pz + nz * 0.5;
        kerb = inWall(qx, qz) ? { x: qx, z: qz, wall: true, d } : { x: qx, z: qz, d };
      }
    }
    if (kerb) return kerb;
    // no kerb island that way (a bridge, a park's edge, open ground): the first spot clear of every road and track
    for (let d = 2.6; d <= REACH; d += 0.4) {
      const px = x + nx * d, pz = z + nz * d;
      if (!onRoad(px, pz) && !onRoad(px + nx * 0.6, pz + nz * 0.6) && !onTrack(px, pz) && !mid.middle(px + nx * 0.6, pz + nz * 0.6)) return { x: px + nx * 0.6, z: pz + nz * 0.6, wall: inWall(px + nx * 0.6, pz + nz * 0.6), d };
    }
    return null;
  }
  function pole(a) {
    if (a.wall) { stats.onWalls++; return a; }
    const lamp = streetPole(a.x, a.z);
    if (lamp) { stats.onLamps++; return { x: lamp.x, z: lamp.z }; }
    const near = poleAt.at(a.x, a.z).find((p) => Math.hypot(p.x - a.x, p.z - a.z) < 4);
    if (near) return near;
    const p = { x: a.x, z: a.z };
    poleAt.add(p.x - 4, p.z - 4, p.x + 4, p.z + 4, p);
    poles.push(p);
    return p;
  }
  // the support for a track passing (x, z) heading (dx, dz): one already across it, or a new one
  function support(x, z, dx, dz) {
    for (const s of supports.at(x, z)) {
      // where the track's line meets that span wire
      const ex = s.b.x - s.a.x, ez = s.b.z - s.a.z, den = dx * ez - dz * ex;
      if (Math.abs(den) < 0.5 * Math.hypot(ex, ez)) continue;
      const t = ((s.a.x - x) * ez - (s.a.z - z) * ex) / den, u = ((s.a.x - x) * dz - (s.a.z - z) * dx) / den;
      if (Math.abs(t) < 9 && u > 0.02 && u < 0.98) return { x: x + dx * t, z: z + dz * t };
    }
    let l = anchor(x, z, -dz, dx), r = anchor(x, z, dz, -dx);
    if (!l && !r) return null;
    const a = l && pole(l), b = r && pole(r);
    const A = a || { x, z }, B = b || { x, z }; // (one side only: an arm out from that pole)
    const s = { a: A, b: B };
    supports.add(Math.min(A.x, B.x) - 1, Math.min(A.z, B.z) - 1, Math.max(A.x, B.x) + 1, Math.max(A.z, B.z) + 1, s);
    line(A.x, SPAN_Y, A.z, x, SPAN_Y - 0.25, z);
    line(x, SPAN_Y - 0.25, z, B.x, SPAN_Y, B.z);
    stats.supports++;
    return { x, z };
  }
  const low = (x, z) => Math.max(4.6, Math.min(WIRE_Y, freewayClearance(x, z, 1) - 0.3));
  function contact(a, b) {
    const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2, l = Math.hypot(b.x - a.x, b.z - a.z);
    if (l < 1 || l > MAX_GAP) return;
    const dx = (b.x - a.x) / l, dz = (b.z - a.z) / l;
    // (wire already hung along here: a doubled way or a second curve on the same line)
    if (hung.at(mx, mz).some((s) => Math.abs(s.dx * dx + s.dz * dz) > 0.94 && segDist(mx, mz, s.a.x, s.a.z, s.b.x, s.b.z) < 1.1)) return;
    hung.add(Math.min(a.x, b.x) - 2, Math.min(a.z, b.z) - 2, Math.max(a.x, b.x) + 2, Math.max(a.z, b.z) + 2, { a, b, dx, dz });
    line(a.x, low(a.x, a.z), a.z, b.x, low(b.x, b.z), b.z);
    stats.spans++;
  }
  for (const run of [...runs].sort((a, b) => b.len - a.len)) {
    if (run.len < SHORTEST) continue; // (crossovers, turning curves at junctions, depot stubs: a knot of wire over every corner)
    const P = run.pts, cum = [0];
    for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
    const at = (s) => {
      let i = 0;
      while (i < P.length - 2 && cum[i + 1] < s) i++;
      const l = cum[i + 1] - cum[i] || 1, t = Math.max(0, Math.min(1, (s - cum[i]) / l));
      const dx = (P[i + 1][0] - P[i][0]) / l, dz = (P[i + 1][1] - P[i][1]) / l;
      return { x: P[i][0] + (P[i + 1][0] - P[i][0]) * t, z: P[i][1] + (P[i + 1][1] - P[i][1]) * t, dx, dz };
    };
    let prev = null;
    for (let s = 0; ;) {
      const p = at(s), q = support(p.x, p.z, p.dx, p.dz);
      if (q && prev) contact(prev, q);
      if (!q) stats.unhung++;
      prev = q;
      if (s >= run.len - 0.01) break;
      // the next one: nearer where the track bends
      let step = SPACING;
      for (let d = 6; d < step; d += 3) { const e = at(s + d); if (e.dx * p.dx + e.dz * p.dz < 0.9) { step = Math.max(20, d); break; } }
      s = run.len - s - step < 10 ? run.len : s + step;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(wires, 3));
  const mesh = new THREE.LineSegments(geo, fineWire(0x33373c, 0.62, 25, 120));
  mesh.name = 'TramWires';
  group.add(mesh);
  if (poles.length) {
    const g = new THREE.CylinderGeometry(0.075, 0.12, POLE_H, 7).translate(0, POLE_H / 2, 0);
    const inst = new THREE.InstancedMesh(g, new THREE.MeshStandardNodeMaterial({ color: 0x3a4440, roughness: 0.5, metalness: 0.55 }), poles.length);
    inst.name = 'TramPoles';
    const m = new THREE.Matrix4();
    poles.forEach((p, i) => inst.setMatrixAt(i, m.makeTranslation(p.x, terrainHeight(p.x, p.z), p.z)));
    inst.castShadow = true;
    inst.computeBoundingSphere();
    group.add(inst);
  }
  stats.poles = poles.length;
  console.info(`[tramWires] ${JSON.stringify(stats)}`);
  return { ...stats, segments: wires.length / 6 };
}
