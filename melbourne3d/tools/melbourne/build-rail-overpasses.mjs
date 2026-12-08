// tools/melbourne/build-rail-overpasses.mjs: finds where the railway crosses over a street in the OpenStreetMap data
// (railway=rail on bridge=yes ways that cross a drivable road in GEO.roads) and writes js/rail-overpass-data.js, the
// rail bridges that js/rail-overpasses.js builds: Dudley St, Lloyd St and Radcliffe St in the North Melbourne / West
// Melbourne yards, the Flinders Street Viaduct over Spencer St, Kings Way, William St and Queens Bridge St, Jolimont
// Rd, Punt Rd (Richmond), and Footscray's (Napier, Nicholson, Victoria, Sims and Maribyrnong Sts, Dynon Rd, Francis
// St). Roads stay at grade (the engine draws traffic, trams and paint at fixed heights): the railway goes over them.
//
// Parallel tracks that cross the same street within a few metres of each other are one bridge (a "bundle"). Each
// bundle is written as a centreline sampled every STEP m (extended along the connected track past the bridge, for the
// approach embankments), the tracks' offsets from it, the deck's range along it, and for every sample whether the
// whole width of the formation there is clear of every road (with its footpaths), freeway and river: piers, abutments
// and embankments go only where it is.
//
// usage: node tools/melbourne/build-rail-overpasses.mjs   (after fetch-osm.mjs; GEO_DATA=<dir> for the tiles' folder)
// Data © OpenStreetMap contributors (ODbL).
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadOSM, wayPts, log } from './osm.mjs';

const JS = new URL('../../js/', import.meta.url);
const OUT = fileURLToPath(new URL('rail-overpass-data.js', JS));
const { GEO } = await import(new URL('melbourne-geodata.js', JS));
const { FREEWAYS } = await import(new URL('freeway-data.js', JS));
const STEP = 2; // centreline sample spacing (m)
const EXT = 70; // how far the centreline reaches past the bridge, along the track, for the approaches
const HALF_BED = 2.4; // the formation's half width past the outer tracks' centres
const FOOTPATH = 4.6; // GEO.frame.sidewalk: kept clear on both sides of every road
const BUNDLE_GAP = 14; // tracks crossing the same street closer than this are one bridge

const on = (v) => v && v !== 'no';
const { nodes, ways } = loadOSM();
const isRail = (t) => t.railway === 'rail' || t.railway === 'light_rail';
const len = (p) => { let L = 0; for (let i = 0; i + 1 < p.length; i++) L += Math.hypot(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]); return L; };
const inter = (a, b, c, d) => {
  const r = [b[0] - a[0], b[1] - a[1]], s = [d[0] - c[0], d[1] - c[1]];
  const den = r[0] * s[1] - r[1] * s[0];
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / den, u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / den;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return [a[0] + t * r[0], a[1] + t * r[1]];
};
const toPts = (f, stride = 2) => { const p = []; for (let i = 0; i < f.length; i += stride) p.push([f[i], f[i + 1]]); return p; };

// --- Obstacles: every road (half width + footpath), freeway, and water body ----------------------------------------------
const segs = []; // [ax, az, bx, bz, r]
for (const [, w, , , , f] of GEO.roads) { const p = toPts(f); for (let i = 0; i + 1 < p.length; i++) segs.push([...p[i], ...p[i + 1], w / 2 + FOOTPATH]); }
for (const [, , w, , f] of FREEWAYS.ways) { const p = toPts(f, 4); for (let i = 0; i + 1 < p.length; i++) segs.push([...p[i], ...p[i + 1], w / 2 + 1.5]); }
const CELL = 50, grid = new Map();
segs.forEach((s, k) => {
  const x0 = Math.floor((Math.min(s[0], s[2]) - s[4]) / CELL), x1 = Math.floor((Math.max(s[0], s[2]) + s[4]) / CELL);
  const z0 = Math.floor((Math.min(s[1], s[3]) - s[4]) / CELL), z1 = Math.floor((Math.max(s[1], s[3]) + s[4]) / CELL);
  for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) { const key = x * 100000 + z; (grid.get(key) || grid.set(key, []).get(key)).push(k); }
});
const segDist = (x, z, [ax, az, bx, bz]) => {
  const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
  return Math.hypot(x - ax - t * dx, z - az - t * dz);
};
const onRoad = (x, z) => (grid.get(Math.floor(x / CELL) * 100000 + Math.floor(z / CELL)) || []).some((k) => segDist(x, z, segs[k]) < segs[k][4]);
const waterRings = GEO.water.map((w) => toPts(w.rings[0]));
const pip = (x, z, r) => { let ins = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xa, za] = r[i], [xb, zb] = r[j]; if ((za > z) !== (zb > z) && x < ((xb - xa) * (z - za)) / (zb - za) + xa) ins = !ins; } return ins; };
const inWater = (x, z) => waterRings.some((r) => pip(x, z, r));
const blocked = (x, z) => onRoad(x, z) || inWater(x, z);

// --- The rail bridges over the game's streets ---------------------------------------------------------------------------
const roads = GEO.roads.map(([name, w, , , , f]) => ({ name, w, p: toPts(f) }));
const hits = []; // { way, road, x, z }
const railWays = [...ways.values()].filter((w) => w.tags && isRail(w.tags));
for (const w of railWays) {
  if (!on(w.tags.bridge) || on(w.tags.tunnel)) continue;
  const p = wayPts(w, nodes);
  for (const R of roads) for (let i = 0; i + 1 < p.length; i++) for (let j = 0; j + 1 < R.p.length; j++) {
    const h = inter(p[i], p[i + 1], R.p[j], R.p[j + 1]);
    if (h) hits.push({ way: w, p, road: R.name || '', x: h[0], z: h[1] });
  }
}
// bundles: union the ways whose crossings of one street are close, and whose directions agree
const parent = new Map();
const find = (a) => { while (parent.get(a) !== a) a = parent.get(a); return a; };
for (const h of hits) parent.set(h.way.id, h.way.id);
const dirOf = (p) => { const a = p[0], b = p[p.length - 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; };
for (const a of hits) for (const b of hits) {
  if (a.way === b.way || a.road !== b.road || Math.hypot(a.x - b.x, a.z - b.z) > BUNDLE_GAP) continue;
  const da = dirOf(a.p), db = dirOf(b.p);
  if (Math.abs(da[0] * db[0] + da[1] * db[1]) < Math.cos((20 * Math.PI) / 180)) continue;
  parent.set(find(a.way.id), find(b.way.id));
}
const groups = new Map();
for (const h of hits) { const r = find(h.way.id); (groups.get(r) || groups.set(r, { ways: new Map(), roads: new Set() }).get(r)).ways.set(h.way.id, h); groups.get(r).roads.add(h.road); }

// the track continued past a way's end: the connected rail ways, end to end, out to `reach` metres
const byNode = new Map();
for (const w of railWays) for (const id of [w.nodes[0], w.nodes[w.nodes.length - 1]]) (byNode.get(id) || byNode.set(id, []).get(id)).push(w);
function extend(way, atEnd, reach) {
  const out = [];
  let node = atEnd ? way.nodes[way.nodes.length - 1] : way.nodes[0], prev = way, got = 0;
  const seen = new Set([way.id]);
  while (got < reach) {
    const next = (byNode.get(node) || []).find((w) => w !== prev && !seen.has(w.id) && !on(w.tags.tunnel));
    if (!next) break;
    seen.add(next.id);
    let p = wayPts(next, nodes);
    if (next.nodes[0] !== node) p = p.reverse();
    for (let i = 1; i < p.length && got < reach; i++) {
      const L = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]), k = Math.min(1, (reach - got) / (L || 1));
      out.push([p[i - 1][0] + (p[i][0] - p[i - 1][0]) * k, p[i - 1][1] + (p[i][1] - p[i - 1][1]) * k]);
      got += L * k;
    }
    node = next.nodes[0] === node ? next.nodes[next.nodes.length - 1] : next.nodes[0];
    prev = next;
  }
  return out;
}
function resample(p, step) {
  const out = [p[0]];
  let carry = 0;
  for (let i = 0; i + 1 < p.length; i++) {
    const [ax, az] = p[i], [bx, bz] = p[i + 1], L = Math.hypot(bx - ax, bz - az);
    let t = step - carry;
    while (t <= L) { out.push([ax + ((bx - ax) * t) / L, az + ((bz - az) * t) / L]); t += step; }
    carry = L - (t - step);
  }
  return out;
}
// distance along a sampled line to the point nearest (x, z), and the signed offset (left of the direction of travel +)
function project(pts, x, z) {
  let best = Infinity, s = 0, o = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1], dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz) || 1;
    const t = Math.max(0, Math.min(L, ((x - ax) * dx + (z - az) * dz) / L));
    const px = ax + (dx * t) / L, pz = az + (dz * t) / L, d = Math.hypot(x - px, z - pz);
    if (d < best) { best = d; s = i * STEP + t; o = ((x - ax) * dz - (z - az) * dx) / L; }
  }
  return { s, o, d: best };
}

const bundles = [];
for (const g of groups.values()) {
  const members = [...g.ways.values()];
  // the reference track: the longest bridge way; the centreline is it continued EXT m both ways, resampled
  const ref = members.reduce((a, b) => (len(b.p) > len(a.p) ? b : a));
  const back = extend(ref.way, false, EXT).reverse(), fwd = extend(ref.way, true, EXT);
  let line = resample([...back, ...ref.p, ...fwd], STEP);
  // every track's offset from it, and the bridge ways' extent along it
  const offs = [];
  let s0 = Infinity, s1 = -Infinity;
  for (const m of members) {
    const mid = m.p[Math.floor(m.p.length / 2)];
    offs.push(project(line, (m.p[0][0] + m.p[m.p.length - 1][0] + mid[0] * 2) / 4, (m.p[0][1] + m.p[m.p.length - 1][1] + mid[1] * 2) / 4).o);
    for (const q of m.p) { const pr = project(line, q[0], q[1]); s0 = Math.min(s0, pr.s); s1 = Math.max(s1, pr.s); }
  }
  // shift the centreline to the middle of the tracks
  const shift = (Math.min(...offs) + Math.max(...offs)) / 2;
  const tracks = [...new Set(offs.map((o) => Math.round((o - shift) * 10) / 10))].sort((a, b) => a - b)
    .filter((o, i, a) => i === 0 || o - a[i - 1] > 2.5); // (two ways of one track: one track)
  line = line.map((q, i) => {
    const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1;
    return [q[0] + (dz / L) * shift, q[1] - (dx / L) * shift];
  });
  const half = (tracks[tracks.length - 1] - tracks[0]) / 2 + HALF_BED;
  // per sample: is the whole width clear?
  const clear = line.map((q, i) => {
    const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1;
    const nx = dz / L, nz = -dx / L;
    for (let t = -half - 1; t <= half + 1; t += 1) if (blocked(q[0] + nx * t, q[1] + nz * t)) return 0;
    return 1;
  });
  // the deck: the bridge ways' extent, widened to cover every blocked sample next to it
  let i0 = Math.max(0, Math.floor(s0 / STEP)), i1 = Math.min(line.length - 1, Math.ceil(s1 / STEP));
  while (i0 > 0 && !(clear[i0] && clear[i0 - 1])) i0--;
  while (i1 < line.length - 1 && !(clear[i1] && clear[i1 + 1])) i1++;
  // where the centreline crosses each carriageway: [x, z, the road's direction (unit x, z), its width]
  const cross = [];
  for (const R of roads) for (let j = 0; j + 1 < R.p.length; j++) for (let i = i0; i < i1; i++) {
    const h = inter(line[i], line[i + 1], R.p[j], R.p[j + 1]);
    if (!h) continue;
    const dx = R.p[j + 1][0] - R.p[j][0], dz = R.p[j + 1][1] - R.p[j][1], L = Math.hypot(dx, dz) || 1;
    cross.push([Math.round(h[0] * 10) / 10, Math.round(h[1] * 10) / 10, Math.round((dx / L) * 1000) / 1000, Math.round((dz / L) * 1000) / 1000, R.w]);
  }
  const name = [...g.roads].filter(Boolean).map((r) => r.replace(/\b(\w)(\w*)/g, (m, a, b) => a + b.toLowerCase())).join(' / ') || 'lane';
  const railName = members.map((m) => m.way.tags.name).find(Boolean) || '';
  bundles.push({ name, rail: railName, pts: line.flatMap(([x, z]) => [Math.round(x * 10) / 10, Math.round(z * 10) / 10]), tracks, deck: [i0, i1], clear: clear.join(''), cross });
  log(`${name} (${railName}): ${tracks.length} tracks, deck ${((i1 - i0) * STEP).toFixed(0)} m, ${line.length} samples`);
}
bundles.sort((a, b) => a.pts[0] - b.pts[0]);

const src = `// js/rail-overpass-data.js: GENERATED by tools/melbourne/build-rail-overpasses.mjs, do not edit by hand.
// The railway's bridges over the streets (js/rail-overpasses.js builds them). Each: the streets it crosses, the line's
// name, its centreline (flat [x, z, ...], one sample every ${STEP} m, reaching past the bridge for the approaches), the
// tracks' offsets from it (m, left of the direction of travel +), the deck's range (sample indices), per sample '1'
// where the whole formation is clear of roads, footpaths, freeways and water (piers and embankments may stand), and
// where the centreline crosses each carriageway under the deck ([x, z, road direction x, z, road width]).
// Source: OpenStreetMap (© OpenStreetMap contributors, ODbL).
export const RAIL_STEP = ${STEP};
export const RAIL_OVERPASSES = ${JSON.stringify(bundles)};
`;
fs.writeFileSync(OUT, src);
log(`wrote ${OUT}: ${bundles.length} rail bridges`);
