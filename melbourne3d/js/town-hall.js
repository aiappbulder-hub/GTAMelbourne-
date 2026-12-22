// Melbourne Town Hall (1870, the portico 1887): Second Empire in freestone on a bluestone foot. Rusticated arches below, a
// giant order with tall arched windows above, a balustrade and slate mansards, Prince Alfred's Tower with its clock on the Collins St
// corner, and the portico over the Swanston St footpath: its arched ground storey is open, so you walk through it, up two steps
// to the doors. openTownHall() swaps the solid block the street was built round for the porch's piers.
import * as THREE from 'three/webgpu';
import { LANDMARK_SITES } from './city-config.js';
import { terrainHeight } from './terrain.js';
import { buildLod, canvasTex, front, outline, planCollider, seeded, shade, signMaterial } from './landmark-kit.js';

const X0 = 18, X1 = 74.6, Z0 = -71.4, Z1 = -15.6, PX = 10.2, PZ0 = -51.3, PZ1 = -34.3; // the hall, and the portico in front of it
const O = [42.5, -43.4], TW = 9.4; // the origin; the tower's side
const STONE = 0xe2d7bf, TRIM = 0xefe7d3, SHADE = 0xcbbea2, BLUE = 0x5b5e63, SLATE = 0x59616b, WOOD = 0x5a3a22, IRON = 0x2b2f33;
const GF = 6.6, F1 = 7.3, ORDER = 16.6, CORN = 18.9, BAL = 20.2; // storeys over the footpath
const STEP = 0.17, SILL = 2 * STEP;

function sheet() { // the clock's face, and the name cut in the frieze
  return canvasTex(1024, 512, (g) => {
    g.fillStyle = '#e0cfae'; g.fillRect(0, 0, 1024, 512);
    g.fillStyle = '#fbf4de'; g.beginPath(); g.arc(256, 256, 250, 0, 7); g.fill(); g.strokeStyle = '#2b2a26'; g.lineWidth = 12; g.beginPath(); g.arc(256, 256, 238, 0, 7); g.stroke(); g.lineWidth = 5; g.beginPath(); g.arc(256, 256, 166, 0, 7); g.stroke();
    g.fillStyle = '#1c1b18'; g.font = '700 52px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    ['XII', 'I', 'II', 'III', 'IIII', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'].forEach((t, i) => { g.save(); g.translate(256, 256); g.rotate((i * Math.PI) / 6); g.fillText(t, 0, -202); g.restore(); });
    for (const [a, l, w] of [[-1.05, 120, 18], [1.0, 180, 11]]) { g.save(); g.translate(256, 256); g.rotate(a); g.beginPath(); g.moveTo(-w / 2, 26); g.lineTo(w / 2, 26); g.lineTo(3, -l); g.lineTo(-3, -l); g.fill(); g.restore(); }
    g.beginPath(); g.arc(256, 256, 15, 0, 7); g.fill();
    g.fillStyle = '#5a4c34'; g.font = '700 58px "Playfair Display", Georgia, serif'; g.fillText('TOWN HALL', 768, 60);
  }, false);
}
const G = (x, z) => terrainHeight(x, z) + 0.22;
const base = () => G(X0 - 4, (PZ0 + PZ1) / 2);

// a pane in an opening: glass set back, a frame and glazing bars
function window_(B, F, pts, deep, glow, o = 0, tone = 0x2f3b44) {
  B.reveal('stone', F, pts, o, o - deep, SHADE); B.fill('glass', F, pts, o - deep, tone, glow);
  if (B.far) return;
  const xs = pts.map((p) => p[0]), a = Math.min(...xs), b = Math.max(...xs), y0 = pts[0][1], y1 = Math.max(...pts.map((p) => p[1])), c = (a + b) / 2, bar = (p, q, r, s) => B.block('paint', F, p, q, r, s, o - deep, o - deep + 0.07, 0xe9e2d0, 'flrtb');
  bar(a, a + 0.08, y0, y1 - (b - a) / 2); bar(b - 0.08, b, y0, y1 - (b - a) / 2); bar(c - 0.035, c + 0.035, y0, y1 - 0.02); for (const k of [0.33, 0.66]) bar(a, b, y0 + (y1 - y0) * k - 0.03, y0 + (y1 - y0) * k + 0.03);
}
function balusters(B, F, a, b, y, o, h = 1.05) {
  B.block('stone', F, a, b, y, y + 0.18, o - 0.35, o, TRIM); B.block('stone', F, a, b, y + h - 0.16, y + h, o - 0.38, o + 0.04, TRIM, 'fktb');
  if (B.far) { B.block('stone', F, a, b, y, y + h, o - 0.3, o - 0.05, SHADE, 'fk'); return; }
  const n = Math.round((b - a) / 0.42); for (let i = 0; i < n; i++) { const s = a + ((i + 0.5) * (b - a)) / n; B.block('stone', F, s - 0.08, s + 0.08, y + 0.18, y + h - 0.16, o - 0.27, o - 0.1, TRIM, 'fklr'); }
}
function pilaster(B, F, s, w, o = 0.38) {
  B.block('stone', F, s - w / 2 - 0.12, s + w / 2 + 0.12, F1, F1 + 0.75, 0, o + 0.14, TRIM, 'flrt'); B.block('stone', F, s - w / 2, s + w / 2, F1 + 0.75, ORDER - 1.15, 0, o, TRIM, 'flr');
  B.block('stone', F, s - w / 2 - 0.06, s + w / 2 + 0.06, ORDER - 1.15, ORDER - 1.0, 0, o + 0.07, TRIM); B.block('stone', F, s - w / 2 - 0.05, s + w / 2 + 0.05, ORDER - 1.0, ORDER - 0.5, 0, o + 0.05, SHADE, 'flr'); B.block('stone', F, s - w / 2 - 0.2, s + w / 2 + 0.2, ORDER - 0.5, ORDER, 0, o + 0.2, TRIM);
}
// the entablature round a stretch of wall
function cornice(B, F, a, b, o = 0) {
  B.block('stone', F, a, b, ORDER, ORDER + 0.7, o - 0.4, o + 0.42, TRIM, 'ftblr'); B.block('stone', F, a, b, ORDER + 0.7, ORDER + 1.5, o - 0.4, o + 0.34, STONE, 'flr');
  B.block('stone', F, a, b, ORDER + 1.5, CORN - 0.35, o - 0.4, o + 0.75, TRIM, 'flrb'); B.block('stone', F, a - 0.2, b + 0.2, CORN - 0.35, CORN, o - 0.4, o + 1.15, TRIM);
  if (!B.far) for (let s = a + 0.3; s < b; s += 0.62) B.block('stone', F, s - 0.13, s + 0.13, ORDER + 1.15, ORDER + 1.5, o, o + 0.7, TRIM, 'flrb');
}
// one bay of the hall's walls
function bay(B, F, a, b, rnd, { door = false, i = 0, foot = -3 } = {}) {
  const c = (a + b) / 2, w = Math.min(1.9, (b - a) * 0.42), glow = () => [rnd() < 0.55 ? 0.35 + rnd() * 0.45 : 0.04, 0.05];
  const g = door ? outline(c, Math.min(2.2, w + 0.5), SILL - 0.3, 5.2, w / 2 + 0.2) : outline(c, w, 1.9, 5.3, w / 2), u = outline(c, w, 8.7, 13.9, w / 2);
  B.wall('stone', F, a, b, foot, GF, [g], STONE); B.wall('stone', F, a, b, GF, ORDER, [u], STONE);
  if (door) { // panelled timber leaves under a fanlight
    const gw = g[g.length - 1][0] - g[0][0], ys = 3.4; B.reveal('stone', F, g, 0, -0.7, SHADE); B.fill('glass', F, g, -0.7, 0x4b4a3e, [0.9, 0]);
    for (const e of [-1, 1]) { const p = c + (e * gw) / 4; B.block('paint', F, p - gw / 4 + 0.03, p + gw / 4 - 0.03, SILL - 0.3, ys, -0.7, -0.58, WOOD); if (!B.far) { for (const [y0, y1] of [[0.55, 1.35], [1.55, 3.2]]) B.block('paint', F, p - gw / 4 + 0.16, p + gw / 4 - 0.16, y0, y1, -0.58, -0.54, shade(WOOD, 1.35)); B.block('metal', F, c + e * 0.1 - 0.03, c + e * 0.1 + 0.03, 1.4, 1.9, -0.58, -0.48, 0xd3ab52); } }
    B.block('paint', F, c - gw / 2, c + gw / 2, ys, ys + 0.14, -0.7, -0.5, WOOD);
  } else window_(B, F, g, 0.5, glow());
  window_(B, F, u, 0.5, glow());
  const dw = door ? (g[g.length - 1][0] - g[0][0]) / 2 + 0.3 : 0;
  for (const [p, q] of door ? [[a, c - dw], [c + dw, b]] : [[a, b]]) B.block('stone', F, p, q, foot, 1.2, 0, 0.22, BLUE, 'ftlr');
  B.block('stone', F, a, b, GF - 0.25, GF + 0.35, 0, 0.42, TRIM); B.block('stone', F, a, b, GF + 0.35, F1, 0, 0.3, STONE, 'ft');
  if (!B.far) {
    B.band('stone', F, g, 0.28, 0, 0.12, TRIM); B.band('stone', F, u, 0.24, 0, 0.14, TRIM);
    for (const [y, o] of [[5.3, 0.3], [13.9, 0.32]]) B.block('stone', F, c - 0.2, c + 0.2, y - 0.1, y + 0.65, 0, o, TRIM); // keystones
    const ww = (door ? w + 0.5 : w) / 2 + 0.34; for (let k = 0; k < 7; k++) { const y = 1.24 + k * 0.72; if (y + 0.66 > GF - 0.25) break; for (const [p, q] of [[a, c - ww], [c + ww, b]]) if (q - p > 0.25) B.block('stone', F, p + 0.02, q - 0.02, y, y + 0.62, 0, 0.1, STONE, 'ftb'); } // the rusticated courses
    // the first floor's window: a balcony of balusters, consoles and a hood, pointed and curved by turns
    balusters(B, F, c - w / 2 - 0.3, c + w / 2 + 0.3, 7.5, 0.5, 1.1); for (const e of [-1, 1]) B.block('stone', F, c + e * (w / 2 + 0.42) - 0.16, c + e * (w / 2 + 0.42) + 0.16, 8.6, 14.5, 0, 0.18, TRIM, 'flr');
    B.block('stone', F, c - w / 2 - 0.75, c + w / 2 + 0.75, 14.5, 14.75, 0, 0.5, TRIM);
    const h = w / 2 + 0.75, top = i % 2 ? [[c - h, 14.75], [c + h, 14.75], [c, 15.55]] : outline(c, 2 * h, 14.75, 15.4, 0.64, 8).slice(1, -1); B.fill('stone', F, top, 0.26, STONE); for (let j = i % 2 ? 1 : 0; j < top.length - (i % 2 ? 0 : 1); j++) { const p = top[j], q = top[(j + 1) % top.length]; B.poly('stone', [F.P(...p, 0), F.P(...q, 0), F.P(...q, 0.5), F.P(...p, 0.5)], [0, 1, 0], TRIM); B.poly('stone', [F.P(...p, 0.5), F.P(...q, 0.5), F.P(q[0], q[1] - 0.16, 0.5), F.P(p[0], p[1] - 0.16, 0.5)], F.n, TRIM); }
  }
}
// a mansard on a rectangle (local x0..x1, z0..z1)
function mansard(B, x0, x1, z0, z1, y, h, inn = 1.9) {
  const q = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]], t = [[x0 + inn, z0 + inn], [x1 - inn, z0 + inn], [x1 - inn, z1 - inn], [x0 + inn, z1 - inn]], n = [[0, -1], [1, 0], [0, 1], [-1, 0]];
  for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; B.poly('stone', [[q[i][0], y, q[i][1]], [q[j][0], y, q[j][1]], [t[j][0], y + h, t[j][1]], [t[i][0], y + h, t[i][1]]], [n[i][0], 0.4, n[i][1]], SLATE); B.beam('metal', [t[i][0], y + h, t[i][1]], [t[j][0], y + h, t[j][1]], 0.3, 0x3f464e, 0.35); B.beam('metal', [q[i][0], y, q[i][1]], [t[i][0], y + h, t[i][1]], 0.22, 0x3f464e); }
  B.plate('metal', t, y + h, 0x4b535b);
}

function draw(B) {
  const rnd = seeded(77), L = (x, z) => [x - O[0], z - O[1]], W = (a, b, c, d) => front(...L(a, b), ...L(c, d));
  const west = W(X0, Z0, X0, Z1), south = W(X0, Z1, X1, Z1), north = W(X1, Z0, X0, Z0), east = W(X1, Z1, X1, Z0);
  const p0 = PZ0 - Z0, p1 = PZ1 - Z0, t0 = west.L - TW;
  const run = (F, a, b, n, o = {}) => { const w = (b - a) / n; for (let i = 0; i < n; i++) { bay(B, F, a + i * w, a + (i + 1) * w, rnd, { i, door: o.doors?.includes(i), ...o }); pilaster(B, F, a + i * w, 0.8); } pilaster(B, F, b, 0.8); };
  run(west, 0, p0, 4); run(west, p0, p1, 5, { doors: [1, 2, 3] }); run(west, p1, t0, 2); run(west, t0, west.L, 2);
  run(south, 0, TW, 2); run(south, TW, south.L, 9); run(north, 0, north.L, 8);
  B.wall('stone', east, 0, east.L, -3, CORN, null, SHADE);
  for (const F of [west, south, north]) { cornice(B, F, 0, F.L); }
  balusters(B, west, 10.4, t0, CORN, 0.3); balusters(B, south, TW, south.L - 0.4, CORN, 0.3); balusters(B, north, 0.4, north.L - 10.4, CORN, 0.3);
  for (const [F, a, b] of [[west, 10.4, t0], [south, TW, south.L]]) for (let s = a; s <= b; s += 5.1) { B.block('stone', F, s - 0.45, s + 0.45, CORN, BAL + 0.1, -0.2, 0.42, TRIM); const q = F.P(s, 0, 0.1); B.lathe('stone', q[0], q[2], [[0.18, BAL + 0.1], [0.36, BAL + 0.55], [0.2, BAL + 0.85], [0.02, BAL + 1.2]], TRIM, 8); }
  B.plate('metal', [L(X0, Z0), L(X1, Z0), L(X1, Z1), L(X0, Z1)], CORN - 0.1, 0x6c7075);
  // the roofs: a mansard pavilion on the north-west corner, one behind the portico, the long hall's behind them
  { const [a, b] = L(X0 + 0.3, Z0 + 0.3); mansard(B, a, a + 10, b, b + 10, CORN, 6.2); const [c, d] = L(X0 + 13, Z0 + 5); mansard(B, c, c + 40, d, d + 44, CORN, 7.5, 6); const [e, f] = L(X0 + 0.6, PZ0 + 1); mansard(B, e, e + 9, f, f + 15, CORN, 5.4); }

  // ---- Prince Alfred's Tower ----
  const [tx0, tz1] = L(X0 - 0.35, Z1 + 0.35), T = TW + 0.35, tx1 = tx0 + T, tz0 = tz1 - T, tx = tx0 + T / 2, tz = tz1 - T / 2;
  const faces = (m) => [front(tx0 + m, tz0 + m, tx0 + m, tz1 - m), front(tx0 + m, tz1 - m, tx1 - m, tz1 - m), front(tx1 - m, tz1 - m, tx1 - m, tz0 + m), front(tx1 - m, tz0 + m, tx0 + m, tz0 + m)];
  const ledge = (m, y0, y1, o) => { for (const F of faces(m)) B.block('stone', F, -o, F.L + o, y0, y1, -0.5, o, TRIM, 'ftb'); };
  for (const F of faces(0.2)) { // the long stage: a pair of tall lights between corner pilasters
    const c = F.L / 2, H = [-1, 1].map((e) => outline(c + e * 1.25, 1.35, 22.6, 30, 0.67)); B.wall('stone', F, 0, F.L, CORN - 0.2, 33, H, STONE);
    for (const h of H) { window_(B, F, h, 0.5, [0.2, 0]); if (!B.far) B.band('stone', F, h, 0.22, 0, 0.14, TRIM); }
    for (const s of [0.75, F.L - 0.75]) { B.block('stone', F, s - 0.75, s + 0.75, CORN, 32.2, 0, 0.3, TRIM, 'flr'); B.block('stone', F, s - 0.85, s + 0.85, 31.4, 32.2, 0, 0.45, TRIM); }
    B.block('stone', F, 1.5, F.L - 1.5, 21.2, 22.1, 0, 0.3, TRIM);
  }
  ledge(0.2, 32.2, 33, 0.7); ledge(0.2, 33, 33.5, 1.05);
  for (const F of faces(0.7)) { // the clock's stage
    const c = F.L / 2; B.wall('stone', F, 0, F.L, 33.4, 41.4, null, STONE); const r = 2.35, y = 37.3, ring = Array.from({ length: 20 }, (_, i) => [c + Math.cos((i / 20) * 6.2832) * r, y + Math.sin((i / 20) * 6.2832) * r]);
    for (let i = 0; i < 20; i++) { const p = ring[i], q = ring[(i + 1) % 20], P = (v, k) => [c + (v[0] - c) * k, y + (v[1] - y) * k]; B.poly('stone', [F.P(...P(p, 1), 0.35), F.P(...P(q, 1), 0.35), F.P(...P(q, 1.17), 0.35), F.P(...P(p, 1.17), 0.35)], F.n, TRIM); if (!B.far) B.poly('stone', [F.P(...P(p, 1.17), 0), F.P(...P(q, 1.17), 0), F.P(...P(q, 1.17), 0.35), F.P(...P(p, 1.17), 0.35)], F.dir(p[0] - c, p[1] - y, 0), TRIM); const U = (v) => [0.25 + ((v[0] - c) / r) * 0.244, 0.5 + ((v[1] - y) / r) * 0.488]; B.poly('sign', [F.P(c, y, 0.16), F.P(...p, 0.16), F.P(...q, 0.16)], F.n, 0xffffff, [[0.25, 0.5], U(p), U(q)]); }
    for (const s of [0.6, F.L - 0.6]) B.block('stone', F, s - 0.6, s + 0.6, 33.4, 40.8, 0, 0.3, TRIM, 'flr');
  }
  ledge(0.7, 40.8, 41.4, 0.7); ledge(0.7, 41.4, 41.9, 1.05);
  for (const F of faces(1.3)) { const c = F.L / 2, H = [-1, 1].map((e) => outline(c + e * 1.35, 1.7, 43.2, 49, 0.85)); B.wall('stone', F, 0, F.L, 41.8, 51, H, STONE); for (const h of H) { B.reveal('stone', F, h, 0, -0.7, SHADE); B.fill('paint', F, h, -0.7, 0x24262a); if (!B.far) { B.band('stone', F, h, 0.2, 0, 0.12, TRIM); for (let k = 0; k < 8; k++) B.block('paint', F, h[0][0], h[h.length - 1][0], 43.4 + k * 0.6, 43.7 + k * 0.6, -0.68, -0.4, 0x6f6a5e, 'ftb'); } } balusters(B, F, 0.4, F.L - 0.4, 41.9, 0.4, 1.1); }
  ledge(1.3, 50.2, 51, 0.6); ledge(1.3, 51, 51.5, 0.95);
  mansard(B, tx0 + 1.2, tx1 - 1.2, tz0 + 1.2, tz1 - 1.2, 51.5, 7.2, 1.9); for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) B.lathe('stone', tx + a * (T / 2 - 1.5), tz + b * (T / 2 - 1.5), [[0.5, 51.5], [0.5, 53], [0.65, 53.1], [0.3, 53.7], [0.02, 55.4]], TRIM, 8);
  B.lathe('stone', tx, tz, [[1.7, 58.6], [1.5, 59.2], [1.3, 59.3], [1.3, 62.4], [1.75, 62.6], [1.6, 63], [0.5, 65.4], [0.12, 66]], TRIM, 12); B.lathe('metal', tx, tz, [[0.09, 66], [0.05, 74]], 0xe8e8e8, 6);
  { const y = 73.6; B.poly('paint', [[tx, y, tz], [tx + 2.6, y - 0.1, tz + 0.5], [tx + 2.6, y - 1.5, tz + 0.5], [tx, y - 1.4, tz]], [0, 0, 1], 0x1f3a8a); B.poly('paint', [[tx, y, tz], [tx + 2.6, y - 0.1, tz + 0.5], [tx + 2.6, y - 1.5, tz + 0.5], [tx, y - 1.4, tz]], [0, 0, -1], 0x1f3a8a); }

  // ---- the portico ----
  const D = X0 - PX, w3 = [[W(PX, PZ0, PX, PZ1), 5], [W(X0, PZ0, PX, PZ0), 2], [W(PX, PZ1, X0, PZ1), 2]];
  for (const [F, n] of w3) {
    const w = F.L / n, H = Array.from({ length: n }, (_, i) => outline((i + 0.5) * w, w - 1.05, -2.9, 5.2, (w - 1.05) / 2)), back = front(...[F.P(F.L, 0, -0.95), F.P(0, 0, -0.95)].flatMap((p) => [p[0], p[2]]));
    B.wall('stone', F, 0, F.L, -3, GF, H, STONE); B.wall('stone', back, 0, F.L, -3, GF, H.map((h) => h.map(([s, y]) => [F.L - s, y])), SHADE);
    for (const h of H) { B.reveal('stone', F, h, 0, -0.95, SHADE, false); if (!B.far) B.band('stone', F, h, 0.26, 0, 0.12, TRIM); B.block('stone', F, h[0][0] + (w - 1.05) / 2 - 0.22, h[0][0] + (w - 1.05) / 2 + 0.22, 5.1, 5.9, 0, 0.3, TRIM); }
    if (!B.far) for (let i = 0; i <= n; i++) for (const [y0, y1, o, k] of [[-2.9, 0.75, 0.14, BLUE], [3.3, 3.65, 0.16, TRIM]]) { const a = Math.max(-0.1, i * w - 0.52), b = Math.min(F.L + 0.1, i * w + 0.52); B.block('stone', F, a, b, y0, y1, 0, o, k); }
    B.block('stone', F, -0.3, F.L + 0.3, GF - 0.35, GF + 0.3, -0.9, 0.45, TRIM); B.block('stone', F, -0.1, F.L + 0.1, GF + 0.3, F1, -0.9, 0.2, STONE, 'flrt');
    for (let i = 0; i < n; i++) balusters(B, F, i * w + 0.62, (i + 1) * w - 0.62, F1, 0.1, 1.1); for (let i = 0; i <= n; i++) B.block('stone', F, Math.max(0, i * w - 0.62), Math.min(F.L, i * w + 0.62), F1, F1 + 1.15, -0.95, 0.16, TRIM, 'fklrt');
  }
  const cx0 = PX - O[0], cz0 = PZ0 - O[1], cz1 = PZ1 - O[1], xw = X0 - O[0];
  B.plate('concrete', [[cx0, cz0], [xw, cz0], [xw, cz1], [cx0, cz1]], F1, 0xb9ac92); B.plate('paint', [[cx0, cz0], [xw, cz0], [xw, cz1], [cx0, cz1]], GF - 0.55, 0xe9dfc6, -1);
  const col = (x, z) => { B.lathe('stone', x, z, [[0.72, F1 + 1.15], [0.72, F1 + 1.4], [0.6, F1 + 1.55], [0.56, F1 + 1.7]], TRIM, 14); B.lathe('stone', x, z, [[0.55, F1 + 1.7], [0.54, 10.8], [0.45, ORDER - 1.2]], TRIM, 14); B.lathe('stone', x, z, [[0.52, ORDER - 1.2], [0.47, ORDER - 1.05], [0.56, ORDER - 0.7], [0.78, ORDER - 0.2]], TRIM, 14); B.block('stone', front(x - 0.75, z + 0.75, x + 0.75, z + 0.75), 0, 1.5, ORDER - 0.2, ORDER, -1.5, 0, TRIM, 'flrkb'); };
  for (let i = 0; i <= 5; i++) col(cx0 + 0.62, cz0 + 0.62 + (i * (cz1 - cz0 - 1.24)) / 5); for (const z of [cz0 + 0.62, cz1 - 0.62]) col(cx0 + D / 2, z);
  for (const [F] of w3) cornice(B, F, 0, F.L, -0.1); B.plate('paint', [[cx0, cz0], [xw, cz0], [xw, cz1], [cx0, cz1]], ORDER, 0xe4d8bc, -1);
  { // the pediment, with its name in the frieze
    const F = w3[0][0], a = -0.95, b = F.L + 0.95, m = F.L / 2, top = CORN + 3.7; B.poly('stone', [F.P(a + 0.6, CORN, 0.2), F.P(b - 0.6, CORN, 0.2), F.P(m, top - 0.3, 0.2)], F.n, SHADE);
    for (const [p, q] of [[a, m], [b, m]]) { B.beam('stone', F.P(p, CORN + 0.2, 0.45), F.P(q, top, 0.45), 1.3, TRIM, 0.5); B.poly('stone', [F.P(p, CORN + 0.2, 1), F.P(q, top + 0.2, 1), F.P(q, top + 0.2, -D), F.P(p, CORN + 0.2, -D)], [0, 1, 0], SLATE); }
    if (!B.far) { B.lathe('stone', F.P(m, 0, 0.35)[0], F.P(m, 0, 0.35)[2], [[0.5, CORN + 0.1], [0.62, CORN + 0.9], [0.34, CORN + 1.7], [0.42, CORN + 2.1], [0.05, CORN + 2.7]], TRIM, 10); for (const e of [-1, 1]) for (const [d, h] of [[1.7, 1.6], [3.1, 1.1], [4.5, 0.75]]) { const q = F.P(m + e * d, 0, 0.35); B.lathe('stone', q[0], q[2], [[0.42, CORN + 0.05], [0.48, CORN + h * 0.45], [0.24, CORN + h * 0.75], [0.03, CORN + h * 1.1]], TRIM, 8); } }
    B.poly('sign', [F.P(m - 3.2, ORDER + 0.74, 0.27), F.P(m + 3.2, ORDER + 0.74, 0.27), F.P(m + 3.2, ORDER + 1.46, 0.27), F.P(m - 3.2, ORDER + 1.46, 0.27)], F.n, 0xffffff, [[0.56, 0.8], [0.94, 0.8], [0.94, 0.965], [0.56, 0.965]]);
  }
  // inside the porch: two steps along the doors, lanterns
  const back = west; for (let k = 0; k < 2; k++) B.block('stone', back, p0 + 0.96, p1 - 0.96, -1, STEP * (k + 1), 0, 1.9 - k * 0.55, 0x8d8a84, 'ft');
  for (const z of [-8.4, -4.9, -1.5, 1.9, 5.3].map((v) => v + (PZ0 + PZ1) / 2 + 1.6 - O[1])) { const x = cx0 + D / 2; B.beam('metal', [x, GF - 0.55, z], [x, 4.75, z], 0.05, IRON); B.lathe('metal', x, z, [[0.05, 4.8], [0.3, 4.6], [0.3, 4.55]], IRON, 6); B.lathe('lamp', x, z, [[0.14, 4.0], [0.26, 4.55]], 0xffd59a, 6); B.lathe('metal', x, z, [[0.02, 3.85], [0.15, 4.0]], IRON, 6); }
}

const PORCH = [[PX, PZ0], [X0, PZ0], [X0, PZ1], [PX, PZ1]];
export function buildTownHall(group, colliders) {
  const s = LANDMARK_SITES['Melbourne Town Hall'];
  if (!s) return;
  const y = base();
  buildLod(group, 'TownHall', [O[0], y, O[1]], 230, draw, signMaterial(sheet()));
  const lo = terrainHeight(X0, Z1) - 3, plan = [[X0, Z0], [X1, Z0], [X1, Z1], [X0, Z1]];
  colliders.push(planCollider(plan, lo, y + 26, 'townhall', { replaces: [{ x: 42.5, z: -43.5 }] }));
  colliders.push(planCollider([[X0 - 0.3, Z1 - TW], [X0 + TW, Z1 - TW], [X0 + TW, Z1 + 0.3], [X0 - 0.3, Z1 + 0.3]], lo, y + 66, 'townhall', { replaces: [] }));
  colliders.push(planCollider(PORCH, lo, y + 22, 'townhall-porch', { replaces: [] }));
}
/** After the streets are laid out: the porch's piers in place of its block, and its upper storey overhead */
export function openTownHall(colliders) {
  const i = colliders.findIndex((c) => c.landmark === 'townhall-porch');
  if (i < 0) return;
  const c = colliders[i], y = base(), add = (x0, x1, z0, z1, a, b) => colliders.push({ minX: x0, maxX: x1, minZ: z0, maxZ: z1, minY: a, groundY: c.groundY, maxY: b, landmark: 'townhall-porch' });
  colliders.splice(i, 1);
  add(PX, X0, PZ0, PZ1, y + 5.9, y + 22);
  const n = 5, w = (PZ1 - PZ0) / n; for (let k = 0; k <= n; k++) add(PX - 0.1, PX + 0.95, Math.max(PZ0 - 0.1, PZ0 + k * w - 0.55), Math.min(PZ1 + 0.1, PZ0 + k * w + 0.55), c.minY, y + 5.9);
  for (const [z0, z1] of [[PZ0 - 0.1, PZ0 + 0.95], [PZ1 - 0.95, PZ1 + 0.1]]) { const m = (PX + X0) / 2; add(m - 0.55, m + 0.55, z0, z1, c.minY, y + 5.9); add(X0 - 0.55, X0, z0, z1, c.minY, y + 5.9); }
}
/** The two steps up to the doors (controllerManager.extraGround) */
export function townHallGround(x, z) {
  if (x < X0 - 2 || x > X0 + 0.4 || z < PZ0 + 0.9 || z > PZ1 - 0.9) return null;
  const y = base(), g = G(x, z), k = X0 - x < 1.35 ? 2 : X0 - x < 1.9 ? 1 : 0;
  return k ? Math.max(g, y + STEP * k) : null;
}
