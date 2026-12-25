// Where Melbourne Airport stands. The real one is 18 km out, far past the map, so a compact one stands on open ground at
// the north-west edge, on a level platform a little above the hills, reached by Airport Drive from the end of Kensington
// Road. Only numbers and pure functions here (js/airport.js builds it): js/outskirts.js keeps the made-up suburb off it,
// js/gps.js routes to it and js/area-cards.js names it.
import { terrainHeight } from './terrain.js';

export const AP = { x0: -3470, x1: -2060, z0: -3960, z1: -3480, y: 13.9, skirt: 14 };
export const RUNWAY = { z: -3895, w: 45, x0: -3440, x1: -2090 };
export const TAXI = { z: -3800, w: 22 };
export const GATES = Array.from({ length: 9 }, (_, i) => ({ x: -3060 + i * 62, z: -3684 }));
export const KERB = { x: -2850, z: -3588.5, heading: Math.PI / 2 }; // the drop-off, in front of the doors
export const STAND = { x: -3300, z: -3706, heading: Math.PI }; // the light plane you can fly
export const LANE = 4.6; // half the width of Airport Drive

// Airport Drive: from the end of Kensington Road up to the platform's entrance
const PTS = [[-3337, -3097], [-3334, -3150], [-3318, -3210], [-3285, -3275], [-3235, -3335], [-3185, -3385], [-3158, -3430], [-3150, -3470], [-3150, -3482]];
export const DRIVE = (() => { // a smooth line through them, every 6 m or so, with its height
  const out = [], P = PTS;
  for (let i = 0; i + 1 < P.length; i++) {
    const a = P[Math.max(0, i - 1)], b = P[i], c = P[i + 1], d = P[Math.min(P.length - 1, i + 2)], n = Math.max(2, Math.ceil(Math.hypot(c[0] - b[0], c[1] - b[1]) / 6));
    for (let k = 0; k < n; k++) {
      const t = k / n, f = (q) => 0.5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t * t + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t * t * t);
      out.push({ x: f(0), z: f(1) });
    }
  }
  out.push({ x: P[P.length - 1][0], z: P[P.length - 1][1] });
  let s = 0;
  out.forEach((p, i) => { if (i) s += Math.hypot(p.x - out[i - 1].x, p.z - out[i - 1].z); p.s = s; });
  for (const p of out) {
    const t = Math.max(0, Math.min(1, (p.s - (s - 170)) / 155)), k = t * t * (3 - 2 * t), g = terrainHeight(p.x, p.z) + 0.08;
    p.y = g + (AP.y - g) * k;
  }
  return out;
})();
const DB = DRIVE.reduce((b, p) => [Math.min(b[0], p.x - 20), Math.min(b[1], p.z - 20), Math.max(b[2], p.x + 20), Math.max(b[3], p.z + 20)], [1e9, 1e9, -1e9, -1e9]);

/** The nearest point of Airport Drive: [metres off its middle, its height there], or null when far from it */
function onDrive(x, z) {
  if (x < DB[0] || x > DB[2] || z < DB[1] || z > DB[3]) return null;
  let best = 1e9, y = 0;
  for (let i = 0; i + 1 < DRIVE.length; i++) {
    const a = DRIVE[i], b = DRIVE[i + 1], dx = b.x - a.x, dz = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz))), d = Math.hypot(a.x + dx * t - x, a.z + dz * t - z);
    if (d < best) { best = d; y = a.y + (b.y - a.y) * t; }
  }
  return [best, y];
}

/** Metres outside the platform (0 on it) */
export const offPlatform = (x, z) => Math.hypot(Math.max(AP.x0 - x, 0, x - AP.x1), Math.max(AP.z0 - z, 0, z - AP.z1));
/** On the platform, its bank or the drive: nothing of the suburb stands here */
export function airportClear(x, z, pad = 0) {
  if (offPlatform(x, z) < AP.skirt + 6 + pad) return true;
  const d = onDrive(x, z);
  return !!d && d[0] < LANE + 9 + pad;
}
/** For controllerManager.extraGround */
export function airportGround(x, z) {
  if (x < AP.x0 - 200 || x > AP.x1 + 20 || z < AP.z0 - 20 || z > DB[3]) return null;
  const d = offPlatform(x, z);
  if (d === 0) return AP.y;
  let h = null;
  if (d < AP.skirt) { const t = terrainHeight(x, z); h = Math.max(t, AP.y + (t - AP.y) * (d / AP.skirt)); }
  const r = onDrive(x, z);
  if (r && r[0] < LANE + 7) {
    const k = Math.max(0, (r[0] - LANE - 1) / 6), t = terrainHeight(x, z);
    const y = r[1] + (Math.min(t, r[1]) - r[1]) * k;
    h = h === null ? Math.max(t, y) : Math.max(h, y);
  }
  return h;
}

/** The GPS's extra streets: polylines, each starting at a junction of the ones before or (the first) of the city's */
export const AIRPORT_STREETS = [
  [...DRIVE.filter((_, i) => i % 3 === 0 || i === DRIVE.length - 1).map((p) => [p.x, p.z]), [-3150, -3497]],
  [[-3150, -3497], [-3150, -3590]],
  [[-3150, -3590], [-2490, -3590]],
  [[-2490, -3590], [-2490, -3497], [-3150, -3497]],
  [[-3150, -3590], [-3175, -3590], [-3175, -3690], [-3270, -3700]]
];
/** The road graph of js/geodata.js with those added ({ nodes, links }, see js/gps.js) */
export function withAirport(RG) {
  const nodes = RG.nodes.slice(), links = RG.links.slice();
  const node = (x, z, r) => {
    let best = -1, bd = r;
    for (let i = 0; i < nodes.length / 2; i++) { const d = Math.hypot(nodes[2 * i] - x, nodes[2 * i + 1] - z); if (d < bd) { bd = d; best = i; } }
    if (best < 0) { best = nodes.length / 2; nodes.push(x, z); }
    return best;
  };
  AIRPORT_STREETS.forEach((l, i) => {
    const a = node(...l[0], i ? 1 : 25), b = node(...l[l.length - 1], 1);
    links.push([a, b, -1, 9, 2, i === 2 || i === 3 ? 1 : 0, l.slice(1, -1).flat()]);
  });
  return { ...RG, nodes, links };
}
