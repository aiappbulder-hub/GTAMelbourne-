// Where Melbourne's city rail yards are: the big yard beside Spencer Street (Southern Cross to North Melbourne), behind Flinders Street Station, west to Queensbridge St, and the Jolimont yard from
// Federation Square round to Richmond (OSM's yard polygons, GEO.railYards, found by place). Pure data, shared by the yard
// itself (js/rail-yards.js), the trains (js/trains.js: the rails stand higher here, on a ballast bed over the city's paving)
// and the street furniture (nothing of it stands in a yard).
import { GEO } from './melbourne-geodata.js';

export const YARD_TOP = 0.32; // the yard's ground over the terrain: just over the city's footpath slabs (0.22 m)
export const RAIL_TOP = 0.62; // the rail head over the terrain in a yard...
export const RAIL_LOW = 0.12; // ...everywhere else...
const RAIL_STREET = 0.26; // ...and where a street crosses the yard on the level

const flat = (r) => { const o = []; for (let i = 0; i < r.length; i += 2) o.push([r[i], r[i + 1]]); return o; };
// the ground between the station's back wall and the river path, which OSM leaves out of its yard
const BEHIND = [[-332, 268], [-229, 263.6], [-72, 261.8], [-64, 281.5], [-64, 356], [-140, 353], [-200, 346], [-260, 339], [-332, 330]];
// OSM's yard west of it has a comb of slots cut in it for the platforms' ends, and stops a few metres short of the paving:
// this is its outline made whole
const WEST = [[-569, 258], [-540, 256], [-450, 259], [-332, 262], [-332, 337], [-400, 324], [-480, 317], [-574, 307]];
// ...and the yard beside Spencer Street: from Southern Cross Station to Dudley Street, and on under it towards North Melbourne
const box4 = (r) => { const xs = r.map((p) => p[0]), zs = r.map((p) => p[1]); return [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)]; };
const NORTH = (GEO.railYards || []).map((y) => flat(y.ring)).filter((r) => { const [a, b, c, d] = box4(r); return a > -2150 && b < -1200 && c > -2600 && d < -200; });
export const SPENCER = NORTH.find((r) => box4(r)[3] > -300) || [];
export const RINGS = [BEHIND, WEST, ...NORTH, ...(GEO.railYards || []).map((y) => flat(y.ring)).filter((r) => {
  const xs = r.map((p) => p[0]), zs = r.map((p) => p[1]);
  return Math.min(...xs) > 0 && Math.max(...xs) < 1560 && Math.min(...zs) > 200 && Math.max(...zs) < 1520;
})];
const BOX = RINGS.map((r) => [Math.min(...r.map((p) => p[0])), Math.max(...r.map((p) => p[0])), Math.min(...r.map((p) => p[1])), Math.max(...r.map((p) => p[1]))]);
export const inRing = (r, x, z) => {
  let k = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > z) !== (r[j][1] > z) && x < ((r[j][0] - r[i][0]) * (z - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) k = !k;
  return k;
};
export function inYard(x, z, except = -1) {
  if (!(x > -620 && x < 1560 && z > 200 && z < 1520) && !(x > -2150 && x < -1200 && z > -2600 && z < -200)) return false;
  for (let i = 0; i < RINGS.length; i++) { const b = BOX[i]; if (i !== except && x >= b[0] && x <= b[1] && z >= b[2] && z <= b[3] && inRing(RINGS[i], x, z)) return true; }
  return false;
}

// the streets near the yards, in 40 m cells: [ax, az, bx, bz, half width]
const CELL = 40, cells = new Map();
for (const r of GEO.roads || []) {
  if (!Array.isArray(r) || !Array.isArray(r[5])) continue;
  const p = r[5], h = Math.max(3, (r[1] || 7) / 2);
  for (let i = 0; i + 3 < p.length; i += 2) {
    const [ax, az, bx, bz] = [p[i], p[i + 1], p[i + 2], p[i + 3]];
    const box = (x0, x1, z0, z1) => !(Math.max(ax, bx) < x0 || Math.min(ax, bx) > x1 || Math.max(az, bz) < z0 || Math.min(az, bz) > z1);
    if (!box(-660, 1600, 160, 1560) && !box(-2190, -1160, -2640, -160)) continue;
    for (let cx = Math.floor((Math.min(ax, bx) - 20) / CELL); cx <= Math.floor((Math.max(ax, bx) + 20) / CELL); cx++) for (let cz = Math.floor((Math.min(az, bz) - 20) / CELL); cz <= Math.floor((Math.max(az, bz) + 20) / CELL); cz++) {
      const k = cx * 10007 + cz; (cells.get(k) || cells.set(k, []).get(k)).push([ax, az, bx, bz, h]);
    }
  }
}
/** Metres from (x, z) to the nearest street's edge (negative: on it; 20 when none is that near) */
export function streetGap(x, z) {
  let best = 20;
  for (const [ax, az, bx, bz, h] of cells.get(Math.floor(x / CELL) * 10007 + Math.floor(z / CELL)) || []) {
    const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(ax + dx * t - x, az + dz * t - z) - h);
  }
  return best;
}
// (the ground and the rails come down to a street together, over the last 9 m, so the rails never sink into the ballast)
const ease = (x, z) => Math.max(0, Math.min(1, (streetGap(x, z) - 0.5) / 9));
/** The yard's ground over the terrain at (x, z): YARD_TOP, dipping under the streets that cross it */
export const yardLift = (x, z) => { const t = ease(x, z); return -0.06 + (YARD_TOP + 0.06) * t; };
/** The rail head over the terrain at (x, z) in a yard */
export const railLift = (x, z) => RAIL_STREET + (RAIL_TOP - RAIL_STREET) * ease(x, z);
/** For controllerManager.extraGround: standing in a yard */
export function makeYardGround(terrainHeight) {
  return (x, z) => {
    if (!inYard(x, z)) return null;
    const l = yardLift(x, z);
    return l > 0.2 ? terrainHeight(x, z) + l : null;
  };
}
