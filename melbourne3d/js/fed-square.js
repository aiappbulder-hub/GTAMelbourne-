// Federation Square: the buildings on their surveyed plans round the sloping sandstone plaza, clad as the real ones are in
// the pinwheel tiling (Conway and Radin's: a right triangle 1 x 2 cut into five of itself, over and over), in sandstone, zinc and
// glass. Every triangle is a real piece standing off a dark wall, five to a panel, the panels at their own depths. The Atrium
// and the shards are glass on a folded steel frame of the same triangles; the big screen looks down the plaza to Swanston St.
import * as THREE from 'three/webgpu';
import { LANDMARK_SITES } from './city-config.js';
import { terrainHeight, drapeGeometry } from './terrain.js';
import { buildLod, canvasTex, planCollider, planFronts, seeded, shade, signMaterial } from './landmark-kit.js';

const C = [120, 320]; // the middle the geometry is relative to
// plan (world x, z), top height at the middle (above the river), how the top tilts (per metre x, z), stuff: [sandstone, zinc, glass]
const BUILDINGS = [
  { id: 'acmi', plan: [[88, 291], [94, 264], [94, 252.5], [107, 250.5], [109, 267], [114, 274], [140, 274], [143.5, 266], [144, 254.5], [153.5, 252.5], [156, 266], [153.5, 287], [157, 306], [143, 310], [122, 307.5], [93, 309.5]], top: 21, tilt: [0.05, -0.05], mix: [6, 2.4, 1.6] },
  { id: 'gallery', plan: [[179, 340], [184.5, 320.5], [189.5, 318.5], [190.5, 272], [199.5, 250], [220, 257], [218, 263], [233, 268], [230, 280], [224.5, 299.5], [234, 315.5], [227.5, 318.5], [231.5, 340], [222, 379.5], [200, 371], [184, 366], [190, 343]], top: 23, tilt: [-0.05, -0.06], mix: [4, 4.5, 1.5] },
  { id: 'edge', plan: [[147, 354.5], [179, 340], [168, 391.5], [149.5, 388]], top: 15, tilt: [0.1, 0.05], glass: true },
  { id: 'link', plan: [[139, 341.5], [170, 327], [184.5, 320.5], [179, 340], [147, 354.5]], top: 12.5, tilt: [0.06, 0], mix: [2, 6, 2] },
  { id: 'hotel', plan: [[29.5, 346], [44.5, 343], [50.5, 341.5], [60, 359], [62, 373.5], [28.5, 372]], top: 13.5, tilt: [0.1, 0.08], mix: [1.5, 5, 3.5] },
  { id: 'south', plan: [[99, 374.5], [103, 352], [119.5, 351], [133.5, 352], [135.5, 361], [144, 365], [140, 382.5], [133, 382.5], [117, 376.5]], top: 12.5, tilt: [0.05, -0.08], mix: [7, 1.5, 1.5] },
  { id: 'atrium', plan: [[159, 252], [177, 250.5], [174, 318], [160.5, 320]], top: 22, tilt: [0.04, -0.06], glass: true },
  { id: 'shardW', plan: [[23.5, 254], [33, 253], [34, 270], [24.5, 272]], top: 17.5, tilt: [0.35, -0.12], glass: true },
  { id: 'shardE', plan: [[66, 276], [69, 255], [78, 253.5], [77.5, 268], [74, 277]], top: 19.5, tilt: [-0.3, -0.12], glass: true },
  { id: 'south2', plan: [[185.5, 398], [187.5, 381], [222, 386], [231, 395], [229.5, 410], [218.5, 408.5]], top: 11, tilt: [0.04, 0.05], mix: [4, 4, 2] }
];
const REPLACES = [[28, 261.5], [71.5, 264.25], [45.25, 358], [121.5, 366.75], [123, 280], [163.25, 298.25], [161.75, 337.5], [163, 365.75], [207, 314], [208.75, 395.5]];
const PLAZA = [[17.2, 253], [180, 249.4], [189, 272], [186, 319], [166, 345], [148, 386], [141, 384], [62, 377], [28, 374], [20, 386], [19.4, 354], [17, 294]];
const TONE = { sand: [0xd9c8a8, 0xcfb994, 0xe2d6bd, 0xc6ad88, 0xd6c2a2], zinc: [0xa3a9ac, 0x959ca0, 0xb2b7b9, 0x8b9397], glass: [0x526a7a, 0x5f7888, 0x475c6b] };

const SH = { screen: [0, 0, 1024, 576], fed: [0, 576, 1024, 128], acmi: [0, 704, 512, 160], gallery: [512, 704, 512, 160], edge: [0, 864, 512, 160], hotel: [512, 864, 512, 160] };
const uvOf = ([x, y, w, h]) => [[x / 1024, 1 - (y + h) / 1024], [(x + w) / 1024, 1 - (y + h) / 1024], [(x + w) / 1024, 1 - y / 1024], [x / 1024, 1 - y / 1024]];
function sheet() {
  return canvasTex(1024, 1024, (g) => {
    const k = g.createLinearGradient(0, 0, 1024, 576); k.addColorStop(0, '#2b0f5a'); k.addColorStop(0.5, '#c7356b'); k.addColorStop(1, '#ffb347'); g.fillStyle = k; g.fillRect(0, 0, 1024, 576);
    const r = seeded(3); for (let i = 0; i < 46; i++) { const x = r() * 1024, y = 330 + r() * 246, s = 20 + r() * 50; g.fillStyle = `rgba(20,8,40,${0.4 + r() * 0.5})`; g.beginPath(); g.arc(x, y, s * 0.5, 0, 7); g.arc(x, y + s * 1.3, s, 0, 7); g.fill(); }
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff'; g.font = '900 132px Inter, Arial, sans-serif'; g.fillText('LIVE AT', 512, 130); g.fillText('THE SQUARE', 512, 262, 960); g.font = '600 46px Inter, Arial, sans-serif'; g.fillText('Tonight: the Laneway Orchestra, free', 512, 372, 940);
    for (const [q, t, bg, c, f] of [['fed', 'FEDERATION SQUARE', '#1c2024', '#f1e6cf', 88], ['acmi', 'ACMI', '#101113', '#ffffff', 124], ['gallery', 'GALLERY', '#7a1f2b', '#ffffff', 96], ['edge', 'THE EDGE', '#1c2024', '#f1e6cf', 92], ['hotel', 'BAR & BISTRO', '#1d3f38', '#f5dfa6', 70]]) { const [x, y, w, h] = SH[q]; g.fillStyle = bg; g.fillRect(x, y, w, h); g.fillStyle = c; g.font = `800 ${f}px Inter, Arial, sans-serif`; g.fillText(t, x + w / 2, y + h / 2 + 4, w - 40); }
  }, false);
}

// ---- the pinwheel ------------------------------------------------------------------------------------------------------------
const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
// [right angle, short leg's end, long leg's end] → its five
function split([A, B, D]) {
  const k = 0.2, H = [B[0] + (D[0] - B[0]) * k, B[1] + (D[1] - B[1]) * k], m1 = mid(A, H), m2 = mid(H, D), m3 = mid(A, D);
  return [[H, B, A], [H, m1, m2], [m1, A, m3], [m2, m3, D], [m3, m2, m1]];
}
const cut = (list, n) => { for (let i = 0; i < n; i++) list = list.flatMap(split); return list; };
// one big tile 50 x 25 m down to panels with a short leg of 2.24 m (five make the next size up)
let PANELS = null;
const panels = () => (PANELS ||= cut([[[0, 0], [0, 25], [50, 0]], [[50, 25], [50, 0], [0, 25]]], 3));
// a triangle cut to the wall a..b under the sloping top (a convex clip)
function clip(pts, L, lo, ta, tb) {
  const sides = [(p) => p[0], (p) => L - p[0], (p) => p[1] - lo, (p) => ta + ((tb - ta) * p[0]) / L - p[1]];
  for (const f of sides) { const out = []; for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length], u = f(a), v = f(b); if (u >= 0) out.push(a); if (u * v < 0) { const t = u / (u - v); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); } } pts = out; if (pts.length < 3) return null; }
  return pts;
}
const shrink = (t, d) => { // each side moved in by d
  const [a, b, c] = t, l = [Math.hypot(b[0] - c[0], b[1] - c[1]), Math.hypot(a[0] - c[0], a[1] - c[1]), Math.hypot(b[0] - a[0], b[1] - a[1])], s = l[0] + l[1] + l[2], I = [0, 1].map((i) => (a[i] * l[0] + b[i] * l[1] + c[i] * l[2]) / s);
  const ar = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])), k = Math.max(0, 1 - (d * s) / ar);
  return t.map((p) => [I[0] + (p[0] - I[0]) * k, I[1] + (p[1] - I[1]) * k]);
};
const overWall = (F, lo, hi, shift, fn) => { for (let X = -shift[0]; X < F.L; X += 50) for (let Y = lo - shift[1]; Y < hi; Y += 25) for (const t of panels()) { let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const p of t) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); } if (X + x1 < 0 || X + x0 > F.L || Y + y1 < lo || Y + y0 > hi) continue; fn(t.map((p) => [p[0] + X, p[1] + Y])); } };

function cladWall(B, F, lo, ta, tb, mix, rnd, shift) {
  const hi = Math.max(ta, tb), sum = mix[0] + mix[1] + mix[2], lift = (q, o) => q.map((p) => F.P(p[0], p[1], o));
  B.poly('paint', lift([[0, lo], [F.L, lo], [F.L, tb], [0, ta]], 0), F.n, 0x7d7465);
  overWall(F, lo, hi, shift, (t) => {
    const c = [(t[0][0] + t[1][0] + t[2][0]) / 3, (t[0][1] + t[1][1] + t[2][1]) / 3];
    // the stuffs drift across the wall in patches, as they do on the real one
    const d = Math.sin(c[0] * 0.21 + shift[0]) * Math.cos(c[1] * 0.33 + shift[1]) * 0.28, r = Math.min(0.999, Math.max(0, rnd() * 0.8 + 0.1 + d)) * sum, kind = r < mix[0] ? 'sand' : r < mix[0] + mix[1] ? 'zinc' : 'glass';
    const key = { sand: 'stone', zinc: 'metal', glass: 'glass' }[kind], tone = TONE[kind], base = tone[(rnd() * tone.length) | 0], o = kind === 'glass' ? 0.05 : 0.09 + rnd() * 0.17, glow = kind === 'glass' ? [rnd() < 0.65 ? 0.4 + rnd() * 0.5 : 0.05, rnd() * 0.3] : null;
    if (B.far) { const q = clip(t, F.L, lo, ta, tb); if (q) B.poly(key, lift(q, 0.1), F.n, base, glow); return; }
    for (const s of split(t)) { const q = clip(shrink(s, 0.028), F.L, lo, ta, tb); if (q) B.poly(key, lift(q, o), F.n, shade(base, 0.9 + rnd() * 0.2), glow); }
    if (kind !== 'glass' && c[1] < lo + 11) { const q = clip(shrink(t, 0.03), F.L, lo, ta, tb); if (q) for (let i = 0; i < q.length; i++) { const a = q[i], b = q[(i + 1) % q.length]; let n = [b[1] - a[1], a[0] - b[0]]; if ((a[0] - c[0]) * n[0] + (a[1] - c[1]) * n[1] < 0) n = [-n[0], -n[1]]; B.poly('paint', [F.P(a[0], a[1], 0), F.P(b[0], b[1], 0), F.P(b[0], b[1], o), F.P(a[0], a[1], o)], F.dir(n[0], n[1], 0), shade(base, 0.62)); } }
  });
}
function glassWall(B, F, lo, ta, tb, rnd, shift) {
  const hi = Math.max(ta, tb), lift = (q, o) => q.map((p) => F.P(p[0], p[1], o)), done = new Set(), steel = 0xb9bfc2;
  overWall(F, lo, hi, shift, (t) => {
    const q = clip(t, F.L, lo, ta, tb); if (!q) return;
    B.poly('glass', lift(q, 0), F.n, shade(TONE.glass[(rnd() * 3) | 0], 0.9 + rnd() * 0.5), [0.35 + rnd() * 0.45, rnd() * 0.35]);
    if (B.far) return;
    for (let i = 0; i < q.length; i++) { const a = q[i], b = q[(i + 1) % q.length], m = mid(a, b), key = `${Math.round(m[0] * 20)},${Math.round(m[1] * 20)}`; if (done.has(key) || Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.25) continue; done.add(key); const l = Math.hypot(b[0] - a[0], b[1] - a[1]), u = (-(b[1] - a[1]) / l) * 0.1, v = ((b[0] - a[0]) / l) * 0.1; for (const [k, o] of [[1.35, 0.06], [0.8, 0.17]]) B.poly('metal', [F.P(a[0] - u * k, a[1] - v * k, o), F.P(b[0] - u * k, b[1] - v * k, o), F.P(b[0] + u * k, b[1] + v * k, o), F.P(a[0] + u * k, a[1] + v * k, o)], F.n, shade(steel, o < 0.1 ? 0.55 : 1)); }
  });
  // the outer frame, folded a little off the glass
  B.beam('metal', F.P(0, lo, 0.15), F.P(0, ta, 0.15), 0.35, 0x8d959b); B.beam('metal', F.P(0, ta, 0.15), F.P(F.L, tb, 0.15), 0.35, 0x8d959b);
}

// a way in, standing proud of the cladding: a dark steel portal, lit glass, doors, a name over it
function entrance(B, F, s, w, y, h, sign, tone = 0x1c2024) {
  const a = s - w / 2, b = s + w / 2;
  for (const [p, q] of [[a - 0.45, a], [b, b + 0.45]]) B.block('metal', F, p, q, y - 1.5, y + h, 0, 1.5, tone, 'flrt');
  B.block('metal', F, a - 0.45, b + 0.45, y + h, y + h + 1.15, 0, 1.9, tone, 'flrtb');
  B.block('lamp', F, a + 0.3, b - 0.3, y + h - 0.05, y + h, 1.0, 1.25, 0xffe2b0, 'b');
  const n = B.far ? 1 : Math.max(2, Math.round(w / 1.25)), o = 0.36;
  for (let i = 0; i < n; i++) {
    const p = a + (i * w) / n, q = a + ((i + 1) * w) / n, door = Math.abs(i + 0.5 - n / 2) < 1.6;
    B.poly('glass', [F.P(p, y - 0.4, o), F.P(q, y - 0.4, o), F.P(q, y + h, o), F.P(p, y + h, o)], F.n, 0x5d7583, [0.85, 0]);
    if (B.far) continue;
    B.block('metal', F, p - 0.04, p + 0.04, y - 0.4, y + h, o, o + 0.12, 0x9aa1a6, 'flr'); B.block('metal', F, p, q, y + 2.4, y + 2.5, o, o + 0.12, 0x9aa1a6, 'ftb');
    if (door) B.block('metal', F, i + 0.5 < n / 2 ? q - 0.14 : p + 0.1, i + 0.5 < n / 2 ? q - 0.1 : p + 0.14, y + 0.8, y + 1.6, o + 0.05, o + 0.18, 0xe8e2d2, 'flr'); else B.block('metal', F, p, q, y - 0.4, y + 0.25, o, o + 0.08, tone, 'ft');
  }
  if (sign) { const sw = Math.min(w, 3.4), u = SH[sign], sh = (sw * u[3]) / u[2]; B.poly('sign', [F.P(s - sw / 2, y + h + 0.05, 1.93), F.P(s + sw / 2, y + h + 0.05, 1.93), F.P(s + sw / 2, y + h + 0.05 + sh, 1.93), F.P(s - sw / 2, y + h + 0.05 + sh, 1.93)], F.n, 0xffffff, uvOf(u)); }
}

const topAt = (b, x, z) => b.top + (x - b.c[0]) * b.tilt[0] + (z - b.c[1]) * b.tilt[1];
const ground = (x, z) => terrainHeight(x, z) + 0.22;
function draw(B) {
  BUILDINGS.forEach((b, bi) => {
    const rnd = seeded(101 + bi * 37), plan = b.plan.map(([x, z]) => [x - C[0], z - C[1]]), lo = Math.min(...b.plan.map(([x, z]) => ground(x, z))) - 1;
    const top = (x, z) => topAt(b, x + C[0], z + C[1]);
    planFronts(plan).forEach((F, i) => {
      const p = F.P(0, 0), q = F.P(F.L, 0), ta = top(p[0], p[2]), tb = top(q[0], q[2]), shift = [(bi * 13 + i * 7.3) % 50, (bi * 5 + i * 3.1) % 25];
      if (b.glass) glassWall(B, F, lo, ta, tb, rnd, shift); else cladWall(B, F, lo, ta, tb, b.mix, rnd, shift);
      B.beam('metal', F.P(-0.1, ta, 0.12), F.P(F.L + 0.1, tb, 0.12), 0.45, 0x6f777e, 0.3); // the coping
    });
    B.plate(b.glass ? 'glass' : 'metal', plan, (x, z) => top(x, z) - (b.glass ? 0.05 : 0.5), b.glass ? 0x5a7180 : 0x7e858a);
    b.doors?.forEach(([ax, az, bx, bz, at, w, h, sign]) => { const F = planFronts(plan).find((f) => { const p = f.P(0, 0), q = f.P(f.L, 0), m = [(ax + bx) / 2 - C[0], (az + bz) / 2 - C[1]]; return Math.hypot((p[0] + q[0]) / 2 - m[0], (p[2] + q[2]) / 2 - m[1]) < 0.3; }); if (!F) return; const c = F.P(F.L * at, 0, 1); entrance(B, F, F.L * at, w, ground(c[0] + C[0], c[2] + C[1]), h, sign); });
  });
  // the big screen on the west front, in its steel frame, over the plaza
  { const F = planFronts([[88, 291], [93, 309.5], [100, 300]].map(([x, z]) => [x - C[0], z - C[1]])).find((f) => f.n[0] < -0.8), y = 10, w = 14.4, h = 8.1, a = (F.L - w) / 2;
    B.block('metal', F, a - 0.5, a + w + 0.5, y - 0.5, y + h + 0.5, 0.2, 1.1, 0x1c2024, 'flrtb'); B.poly('sign', [F.P(a, y, 1.13), F.P(a + w, y, 1.13), F.P(a + w, y + h, 1.13), F.P(a, y + h, 1.13)], F.n, 0xffffff, uvOf(SH.screen)); }
  // the square's name on a long sill by the Swanston St corner, and sandstone blocks to sit on
  for (const [x, z, yaw, w, d, h, name] of SEATS) { const y = ground(x, z), c = Math.cos(yaw), s = Math.sin(yaw), pl = [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2 - 0.3, d / 2], [-w / 2 + 0.2, d / 2]].map(([a, b]) => [x + a * c + b * s - C[0], z - a * s + b * c - C[1]]);
    for (const F of planFronts(pl)) { B.poly('stone', [F.P(0, y - 1), F.P(F.L, y - 1), F.P(F.L, y + h), F.P(0, y + h)], F.n, name ? 0xb98a5e : 0xcaa273); if (name && F.L > 6 && F.n[0] < -0.3) { const u = SH.fed, sw = 6.4, sh = 0.8; B.poly('sign', [F.P(F.L / 2 - sw / 2, y + 0.25, 0.03), F.P(F.L / 2 + sw / 2, y + 0.25, 0.03), F.P(F.L / 2 + sw / 2, y + 0.25 + sh, 0.03), F.P(F.L / 2 - sw / 2, y + 0.25 + sh, 0.03)], F.n, 0xffffff, uvOf(u)); } }
    B.plate('stone', pl, y + h, name ? 0xc79a6c : 0xd8b487); }
  // light masts
  for (const [x, z] of MASTS) { const y = ground(x, z), X = x - C[0], Z = z - C[1]; B.lathe('metal', X, Z, [[0.22, y - 0.5], [0.16, y + 1], [0.1, y + 11]], 0x7e868d, 8); for (const [a, b] of [[0.9, 0], [-0.45, 0.78], [-0.45, -0.78]]) { B.beam('metal', [X, y + 10.6, Z], [X + a, y + 11.1, Z + b], 0.09, 0x7e868d); B.beam('lamp', [X + a * 0.6, y + 10.82, Z + b * 0.6], [X + a * 1.1, y + 11.1, Z + b * 1.1], 0.22, 0xfff1d6); } }
}
const door = (id, ...list) => { BUILDINGS.find((b) => b.id === id).doors = list; };
door('acmi', [88, 291, 93, 309.5, 0.5, 9, 3.6, 'acmi'], [114, 274, 140, 274, 0.5, 11, 4, 'acmi'], [94, 252.5, 107, 250.5, 0.5, 6, 3.6, null], [93, 309.5, 122, 307.5, 0.5, 8, 3.8, 'acmi'], [122, 307.5, 143, 310, 0.5, 9, 3.6, null]);
door('atrium', [159, 252, 177, 250.5, 0.5, 9, 4.6, 'fed'], [160.5, 320, 174, 318, 0.5, 8, 4.6, null]);
door('gallery', [190.5, 272, 189.5, 318.5, 0.35, 9, 4, 'gallery'], [220, 257, 199.5, 250, 0.5, 7, 4, 'gallery']);
door('edge', [147, 354.5, 149.5, 388, 0.4, 7, 3.6, 'edge']); door('link', [139, 341.5, 170, 327, 0.5, 9, 3.4, null]);
door('hotel', [50.5, 341.5, 60, 359, 0.5, 8, 3.4, 'hotel'], [29.5, 346, 44.5, 343, 0.5, 6, 3.4, 'hotel'], [29.5, 346, 28.5, 372, 0.4, 8, 3.4, null]);
door('south', [99, 374.5, 103, 352, 0.5, 8, 3.4, null], [103, 352, 119.5, 351, 0.5, 7, 3.4, null]); door('shardW', [23.5, 254, 24.5, 272, 0.5, 5, 3.2, null]); door('shardE', [66, 276, 69, 255, 0.5, 6, 3.2, null]);
const SEATS = [[22.5, 312, 1.571, 8, 1.1, 1.35, 1], [40, 296, 0.5, 5, 1.2, 0.46], [52, 326, -0.4, 6, 1.3, 0.46], [68, 292, 0.9, 5, 1.2, 0.46], [74, 334, 0.2, 7, 1.3, 0.46], [106, 330, -0.5, 6, 1.2, 0.46], [126, 334, 0.6, 5, 1.2, 0.46]];
const MASTS = [[37, 283], [44, 332], [80, 316], [82, 345], [118, 322], [147, 322], [84, 256]];

// the plaza: Kimberley sandstone setts in rows, ochre, rust and plum, laid over the slope
function paving() {
  const shape = new THREE.Shape(); PLAZA.forEach(([x, z], i) => shape[i ? 'lineTo' : 'moveTo'](x, -z));
  const geo = new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2), p = geo.attributes.position, uv = geo.attributes.uv, a = 0.35, c = Math.cos(a), s = Math.sin(a);
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i); uv.setXY(i, (x * c + z * s) / 10, (z * c - x * s) / 10); }
  const tex = canvasTex(1024, 1024, (g, w) => {
    const r = seeded(4242), T = [[188, 158, 126], [172, 132, 106], [200, 174, 142], [150, 112, 98], [182, 148, 114], [206, 184, 156], [138, 106, 100]];
    g.fillStyle = '#6f5a48'; g.fillRect(0, 0, w, w);
    for (let j = 0; j < 40; j++) { let x = 0; const h = w / 40; while (x < w) { let l = 22 + r() * 84; if (w - x - l < 22) l = w - x; const t = T[(r() * r() * T.length) | 0], v = 0.88 + r() * 0.24; g.fillStyle = `rgb(${t.map((q) => (q * v) | 0)})`; g.fillRect(x + 1.2, j * h + 1.2, l - 2.4, h - 2.4); x += l; } }
    for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(${r() < 0.5 ? '40,26,20' : '255,235,205'},${r() * 0.07})`; g.beginPath(); g.ellipse(r() * w, r() * w, 6 + r() * 50, 4 + r() * 30, r() * 3, 0, 7); g.fill(); }
  });
  const m = new THREE.Mesh(drapeGeometry(geo, { maxEdge: 6, lift: 0.25 }), new THREE.MeshStandardNodeMaterial({ map: tex, roughness: 0.86, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  m.name = 'FedSquarePlaza'; m.receiveShadow = true;
  return m;
}

export function buildFedSquare(group, colliders) {
  if (!LANDMARK_SITES['Federation Square']) return;
  for (const b of BUILDINGS) b.c = [0, 1].map((i) => b.plan.reduce((q, p) => q + p[i], 0) / b.plan.length);
  buildLod(group, 'FederationSquare', [C[0], 0, C[1]], 260, draw, signMaterial(sheet()));
  group.add(paving());
  BUILDINGS.forEach((b, i) => { const lo = Math.min(...b.plan.map(([x, z]) => terrainHeight(x, z))) - 3; colliders.push(planCollider(b.plan, lo, Math.max(...b.plan.map(([x, z]) => topAt(b, x, z))), 'fedsq', { replaces: i ? [] : REPLACES.map(([x, z]) => ({ x, z })) })); });
  const small = (x, z, rx, rz, h) => { const y = terrainHeight(x, z); colliders.push({ minX: x - rx, maxX: x + rx, minZ: z - rz, maxZ: z + rz, minY: y - 1, groundY: y - 1, maxY: y + 0.22 + h, landmark: 'fedsq-seat', replaces: [] }); };
  for (const [x, z, yaw, w, d, h] of SEATS) { const c = Math.cos(yaw), s = Math.sin(yaw), y = terrainHeight(x, z); colliders.push(planCollider([[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]].map(([a, b]) => [x + a * c + b * s, z - a * s + b * c]), y - 1, y + 0.22 + h, 'fedsq-seat', { replaces: [] })); }
  for (const [x, z] of MASTS) small(x, z, 0.25, 0.25, 11);
}
