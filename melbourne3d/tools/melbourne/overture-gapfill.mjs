// tools/melbourne/overture-gapfill.mjs: adds Overture Maps buildings (buildings theme, via fetch-overture.py) where the
// OSM data has none. Called by build-buildings.mjs --overture=<extract.json>.
// Kept: footprints that do not come from OpenStreetMap, at least minArea m^2, whose centroid is not inside an OSM
// footprint, with under 20% of their area overlapping OSM footprints, and that do not sit on a road, a park, a rail
// yard or water. Height: Overture height, else num_floors x 3.2 + 1, else build-buildings' own estimate.
// Data: Overture Maps Foundation, buildings theme (ODbL 1.0).
import fs from 'node:fs';
import { toWorld } from './osm.mjs';

const CELL = 50;
function parseWkt(w) {
  const ring = (t) => t.split(',').map((p) => p.trim().split(/\s+/).map(Number));
  const poly = (t) => t.split(/\)\s*,\s*\(/).map(ring);
  const strip = (t, n) => t.slice(n, t.length - n);
  const body = w.slice(w.indexOf('('));
  if (w.startsWith('MULTIPOLYGON')) return strip(body.trim(), 3).split(/\)\)\s*,\s*\(\(/).map(poly);
  return [poly(strip(body.trim(), 2))];
}
export function gapFill({ file, osm, GEO, area, centroid, inside, estimateHeight, minArea = 30, log }) {
  const rows = JSON.parse(fs.readFileSync(file, 'utf8'));
  const idx = (cells, bx0, bz0, bx1, bz1, v) => {
    for (let i = Math.floor(bx0 / CELL); i <= Math.floor(bx1 / CELL); i++) for (let j = Math.floor(bz0 / CELL); j <= Math.floor(bz1 / CELL); j++) {
      const k = `${i},${j}`; if (!cells.has(k)) cells.set(k, []); cells.get(k).push(v);
    }
  };
  const bb = (r) => { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (const p of r) { a = Math.min(a, p[0]); c = Math.max(c, p[0]); b = Math.min(b, p[1]); d = Math.max(d, p[1]); } return [a, b, c, d]; };
  const get = (cells, x, z) => cells.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`) || [];
  // OSM footprints (outer ring and holes) by cell
  const osmCells = new Map();
  for (const b of osm) for (const p of b.polys) { const [a, c, d, e] = bb(p.outer); idx(osmCells, a, c, d, e, p); }
  const inOsm = (x, z) => get(osmCells, x, z).some((p) => inside([x, z], p.outer) && !p.inner.some((h) => inside([x, z], h)));
  // areas that are not building land
  const areaCells = new Map();
  const flatRings = [];
  for (const pk of GEO.parks) for (const r of pk.rings) flatRings.push(r);
  for (const y of GEO.railYards) flatRings.push(y.ring);
  for (const w of GEO.water) for (const r of w.rings) flatRings.push(r);
  for (const f of flatRings) { const r = []; for (let i = 0; i < f.length; i += 2) r.push([f[i], f[i + 1]]); const [a, c, d, e] = bb(r); idx(areaCells, a, c, d, e, r); }
  const onArea = (x, z) => get(areaCells, x, z).some((r) => inside([x, z], r));
  const roadCells = new Map();
  for (const rd of GEO.roads) {
    const w = rd[1] / 2, f = rd[5];
    for (let i = 0; i + 3 < f.length; i += 2) {
      const s = [f[i], f[i + 1], f[i + 2], f[i + 3], w];
      idx(roadCells, Math.min(s[0], s[2]) - w, Math.min(s[1], s[3]) - w, Math.max(s[0], s[2]) + w, Math.max(s[1], s[3]) + w, s);
    }
  }
  const onRoad = (x, z) => get(roadCells, x, z).some(([x0, z0, x1, z1, w]) => {
    const dx = x1 - x0, dz = z1 - z0, L = dx * dx + dz * dz || 1e-9;
    const t = Math.max(0, Math.min(1, ((x - x0) * dx + (z - z0) * dz) / L));
    return Math.hypot(x - (x0 + t * dx), z - (z0 + t * dz)) < w;
  });
  const n = { total: rows.length, osm: 0, small: 0, overlap: 0, road: 0, area: 0 };
  const out = [];
  for (const [id, height, floors, cls, sources, wkt] of rows) {
    if (/OpenStreetMap/.test(sources || '')) { n.osm++; continue; }
    const polys = parseWkt(wkt).map((rs) => ({ outer: rs[0].slice(0, -1).map(([lo, la]) => toWorld(lo, la)), inner: rs.slice(1).map((h) => h.slice(0, -1).map(([lo, la]) => toWorld(lo, la))) }));
    const ar = polys.reduce((t, p) => t + Math.abs(area(p.outer)), 0);
    if (ar < minArea) { n.small++; continue; }
    const c = centroid(polys[0].outer);
    if (inOsm(c[0], c[1])) { n.overlap++; continue; }
    // sample points over the footprint: overlap with OSM, road, parks/rail/water
    let tot = 0, hitO = 0, hitR = 0, hitA = 0;
    for (const p of polys) {
      const [a, b, d, e] = bb(p.outer);
      const st = Math.max(1.5, Math.max(d - a, e - b) / 8);
      for (let x = a + st / 2; x < d; x += st) for (let z = b + st / 2; z < e; z += st) {
        if (!inside([x, z], p.outer)) continue;
        tot++; if (inOsm(x, z)) hitO++; if (onRoad(x, z)) hitR++; if (onArea(x, z)) hitA++;
      }
    }
    if (!tot) { tot = 1; if (inOsm(c[0], c[1])) hitO = 1; }
    if (hitO / tot >= 0.2) { n.overlap++; continue; }
    if (onRoad(c[0], c[1]) || hitR / tot > 0.3) { n.road++; continue; }
    if (onArea(c[0], c[1]) || hitA / tot > 0.3) { n.area++; continue; }
    const b = { id: `o${id.slice(0, 8)}`, tags: { building: cls || 'yes' }, polys, area: ar, c };
    const fl = Number(floors);
    b.h = height > 0 ? Number(height) : fl > 0 ? fl * 3.2 + 1 : estimateHeight(b);
    b.known = true;
    out.push(b);
  }
  log(`Overture gap fill: ${n.total} candidates; skipped ${n.osm} OSM-sourced, ${n.small} under ${minArea} m^2, ${n.overlap} overlapping OSM, ${n.road} on roads, ${n.area} in parks/rail/water; added ${out.length}`);
  return out;
}
