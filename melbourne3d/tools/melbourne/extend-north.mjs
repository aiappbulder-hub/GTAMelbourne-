// tools/melbourne/extend-north.mjs: adds Parkville, Royal Park and the zoo's land north of the first map to
// js/melbourne-geodata.js, js/melbourne-building-geodata.* and js/melbourne-tree-geodata.*, leaving what is there as it is
// (build-geodata.mjs over the whole box would move every block and road the hand-made places were fitted to).
//
// The new land is the box below, north of the old edge (lat -37.800). Roads already in the map (OSM ways were kept whole,
// so they ran on past the edge) are recognised by where they lie; the graph is joined at shared nodes; blocks that were cut
// off at the edge are traced again whole and take the place of the old ones. Run once on a map without it.
//
// usage: node tools/melbourne/fetch-osm.mjs 144.935 -37.802 144.970 -37.777   (OSM_TILES=<dir>/osm-tiles)
//        GEO_DATA=<dir>/ node tools/melbourne/extend-north.mjs
// Data © OpenStreetMap contributors (ODbL).
import fs from 'node:fs';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { loadOSM, wayPts, relationRings, toWorld, toLonLat, log } from './osm.mjs';
import { ringArea, bbox, rdp, rdpRing, Raster } from '../geo-geometry.mjs';
import { makeBlocks } from './blocks.mjs';

const js = (f) => fileURLToPath(new URL(`../../js/${f}`, import.meta.url));
const { GEO } = await import(js('melbourne-geodata.js'));
if (GEO.north) { console.log('this map has the north already'); process.exit(1); }
const W = 144.9425, E = 144.9665, OLD_N = -37.800, N = -37.7785, SIDEWALK = GEO.frame.sidewalk;
const q = (v) => Math.round(v * 10) / 10;
const flat = (pts) => pts.flatMap(([x, z]) => [q(x), q(z)]);
const pairs = (f) => { const o = []; for (let i = 0; i < f.length; i += 2) o.push([f[i], f[i + 1]]); return o; };
const inRing = ([x, z], r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [a, b] = r[i], [d, e] = r[j]; if ((b > z) !== (e > z) && x < ((d - a) * (z - b)) / (e - b) + a) c = !c; } return c; };
const { nodes, ways, relations, taggedNodes } = loadOSM();
const ringsOf = (e) => (e.type === 'way' ? (e.nodes[0] === e.nodes[e.nodes.length - 1] ? [wayPts(e, nodes)] : []) : relationRings(e, ways, nodes).outer);
const all = () => [...ways.values(), ...relations.values()];

// --- the edge of the map, with the new box standing on it
const old = pairs(GEO.bounds); // NW, NE, SE, SW
const box = [toWorld(W, OLD_N), toWorld(W, N), toWorld(E, N), toWorld(E, OLD_N)];
const bounds = [old[0], ...box, ...old.slice(1)];
const inNew = (p) => inRing(p, box);
const north = (p) => toLonLat(p[0], p[1])[1] > OLD_N;

// --- streets (as build-geodata.mjs)
const DRIVABLE = new Set(['trunk', 'trunk_link', 'primary', 'primary_link', 'secondary', 'secondary_link', 'tertiary', 'tertiary_link', 'unclassified', 'residential', 'living_street', 'busway']);
const DEFAULT_W = { trunk: 14, trunk_link: 7, primary: 14, primary_link: 7, secondary: 12, secondary_link: 7, tertiary: 11, tertiary_link: 7, unclassified: 8, residential: 8, living_street: 6, busway: 7 };
const num = (v) => { const m = /^\s*([0-9.]+)/.exec(v || ''); return m ? parseFloat(m[1]) : NaN; };
const streets = [];
for (const w of ways.values()) {
  const t = w.tags || {}, cls = t.highway;
  if (!DRIVABLE.has(cls) || t.area === 'yes' || t.access === 'no' || (t.tunnel && t.tunnel !== 'no')) continue;
  const pts = wayPts(w, nodes);
  if (pts.length < 2 || !pts.some(inNew)) continue;
  const ow = t.oneway === 'yes' || t.oneway === '1' || t.oneway === '-1' || t.junction === 'roundabout', dir = t.oneway === '-1' ? -1 : ow ? 1 : 0;
  const tw = num(t.width), lanes = num(t.lanes);
  const width = tw > 3 && tw < 60 ? tw : lanes > 0 ? lanes * 3.3 + (ow ? 1.5 : 2.5) : (DEFAULT_W[cls] || 8) * (ow && !/link/.test(cls) ? 0.65 : 1);
  streets.push({ name: (t.name || t.ref || '').toUpperCase(), w: width, lanes: lanes || 0, dir, hw: cls.startsWith('trunk') ? 1 : 0, nodes: w.nodes.filter((id) => nodes.has(id)), pts });
}

// segments of the old network, to tell what is there already
const CELL = 40, seg = new Map();
const addSeg = (a, b) => { for (let i = Math.floor(Math.min(a[0], b[0]) / CELL) - 1; i <= Math.floor(Math.max(a[0], b[0]) / CELL) + 1; i++) for (let j = Math.floor(Math.min(a[1], b[1]) / CELL) - 1; j <= Math.floor(Math.max(a[1], b[1]) / CELL) + 1; j++) { const k = `${i},${j}`; (seg.get(k) || seg.set(k, []).get(k)).push([a, b]); } };
const near = ([x, z], [ux, uz], d) => (seg.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`) || []).some(([a, b]) => {
  const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1e-9, t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (L * L)));
  return Math.hypot(a[0] + t * dx - x, a[1] + t * dz - z) < d && Math.abs((dx * ux + dz * uz) / L) > 0.9;
});
const covered = (pts) => { // is this line mostly on top of the old network?
  let n = 0, hit = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [a, b] = [pts[i], pts[i + 1]], L = Math.hypot(b[0] - a[0], b[1] - a[1]), k = Math.max(1, Math.ceil(L / 6));
    if (L < 0.2) continue;
    for (let s = 0; s < k; s++) { const t = (s + 0.5) / k; n++; if (near([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], [(b[0] - a[0]) / L, (b[1] - a[1]) / L], 1.6)) hit++; }
  }
  return n > 0 && hit / n > 0.6;
};
for (const r of GEO.roads) { const p = pairs(r[5]); for (let i = 0; i + 1 < p.length; i++) addSeg(p[i], p[i + 1]); }
const roads = streets.filter((s) => !covered(s.pts)).map((s) => [s.name, q(s.w), s.dir > 0 ? 'FT' : s.dir < 0 ? 'TF' : 'TW', s.lanes, s.hw, flat(rdp(s.pts, 0.8))]);
log(`${streets.length} streets reach the north, ${roads.length} of them new`);

// --- the road graph: old links that run into the north are dropped and theirs and the new ones built again, split where new
// streets meet them
const G = GEO.roadGraph, gn = pairs(G.nodes), names = G.names.slice();
const linkPts = (l) => [gn[l[0]], ...pairs(l[6] || []), gn[l[1]]];
seg.clear();
const free = [];
G.links.forEach((l, i) => { const p = linkPts(l); if (p.some((v) => inNew(v) || (north(v) && inNew([v[0], v[1]])))) free.push(i); else for (let k = 0; k + 1 < p.length; k++) addSeg(p[k], p[k + 1]); });
const nodeAt = new Map(gn.map((p, i) => [`${Math.round(p[0])},${Math.round(p[1])}`, i]));
const outNodes = G.nodes.slice(), idOf = new Map();
const idx = (id) => {
  if (idOf.has(id)) return idOf.get(id);
  const [x, z] = toWorld(...nodes.get(id));
  let hit = -1;
  for (let a = -1; a <= 1 && hit < 0; a++) for (let b = -1; b <= 1; b++) { const i = nodeAt.get(`${Math.round(x) + a},${Math.round(z) + b}`); if (i !== undefined && Math.hypot(gn[i][0] - x, gn[i][1] - z) < 0.7) { hit = i; break; } }
  if (hit < 0) { hit = outNodes.length / 2; outNodes.push(q(x), q(z)); }
  idOf.set(id, hit);
  return hit;
};
const use = new Map();
for (const s of streets) s.nodes.forEach((id, i) => use.set(id, (use.get(id) || 0) + (i === 0 || i === s.nodes.length - 1 ? 2 : 1)));
const fresh = [];
let kept = 0;
for (const s of streets) {
  let start = 0;
  for (let i = 1; i < s.nodes.length; i++) {
    const here = toWorld(...nodes.get(s.nodes[i]));
    const known = !inNew(here) && nodeAt.has(`${Math.round(here[0])},${Math.round(here[1])}`);
    if (i < s.nodes.length - 1 && use.get(s.nodes[i]) < 2 && !known) continue;
    const line = s.nodes.slice(start, i + 1).map((id) => toWorld(...nodes.get(id)));
    if (s.nodes[start] !== s.nodes[i]) {
      if (covered(line)) kept++;
      else {
        let ni = names.indexOf(s.name); if (ni < 0) { ni = names.length; names.push(s.name); }
        fresh.push([idx(s.nodes[start]), idx(s.nodes[i]), ni, q(s.w), s.lanes, s.dir, flat(rdp(line, 0.4).slice(1, -1))]);
      }
    }
    start = i;
  }
}
const links = G.links.slice();
free.forEach((slot, k) => { links[slot] = fresh[k] || null; });
fresh.slice(free.length).forEach((l) => links.push(l));
const roadGraph = { nodes: outNodes, links: links.filter(Boolean), names };
log(`graph: ${free.length} links taken up, ${fresh.length} laid, ${kept} left as they were; ${outNodes.length / 2 - gn.length} new nodes`);
{ // one piece? (union-find over the links)
  const up = Array.from({ length: outNodes.length / 2 }, (_, i) => i), find = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  for (const [a, b] of roadGraph.links) up[find(a)] = find(b);
  const size = new Map(); for (const l of roadGraph.links) size.set(find(l[0]), (size.get(find(l[0])) || 0) + 1);
  const main = [...size].sort((a, b) => b[1] - a[1])[0][0];
  log(`links in the north not joined to the city: ${fresh.filter((l) => find(l[0]) !== main).length}`);
}

// --- parks
const PARK = (t) => t.leisure === 'park' || t.leisure === 'garden' || t.landuse === 'recreation_ground' || t.leisure === 'nature_reserve' || t.leisure === 'pitch' || t.leisure === 'golf_course' || (t.landuse === 'grass' && t.name);
const zoo = all().find((e) => e.tags?.tourism === 'zoo'), zooRing = ringsOf(zoo)[0];
const mid = (r) => { const b = bbox(r); return [(b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2]; };
const parks = [];
for (const e of all()) {
  const t = e.tags || {};
  if (!PARK(t) || (e.type === 'relation' && t.type !== 'multipolygon')) continue;
  const rings = ringsOf(e).filter((r) => Math.abs(ringArea(r)) > 300 && r.some(inNew) && !inRing(mid(r), zooRing));
  if (!rings.length || GEO.parks.some((p) => p.name && p.name === t.name)) continue;
  if (t.leisure === 'pitch' && Math.abs(ringArea(rings[0])) < 4000) continue; // (tennis courts and nets)
  parks.push({ name: t.name || '', cat: t.leisure || t.landuse, acres: q(rings.reduce((a, r) => a + Math.abs(ringArea(r)), 0) / 4046.86), rings });
}
parks.push({ name: 'Melbourne Zoo', cat: 'park', acres: q(Math.abs(ringArea(zooRing)) / 4046.86), rings: [zooRing] });
log(`parks: ${parks.map((p) => `${p.name || p.cat} ${p.acres}`).join(', ')}`);

// --- blocks: the new land, and the old blocks the edge cut through
const inset = (() => { // 60 m in from the outer edges, as the rest of the map
  const [a, b, c, d] = box, u = [(c[0] - b[0]), (c[1] - b[1])], L = Math.hypot(...u), e = [u[0] / L * 60, u[1] / L * 60], v = [(a[0] - b[0]), (a[1] - b[1])], M = Math.hypot(...v), s = [v[0] / M * 60, v[1] / M * 60];
  return [[a[0] + e[0] + 2 * s[0], a[1] + e[1] + 2 * s[1]], [b[0] + e[0] + s[0], b[1] + e[1] + s[1]], [c[0] - e[0] + s[0], c[1] - e[1] + s[1]], [d[0] - e[0] + 2 * s[0], d[1] - e[1] + 2 * s[1]]];
})();
const blockRing = GEO.blocks.map((b) => pairs(b[0]));
const cutOff = blockRing.map((r, i) => i).filter((i) => blockRing[i].some((p) => inRing(p, inset)));
const rb = bbox([...box, ...cutOff.flatMap((i) => blockRing[i])]);
const land = new Raster(rb.x0 - 4, rb.z0 - 4, rb.x1 + 4, rb.z1 + 4, 1);
land.fillRing(inset, 1);
for (const i of cutOff) land.fillRing(blockRing[i], 1);
// what stands beside them stays out
blockRing.forEach((r, i) => { if (!cutOff.includes(i) && r.some((p) => p[0] > rb.x0 && p[0] < rb.x1 && p[1] > rb.z0 && p[1] < rb.z1)) land.fillRing(r, 0); });
const cut = [];
const stamp = (pts, r) => { for (let i = 0; i + 1 < pts.length; i++) cut.push({ x0: pts[i][0], z0: pts[i][1], x1: pts[i + 1][0], z1: pts[i + 1][1], r }); };
for (const r of [...GEO.roads, ...roads]) { const p = pairs(r[5]); if (p.some((v) => v[0] > rb.x0 - 50 && v[0] < rb.x1 + 50 && v[1] > rb.z0 - 50 && v[1] < rb.z1 + 50)) stamp(p, r[1] / 2); }
const tracks = [];
for (const w of ways.values()) { const t = w.tags || {}; if (t.railway === 'tram') { const p = wayPts(w, nodes); if (p.some(inNew)) { stamp(p, 3.5); tracks.push(rdp(p, 0.3)); } } }
const made = makeBlocks({ land, roads: cut, sidewalk: SIDEWALK, log });
const allParks = [...parks, ...GEO.parks.map((p) => ({ ...p, rings: p.rings.map(pairs) }))].map((p) => ({ ...p, bb: bbox(p.rings.flat()) }));
const roofs = all().filter((e) => e.type === 'way' && e.tags?.building).map((e) => { const p = wayPts(e, nodes); return { c: mid(p), a: Math.abs(ringArea(p)) }; });
for (const b of made) {
  const bx = bbox(b.poly), hits = new Map(); let tot = 0;
  for (let z = bx.z0 + 2; z < bx.z1; z += 4) for (let x = bx.x0 + 2; x < bx.x1; x += 4) if (inRing([x, z], b.poly)) { tot++; const p = allParks.find((o) => o.bb.x0 < x && o.bb.x1 > x && o.bb.z0 < z && o.bb.z1 > z && o.rings.some((r) => inRing([x, z], r))); if (p) hits.set(p, (hits.get(p) || 0) + 1); }
  let best = null, bn = 0, sum = 0; for (const [p, n] of hits) { sum += n; if (n > bn) { bn = n; best = p; } }
  b.park = tot ? Math.round((sum / tot) * 100) / 100 : 0; b.parkName = best && b.park > 0.3 ? best.name : '';
  // Royal Park is mapped by its ovals and gardens only (and the cemetery as neither): a big block with hardly a building is open ground
  if (b.area > 50000 && b.park < 0.6) {
    const c = mid(b.poly), built = roofs.reduce((a, r) => (inRing(r.c, b.poly) ? a + r.a : a), 0);
    if (built / b.area < 0.14) { b.park = 0.9; b.parkName = c[0] > 500 ? 'Melbourne General Cemetery' : 'Royal Park'; parks.push({ name: b.parkName, cat: 'park', acres: q(b.area / 4046.86), rings: [[...b.poly, b.poly[0]]] }); }
  }
}
const pack = (b) => [flat(b.poly), b.rects.map((r) => r.map(q)), b.park, b.parkName, b.rect ? 1 : 0, b.frames ? b.frames.map(([th, px, pz, rs]) => [Math.round(th * 1e4) / 1e4, q(px), q(pz), rs.map((r) => r.map(q))]) : 0];
const blocks = GEO.blocks.slice(), left = new Set(made);
for (const i of cutOff) { // the same place in the list (blocks are known by it)
  const c = mid(blockRing[i]), m = [...left].find((b) => inRing(c, b.poly)) || [...left].find((b) => blockRing[i].some((p) => inRing(p, b.poly)));
  if (m) { blocks[i] = pack(m); left.delete(m); } else blocks[i] = null;
}
for (const b of left) if (b.area > 12) blocks.push(pack(b));
for (let i = 0; i < blocks.length; i++) if (!blocks[i]) blocks[i] = blocks.pop() ?? null;
log(`blocks: ${cutOff.length} at the old edge traced again, ${blocks.length - GEO.blocks.length} new, ${made.filter((b) => b.park > 0.5).length} parks`);

// --- trams: the tracks, and the routes carried on along them to the new edge
const oldTracks = new Set((GEO.tramTracks || []).map((t) => `${Math.round(t[0])},${Math.round(t[1])},${t.length}`));
const newTracks = tracks.map(flat).filter((t) => !oldTracks.has(`${Math.round(t[0])},${Math.round(t[1])},${t.length}`));
log(`tram track: ${newTracks.length} new pieces`);

// --- buildings: outlines in the north, off the zoo's land, that the map does not have
const { REAL_BUILDINGS } = await (async () => {
  const g = globalThis.fetch; globalThis.fetch = async (u) => (String(u).startsWith('file:') ? new Response(fs.readFileSync(fileURLToPath(u))) : g(u));
  return import(js('melbourne-building-geodata.js'));
})();
const have = new Map();
for (const b of REAL_BUILDINGS) { const k = `${Math.floor(b.cx / 60)},${Math.floor(b.cz / 60)}`; (have.get(k) || have.set(k, []).get(k)).push(b); }
const SKIP = new Set(['roof', 'carport', 'canopy', 'shelter', 'no', 'bridge', 'construction', 'ruins', 'collapsed', 'kiosk', 'toilets', 'grandstand']);
const FLOOR = { house: 6.5, terrace: 8, garage: 3, garages: 3, shed: 3.5, hut: 3, service: 4, residential: 7, apartments: 12, commercial: 10, retail: 7, office: 14, hospital: 22, university: 13, school: 8, church: 12 };
const tagH = (t) => { const h = num(t.height), l = num(t['building:levels']); return h > 0 ? h : l > 0 ? l * 3.2 + 1 : 0; };
const quant = (r, sign) => {
  if (r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1]) r = r.slice(0, -1);
  if (r.length < 3) return null;
  const s = rdpRing(r, 0.3), o = [];
  for (const [x, z] of s) { const p = [Math.round(x * 2) / 2, Math.round(z * 2) / 2], l = o[o.length - 1]; if (!l || l[0] !== p[0] || l[1] !== p[1]) o.push(p); }
  if (o.length < 3 || Math.abs(ringArea(o)) < 2) return null;
  let a = 0; for (let i = 0, j = o.length - 1; i < o.length; j = i++) a += o[j][0] * o[i][1] - o[i][0] * o[j][1];
  return Math.sign(a) === sign ? o : o.reverse();
};
const added = [];
for (const e of all()) {
  const t = e.tags || {};
  if (!t.building || SKIP.has(t.building) || (e.type === 'relation' && t.type !== 'multipolygon')) continue;
  const outer = ringsOf(e).filter((r) => r.length > 3), inner = e.type === 'relation' ? relationRings(e, ways, nodes).inner : [];
  if (!outer.length) continue;
  const c = mid(outer[0]), area = outer.reduce((a, r) => a + Math.abs(ringArea(r)), 0);
  if (!inNew(c) || inRing(c, zooRing) || area < 12) continue;
  let dup = false;
  for (let i = -1; i <= 1 && !dup; i++) for (let j = -1; j <= 1; j++) if ((have.get(`${Math.floor(c[0] / 60) + i},${Math.floor(c[1] / 60) + j}`) || []).some((b) => b.polygons.some((p) => inRing(c, p.outer.map((v) => [v.x, v.z]))))) dup = true;
  if (dup) continue;
  added.push({ tags: t, outer, inner, c, area, h: tagH(t) });
}
for (const b of added) { // no height given: like the buildings round it, held down for small lots
  if (b.h) continue;
  const nb = added.filter((o) => o.h && !o.est && Math.hypot(o.c[0] - b.c[0], o.c[1] - b.c[1]) < 90).map((o) => o.h).sort((p, r) => p - r);
  b.est = true;
  b.h = Math.max(FLOOR[b.tags.building] || 5, Math.min(nb.length > 2 ? nb[nb.length >> 1] : FLOOR[b.tags.building] || 7.5, 4 + Math.sqrt(b.area) * 0.9));
}
const list = REAL_BUILDINGS.map((b) => ({ height: b.height, year: b.year, polygons: b.polygons.map((p) => [p.outer.map((v) => [v.x, v.z]), ...p.holes.map((h) => h.map((v) => [v.x, v.z]))]) }));
const before = list.length;
for (const b of added) {
  const polygons = b.outer.map((o) => { const r = quant(o, 1); return r && [r, ...b.inner.filter((h) => inRing(mid(h), o)).map((h) => quant(h, -1)).filter(Boolean)]; }).filter(Boolean);
  const y = num(b.tags.start_date);
  if (polygons.length) list.push({ height: Math.max(1, Math.round(b.h)), year: y >= 1800 && y <= 2100 ? Math.round(y / 10) * 10 : 0, polygons });
}
log(`buildings: ${list.length - before} added (${added.filter((b) => !b.est).length} with tagged heights) to ${before}`);
const uint = (a, v) => { while (v > 127) { a.push((v & 127) | 128); v >>>= 7; } a.push(v); }, sint = (a, v) => uint(a, v >= 0 ? v * 2 : -v * 2 - 1);
const writePack = (magic, base, raw, digestLine) => {
  const gz = zlib.gzipSync(raw, { level: 9 }); gz.writeUInt32LE(0, 4);
  fs.writeFileSync(js(`${base}.bin.gz`), gz);
  const src = fs.readFileSync(js(`${base}.js`), 'utf8');
  fs.writeFileSync(js(`${base}.js`), src.replace(/Data SHA-256: \w+/, `Data SHA-256: ${crypto.createHash('sha256').update(raw).digest('hex')}`).replace(...digestLine));
};
const packed = (magic, head, ...streams) => { const h = Buffer.alloc(12); h.write(magic, 0, 'latin1'); head.forEach((v, i) => h.writeUInt32LE(v, 4 + i * 4)); return Buffer.concat([h, ...streams.map((s) => Buffer.from(s))]); };
{
  const meta = [], xs = [], zs = []; let px = 0, pz = 0;
  uint(meta, list.length);
  for (const b of list) {
    uint(meta, b.height); uint(meta, b.year ? b.year / 10 - 159 : 0); uint(meta, b.polygons.length);
    for (const poly of b.polygons) { uint(meta, poly.length); for (const ring of poly) { uint(meta, ring.length); for (const [x, z] of ring) { const X = Math.round(x * 2), Z = Math.round(z * 2); sint(xs, X - px); sint(zs, Z - pz); px = X; pz = Z; } } }
  }
  writePack('NYB1', 'melbourne-building-geodata', packed('NYB1', [meta.length, xs.length], meta, xs, zs), [/\/\/ [\d,]+ buildings/, `// ${list.length.toLocaleString('en')} buildings`]);
}

// --- trees
const { REAL_TREES } = await import(js('melbourne-tree-geodata.js'));
const pts = [], seen = new Set();
const addTree = (x, z) => { const X = Math.round(x * 2), Z = Math.round(z * 2), k = `${X},${Z}`; if (!seen.has(k)) { seen.add(k); pts.push([X, Z]); } };
for (let i = 0; i < REAL_TREES.length; i += 2) addTree(REAL_TREES[i], REAL_TREES[i + 1]);
const t0 = pts.length;
for (const n of taggedNodes.values()) if (n.tags.natural === 'tree') { const p = toWorld(n.lon, n.lat); if (inNew(p) && !inRing(p, zooRing)) addTree(...p); }
{
  const xs = [], zs = []; let px = 0, pz = 0;
  for (const [x, z] of pts) { sint(xs, x - px); sint(zs, z - pz); px = x; pz = z; }
  writePack('NYT1', 'melbourne-tree-geodata', packed('NYT1', [pts.length, xs.length], xs, zs), [/\/\/ [\d,]+ tree locations/, `// ${pts.length.toLocaleString('en')} tree locations`]);
}
log(`trees: ${pts.length - t0} added to ${t0}`);

// --- write
const rail = [...ways.values()].filter((w) => w.tags?.railway === 'rail' && !/yes/.test(w.tags.tunnel || '')).map((w) => wayPts(w, nodes)).filter((p) => p.some(inNew)).map((p) => flat(rdp(p, 0.3)));
const kindOf = (t) => t.attraction || (t.building ? 'building' : t.natural === 'water' ? 'water' : /footway|path|pedestrian|service/.test(t.highway || '') ? t.highway : null);
const inZoo = all().filter((e) => e !== zoo && e.type === 'way' && kindOf(e.tags || {})).map((e) => ({ e, p: wayPts(e, nodes) })).filter(({ p }) => p.length > 1 && inRing(p[p.length >> 1], zooRing))
  .map(({ e, p }) => ({ k: kindOf(e.tags), n: e.tags.name || '', p: flat(p.length > 3 && p[0][0] === p[p.length - 1][0] && p[0][1] === p[p.length - 1][1] ? rdpRing(p.slice(0, -1), 0.4) : rdp(p, 0.4)) }));
const zooTrees = [...taggedNodes.values()].filter((n) => n.tags.natural === 'tree').map((n) => toWorld(n.lon, n.lat)).filter((p) => inRing(p, zooRing));
fs.writeFileSync(js('zoo-data.js'), `// js/zoo-data.js: GENERATED by tools/melbourne/extend-north.mjs. Melbourne Zoo as mapped: its fence, enclosures, buildings,
// ponds, paths and trees, and the Upfield railway beside it (world metres, flat x, z).
// Source: OpenStreetMap (© OpenStreetMap contributors, ODbL).
export const ZOO_MAP = ${JSON.stringify({ ring: flat(rdpRing(zooRing.slice(0, -1), 0.5)), parts: inZoo, trees: flat(zooTrees), rail })};\n`);
const bb = bbox(bounds);
const out = { ...GEO, north: { box: flat(box) }, frame: { ...GEO.frame, minX: q(bb.x0), maxX: q(bb.x1), minZ: q(bb.z0), maxZ: q(bb.z1) }, bounds: flat(bounds), roads: [...GEO.roads, ...roads], roadGraph, blocks,
  parks: [...GEO.parks, ...parks.map(({ name, cat, acres, rings }) => ({ name, cat, acres, rings: rings.map((r) => flat(rdpRing(r.slice(0, -1), 0.6))) }))], tramTracks: [...(GEO.tramTracks || []), ...newTracks] };
const src = fs.readFileSync(js('melbourne-geodata.js'), 'utf8');
fs.writeFileSync(js('melbourne-geodata.js'), `${src.slice(0, src.indexOf('export const GEO'))}export const GEO = ${JSON.stringify(out)};\n`);
log(`north edge now z ${q(bb.z0)}; zoo parts ${inZoo.length}, zoo trees ${zooTrees.length}, rail ${rail.length}`);
