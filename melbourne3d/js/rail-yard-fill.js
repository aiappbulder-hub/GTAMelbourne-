// What stands in the yard beside Spencer Street (from Southern Cross Station up to Dudley Street): a fan of sidings east of the
// running lines, trains stabled on some of them, freight on others, a maintenance shed, light towers, container stacks and the
// small stuff that lies about a yard. js/rail-yards.js lays the tracks and draws the lot (one mesh); this only says what goes where.
import { terrainHeight } from './terrain.js';
import { RAIL_TOP, SPENCER, inRing, streetGap, yardLift } from './rail-yard-area.js';

const rng = (s) => () => (s = (s * 16807) % 2147483647) / 2147483647;
const BOXES = [0xa8382c, 0x2f5f8f, 0x3f7a55, 0xc77a2a, 0x8f979c, 0xd9d6cc, 0x6b3f34, 0x274a6b];
// what each siding holds, from the running lines outwards
const USE = ['train', 'freight', 'train', '', 'train', 'train', 'freight', 'freight', '', 'freight', 'train', 'freight'];

/** The sidings: [{ x, z, y }, ...] every 2 m, with .use, .from (metres to the first car) and .slot (its place in its group of three) */
export function spencerSidings(tracks, clear, dress) {
  // the running lines' eastern edge at each z, evened out so that the sidings don't kink where a line joins
  const Z0 = -986, Z1 = -296, N = (Z1 - Z0) / 2, edge = new Array(N + 1).fill(-Infinity);
  for (const t of tracks) for (const p of t) {
    const i = Math.round((p.z - Z0) / 2);
    if (p.x > -1700 && p.x < -1240 && i >= 0 && i <= N) edge[i] = Math.max(edge[i], p.x);
  }
  for (let i = 1; i <= N; i++) if (edge[i] === -Infinity) edge[i] = edge[i - 1];
  for (let i = N - 1; i >= 0; i--) if (edge[i] === -Infinity) edge[i] = edge[i + 1];
  if (!(edge[0] > -1e6)) return [];
  let line = edge;
  for (let pass = 0; pass < 3; pass++) line = line.map((_, i) => { let s = 0, n = 0; for (let k = -30; k <= 30; k++) { const j = Math.max(0, Math.min(N, i + k)); s += line[j]; n++; } return s / n; });
  const out = [], rnd = rng(77);
  let off = 9;
  for (let k = 0; k < 30; k++) {
    const slot = k % 3;
    let run = [], best = [];
    for (let i = 0; i <= N; i++) {
      const a = Math.max(0, i - 3), b = Math.min(N, i + 3), dx = line[b] - line[a], dz = (b - a) * 2, l = Math.hypot(dx, dz);
      const x = line[i] + (dz / l) * off, z = Z0 + i * 2 - (dx / l) * off;
      const ok = inRing(SPENCER, x, z) && inRing(SPENCER, x + 5, z) && streetGap(x, z) > 6 && x > edge[Math.max(0, Math.min(N, Math.round((z - Z0) / 2)))] + 4.2 && clear(x, z, 2.4);
      if (ok) run.push({ x, z, y: terrainHeight(x, z) + RAIL_TOP });
      if (!ok || i === N) { if (run.length > best.length) best = run; run = []; }
    }
    off += slot === 2 ? 11 : 4.9;
    if (best.length < 45) continue;
    const y = best.map((_, i) => { let s = 0, n = 0; for (let j = -8; j <= 8; j++) if (best[i + j]) { s += best[i + j].y; n++; } return s / n; });
    best.forEach((p, i) => { p.y = y[i]; });
    dress(best);
    best.use = USE[out.length % USE.length]; best.from = 8 + rnd() * Math.max(0, best[best.length - 1].s - 200); best.slot = slot; best.spencer = true;
    out.push(best);
  }
  return out;
}

const along = (t, s) => { let i = Math.max(0, Math.min(t.length - 2, Math.floor(s / 2) - 1)); while (i > 0 && t[i].s > s) i--; while (i + 2 < t.length && t[i + 1].s < s) i++; const A = t[i], B = t[i + 1], u = (s - A.s) / (B.s - A.s || 1); return { x: A.x + (B.x - A.x) * u, y: A.y + (B.y - A.y) * u, z: A.z + (B.z - A.z) * u, dx: A.dx, dz: A.dz }; };

/** Freight, shed, towers, stacks. K: the steel kit, L: the lamps kit, solids: colliders are pushed here */
export function fillSpencer({ sidings, K, L, solids }) {
  const rnd = rng(4242), pick = (a) => a[Math.floor(rnd() * a.length)];
  const obb = (x, y, z, dx, dz, hx, hz, h) => { // (hz along the track)
    const yaw = Math.atan2(dx, dz), cs = Math.abs(Math.cos(yaw)), sn = Math.abs(Math.sin(yaw)), ex = hx * cs + hz * sn, ez = hx * sn + hz * cs;
    solids.push({ minX: x - ex, maxX: x + ex, minZ: z - ez, maxZ: z + ez, minY: y - 1, maxY: y + h, obb: { cx: x, cz: z, hx, hz, cs: Math.cos(yaw), sn: Math.sin(yaw) } });
  };
  // a box in a frame (origin o with unit direction dx, dz): a0..a1 along, centred `side` across, w wide, y0..y1 high
  const box = (o, a0, a1, side, w, y0, y1, hex) => {
    const P = (a) => [o.x + o.dx * a - o.dz * side, o.y + (y0 + y1) / 2, o.z + o.dz * a + o.dx * side];
    K.bar(P(a0), P(a1), w, y1 - y0, hex);
  };
  const container = (o, a0, len, side, y, hex) => {
    box(o, a0, a0 + len, side, 2.44, y, y + 2.59, hex);
    for (const e of [a0, a0 + len]) box(o, e - 0.05, e + 0.05, side, 2.5, y - 0.02, y + 2.65, 0x4a4d50); // the end frames
    for (const s of [-1, 1]) box(o, a0 + len * 0.5 - 0.9, a0 + len * 0.5 + 0.9, side + s * 1.225, 0.03, y + 1.5, y + 2.1, 0xe4e2da); // the line's name
  };
  const wagon = (o, kind) => {
    const h = 7.2, DK = 0x26282a;
    for (const e of [-1, 1]) { box(o, e * 5.2 - 1.3, e * 5.2 + 1.3, 0, 1.9, 0.12, 0.8, 0x1b1c1d); box(o, e * h - 0.25, e * h + 0.25, 0, 0.3, 0.75, 1.0, DK); }
    if (kind === 'flat') {
      box(o, -h, h, 0, 2.6, 0.85, 1.12, 0x5a4a40);
      const q = rnd();
      if (q < 0.5) container(o, -6.1, 12.2, 0, 1.13, pick(BOXES)); else if (q < 0.9) { container(o, -6.3, 6.06, 0, 1.13, pick(BOXES)); container(o, 0.2, 6.06, 0, 1.13, pick(BOXES)); }
    } else if (kind === 'hopper') { // (grain: slab sides, a walkway on top)
      const c = pick([0x7c8a5a, 0x9b9a90, 0x8a4b32]);
      box(o, -h, h, 0, 2.5, 0.85, 1.05, DK); box(o, -h + 0.7, h - 0.7, 0, 2.9, 1.7, 3.9, c); box(o, -h + 1.8, h - 1.8, 0, 2.0, 1.05, 1.7, c); box(o, -h + 0.7, h - 0.7, 0, 0.9, 3.9, 4.05, DK);
      for (let a = -5.4; a <= 5.5; a += 1.8) for (const s of [-1, 1]) box(o, a - 0.05, a + 0.05, s * 1.47, 0.08, 1.7, 3.9, DK);
    } else { // a tank
      const c = pick([0xb9bdbd, 0x3a3f42, 0xd7d3c4]);
      box(o, -h, h, 0, 2.4, 0.85, 1.0, DK);
      box(o, -h + 0.5, h - 0.5, 0, 2.7, 1.75, 2.95, c); box(o, -h + 0.5, h - 0.5, 0, 1.15, 1.0, 3.7, c); box(o, -h + 0.5, h - 0.5, 0, 2.0, 1.32, 3.38, c); box(o, -h + 0.5, h - 0.5, 0, 2.4, 1.5, 3.2, c);
      box(o, -0.7, 0.7, 0, 0.9, 3.7, 4.0, DK);
    }
    obb(o.x, o.y, o.z, o.dx, o.dz, 1.45, h, 3.9);
  };
  let shed = null, towers = 0, wagons = 0;
  // the shed stands over the middle three tracks' southern part
  const groups = [];
  for (const t of sidings) { if (t.slot === 0 || !groups.length) groups.push([]); groups[groups.length - 1].push(t); }
  const G = groups.find((g, i) => i >= 1 && g.length === 3 && g.every((t) => t[t.length - 1].s > 260));
  if (G) {
    const c = G[1], end = c[c.length - 1].s, a = Math.max(20, end - 190), b = a + 96, W = 9.2, H = 8.9;
    shed = { a, b, g: G };
    for (let s = a; s < b - 1; s += 12) {
      const p = along(c, s), q = along(c, s + 12), l = Math.hypot(q.x - p.x, q.z - p.z), o = { x: p.x, y: p.y, z: p.z, dx: (q.x - p.x) / l, dz: (q.z - p.z) / l };
      for (const sd of [-1, 1]) {
        box(o, -0.05, l + 0.05, sd * W, 0.3, -0.8, 5.2, 0xa9b1ae); box(o, -0.05, l + 0.05, sd * W, 0.2, 5.2, 6.7, 0x31424b); box(o, -0.05, l + 0.05, sd * W, 0.3, 6.7, H, 0xa9b1ae);
        box(o, -0.2, 0.2, sd * (W + 0.1), 0.5, -0.8, H, 0x59646a);
        const m = { x: o.x + o.dx * l / 2 - o.dz * sd * W, z: o.z + o.dz * l / 2 + o.dx * sd * W };
        obb(m.x, o.y, m.z, o.dx, o.dz, 0.3, l / 2, H);
        for (let k = 0; k < 3; k++) box(o, -0.05, l + 0.05, sd * (W * (5 - k * 2)) / 6, W / 3 + 0.06, H + k * 0.75 - 0.05, H + k * 0.75 + 0.75, k % 2 ? 0x87928f : 0x7a8683); // the roof, stepped up to its ridge
      }
      box(o, l * 0.3, l * 0.7, 0, 1.6, H + 2.2, H + 2.9, 0x5e686b); // a vent on the ridge
      for (const sd of [-5, 0, 5]) { const x = o.x + o.dx * 6 - o.dz * sd, z = o.z + o.dz * 6 + o.dx * sd, y = o.y + H - 0.4; L.face([x - 0.7, y, z - 0.15], [x + 0.7, y, z - 0.15], [x + 0.7, y, z + 0.15], [x - 0.7, y, z + 0.15], 0xfff2d8); }
    }
    for (const s of [a, b]) { // the gable over each mouth, with the shed's yellow stripe
      const o = along(c, s); box(o, -0.15, 0.15, 0, W * 2 + 0.3, 6.9, H + 0.3, 0xa9b1ae); box(o, -0.2, 0.2, 0, W * 2 + 0.3, 6.6, 6.95, 0xe0b030); box(o, -0.15, 0.15, 0, W * 1.2, H + 0.3, H + 1.6, 0xa9b1ae);
    }
  }
  sidings.forEach((t) => {
    const end = t[t.length - 1].s;
    if (t.use === 'freight') {
      const n = Math.min(26, Math.floor((end - 16) / 15.4)), kinds = pick([['flat'], ['flat', 'flat', 'hopper'], ['hopper'], ['tank', 'tank', 'flat']]);
      for (let k = 0; k < n; k++) {
        const s = 10 + 15.4 * (k + 0.5);
        if (shed && shed.g.includes(t) && s > shed.a - 14 && s < shed.b + 14) continue;
        if (rnd() < 0.07) continue; // (a gap in the rake)
        wagon(along(t, s), pick(kinds)); wagons++;
      }
    }
    // the service road beside each group of three: light towers, huts, heaps of sleepers and rail, containers put down
    if (t.slot !== 2) return;
    for (let s = 30; s < end - 20; s += 78) {
      const o = along(t, s), side = 5.4, x = o.x - o.dz * side, z = o.z + o.dx * side;
      const e = { x, z, y: terrainHeight(x, z) + yardLift(x, z), dx: o.dx, dz: o.dz };
      if (!inRing(SPENCER, x, z)) continue;
      box(e, -0.5, 0.5, 0, 1.0, -0.3, 0.7, 0x8c8983); K.bar([x, e.y, z], [x, e.y + 21, z], 0.34, 0.34, 0x8a9296); box(e, -1.9, 1.9, 0, 0.5, 20.4, 20.7, 0x4a5256); box(e, -1.9, 1.9, 0, 1.3, 20.9, 21.05, 0x4a5256);
      for (let a = -1.5; a <= 1.6; a += 1) for (const sd of [-1, 1]) {
        const P = (u, v) => [x + e.dx * (a + u) - e.dz * sd * (0.28 + v * 0.3), e.y + 20.75 - v * 0.32, z + e.dz * (a + u) + e.dx * sd * (0.28 + v * 0.3)];
        const q = [P(-0.35, 1), P(0.35, 1), P(0.35, 0), P(-0.35, 0)]; if (sd > 0) q.reverse(); L.face(...q, 0xfff0d0); L.face(...q.slice().reverse(), 0xfff0d0);
      }
      solids.push({ minX: x - 0.5, maxX: x + 0.5, minZ: z - 0.5, maxZ: z + 0.5, minY: e.y - 1, maxY: e.y + 20 });
      towers++;
      const what = towers % 4, put = (a) => ({ ...e, x: e.x + e.dx * a, z: e.z + e.dz * a });
      if (what === 1) { const h = put(18); for (let r = 0; r < 5; r++) for (let i = 0; i < 4; i++) box(h, -1.3, 1.3, -0.7 + i * 0.42, 0.26, r * 0.24, r * 0.24 + 0.2, r % 2 ? 0x6a5a48 : 0x756450); obb(h.x, h.y, h.z, h.dx, h.dz, 1.0, 1.4, 1.2); } // sleepers
      else if (what === 2) { const h = put(22); container(h, -3, 6.06, 0, 0, pick(BOXES)); container(h, 4, 12.2, 0, 0, pick(BOXES)); container(h, 4, 12.2, 0, 2.62, pick(BOXES)); obb(h.x + h.dx * 6.6, h.y, h.z + h.dz * 6.6, h.dx, h.dz, 1.3, 9.8, 5.2); }
      else if (what === 3) { const h = put(20); box(h, -3, 3, 0, 2.6, 0, 2.9, 0xd8cfb4); box(h, -3.3, 3.3, 0, 3.1, 2.9, 3.1, 0x5a6468); box(h, -1.8, -0.8, -1.3, 0.08, 0.1, 2.2, 0x35566b); box(h, 0.4, 2.2, -1.3, 0.08, 1.1, 2.2, 0x27343b); obb(h.x, h.y, h.z, h.dx, h.dz, 1.4, 3.1, 3); } // a hut
      else { const h = put(24); for (let i = 0; i < 6; i++) box(h, -9, 9, -0.6 + i * 0.22, 0.09, 0.05, 0.22, 0x5e4030); } // new rail, laid out
    }
  });
  return { wagons, towers, shed: !!shed };
}
