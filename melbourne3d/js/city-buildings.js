// Melbourne's surveyed buildings (NYB1 data, js/melbourne-building-geodata.js), less those that would stand through a
// freeway's open deck, on its road or in its cutting (js/freeway-footprint.js): within 1.5 m of a way's edge (its barrier
// and a margin) a building is kept only under a viaduct, with its roof 0.5 m clear of the deck's underside.
import { polygonFreewayClearance } from './freeway-footprint.js';
import { GEO } from './melbourne-geodata.js';
import { TRAM_TIMETABLE } from './tram-timetable.js';
const { REAL_BUILDINGS: ALL } = await import('./melbourne-building-geodata.js');
// Crown Melbourne: OSM gives the whole casino block the hotel tower's height (162 m); the podium is about 26 m, and
// js/crown-complex.js builds the tower and the facades on it
for (const b of ALL) if (b.height > 100 && Math.abs(b.cx + 925.3) < 4 && Math.abs(b.cz - 598.1) < 4) b.height = 26;
// The railway viaduct west of Flinders Street Station (js/flinders-viaduct.js) runs over the aquarium's low halls, which are given the
// height of its tower, and just past the corners of two towers at Spencer St: those lose the sliver that stands in the tracks
const nearB = (x, z) => ALL.filter((b) => Math.abs((b.minX + b.maxX) / 2 - x) < 3 && Math.abs((b.minZ + b.maxZ) / 2 - z) < 3);
for (const b of nearB(-863, 314)) b.height = Math.min(b.height, 5.4);
for (const [x, z, ax, az, bx, bz] of [[-1106, 281, -1105.4, 293, -1150.9, 269.1], [-1216, 297, -1204.8, 261.2, -1180.7, 282.5]]) for (const b of nearB(x, z)) {
  const side = (q) => (bx - ax) * (q.z - az) - (bz - az) * (q.x - ax); // (>= 0: the side that stays)
  for (const p of b.polygons) {
    const out = [];
    p.outer.forEach((a, i) => {
      const c = p.outer[(i + 1) % p.outer.length], sa = side(a), sc = side(c);
      if (sa >= 0) out.push(a);
      if ((sa >= 0) !== (sc >= 0)) out.push({ ...a, x: a.x + ((c.x - a.x) * sa) / (sa - sc), z: a.z + ((c.z - a.z) * sa) / (sa - sc) });
    });
    if (out.length > 2) p.outer = out;
  }
  const xs = b.polygons.flatMap((p) => p.outer.map((q) => q.x)), zs = b.polygons.flatMap((p) => p.outer.map((q) => q.z));
  b.minX = Math.min(...xs); b.maxX = Math.max(...xs); b.minZ = Math.min(...zs); b.maxZ = Math.max(...zs);
}

// Overlapping outlines. OSM maps some buildings twice (two outlines of the same block, ~100 pairs, several Docklands and
// CBD towers among them), and others overlap their neighbours by a sliver. Two buildings of the same height there have
// their roofs (and, for a duplicate, every wall) in the same plane, in different facade materials, and the depth buffer
// shows one or the other from frame to frame: the building flickers. A building lying mostly (70%) inside another of
// about its height is a duplicate and is dropped; where two of the same height only overlap, the smaller one is raised
// 0.4 m so its roof is clear of the other's.
const insideAny = (b, x, z) => b.polygons.some((p) => {
  let c = false;
  const r = p.outer;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i].z > z) !== (r[j].z > z) && x < ((r[j].x - r[i].x) * (z - r[i].z)) / (r[j].z - r[i].z) + r[i].x) c = !c;
  return c;
});
const area = (b) => (b.maxX - b.minX) * (b.maxZ - b.minZ);
function resolveOverlaps(list) {
  const C = 60, grid = new Map(), drop = new Set();
  list.forEach((b, i) => {
    for (let x = Math.floor(b.minX / C); x <= Math.floor(b.maxX / C); x++) for (let z = Math.floor(b.minZ / C); z <= Math.floor(b.maxZ / C); z++) {
      const k = x * 65536 + z;
      (grid.get(k) || grid.set(k, []).get(k)).push(i);
    }
  });
  const N = 8; // an 8 x 8 grid of samples over the smaller one's box, kept if inside it (worked out once a building)
  const cache = new Map();
  const samples = (b) => {
    let P = cache.get(b);
    if (P) return P;
    P = [];
    for (let u = 0.5; u < N; u++) for (let v = 0.5; v < N; v++) {
      const px = b.minX + ((b.maxX - b.minX) * u) / N, pz = b.minZ + ((b.maxZ - b.minZ) * v) / N;
      if (insideAny(b, px, pz)) P.push(px, pz);
    }
    cache.set(b, P);
    return P;
  };
  const seen = new Int32Array(list.length).fill(-1); // (seen[j] === i: pair (i, j) done)
  list.forEach((a, i) => {
    for (let x = Math.floor(a.minX / C); x <= Math.floor(a.maxX / C); x++) for (let z = Math.floor(a.minZ / C); z <= Math.floor(a.maxZ / C); z++) {
      for (const j of grid.get(x * 65536 + z) || []) {
        if (j <= i || seen[j] === i) continue;
        seen[j] = i;
        const b = list[j];
        if (a.maxX <= b.minX || b.maxX <= a.minX || a.maxZ <= b.minZ || b.maxZ <= a.minZ) continue;
        if (Math.abs(a.height - b.height) > 1.5 || drop.has(i) || drop.has(j)) continue;
        const [s, l] = area(a) <= area(b) ? [a, b] : [b, a];
        const P = samples(s);
        let both = 0;
        for (let k = 0; k < P.length; k += 2) if (P[k] > l.minX && P[k] < l.maxX && P[k + 1] > l.minZ && P[k + 1] < l.maxZ && insideAny(l, P[k], P[k + 1])) both++;
        if (!both) continue;
        if (both >= 0.35 * P.length) drop.add(s === a ? i : j); // (0.35 of the coordinates: 70% of the points)
        else if (Math.abs(a.height - b.height) < 0.5) s.height += 0.4;
      }
    }
  });
  return list.filter((_, i) => !drop.has(i));
}

// Walls: two buildings whose outlines overlap can also have walls facing the same way in all but the same plane (a tower and its podium,
// neighbours mapped a few centimetres into each other), whatever their heights. Where the planes cross, the two facades cut through each
// other in a jagged line that crawls as the camera moves. The smaller building's wall is set back, to 0.3 m behind the other's.
const WALL_GAP = 0.3, WALL_NEAR = 0.28;
export function separateWalls(list, fix = true) {
  const C = 60, grid = new Map(), edges = new Map();
  let moved = 0;
  list.forEach((b, i) => {
    for (let x = Math.floor((b.minX - 0.5) / C); x <= Math.floor((b.maxX + 0.5) / C); x++) for (let z = Math.floor((b.minZ - 0.5) / C); z <= Math.floor((b.maxZ + 0.5) / C); z++) {
      const k = x * 65536 + z;
      (grid.get(k) || grid.set(k, []).get(k)).push(i);
    }
  });
  // the outer walls: ends, and the outward side (+1 or -1 of the edge's right-hand normal)
  const wallsOf = (b) => {
    let E = edges.get(b);
    if (E) return E;
    E = [];
    for (const p of b.polygons) {
      const r = p.outer;
      let A = 0;
      for (let i = 0, j = r.length - 1; i < r.length; j = i++) A += r[j].x * r[i].z - r[i].x * r[j].z;
      for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i] !== r[j]) E.push({ a: r[j], b: r[i], s: A > 0 ? 1 : -1 });
    }
    edges.set(b, E);
    return E;
  };
  const line = (e) => { const dx = e.b.x - e.a.x, dz = e.b.z - e.a.z, l = Math.hypot(dx, dz); return l < 1.5 ? null : { l, dx: dx / l, dz: dz / l, nx: (dz / l) * e.s, nz: (-dx / l) * e.s }; };
  const seen = new Int32Array(list.length).fill(-1);
  list.forEach((a, i) => {
    for (let x = Math.floor(a.minX / C); x <= Math.floor(a.maxX / C); x++) for (let z = Math.floor(a.minZ / C); z <= Math.floor(a.maxZ / C); z++) {
      for (const j of grid.get(x * 65536 + z) || []) {
        if (j <= i || seen[j] === i) continue;
        seen[j] = i;
        const b = list[j];
        if (a.maxX + 0.3 <= b.minX || b.maxX + 0.3 <= a.minX || a.maxZ + 0.3 <= b.minZ || b.maxZ + 0.3 <= a.minZ) continue;
        const [s, l] = area(a) <= area(b) ? [a, b] : [b, a];
        for (const big of wallsOf(l)) {
          const L = line(big);
          if (!L) continue;
          for (const e of wallsOf(s)) {
            const M = line(e);
            if (!M || M.nx * L.nx + M.nz * L.nz < 0.985) continue;
            // the small wall's ends along the big one, and how far they stand out of it; only the run they share counts
            const ta = (e.a.x - big.a.x) * L.dx + (e.a.z - big.a.z) * L.dz, tb = (e.b.x - big.a.x) * L.dx + (e.b.z - big.a.z) * L.dz;
            const oa = (e.a.x - big.a.x) * L.nx + (e.a.z - big.a.z) * L.nz, ob = (e.b.x - big.a.x) * L.nx + (e.b.z - big.a.z) * L.nz;
            const t0 = Math.max(0, Math.min(ta, tb)), t1 = Math.min(L.l, Math.max(ta, tb));
            if (t1 - t0 < 0.8) continue;
            const at = (t) => oa + ((ob - oa) * (t - ta)) / (tb - ta), o0 = at(t0), o1 = at(t1);
            if (Math.min(o0, o1) > WALL_NEAR || Math.max(o0, o1) < -WALL_NEAR + 1e-6) continue;
            const back = Math.max(o0, o1) + WALL_GAP;
            if (back > 1.6) continue; // (really standing out: a bay, not a clash)
            moved++;
            if (!fix) continue;
            for (const q of [e.a, e.b]) { q.x -= L.nx * back; q.z -= L.nz * back; }
          }
        }
      }
    }
  });
  return moved;
}

// Tram stop shelters and kiosks: OSM tags some as buildings, which stood as 7 m towers with windows in the middle of tram
// roads. Dropped (walls and colliders): a footprint of 15 m2 or less within 12 m of a real tram stop or 4.2 m of a tram track,
// or one up to 60 m2 that is both within 8 m of a stop and 3 m of a track. Anything bigger is kept as a building.
const STOPS = Object.values(TRAM_TIMETABLE).flatMap((t) => t.stops);
const footprint = (b) => b.polygons.reduce((sum, p) => sum + Math.abs(p.outer.reduce((a, q, i) => { const n = p.outer[(i + 1) % p.outer.length]; return a + q.x * n.z - n.x * q.z; }, 0)) / 2, 0);
function isTramShelter(b) {
  if (b.height > 8 || b.maxX - b.minX > 16 || b.maxZ - b.minZ > 16) return false;
  const m2 = footprint(b);
  if (m2 > 60) return false;
  const pts = b.polygons.flatMap((p) => p.outer.flatMap((q, i) => { const n = p.outer[(i + 1) % p.outer.length]; return [q, { x: (q.x + n.x) / 2, z: (q.z + n.z) / 2 }]; }));
  const nearStop = (r) => STOPS.some(([, x, z]) => pts.some((q) => Math.hypot(q.x - x, q.z - z) <= r));
  const nearTrack = (r) => GEO.tramTracks.some((t) => {
    for (let i = 0; i + 3 < t.length; i += 2) {
      const ax = t[i], az = t[i + 1], dx = t[i + 2] - ax, dz = t[i + 3] - az;
      if (pts.some((q) => { const k = Math.max(0, Math.min(1, ((q.x - ax) * dx + (q.z - az) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(q.x - ax - dx * k, q.z - az - dz * k) <= r; })) return true;
    }
    return false;
  });
  return m2 <= 15 ? nearStop(12) || nearTrack(4.2) : nearStop(8) && nearTrack(3);
}
const SHELTERS = ALL.filter(isTramShelter);
console.log('[kiosks]', SHELTERS.length, 'tram stop shelters left out:', SHELTERS.map((b) => `${b.cx},${b.cz}`).join(' '));
const SHELTER = new Set(SHELTERS);

// Lone tiny towers: a footprint of 15 m2 or less, under 12 m, with no other building within 3 m, is a booth, box or pylon
// that stood as a windowed tower (the stone ones along the Southbank river path). Dropped, with its collider. The one at
// St Vincent's Plaza (24 m2, 11 m) is named.
const segDist = (q, a, c) => { const dx = c.x - a.x, dz = c.z - a.z, k = Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.z - a.z) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(q.x - a.x - dx * k, q.z - a.z - dz * k); };
const within = (a, b, d) => [[a, b], [b, a]].some(([u, v]) => u.polygons.some((p) => p.outer.some((q) => insideAny(v, q.x, q.z) || v.polygons.some((o) => o.outer.some((s, i) => segDist(q, s, o.outer[(i + 1) % o.outer.length]) <= d)))));
const isLoneTiny = (b) => b.height < 12 && b.maxX - b.minX < 12 && b.maxZ - b.minZ < 12 && footprint(b) <= 15
  && !ALL.some((o) => o !== b && o.minX < b.maxX + 3 && o.maxX > b.minX - 3 && o.minZ < b.maxZ + 3 && o.maxZ > b.minZ - 3 && !SHELTER.has(o) && within(b, o, 3));
const LONE = ALL.filter((b) => !SHELTER.has(b) && ((Math.abs(b.cx - 1073.25) < 1 && Math.abs(b.cz + 467.75) < 1) || isLoneTiny(b)));
console.log('[kiosks]', LONE.length, 'lone tiny towers left out:', LONE.map((b) => `${b.cx},${b.cz}`).join(' '));
for (const b of LONE) SHELTER.add(b);

const CLEAR = ALL.filter((b) => !SHELTER.has(b) && !b.polygons.some((p) => polygonFreewayClearance(p.outer, 1.5) < b.height + 0.5));
const T0 = performance.now();
export const REAL_BUILDINGS = resolveOverlaps(CLEAR);
let walls = separateWalls(REAL_BUILDINGS);
walls += separateWalls(REAL_BUILDINGS); // (a wall set back may now meet a third building's)
console.log('[overlaps]', CLEAR.length - REAL_BUILDINGS.length, 'dropped,', walls, 'walls set back,', Math.round(performance.now() - T0), 'ms');
