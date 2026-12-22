// Melbourne Zoo, on its real site in Royal Park: the fence, gates, paths, enclosures, buildings and ponds stand where they are
// mapped (js/zoo-data.js, planned in js/zoo-plan.js), modelled in code with the landmarks' building kit. The red-brick main gate
// under its sign, Main Drive's roundels, the netted Great Flight Aviary over its pond, the old carousel, yards with their low walls,
// glass and rails and a board with the animal's name; the length of fence beside the kangaroos is down (js/zoo-escape.js).
// It is built in tiles so that a corner of it is all that is drawn from beside it. The animals are js/zoo-animals.js.
import * as THREE from 'three/webgpu';
import { Kit, canvasTex, front, planCollider, planFronts, seeded, shade, signMaterial, } from './landmark-kit.js';
import { terrainHeight } from './terrain.js';
import { blockAt } from './city-config.js';
import { AVIARY, BREAK, BUILDINGS, CAROUSEL, GATE, PATHS, PONDS, RAIL, RAIL_GATE, RING, SERVICE_GATE, SPECIES_NAME, YARDS, inPlan } from './zoo-plan.js';

const LAWN = 0.41;
const gy = (x, z) => terrainHeight(x, z) + LAWN;
const BRICK = 0x9c4a34, CREAM = 0xe9dfc6, GREEN = 0x2d4a3a, ROOF = 0x7d3b2c, IRON = 0x24302b, TIMBER = 0x7a5f43, ROCK = 0x9b8f7c;
const TILE = 150;

// ---- signs: one sheet, a row each
const ROWS = ['MELBOURNE ZOO', 'RAIL GATE', 'GREAT FLIGHT AVIARY', 'CAFE', ...Object.values(SPECIES_NAME)];
const rowUv = (i) => { const h = 1 / 32, v1 = 1 - i * h; return [[0, v1 - h], [1, v1 - h], [1, v1], [0, v1]]; };
const signTex = () => canvasTex(512, 2048, (g) => {
  g.fillStyle = '#23432f'; g.fillRect(0, 0, 512, 2048);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  ROWS.forEach((t, i) => {
    g.fillStyle = i ? '#23432f' : '#7c2e20'; g.fillRect(0, i * 64, 512, 64);
    g.strokeStyle = '#e8d9ab'; g.lineWidth = 3; g.strokeRect(5, i * 64 + 5, 502, 54);
    g.fillStyle = '#f6ecc9'; let s = i ? 36 : 46; do g.font = `700 ${s--}px Georgia, "Times New Roman", serif`; while (g.measureText(t).width > 476);
    g.fillText(t, 256, i * 64 + 34);
  });
}, false);
const board = (B, F, a, b, y0, y1, o, row) => { const t = rowUv(row); B.poly('sign', [F.P(a, y0, o), F.P(b, y0, o), F.P(b, y1, o), F.P(a, y1, o)], F.n, 0xffffff, t); };

// ---- a flat ribbon along points, laid on the ground
function ribbon(out, pts, w, lift = 0.05) {
  const P = [];
  for (let i = 0; i + 1 < pts.length; i++) { const [a, b] = [pts[i], pts[i + 1]], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 4)); for (let k = 0; k < n; k++) P.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]); }
  P.push(pts[pts.length - 1]);
  let s = 0; const rows = P.map((p, i) => { const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / L, nz = (b[0] - a[0]) / L; if (i) s += Math.hypot(p[0] - P[i - 1][0], p[1] - P[i - 1][1]); return { l: [p[0] + nx * w / 2, p[1] + nz * w / 2], r: [p[0] - nx * w / 2, p[1] - nz * w / 2], s }; });
  const base = out.pos.length / 3, h = typeof lift === 'function' ? lift : (x, z) => gy(x, z) + lift;
  for (const { l, r, s: v } of rows) { out.pos.push(l[0], h(...l), l[1], r[0], h(...r), r[1]); out.uv.push(0, v / 4, w / 4, v / 4); }
  for (let i = 0; i + 1 < rows.length; i++) { const a = base + i * 2; out.idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
}
const sheet = () => ({ pos: [], uv: [], idx: [] });
function flatMesh(q, mat, name) {
  const g = new THREE.BufferGeometry(), nor = new Float32Array(q.pos.length);
  for (let i = 0; i < q.idx.length; i += 3) { // every triangle face up
    const [a, b, c] = [q.idx[i] * 3, q.idx[i + 1] * 3, q.idx[i + 2] * 3], p = q.pos;
    if ((p[b + 2] - p[a + 2]) * (p[c] - p[a]) - (p[b] - p[a]) * (p[c + 2] - p[a + 2]) < 0) [q.idx[i + 1], q.idx[i + 2]] = [q.idx[i + 2], q.idx[i + 1]];
  }
  for (let i = 1; i < nor.length; i += 3) nor[i] = 1;
  g.setAttribute('position', new THREE.Float32BufferAttribute(q.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(q.uv, 2)); g.setIndex(q.idx);
  const m = new THREE.Mesh(g, mat); m.name = name; m.receiveShadow = true; return m;
}
/** a plan filled on the ground, in small enough pieces to follow it */
function floor(out, plan, lift) {
  const V = plan.map((p) => new THREE.Vector2(...p));
  let T = THREE.ShapeUtils.triangulateShape(V, []).map((t) => t.map((i) => plan[i]));
  for (let k = 0; k < 6; k++) T = T.flatMap(([a, b, c]) => { // halve the longest side while it is long
    const L = [[a, b, c], [b, c, a], [c, a, b]].map((t) => [Math.hypot(t[0][0] - t[1][0], t[0][1] - t[1][1]), t]).sort((p, q) => q[0] - p[0])[0];
    if (L[0] < 14) return [[a, b, c]]; const [p, q, r] = L[1], m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]; return [[p, m, r], [m, q, r]];
  });
  for (const t of T) { const b = out.pos.length / 3; for (const [x, z] of t) { out.pos.push(x, (typeof lift === 'number' ? gy(x, z) + lift : lift(x, z)), z); out.uv.push(x / 5, z / 5); } out.idx.push(b, b + 1, b + 2); }
}

function groundTex(base, dots, seed) {
  const r = seeded(seed);
  return canvasTex(256, 256, (g, w, h) => { g.fillStyle = base; g.fillRect(0, 0, w, h); for (let i = 0; i < 2600; i++) { g.fillStyle = dots[(r() * dots.length) | 0]; g.globalAlpha = 0.1 + r() * 0.35; const s = 0.6 + r() * 2.6; g.beginPath(); g.ellipse(r() * w, r() * h, s, s * (0.5 + r() * 0.5), r() * 3, 0, 7); g.fill(); } g.globalAlpha = 1; });
}

// ---- pieces (each drawn by a Kit, in world metres less the tile's corner)
const rel = (o) => (x, z) => [x - o[0], z - o[1]];
/** a straight run of the boundary: brick footing, piers, green palings */
function fenceRun(B, o, a, b, h = 2.5) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(L / 5)), R = rel(o);
  for (let i = 0; i < n; i++) {
    const p = [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n], q = [a[0] + ((b[0] - a[0]) * (i + 1)) / n, a[1] + ((b[1] - a[1]) * (i + 1)) / n];
    const y = Math.min(gy(...p), gy(...q)), F = front(...R(...p), ...R(...q));
    B.block('stone', F, 0, F.L, y - 0.6, y + 0.55, -0.14, 0.14, BRICK, B.far ? 'fkt' : 'fkt');
    B.block('stone', F, -0.22, 0.22, y - 0.6, y + h, -0.22, 0.22, BRICK, 'fklr'); B.block('stone', F, -0.28, 0.28, y + h, y + h + 0.14, -0.28, 0.28, CREAM, 'fklrt');
    if (B.far) { B.block('paint', F, 0.2, F.L - 0.2, y + 0.55, y + h - 0.15, -0.02, 0.02, 0x3c5647, 'fk'); continue; }
    for (const r of [0.75, h - 0.3]) B.block('metal', F, 0.2, F.L - 0.2, y + r - 0.03, y + r + 0.03, -0.03, 0.03, IRON, 'fkt');
    const m = Math.round(F.L / 0.3); for (let k = 1; k < m; k++) { const s = (k * F.L) / m; B.block('metal', F, s - 0.018, s + 0.018, y + 0.55, y + h - 0.12 + (k % 2) * 0.1, -0.018, 0.018, IRON, 'fk'); }
  }
}
function hipRoof(B, plan, y, rise, over, tone) { // (a roof that draws in to its middle: right for the small, squarish pavilions here)
  const n = plan.length, c = [0, 1].map((e) => plan.reduce((a, p) => a + p[e], 0) / n), k = 0.12;
  const out = plan.map((p) => { const d = Math.hypot(p[0] - c[0], p[1] - c[1]) || 1; return [p[0] + ((p[0] - c[0]) / d) * over, p[1] + ((p[1] - c[1]) / d) * over]; }), top = plan.map((p) => [c[0] + (p[0] - c[0]) * k, c[1] + (p[1] - c[1]) * k]);
  for (let i = 0; i < n; i++) { const j = (i + 1) % n, m = [(out[i][0] + out[j][0]) / 2 - c[0], (out[i][1] + out[j][1]) / 2 - c[1]]; B.poly('paint', [[out[i][0], y, out[i][1]], [out[j][0], y, out[j][1]], [top[j][0], y + rise, top[j][1]], [top[i][0], y + rise, top[i][1]]], [m[0], 8, m[1]], shade(tone, 0.92 + (i % 2) * 0.12)); }
  B.plate('paint', top, y + rise, tone); B.plate('paint', out, y - 0.02, 0xd9cfb8, -1);
}
const convexish = (p) => { let s = 0, bad = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length], c = p[(i + 2) % p.length], k = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]); if (Math.abs(k) < 0.4) continue; if (!s) s = Math.sign(k); else if (Math.sign(k) !== s) bad++; } return bad === 0; };
function building(B, o, b, rnd) {
  const R = rel(o), plan = b.p.map((p) => R(...p)), ys = b.p.map((p) => gy(...p)), lo = Math.min(...ys), y = Math.max(...ys), big = (b.box[2] - b.box[0]) * (b.box[3] - b.box[1]) > 500;
  const h = big ? 4.6 : 3.1, wood = rnd() < 0.55, tone = wood ? [0x8a6c4c, 0x6f5a45, 0x5d6b58][(rnd() * 3) | 0] : [BRICK, 0xcbbf9f, 0xb79b78][(rnd() * 3) | 0], hip = convexish(plan) && !big;
  for (const F of planFronts(plan)) {
    B.wall(wood ? 'paint' : 'stone', F, 0, F.L, lo - 0.5, y + h, null, tone);
    if (F.L < 2.4) continue;
    const n = Math.max(1, Math.floor(F.L / 3.4)), s = F.L / n;
    for (let i = 0; i < n; i++) { const c = (i + 0.5) * s, door = i === (n >> 1) && F.L > 5, a = c - (door ? 0.7 : 0.65), e = c + (door ? 0.7 : 0.65), y0 = y + (door ? 0 : 0.95); B.block('paint', F, a - 0.1, e + 0.1, y0 - 0.06, y + 2.42, 0, 0.07, CREAM, 'flrt'); B.poly('glass', [F.P(a, y0, 0.085), F.P(e, y0, 0.085), F.P(e, y + 2.3, 0.085), F.P(a, y + 2.3, 0.085)], F.n, 0x5f7378, [0.35 + rnd() * 0.5, 0.05]); }
    if (wood && !B.far) for (let v = 0.4; v < h; v += 0.4) B.block('paint', F, 0, F.L, y + v - 0.012, y + v + 0.012, 0, 0.02, shade(tone, 0.72), 'f');
    if (!hip) B.block('paint', F, -0.1, F.L + 0.1, y + h, y + h + 0.4, -0.2, 0.14, big ? GREEN : CREAM, 'fkt');
  }
  if (hip) hipRoof(B, plan, y + h, 1.9, 0.6, [ROOF, 0x55606a, 0x5c4a38][(rnd() * 3) | 0]); else B.plate('paint', plan, y + h + 0.1, 0x8b9088);
}
const YARD_STYLE = { elephant: ['wall', 1.5], rhino: ['wall', 1.4], lion: ['glass', 3.4], tiger: ['glass', 3.6], gorilla: ['glass', 3.0], orangutan: ['glass', 3.4], baboon: ['wall', 1.7], lemur: ['wall', 1.3], giraffe: ['rail', 1.7], zebra: ['rail', 1.5], roo: ['rail', 1.25], emu: ['rail', 1.4], wallaby: ['rail', 1.2], penguin: ['low', 1.0], seal: ['low', 1.05], otter: ['low', 1.0], meerkat: ['low', 0.9], tortoise: ['low', 0.7] };
export const yardFence = (y) => YARD_STYLE[y.species] || (y.area > 350 ? ['rail', 1.4] : ['mesh', 2.8]);
/** which side of a yard looks on a path: its board and its seats go there */
function pathSide(y) {
  let best = null;
  y.p.forEach((a, i) => { const b = y.p[(i + 1) % y.p.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 5) return; const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; for (const p of PATHS) for (const q of p.pts) { const d = Math.hypot(q[0] - m[0], q[1] - m[1]); if (!best || d < best.d) best = { d, i }; } });
  return best?.i ?? 0;
}
function yard(B, o, y, rnd) {
  const R = rel(o), [style, h] = yardFence(y), side = pathSide(y);
  const centre = y.c;
  y.p.forEach((a, i) => {
    const b = y.p[(i + 1) % y.p.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(L / 4)), inn = front(...R(...a), ...R(...b)), out = inPlan(y.p, (a[0] + b[0]) / 2 + inn.n[0] * 0.5, (a[1] + b[1]) / 2 + inn.n[2] * 0.5) ? -1 : 1;
    for (let k = 0; k < n; k++) {
      const p = [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n], q = [a[0] + ((b[0] - a[0]) * (k + 1)) / n, a[1] + ((b[1] - a[1]) * (k + 1)) / n], g = Math.min(gy(...p), gy(...q)), F = front(...R(...p), ...R(...q));
      if (style === 'rail') {
        B.block('paint', F, -0.09, 0.09, g - 0.4, g + h, -0.09, 0.09, TIMBER, 'fklrt');
        for (const r of B.far ? [h * 0.6] : [0.35, 0.7, 1.05, 1.4].filter((v) => v < h)) B.block('paint', F, 0, F.L, g + r - 0.07, g + r + 0.07, -0.035, 0.035, 0x8b7151, 'fkt');
      } else if (style === 'mesh') {
        B.block('metal', F, -0.05, 0.05, g - 0.4, g + h, -0.05, 0.05, IRON, 'fklr'); B.block('stone', F, 0, F.L, g - 0.4, g + 0.4, -0.12, 0.12, ROCK, 'fkt');
        for (const r of [h / 2, h]) B.block('metal', F, 0, F.L, g + r - 0.03, g + r + 0.03, -0.03, 0.03, IRON, 'fktb');
        if (!B.far) { const m = Math.round(F.L / 0.4); for (let s = 1; s < m; s++) B.block('metal', F, (s * F.L) / m - 0.008, (s * F.L) / m + 0.008, g + 0.4, g + h, -0.008, 0.008, 0x3f4b45, 'fk'); }
      } else {
        const w = style === 'glass' ? 0.8 : h, t = 0.2 + rnd() * 0.05;
        B.block('stone', F, 0, F.L, g - 0.5, g + w, -t, t, shade(ROCK, 0.9 + rnd() * 0.2), 'fkt'); B.block('paint', F, 0, F.L, g + w, g + w + 0.09, -t - 0.06, t + 0.06, style === 'glass' ? TIMBER : CREAM, 'fkt');
        if (style === 'glass') { B.block('metal', F, -0.06, 0.06, g + w, g + h, -0.06, 0.06, IRON, 'fklr'); B.block('metal', F, 0, F.L, g + h - 0.08, g + h, -0.06, 0.06, IRON, 'fktb'); }
      }
    }
    if (i === side && y.species) { // the board, on two posts just outside
      const F = out > 0 ? front(...R(...a), ...R(...b)) : front(...R(...b), ...R(...a)), s = F.L / 2, g = gy((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
      for (const e of [-1.2, 1.2]) B.block('paint', F, s + e - 0.06, s + e + 0.06, g - 0.3, g + 1.75, 0.6, 0.72, TIMBER, 'fklrt');
      B.block('paint', F, s - 1.35, s + 1.35, g + 1.05, g + 1.72, 0.7, 0.76, GREEN, 'fklrtb'); board(B, F, s - 1.3, s + 1.3, g + 1.1, g + 1.67, 0.775, ROWS.indexOf(SPECIES_NAME[y.species]));
    }
  });
  // rocks, a log and a shelter for them
  if (y.area > 120) {
    const k = Math.min(9, 3 + y.area / 300);
    for (let i = 0; i < k; i++) { const x = y.box[0] + rnd() * (y.box[2] - y.box[0]), z = y.box[1] + rnd() * (y.box[3] - y.box[1]), r = 0.5 + rnd() * 1.1; if (![[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2]].every(([a, b]) => inPlan(y.p, x + a, z + b)) || BUILDINGS.some((q) => inPlan(q.p, x, z))) continue; const [a, b] = R(x, z), g = gy(x, z); B.lathe('stone', a, b, [[r * 1.05, g - 0.3], [r, g + r * 0.25], [r * 0.7, g + r * 0.62], [r * 0.2, g + r * 0.8]], shade(ROCK, 0.8 + rnd() * 0.35), 7); }
    if (y.area > 350) { const [x, z] = [centre[0] + (rnd() - 0.5) * 8, centre[1] + (rnd() - 0.5) * 8]; if (inPlan(y.p, x, z) && inPlan(y.p, x + 4, z + 3) && inPlan(y.p, x - 4, z - 3) && !BUILDINGS.some((q) => inPlan(q.p, x, z))) { const [a, b] = R(x, z), g = gy(x, z), F = front(a - 3, b + 2, a + 3, b + 2); for (const [s, d] of [[0.2, -0.2], [5.8, -0.2], [0.2, -3.8], [5.8, -3.8]]) B.block('paint', F, s - 0.1, s + 0.1, g - 0.4, g + (d > -1 ? 2.9 : 2.4), d - 0.1, d + 0.1, TIMBER, 'fklr'); B.poly('paint', [F.P(-0.5, g + 3, 0.4), F.P(6.5, g + 3, 0.4), F.P(6.5, g + 2.4, -4.4), F.P(-0.5, g + 2.4, -4.4)], [0, 1, 0], 0x7d8a86); B.poly('paint', [F.P(-0.5, g + 2.95, 0.4), F.P(6.5, g + 2.95, 0.4), F.P(6.5, g + 2.35, -4.4), F.P(-0.5, g + 2.35, -4.4)], [0, -1, 0], 0x5b4a38); } }
  }
}
function mainGate(B, o) {
  const R = rel(o), F = front(...R(...GATE.a), ...R(...GATE.b)), y = gy((GATE.a[0] + GATE.b[0]) / 2, (GATE.a[1] + GATE.b[1]) / 2), m = GATE.mid, w = GATE.half, lod = B.far;
  // two brick lodges with tiled roofs, and between them the arch
  for (const [a, b] of [[m - w - 17, m - w], [m + w, m + w + 17]]) {
    const P = [[a, 0.4], [b, 0.4], [b, -7.6], [a, -7.6]].map(([s, d]) => { const p = F.P(s, 0, d); return [p[0], p[2]]; });
    for (const W of planFronts(P)) {
      const n = Math.max(1, Math.round(W.L / 3.3)), s = W.L / n;
      B.block('stone', W, 0, W.L, y - 0.8, y + 0.7, 0, 0.1, 0x6d6157, 'ft'); B.wall('stone', W, 0, W.L, y + 0.5, y + 4.4, null, BRICK); B.block('stone', W, -0.05, W.L + 0.05, y + 3.5, y + 3.75, 0, 0.09, CREAM, 'ftb');
      for (let i = 0; i < n; i++) { const c = (i + 0.5) * s; B.block('stone', W, c - 0.85, c + 0.85, y + 0.95, y + 3.2, 0, 0.1, CREAM, 'flrt'); B.poly('glass', [W.P(c - 0.7, y + 1.08, 0.12), W.P(c + 0.7, y + 1.08, 0.12), W.P(c + 0.7, y + 3.05, 0.12), W.P(c - 0.7, y + 3.05, 0.12)], W.n, 0x6d8085, [0.85, 0.05]); if (!lod) for (const [p, q, r, t] of [[c - 0.03, c + 0.03, 1.08, 3.05], [c - 0.7, c + 0.7, 2.35, 2.42]]) B.block('paint', W, p, q, y + r, y + t, 0.1, 0.15, 0xf0ead8, 'f'); }
    }
    hipRoof(B, P, y + 4.4, 3, 0.9, ROOF);
  }
  for (const s of [m - w, m + w]) { // the piers, stone-capped, a ball on each
    B.block('stone', F, s - 0.9, s + 0.9, y - 0.8, y + 6.6, -1, 0.9, BRICK, 'fklr'); for (const v of [1, 2.6, 4.2, 5.8]) B.block('stone', F, s - 0.95, s + 0.95, y + v, y + v + 0.28, -1.05, 0.95, CREAM, 'fklrtb');
    B.block('stone', F, s - 1.15, s + 1.15, y + 6.6, y + 7, -1.25, 1.15, CREAM, 'fklrtb'); const p = F.P(s, 0, -0.05); B.lathe('stone', p[0], p[2], [[0.3, y + 7], [0.6, y + 7.35], [0.66, y + 7.7], [0.45, y + 8.1], [0.02, y + 8.3]], CREAM, 10);
  }
  const N = lod ? 6 : 16; // the sign's arch
  for (const d of [-0.25, 0.25]) for (let i = 0; i < N; i++) { const at = (t) => F.P(m - w + 0.8 + (2 * w - 1.6) * t, y + 5.1 + Math.sin(Math.PI * t) * 2.1, d); B.beam('metal', at(i / N), at((i + 1) / N), 0.14, IRON); }
  B.block('paint', F, m - w + 0.9, m + w - 0.9, y + 4.3, y + 5.6, -0.12, 0.12, GREEN, 'fklrtb'); board(B, F, m - w + 1.1, m + w - 1.1, y + 4.42, y + 5.48, 0.14, 0);
  const K = front(...R(...GATE.b), ...R(...GATE.a)); board(B, K, K.L - (m + w - 1.1), K.L - (m - w + 1.1), y + 4.42, y + 5.48, 0.14, 0);
  if (!lod) for (const e of [-1, 1]) for (let i = 0; i < 9; i++) { const s = m + e * (w - 1), q = F.P(s, 0, -0.9 - i * 0.42); B.beam('metal', [q[0], y, q[2]], [q[0], y + 2.3, q[2]], 0.05, IRON); if (i) { const p = F.P(s, 0, -0.9 - (i - 1) * 0.42); for (const v of [0.3, 1.2, 2.2]) B.beam('metal', [p[0], y + v, p[2]], [q[0], y + v, q[2]], 0.05, IRON); } } // the gates, folded back
  for (const s of [m - w - 3.4, m + w + 3.4]) { const p = F.P(s, 0, 5); B.lathe('metal', p[0], p[2], [[0.2, y - 0.2], [0.16, y + 0.7], [0.06, y + 0.8], [0.05, y + 4]], IRON, 8); B.lathe('lamp', p[0], p[2], [[0.1, y + 4], [0.3, y + 4.25], [0.28, y + 4.6], [0.04, y + 4.8]], 0xffe2b0, 8); }
}
function railGate(B, o) {
  const R = rel(o), F = front(...R(RAIL_GATE.x + RAIL_GATE.half, RAIL_GATE.z), ...R(RAIL_GATE.x - RAIL_GATE.half, RAIL_GATE.z)), y = gy(RAIL_GATE.x, RAIL_GATE.z + 3);
  for (const s of [0, F.L]) { B.block('stone', F, s - 0.6, s + 0.6, y - 0.6, y + 4.6, -0.6, 0.6, BRICK, 'fklr'); B.block('stone', F, s - 0.8, s + 0.8, y + 4.6, y + 5, -0.8, 0.8, CREAM, 'fklrtb'); }
  B.block('paint', F, 0.6, F.L - 0.6, y + 3.5, y + 4.5, -0.1, 0.1, GREEN, 'fklrtb'); board(B, F, F.L / 2 - 4, F.L / 2 + 4, y + 3.55, y + 4.45, 0.12, 1);
}
function carousel(B, o) {
  const [x, z] = rel(o)(CAROUSEL.x, CAROUSEL.z), y = gy(CAROUSEL.x, CAROUSEL.z), r = CAROUSEL.r - 1.6, N = 16, at = (a, q, h) => [x + Math.cos(a) * q, h, z + Math.sin(a) * q];
  B.lathe('paint', x, z, [[r + 0.6, y - 0.4], [r + 0.6, y + 0.3], [0, y + 0.31]], 0x8c3b2e, 24); B.lathe('paint', x, z, [[1.3, y + 0.3], [1.3, y + 3.9]], CREAM, 12);
  for (let i = 0; i < N; i++) { const a = (i / N) * 6.2832, b = ((i + 1) / N) * 6.2832, t = i % 2 ? 0xc23b30 : 0xf3e7c6, n = [Math.cos((a + b) / 2), 1.5, Math.sin((a + b) / 2)]; B.poly('paint', [at(a, r + 1, y + 3.9), at(b, r + 1, y + 3.9), at(b, 0.4, y + 6.4), at(a, 0.4, y + 6.4)], n, t); B.poly('paint', [at(a, r + 1, y + 3.3), at(b, r + 1, y + 3.3), at(b, r + 1, y + 3.9), at(a, r + 1, y + 3.9)], [n[0], 0, n[2]], i % 2 ? 0xe2b84a : 0x2c5d74); B.poly('paint', [at(a, r + 1, y + 3.88), at(b, r + 1, y + 3.88), at(b, 0.4, y + 3.88)], [0, -1, 0], 0xf3e7c6);
    if (i % 2 === 0) { const p = at(a, r - 0.2, 0); B.lathe('metal', p[0], p[2], [[0.05, y + 0.3], [0.05, y + 3.9]], 0xd9b454, 6); const q = at(a + 0.2, r - 0.3, 0); B.lathe('lamp', q[0], q[2], [[0.02, y + 3.62], [0.11, y + 3.7], [0.02, y + 3.82]], 0xffdc90, 6); } }
  if (!B.far) for (let i = 0; i < 20; i++) { // the horses: a barrel, a neck, a head, legs flying
    const inner = i % 2, a = (i / 20) * 6.2832, q = inner ? r - 2.6 : r - 1.1, h = y + 1.15 + Math.sin(i * 2.4) * 0.25, tone = [0xf4efe2, 0x8a5a34, 0x2f2a28, 0xc9a46a][i % 4], t = [-Math.sin(a), Math.cos(a)], p = at(a, q, h), P = (f, u) => [p[0] + t[0] * f, p[1] + u, p[2] + t[1] * f];
    B.beam('paint', P(-0.55, 0), P(0.5, 0.05), 0.36, tone, 0.42); B.beam('paint', P(0.42, 0.1), P(0.78, 0.62), 0.2, tone, 0.26); B.beam('paint', P(0.7, 0.62), P(1.1, 0.42), 0.17, tone, 0.2); B.beam('paint', P(-0.55, 0.12), P(-0.95, -0.25), 0.1, 0x3a2c22);
    for (const [f, d] of [[0.42, 0.42], [0.3, 0.1], [-0.4, -0.2], [-0.5, -0.5]]) B.beam('paint', P(f, -0.1), P(f + d * 0.7, -0.72), 0.1, tone); B.beam('paint', P(-0.18, 0.2), P(0.2, 0.22), 0.4, 0xb23b32, 0.14); B.lathe('metal', p[0], p[2], [[0.03, y + 0.3], [0.03, y + 3.9]], 0xe0bf62, 6);
  }
}
function aviary(B, o) { // hoops over the wetland with a net of cables between
  const R = rel(o), { x, z, rx, rz, h } = AVIARY, y = gy(x, z), N = B.far ? 6 : 10, M = B.far ? 10 : 20;
  const at = (u, v) => { const a = v * Math.PI, sx = Math.sqrt(Math.max(0, 1 - (u * 2 - 1) ** 2)), px = x + (u * 2 - 1) * rx, k = 0.35 + 0.65 * sx, pz = z + Math.cos(a) * rz * k, [p, q] = R(px, pz); return [p, y - 0.3 + Math.sin(a) * h * (0.55 + 0.45 * sx), q]; };
  for (let i = 0; i <= N; i++) for (let j = 0; j < M; j++) B.beam('metal', at(i / N, j / M), at(i / N, (j + 1) / M), i % 2 && !B.far ? 0.09 : 0.24, 0xdadfdb);
  for (let j = 0; j <= M; j += B.far ? 5 : 1) for (let i = 0; i < N; i++) B.beam('metal', at(i / N, j / M), at((i + 1) / N, j / M), j % 5 ? 0.035 : 0.12, 0xb9c4bf);
  if (!B.far) for (let i = 0; i < N * 3; i++) if (i % 3) for (let j = 0; j < M; j++) B.beam('metal', at(i / (N * 3), j / M), at(i / (N * 3), (j + 1) / M), 0.03, 0xaab6b0);
}
function brokenFence(B, o, rnd) { // the panels the kangaroo went through: flat on the grass, a pier snapped off, bricks everywhere
  const R = rel(o), { x, z } = BREAK;
  for (let i = 0; i < 4; i++) { const px = x - 3 - i * 1.8, pz = z - 5 + i * 3.2, a = 0.5 + i * 0.5, [p, q] = R(px, pz), g = gy(px, pz) + 0.1, c = Math.cos(a), s = Math.sin(a); for (let k = 0; k < 14; k++) { const t = (k / 13 - 0.5) * 4; B.beam('metal', [p + c * t - s * 1, g + (k % 3) * 0.05, q + s * t + c * 1], [p + c * t + s * 1, g + 0.12 + i * 0.12, q + s * t - c * 1], 0.035, IRON); } for (const e of [-0.8, 0.8]) B.beam('metal', [p - c * 2 - s * e, g + 0.05, q - s * 2 + c * e], [p + c * 2 - s * e, g + 0.08, q + s * 2 + c * e], 0.06, IRON); }
  for (let i = 0; i < 46; i++) { const r = Math.abs(rnd() - rnd()) * 11, a = rnd() * 6.283, px = x - 2 + Math.cos(a) * r, pz = z + Math.sin(a) * r, [p, q] = R(px, pz), g = gy(px, pz), t = rnd() * 3; B.beam('stone', [p, g + 0.04, q], [p + Math.cos(t) * 0.24, g + 0.05, q + Math.sin(t) * 0.24], 0.12, shade(BRICK, 0.8 + rnd() * 0.4), 0.09); }
}

export function buildZoo(group, colliders) {
  const root = new THREE.Group(); root.name = 'MelbourneZoo'; group.add(root);
  const sign = signMaterial(signTex());
  // --- the ground: paths, yards, ponds
  const lay = (mat, k) => { mat.polygonOffset = true; mat.polygonOffsetFactor = -k; mat.polygonOffsetUnits = -k * 2; return mat; };
  const path = sheet(), sand = sheet(), turf = sheet(), water = sheet();
  for (const p of PATHS) ribbon(path, p.pts, p.w, 0.06);
  floor(path, Array.from({ length: 20 }, (_, i) => [CAROUSEL.x + Math.cos(i * 0.3142) * (CAROUSEL.r + 2.4), CAROUSEL.z + Math.sin(i * 0.3142) * (CAROUSEL.r + 2.4)]), 0.055);
  const GRASSY = new Set(['roo', 'wallaby', 'emu', 'zebra', 'giraffe', 'wombat', 'gorilla', 'lemur', 'pelican']);
  for (const y of YARDS) floor(GRASSY.has(y.species) ? turf : sand, y.p, 0.035);
  for (const p of PONDS) { const g = Math.min(...p.p.map((q) => gy(...q))) + 0.09; floor(water, p.p, () => g + 0.05); }
  root.add(flatMesh(path, lay(new THREE.MeshStandardNodeMaterial({ map: groundTex('#b9a684', ['#8f7f62', '#d8c8a6', '#a08d6c', '#6f624c'], 5), roughness: 0.96 }), 3), 'ZooPaths'));
  root.add(flatMesh(sand, lay(new THREE.MeshStandardNodeMaterial({ map: groundTex('#b08a5c', ['#8a6840', '#cfae7c', '#997548', '#6d5232'], 7), roughness: 1 }), 2), 'ZooSand'));
  root.add(flatMesh(turf, lay(new THREE.MeshStandardNodeMaterial({ map: groundTex('#8f9253', ['#6c7a3a', '#b7aa68', '#a08f56', '#5d6b34'], 9), roughness: 1 }), 2), 'ZooTurf'));
  root.add(flatMesh(water, lay(new THREE.MeshStandardNodeMaterial({ color: 0x2f5a57, roughness: 0.08, metalness: 0.15 }), 4), 'ZooPonds'));
  // --- the railway past the Rail Gate
  const ballast = sheet(), rails = sheet(), sleepers = sheet(), onRoad = (x, z) => !blockAt(x, z), rh = (up) => (x, z) => terrainHeight(x, z) + (onRoad(x, z) ? 0.03 : LAWN + 0.06) + up;
  for (const r of RAIL) {
    ribbon(ballast, r, 3.6, rh(0)); const step = [];
    for (let i = 0; i + 1 < r.length; i++) { const [a, b] = [r[i], r[i + 1]], L = Math.hypot(b[0] - a[0], b[1] - a[1]), u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; for (let t = 0; t < L; t += 1.1) step.push([a[0] + u[0] * t, a[1] + u[1] * t, u]); }
    for (const [x, z, u] of step) ribbon(sleepers, [[x - u[1] * 1.25, z + u[0] * 1.25], [x + u[1] * 1.25, z - u[0] * 1.25]], 0.26, rh(0.05));
    for (const e of [-0.8, 0.8]) ribbon(rails, r.map((p, i) => { const a = r[Math.max(0, i - 1)], b = r[Math.min(r.length - 1, i + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [p[0] - ((b[1] - a[1]) / L) * e, p[1] + ((b[0] - a[0]) / L) * e]; }), 0.1, rh(0.11));
  }
  root.add(flatMesh(ballast, lay(new THREE.MeshStandardNodeMaterial({ map: groundTex('#77716a', ['#4f4b46', '#9b958c', '#625c55', '#b5aea3'], 11), roughness: 1 }), 2), 'UpfieldBallast'));
  root.add(flatMesh(sleepers, lay(new THREE.MeshStandardNodeMaterial({ color: 0x8b8982, roughness: 0.95 }), 3), 'UpfieldSleepers'), flatMesh(rails, lay(new THREE.MeshStandardNodeMaterial({ color: 0x8d8078, roughness: 0.35, metalness: 0.8 }), 4), 'UpfieldRails'));

  // --- everything standing, in tiles
  const tiles = new Map(), put = (x, z, draw) => { const k = `${Math.floor(x / TILE)},${Math.floor(z / TILE)}`; (tiles.get(k) || tiles.set(k, []).get(k)).push(draw); };
  const thin = (a, b, w, top, name) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, n = [(-(b[1] - a[1]) / L) * w, ((b[0] - a[0]) / L) * w], g = Math.min(gy(...a), gy(...b)); colliders.push(planCollider([[a[0] + n[0], a[1] + n[1]], [b[0] + n[0], b[1] + n[1]], [b[0] - n[0], b[1] - n[1]], [a[0] - n[0], a[1] - n[1]]], g - 1.5, Math.max(gy(...a), gy(...b)) + top, name)); };
  // the boundary in short runs, but for the gates, the break and the bits of the gate buildings in the mapped line
  const gateMid = [GATE.a[0] + (GATE.b[0] - GATE.a[0]) * (GATE.mid / Math.hypot(GATE.b[0] - GATE.a[0], GATE.b[1] - GATE.a[1])), GATE.a[1] + (GATE.b[1] - GATE.a[1]) * (GATE.mid / Math.hypot(GATE.b[0] - GATE.a[0], GATE.b[1] - GATE.a[1]))];
  const open = (x, z) => Math.hypot(x - gateMid[0], z - gateMid[1]) < GATE.half + 16.6 || Math.hypot(x - BREAK.x, z - BREAK.z) < BREAK.half || Math.hypot(x - RAIL_GATE.x, z - RAIL_GATE.z) < RAIL_GATE.half + 0.5 || Math.hypot(x - SERVICE_GATE.x, z - SERVICE_GATE.z) < SERVICE_GATE.half;
  for (let i = 0; i < RING.length; i++) {
    const a = RING[i], b = RING[(i + 1) % RING.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(L / 2));
    let from = null; const P = (k) => [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n];
    for (let k = 0; k <= n; k++) {
      const shut = k === n || open(...P(k + 0.5)) || k - (from ?? k) >= 15;
      if (from === null && k < n && !open(...P(k + 0.5))) from = k;
      if (from !== null && shut && k > from) { const p = P(from), q = P(k); put((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (B, o) => fenceRun(B, o, p, q)); thin(p, q, 0.25, 2.6, 'zoo-fence'); from = k < n && !open(...P(k + 0.5)) ? k : null; }
    }
  }
  put(...gateMid, mainGate); put(RAIL_GATE.x, RAIL_GATE.z, railGate); put(CAROUSEL.x, CAROUSEL.z, carousel); put(AVIARY.x, AVIARY.z, aviary); put(BREAK.x, BREAK.z, (B, o) => brokenFence(B, o, seeded(77)));
  { // the gate's lodges and piers
    const F = front(...GATE.a, ...GATE.b), y = gy(...gateMid), m = GATE.mid, w = GATE.half, sq = (a, b, i, o) => [[a, o], [b, o], [b, i], [a, i]].map(([s, d]) => { const p = F.P(s, 0, d); return [p[0], p[2]]; });
    for (const [a, b] of [[m - w - 17, m - w + 0.9], [m + w - 0.9, m + w + 17]]) colliders.push(planCollider(sq(a, b, -7.6, 0.5), y - 2, y + 7, 'zoo-gate'));
    colliders.push(planCollider(Array.from({ length: 12 }, (_, i) => [CAROUSEL.x + Math.cos(i * 0.5236) * 7.2, CAROUSEL.z + Math.sin(i * 0.5236) * 7.2]), gy(CAROUSEL.x, CAROUSEL.z) - 1, gy(CAROUSEL.x, CAROUSEL.z) + 6, 'zoo-carousel'));
  }
  BUILDINGS.forEach((b) => { if (Math.hypot(b.box[0] - AVIARY.x, b.box[1] - AVIARY.z) < 6) return; put((b.box[0] + b.box[2]) / 2, (b.box[1] + b.box[3]) / 2, (B, o) => building(B, o, b, seeded(b.i * 97 + 5))); const g = b.p.map((p) => gy(...p)); colliders.push(planCollider(b.p, Math.min(...g) - 1, Math.max(...g) + 4.6, 'zoo-building')); });
  for (const y of YARDS) { put(...y.c, (B, o) => yard(B, o, y, seeded(y.i * 131 + 3))); const h = yardFence(y)[1]; y.p.forEach((a, i) => thin(a, y.p[(i + 1) % y.p.length], 0.12, h, 'zoo-yard')); }
  // benches, bins and lamps along the paths
  const rnd = seeded(41);
  for (const p of PATHS) { let s = 8; for (let i = 0; i + 1 < p.pts.length; i++) { const [a, b] = [p.pts[i], p.pts[i + 1]], L = Math.hypot(b[0] - a[0], b[1] - a[1]); for (; s < L; s += 17) { const t = s / L, e = rnd() < 0.5 ? 1 : -1, n = [(-(b[1] - a[1]) / L) * e, ((b[0] - a[0]) / L) * e], x = a[0] + (b[0] - a[0]) * t + n[0] * (p.w / 2 + 0.55), z = a[1] + (b[1] - a[1]) * t + n[1] * (p.w / 2 + 0.55); if (YARDS.some((y) => inPlan(y.p, x, z)) || BUILDINGS.some((q) => inPlan(q.p, x, z)) || PATHS.some((q) => q !== p && q.pts.some((v) => Math.hypot(v[0] - x, v[1] - z) < q.w / 2 + 1)) || open(x, z)) continue;
    const lamp = rnd() < 0.55; put(x, z, (B, o) => { const [q, r] = rel(o)(x, z), g = gy(x, z); if (lamp) { B.lathe('metal', q, r, [[0.13, g - 0.2], [0.1, g + 0.5], [0.045, g + 0.6], [0.04, g + 3.2]], IRON, 7); B.lathe('lamp', q, r, [[0.06, g + 3.2], [0.2, g + 3.4], [0.18, g + 3.65], [0.03, g + 3.8]], 0xffe0ac, 7); } else { const u = [(b[0] - a[0]) / L * e, (b[1] - a[1]) / L * e], F = front(q + u[0] * 0.9, r + u[1] * 0.9, q - u[0] * 0.9, r - u[1] * 0.9), S = F.n[0] * n[0] + F.n[2] * n[1] > 0 ? -1 : 1; B.block('paint', F, 0, 1.8, g + 0.4, g + 0.46, -0.24, 0.24, TIMBER, 'fklrtb'); B.block('paint', F, 0, 1.8, g + 0.6, g + 0.92, S > 0 ? -0.28 : 0.22, S > 0 ? -0.22 : 0.28, TIMBER, 'fklrtb'); for (const v of [0.15, 1.65]) B.block('metal', F, v - 0.04, v + 0.04, g - 0.1, g + 0.4, -0.2, 0.2, IRON, 'fklr'); } }); } s -= L; } }
  let tris = 0, calls = 0;
  for (const [k, list] of tiles) {
    const [i, j] = k.split(',').map(Number), o = [(i + 0.5) * TILE, (j + 0.5) * TILE], lod = new THREE.LOD();
    lod.name = `Zoo ${k}`;
    for (const far of [false, true]) { const B = new Kit(far); for (const d of list) d(B, o); const m = B.meshes(sign); if (!far) { tris += B.tris; calls += m.children.length; } lod.addLevel(m, far ? 230 : 0); }
    lod.position.set(o[0], 0, o[1]);
    root.add(lod);
  }
  // sheets of glass before the cats and the apes
  const G = { pos: [], uv: [], idx: [] };
  for (const y of YARDS) { const [style, h] = yardFence(y); if (style !== 'glass') continue; y.p.forEach((a, i) => { const b = y.p[(i + 1) % y.p.length], g0 = gy(...a), g1 = gy(...b), n = G.pos.length / 3; G.pos.push(a[0], g0 + 0.85, a[1], b[0], g1 + 0.85, b[1], b[0], g1 + h - 0.08, b[1], a[0], g0 + h - 0.08, a[1]); G.uv.push(0, 0, 1, 0, 1, 1, 0, 1); G.idx.push(n, n + 1, n + 2, n, n + 2, n + 3); }); }
  if (G.idx.length) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(G.pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(G.uv, 2)); g.setIndex(G.idx); g.computeVertexNormals(); const m = new THREE.Mesh(g, new THREE.MeshStandardNodeMaterial({ color: 0xa9c4c4, transparent: true, opacity: 0.2, roughness: 0.05, metalness: 0.2, side: THREE.DoubleSide, depthWrite: false })); m.name = 'ZooGlass'; root.add(m); }
  console.info(`[zoo] ${tiles.size} tiles, ${Math.round(tris / 1000)}k triangles near, ${calls} calls, ${YARDS.length} yards`);
  root.userData.stats = { tiles: tiles.size, tris, calls };
  return root;
}
