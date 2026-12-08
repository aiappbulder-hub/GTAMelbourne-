// Melbourne's surveyed buildings (NYB1 data, js/melbourne-building-geodata.js), less those that would stand through a
// freeway's open deck, on its road or in its cutting (js/freeway-footprint.js): within 1.5 m of a way's edge (its barrier
// and a margin) a building is kept only under a viaduct, with its roof 0.5 m clear of the deck's underside.
import { polygonFreewayClearance } from './freeway-footprint.js';
const { REAL_BUILDINGS: ALL } = await import('./melbourne-building-geodata.js');
// Crown Melbourne: OSM gives the whole casino block the hotel tower's height (162 m); the podium is about 26 m, and
// js/crown-complex.js builds the tower and the facades on it
for (const b of ALL) if (b.height > 100 && Math.abs(b.cx + 925.3) < 4 && Math.abs(b.cz - 598.1) < 4) b.height = 26;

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

const CLEAR = ALL.filter((b) => !b.polygons.some((p) => polygonFreewayClearance(p.outer, 1.5) < b.height + 0.5));
const T0 = performance.now();
export const REAL_BUILDINGS = resolveOverlaps(CLEAR);
console.log('[overlaps]', CLEAR.length - REAL_BUILDINGS.length, 'dropped', Math.round(performance.now() - T0), 'ms');
