// Where things stand in Melbourne Zoo (js/zoo.js builds it, from the mapped plan in js/zoo-data.js): which ground is taken, for
// the trees the park planter puts between (js/city-grid.js), and the spots the zoo mission uses. No three.js in here.
import { ZOO_MAP } from './zoo-data.js';

export const pairs = (f) => { const o = []; for (let i = 0; i < f.length; i += 2) o.push([f[i], f[i + 1]]); return o; };
export const inPlan = (r, x, z) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [a, b] = r[i], [d, e] = r[j]; if ((b > z) !== (e > z) && x < ((d - a) * (z - b)) / (e - b) + a) c = !c; } return c; };
const bb = (r) => r.reduce((b, p) => [Math.min(b[0], p[0]), Math.min(b[1], p[1]), Math.max(b[2], p[0]), Math.max(b[3], p[1])], [1e9, 1e9, -1e9, -1e9]);
const dist = (x, z, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1e-9))); return Math.hypot(a[0] + t * dx - x, a[1] + t * dz - z); };

export const RING = pairs(ZOO_MAP.ring);
export const GATE = { a: [-31, -3527], b: [31, -3556.1], mid: 26.5, half: 6.5 }; // the main gate: along the south fence, its way in
export const BREAK = { x: -329.5, z: -3776, half: 6 }; // where the fence is down
export const RAIL_GATE = { x: -60, z: -3970.9, half: 5 }; // beside its ticket office
export const SERVICE_GATE = { x: 171, z: -3622, half: 5 };
export const parts = ZOO_MAP.parts.map((p, i) => ({ i, k: p.k, n: p.n, p: pairs(p.p) })).map((p) => ({ ...p, box: bb(p.p) }));
export const PATHS = parts.filter((p) => /footway|path|pedestrian|service/.test(p.k)).map((p) => ({ pts: p.p, w: p.n === 'Main Drive' ? 7 : p.k === 'service' ? 5 : 3.4, closed: false }));
PATHS.push({ pts: [[-10.5, -3536], [2, -3509], [8, -3493]], w: 13 }); // the forecourt, out to the road
PATHS.push({ pts: [[-60, -3960], [-60.5, -3971], [-62, -3990]], w: 6 });
export const BUILDINGS = parts.filter((p) => p.k === 'building' && p.n !== 'Main Gate' && p.p.length > 2);
const area = (r) => Math.abs(r.reduce((a, p, i) => { const q = r[(i + 1) % r.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0) / 2);
// who lives where: by the map's names where it has them, else by the size of the yard
const KNOWN = { 1: 'roo', 6: 'elephant', 8: 'baboon', 95: 'dingo', 111: 'lion', 43: 'giraffe', 118: 'zebra', 50: 'rhino', 59: 'gorilla', 61: 'lemur', 79: 'tiger', 69: 'orangutan', 51: 'emu', 100: 'pelican', 13: 'wombat', 94: 'koala', 60: 'penguin', 116: 'seal', 173: 'tapir', 76: 'peccary', 119: 'cassowary', 89: 'tortoise', 87: 'meerkat', 99: 'otter', 91: 'wallaby' };
export const SPECIES_NAME = { roo: 'RED KANGAROO', elephant: 'ASIAN ELEPHANT', baboon: 'HAMADRYAS BABOON', dingo: 'DINGO', lion: 'AFRICAN LION', giraffe: 'GIRAFFE', zebra: 'PLAINS ZEBRA', rhino: 'WHITE RHINO', gorilla: 'WESTERN GORILLA', lemur: 'RING-TAILED LEMUR', tiger: 'SUMATRAN TIGER', orangutan: 'ORANG-UTAN', emu: 'EMU', pelican: 'PELICAN', wombat: 'WOMBAT', koala: 'KOALA', penguin: 'LITTLE PENGUIN', seal: 'FUR SEAL', tapir: 'MALAYAN TAPIR', peccary: 'PECCARY', cassowary: 'CASSOWARY', tortoise: 'GIANT TORTOISE', meerkat: 'MEERKAT', otter: 'OTTER', wallaby: 'WALLABY' };
const mid = (b) => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
export const YARDS = parts.filter((p) => p.k === 'animal' && p.p.length > 2 && ![2, 9].includes(p.i)) // (two shelters inside the roos' own yard)
  .map((p) => ({ ...p, species: KNOWN[p.i] || null, area: area(p.p), c: mid(p.box) }));
export const PONDS = parts.filter((p) => p.k === 'water' && p.p.length > 2);
export const CAROUSEL = { x: -14, z: -3650.5, r: 8.4 };
export const AVIARY = { x: -8, z: -3886, rx: 34, rz: 21, h: 13 };

export const inZoo = (x, z) => x > -362 && x < 196 && z > -3980 && z < -3403 && inPlan(RING, x, z);
// 2 m cells: 1 where nothing may be planted (paths, yards, buildings, ponds and a step round them)
const X0 = -366, Z0 = -3984, NX = 284, NZ = 296;
let mask = null;
function build() {
  mask = new Uint8Array(NX * NZ);
  const mark = (box, m, test) => { for (let j = Math.max(0, Math.floor((box[1] - m - Z0) / 2)); j <= Math.min(NZ - 1, (box[3] + m - Z0) / 2); j++) for (let i = Math.max(0, Math.floor((box[0] - m - X0) / 2)); i <= Math.min(NX - 1, (box[2] + m - X0) / 2); i++) { const x = X0 + (i + 0.5) * 2, z = Z0 + (j + 0.5) * 2; if (test(x, z)) mask[j * NX + i] = 1; } };
  const line = (pts, m, closed) => { for (let i = 0; i + (closed ? 0 : 1) < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; mark(bb([a, b]), m, (x, z) => dist(x, z, a, b) < m); } };
  for (const p of PATHS) line(p.pts, p.w / 2 + 1.6);
  line(RING, 3, true);
  for (const p of [...BUILDINGS, ...YARDS, ...PONDS]) { mark(p.box, 0, (x, z) => inPlan(p.p, x, z)); line(p.p, 2.6, true); }
  const disc = (x, z, r) => mark([x - r, z - r, x + r, z + r], 0, (a, b) => Math.hypot(a - x, b - z) < r);
  disc(CAROUSEL.x, CAROUSEL.z, 12); disc(-8, -3541, 34); disc(BREAK.x, BREAK.z, 16);
  mark([AVIARY.x - AVIARY.rx, AVIARY.z - AVIARY.rz, AVIARY.x + AVIARY.rx, AVIARY.z + AVIARY.rz], 2, (x, z) => ((x - AVIARY.x) / AVIARY.rx) ** 2 + ((z - AVIARY.z) / AVIARY.rz) ** 2 < 1.1);
}
/** Is this ground in the zoo taken (so no tree may stand on it)? Also along the railway beside it */
export function zooKeepsClear(x, z) {
  if (z > -3380 || x < -1400 || x > 700) return false;
  if (inZoo(x, z)) { if (!mask) build(); const i = Math.floor((x - X0) / 2), j = Math.floor((z - Z0) / 2); return i >= 0 && j >= 0 && i < NX && j < NZ && mask[j * NX + i] === 1; }
  if (Math.hypot(x - 2, z + 3509) < 17 || Math.hypot(x - BREAK.x, z - BREAK.z) < 14) return true;
  return RAIL.some((r) => { for (let i = 0; i + 1 < r.length; i++) if (Math.abs(r[i][0] - x) < 400 && dist(x, z, r[i], r[i + 1]) < 5.5) return true; return false; });
}
/** The gardens' own planting, between the paths and the yards: gums, elms, planes and thick shrubby corners */
export function plantZoo(sites, quality = 1) {
  const r = (x, z, k) => { const s = Math.sin(x * 12.9898 + z * 78.233 + k * 37.719) * 43758.5453; return s - Math.floor(s); }, step = 7.5 / Math.sqrt(quality);
  let n = 0;
  for (let gx = -358; gx < 192; gx += step) for (let gz = -3976; gz < -3405; gz += step) {
    const x = gx + (r(gx, gz, 1) - 0.5) * step * 0.8, z = gz + (r(gx, gz, 2) - 0.5) * step * 0.8, grove = r(Math.floor(x / 40), Math.floor(z / 40), 3);
    if (r(gx, gz, 6) > 0.35 + grove * 0.5 || !inZoo(x, z) || zooKeepsClear(x, z)) continue;
    const q = r(x, z, 4); sites.push({ x, y: 0.41, z, scale: 0.7 + r(x, z, 5) * 0.55, species: q < 0.5 ? 3 : q < 0.75 ? 2 : 0, tier: 1 }); n++;
  }
  return n;
}
export const RAIL = ZOO_MAP.rail.map(pairs);

export const ZOO_PLACES = {
  ZOO_GATE: { x: 4, z: -3506, label: 'Melbourne Zoo, the main gate', territory: 'PARKVILLE' },
  ZOO_ROOS: { x: -199, z: -3773, label: 'The kangaroo yard, Melbourne Zoo', territory: 'PARKVILLE' }
};
