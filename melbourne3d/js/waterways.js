// js/waterways.js: where the water is, for swimming, jetskis and cars that go in (js/swim.js, js/jetski.js). It reads the same
// outlines the ground is cut from (GEO.landOuter, GEO.waterOutlines; js/city-grid.js), so the water here is the water you see.
//   waterAt(x, z)          the surface's height there (rivers, harbour and bay -4.6 m, park lakes -1.6 m), or null on land
//   beachAt(x, z)          the sand's height on the bay's sloping beach (0 at the shore, under the water 23 m out), or null
//   edgeNear(x, z, r)      the nearest bank or shore: { d, x, z, nx, nz } with (nx, nz) pointing on to the land, or null
import { GEO } from './melbourne-geodata.js';
import { ISLAND_BOUNDS } from './melbourne-config.js';

export const WL = ISLAND_BOUNDS.waterLevel, LAKE = ISLAND_BOUNDS.lakeLevel;
const BEACH = 26, BEACH_END = WL - 0.7; // (js/city-grid.js draws the sand to here)
const BAND = 24, CELL = 24;

let S = null;
function setup() {
  if (S) return S;
  const boxOf = (r) => { const b = [Infinity, Infinity, -Infinity, -Infinity]; for (let i = 0; i < r.length; i += 2) { b[0] = Math.min(b[0], r[i]); b[1] = Math.min(b[1], r[i + 1]); b[2] = Math.max(b[2], r[i]); b[3] = Math.max(b[3], r[i + 1]); } return b; };
  const ring = (r) => { // its edges sorted into bands of z, so a point is tested against a handful of them
    const box = boxOf(r), bands = new Map(), n = r.length;
    for (let i = 0, j = n - 2; i < n; j = i, i += 2) {
      const lo = Math.floor(Math.min(r[i + 1], r[j + 1]) / BAND), hi = Math.floor(Math.max(r[i + 1], r[j + 1]) / BAND);
      for (let b = lo; b <= hi; b++) { let l = bands.get(b); if (!l) bands.set(b, (l = [])); l.push(r[j], r[j + 1], r[i], r[i + 1]); }
    }
    return { box, bands, r };
  };
  const river = [];
  for (const w of GEO.water || []) if (/^(river|wastewater|canal|drain|basin)$/.test(w.kind)) for (let i = 0; i < w.rings[0].length; i += 2) river.push(w.rings[0][i], w.rings[0][i + 1]);
  const land = GEO.landOuter ? ring(GEO.landOuter) : null;
  const waters = (GEO.waterOutlines || []).filter((r) => r.length >= 6).map((r) => {
    const o = ring(r), b = o.box;
    let n = 0; // (the level rule of js/city-grid.js: river pieces along it, so the river's level)
    for (let i = 0; i < river.length && n < 3; i += 2) {
      const x = river[i], z = river[i + 1];
      if (x < b[0] - 2 || x > b[2] + 2 || z < b[1] - 2 || z > b[3] + 2) continue;
      let hit = inside(o, x, z);
      for (let k = 0; k < r.length && !hit; k += 2) hit = Math.abs(r[k] - x) < 2.5 && Math.abs(r[k + 1] - z) < 2.5;
      if (hit) n++;
    }
    o.level = n >= 3 ? WL : LAKE;
    return o;
  });
  const cells = new Map(), coast = new Map();
  const put = (map, ax, az, bx, bz, pad) => {
    const e = [ax, az, bx, bz];
    for (let i = Math.floor((Math.min(ax, bx) - pad) / CELL); i <= Math.floor((Math.max(ax, bx) + pad) / CELL); i++)
      for (let j = Math.floor((Math.min(az, bz) - pad) / CELL); j <= Math.floor((Math.max(az, bz) + pad) / CELL); j++) {
        const k = i * 65536 + j; let l = map.get(k); if (!l) map.set(k, (l = [])); l.push(e);
      }
  };
  for (const { r } of waters) for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) put(cells, r[j], r[j + 1], r[i], r[i + 1], 0);
  const C = GEO.coast || [];
  for (let i = 0; i + 3 < C.length; i += 2) { put(cells, C[i], C[i + 1], C[i + 2], C[i + 3], 0); put(coast, C[i], C[i + 1], C[i + 2], C[i + 3], BEACH); }
  return (S = { land, waters, cells, coast });
}
function inside(o, x, z) {
  const b = o.box;
  if (x < b[0] || z < b[1] || x > b[2] || z > b[3]) return false;
  const l = o.bands.get(Math.floor(z / BAND));
  let odd = false;
  if (l) for (let i = 0; i < l.length; i += 4) if ((l[i + 1] > z) !== (l[i + 3] > z) && x < l[i] + ((z - l[i + 1]) * (l[i + 2] - l[i])) / (l[i + 3] - l[i + 1])) odd = !odd;
  return odd;
}

export function waterAt(x, z) {
  const s = setup();
  if (s.land && !inside(s.land, x, z)) return Math.abs(x) < 11900 && Math.abs(z) < 11900 ? WL : null; // the bay
  for (const w of s.waters) if (inside(w, x, z)) return w.level;
  return null;
}
const segDist = (e, x, z) => {
  const dx = e[2] - e[0], dz = e[3] - e[1], L = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - e[0]) * dx + (z - e[1]) * dz) / L));
  _px = e[0] + dx * t; _pz = e[1] + dz * t;
  return Math.hypot(x - _px, z - _pz);
};
let _px = 0, _pz = 0;

export function beachAt(x, z) {
  const s = setup(), l = s.coast.get(Math.floor(x / CELL) * 65536 + Math.floor(z / CELL));
  if (!l) return null;
  let d = Infinity;
  for (const e of l) d = Math.min(d, segDist(e, x, z));
  if (d >= BEACH || inside(s.land, x, z)) return null;
  return 0.02 + (BEACH_END - 0.02) * (d / BEACH);
}

export function edgeNear(x, z, r = 12) {
  const s = setup();
  let best = null, bd = r;
  for (let i = Math.floor((x - r) / CELL); i <= Math.floor((x + r) / CELL); i++) for (let j = Math.floor((z - r) / CELL); j <= Math.floor((z + r) / CELL); j++) {
    const l = s.cells.get(i * 65536 + j);
    if (l) for (const e of l) { const d = segDist(e, x, z); if (d < bd) { bd = d; best = { d, x: _px, z: _pz, e }; } }
  }
  if (!best) return null;
  const dx = best.e[2] - best.e[0], dz = best.e[3] - best.e[1], L = Math.hypot(dx, dz) || 1;
  let nx = dz / L, nz = -dx / L;
  if (waterAt(best.x + nx * 0.3, best.z + nz * 0.3) !== null) { nx = -nx; nz = -nz; }
  best.nx = nx; best.nz = nz;
  return best;
}

// Roads the map takes over water with no bridge deck drawn there (js/bridges.js has the rest): dry for whoever is up at road level
let gaps = null;
export function roadOver(ROADS, x, z) {
  if (!gaps) {
    gaps = [];
    for (const r of ROADS) {
      const half = (r.width || 10) / 2 + 4;
      for (let i = 0; i + 1 < r.pts.length; i++) {
        const a = r.pts[i], b = r.pts[i + 1], L = Math.hypot(b.x - a.x, b.z - a.z);
        for (let s = 0; s <= L; s += 6) { const k = L ? s / L : 0, px = a.x + (b.x - a.x) * k, pz = a.z + (b.z - a.z) * k; if (waterAt(px, pz) !== null) gaps.push(px, pz, half); }
      }
    }
  }
  for (let i = 0; i < gaps.length; i += 3) if (Math.abs(gaps[i] - x) < gaps[i + 2] && Math.abs(gaps[i + 1] - z) < gaps[i + 2]) return true;
  return false;
}
