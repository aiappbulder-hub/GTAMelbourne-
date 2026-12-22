// St Paul's Cathedral (Butterfield, 1880-91; the spires 1926-32): banded sandstone Gothic between Flinders Lane and Flinders St,
// its long side to Swanston St. Lean-to aisles between stepped buttresses with paired lancets, a clerestory over them, gabled
// transepts with a rose, two spired towers and three doors to Flinders St, and the Moorhouse spire over the crossing.
import { LANDMARK_SITES } from './city-config.js';
import { terrainHeight } from './terrain.js';
import { buildLod, front, planCollider, pointed, seeded } from './landmark-kit.js';

const O = [41.4, 166.7];
const STONE = 0xd8c8a6, BAND = 0xb59b74, TRIM = 0xe8dcc2, SHADE = 0xbfab87, BLUE = 0x5d5f63, SLATE = 0x545c66, WOOD = 0x4d2f1c;
const AX0 = 30, AX1 = 52.7, NX0 = 35.4, NX1 = 47.3, Z0 = 133.9, TZ0 = 142.3, TZ1 = 156.7, SZ0 = 198, SZ1 = 208, TX0 = 26.2, TX1 = 57.3; // aisles, nave, chancel's end, transept, south front
const AISLE = 9.2, CLERE = 17.6, RIDGE = 26;
const G = (x, z) => terrainHeight(x, z) + 0.22;
const base = () => G(AX0 - 2, 178);

function draw(B) {
  const rnd = seeded(55), W = (a, b, c, d) => front(a - O[0], b - O[1], c - O[0], d - O[1]), y0 = base(), low = (F, s, o = 1) => { const p = F.P(s, 0, o); return G(p[0] + O[0], p[2] + O[1]) - y0; };
  const glow = () => [rnd() < 0.7 ? 0.35 + rnd() * 0.4 : 0.08, rnd() * 0.8];
  // a wall with its openings, bands of darker stone across it (split round the openings) and a bluestone foot
  const wall = (F, a, b, y1, holes, bands = true) => {
    B.wall('stone', F, a, b, -4.5, y1, holes, STONE); if (B.far) return;
    const spans = (y, h) => { let S = [[a, b]]; for (const q of holes || []) { const xs = q.map((p) => p[0]), ys = q.map((p) => p[1]), l = Math.min(...xs) - 0.3, r = Math.max(...xs) + 0.3; if (y > Math.max(...ys) + 0.3 || y + h < Math.min(...ys) - 0.2) continue; S = S.flatMap(([p, e]) => [[p, Math.min(e, l)], [Math.max(p, r), e]]).filter(([p, e]) => e - p > 0.1); } return S; };
    for (const [p, e] of spans(-4.4, 5.5)) { B.block('stone', F, p, e, -4.5, 0.9, 0, 0.18, BLUE, 'f'); B.poly('stone', [F.P(p, 0.9, 0.18), F.P(e, 0.9, 0.18), F.P(e, 1.1, 0), F.P(p, 1.1, 0)], F.dir(0, 1, 1), TRIM); }
    if (bands) for (let y = 2; y < y1 - 0.5; y += 2.1) for (const [p, e] of spans(y, 0.42)) B.block('stone', F, p, e, y, y + 0.42, 0, 0.035, BAND, 'ft');
  };
  // stained glass deep in a pointed opening, a moulding round it, a mullion and leads
  const light = (F, pts, deep = 0.5, tone = null) => {
    const T = tone || [0x34536e, 0x5a3550, 0x3e5a48, 0x6a4a34][(rnd() * 4) | 0]; B.reveal('stone', F, pts, 0, -deep, SHADE); B.fill('glass', F, pts, -deep, T, glow());
    if (B.far) return; B.band('stone', F, pts, 0.2, 0, 0.13, TRIM);
    const a = pts[0][0], b = pts[pts.length - 1][0], w = b - a, y = pts[0][1], t = Math.max(...pts.map((p) => p[1])); B.block('stone', F, a - 0.25, b + 0.25, y - 0.22, y, 0, 0.26, TRIM);
    for (let q = y + 0.8; q < t - w * 0.7; q += 0.8) B.block('metal', F, a, b, q, q + 0.05, -deep, -deep + 0.05, 0x26282b, 'f'); const n = Math.max(1, Math.round(w / 0.9)); for (let i = 1; i < n; i++) B.block('stone', F, a + (i * w) / n - 0.07, a + (i * w) / n + 0.07, y, t - w * 0.62, -deep, -deep + 0.28, TRIM, 'flr');
  };
  const buttress = (F, s, y1, o = 1.5, w = 0.95) => { // three stages, each set back under a sloped weathering
    let yb = -4.5, d = o; for (const [t, k] of [[0.42, 0.72], [0.75, 0.42], [1, 0]]) { const yt = y1 * t, n = o * k; B.block('stone', F, s - w / 2, s + w / 2, yb, yt, 0, d, STONE, 'flr'); B.poly('stone', [F.P(s - w / 2, yt, d), F.P(s + w / 2, yt, d), F.P(s + w / 2, yt + 0.8, n), F.P(s - w / 2, yt + 0.8, n)], F.dir(0, 1, 0.8), TRIM); for (const e of [-1, 1]) B.poly('stone', [F.P(s + (e * w) / 2, yt, d), F.P(s + (e * w) / 2, yt + 0.8, n), F.P(s + (e * w) / 2, yt, n)], F.dir(e, 0, 0), STONE); yb = yt; d = n; }
    if (!B.far) B.block('stone', F, s - w / 2 - 0.12, s + w / 2 + 0.12, -4.5, 0.9, 0, o + 0.15, BLUE, 'flrt');
  };
  const door = (F, c, w, h, y) => { const p = pointed(c, w, y - 0.6, y + h), P2 = pointed(c, w - 0.7, y - 0.6, y + h - 0.6); B.reveal('stone', F, p, 0, -0.55, SHADE); B.reveal('stone', F, P2, -0.55, -1.1, STONE); B.fill('stone', F, p, -0.56, TRIM); B.fill('paint', F, P2, -0.54, WOOD);
    if (!B.far) { B.band('stone', F, p, 0.34, 0, 0.22, TRIM); B.block('metal', F, c - 0.03, c + 0.03, y, y + h - 1.4, -0.54, -0.5, 0x1b1410, 'flr'); for (const k of [0.7, 1.9]) for (const e of [-1, 1]) B.block('metal', F, c + (e * (w - 0.7)) / 4 - (w - 0.9) / 4.6, c + (e * (w - 0.7)) / 4 + (w - 0.9) / 4.6, y + k, y + k + 0.1, -0.54, -0.49, 0x22201e, 'ft'); B.lathe('metal', ...((q) => [q[0], q[2]])(F.P(c + 0.16, 0, -0.44)), [[0.02, y + 1.1], [0.07, y + 1.16], [0.02, y + 1.22]], 0xc9a24a, 6); }
    for (let k = 0; k < 3; k++) B.block('stone', F, c - w / 2 - 0.4, c + w / 2 + 0.4, y - 2, y + 0.02 - k * 0.15, 0, 0.35 + k * 0.38, 0x8f8b84, 'flrt'); return p; };
  const roof = (p, q, ridge0, ridge1, yb, yr, n) => { B.poly('metal', [[p[0] - O[0], yb, p[1] - O[1]], [q[0] - O[0], yb, q[1] - O[1]], [ridge1[0] - O[0], yr, ridge1[1] - O[1]], [ridge0[0] - O[0], yr, ridge0[1] - O[1]]], n, SLATE); };

  // ---- aisles and nave, both sides ----
  const bays = 7, bw = (SZ0 - TZ1) / bays, mx = (NX0 + NX1) / 2;
  for (const [ax, nx, sgn] of [[AX0, NX0, -1], [AX1, NX1, 1]]) {
    const F = sgn < 0 ? W(ax, TZ1, ax, SZ0) : W(ax, SZ0, ax, TZ1), C = sgn < 0 ? W(nx, TZ1, nx, SZ0) : W(nx, SZ0, nx, TZ1), H = [], K = [];
    for (let i = 0; i < bays; i++) { const c = (i + 0.5) * bw; H.push(pointed(c - 0.95, 1.25, 3, 7.4), pointed(c + 0.95, 1.25, 3, 7.4)); K.push(...[-1.35, 0, 1.35].map((e) => pointed(c + e, 0.9, 12.9, e ? 15.9 : 16.6))); }
    wall(F, 0, F.L, AISLE, H); wall(C, 0, C.L, CLERE, K); for (const h of H) light(F, h); for (const h of K) light(C, h, 0.35);
    for (let i = 0; i <= bays; i++) { buttress(F, Math.min(F.L - 0.5, Math.max(0.5, i * bw)), AISLE - 0.4); if (i && i < bays) B.block('stone', C, i * bw - 0.3, i * bw + 0.3, 11, CLERE, 0, 0.35, TRIM, 'flr'); }
    B.block('stone', F, 0, F.L, AISLE - 0.1, AISLE + 0.45, -0.3, 0.32, TRIM); B.block('stone', C, 0, C.L, CLERE - 0.35, CLERE + 0.1, -0.2, 0.4, TRIM);
    if (!B.far) { for (let s = 0.4; s < F.L; s += 0.9) B.block('stone', F, s, s + 0.4, AISLE - 0.5, AISLE - 0.1, 0, 0.24, TRIM, 'flrb'); for (let i = 0; i < bays; i++) { const c = (i + 0.5) * bw, ring = Array.from({ length: 10 }, (_, k) => [c + Math.cos(k * 0.6283) * 0.42, 7.75 + Math.sin(k * 0.6283) * 0.42]); B.fill('stone', F, ring, 0.05, SHADE); } }
    roof([ax + sgn * 0.3, TZ1], [ax + sgn * 0.3, SZ0], [nx, TZ1], [nx, SZ0], AISLE + 0.35, 12.2, [sgn, 1.5, 0]);
    roof([nx + sgn * 0.45, Z0], [nx + sgn * 0.45, SZ1 - 2], [mx, Z0], [mx, SZ1 - 2], CLERE, RIDGE, [sgn, 0.8, 0]);
    // the chancel's side, behind the transept
    const Q = sgn < 0 ? W(ax + 2, Z0, ax + 2, TZ0) : W(ax - 2, TZ0, ax - 2, Z0), qh = [pointed(2.6, 1.3, 3.4, 8), pointed(5.6, 1.3, 3.4, 8)]; wall(Q, 0, Q.L, CLERE, qh); for (const h of qh) light(Q, h); buttress(Q, 0.5, 12); buttress(Q, 4.1, 12);
    // ---- the transept: a gable to the street, a door under three lancets and a rose ----
    const tx = sgn < 0 ? TX0 : TX1, T = sgn < 0 ? W(tx, TZ0, tx, TZ1) : W(tx, TZ1, tx, TZ0), m = T.L / 2, dy = low(T, m), th = [pointed(m - 2.7, 1.5, 5.6, 11.6), pointed(m, 1.7, 5.6, 12.6), pointed(m + 2.7, 1.5, 5.6, 11.6)], dp = pointed(m, 2.4, dy - 0.6, dy + 3.9);
    wall(T, 0, T.L, CLERE, [...th, dp]); for (const h of th) light(T, h); door(T, m, 2.4, 3.9, dy);
    B.poly('stone', [T.P(0, CLERE), T.P(T.L, CLERE), T.P(m, RIDGE)], T.n, STONE); const rose = (r, k) => Array.from({ length: k }, (_, i) => [m + Math.cos((i / k) * 6.2832) * r, 17.6 + Math.sin((i / k) * 6.2832) * r]);
    B.fill('glass', T, rose(1.9, 16), 0.04, 0x4a3f6e, [0.6, 0.5]); if (!B.far) { const R = rose(1.9, 16), S = rose(2.3, 16); for (let i = 0; i < 16; i++) { const j = (i + 1) % 16; B.poly('stone', [T.P(...R[i], 0.18), T.P(...R[j], 0.18), T.P(...S[j], 0.18), T.P(...S[i], 0.18)], T.n, TRIM); if (i % 2 === 0) B.beam('stone', T.P(m, 17.6, 0.1), T.P(...R[i], 0.1), 0.14, TRIM); } B.fill('stone', T, rose(0.45, 8), 0.16, TRIM); for (const y of [CLERE + 3.4, CLERE + 5.4]) { const k = (RIDGE - y) / (RIDGE - CLERE); B.block('stone', T, m - m * k + 0.2, m + m * k - 0.2, y, y + 0.42, 0, 0.035, BAND, 'ft'); } }
    for (const e of [0, T.L]) { B.beam('stone', T.P(e, CLERE + 0.1, -0.1), T.P(m, RIDGE + 0.3, -0.1), 0.7, TRIM, 0.45); } for (const s of [0.6, T.L - 0.6]) { buttress(T, s, 15, 1.7, 1.2); const q = T.P(s, 0, 0.2); B.lathe('stone', q[0], q[2], [[0.6, 15.5], [0.6, 18.6], [0.75, 18.7], [0.02, 22]], TRIM, 8); }
    for (const [z, n] of [[TZ0, -1], [TZ1, 1]]) { B.poly('metal', [[tx - O[0], CLERE, z - O[1]], [mx - O[0], CLERE, z - O[1]], [mx - O[0], RIDGE, (TZ0 + TZ1) / 2 - O[1]], [tx - O[0], RIDGE, (TZ0 + TZ1) / 2 - O[1]]], [0, 1, n], SLATE); const R = (n < 0) === (sgn < 0) ? W(mx, z, tx, z) : W(tx, z, mx, z); wall(R, 0, R.L, CLERE, null); }
  }
  // the chancel's end to Flinders Lane, with its great window
  { const F = W(AX1 - 2, Z0, AX0 + 2, Z0), m = F.L / 2, h = pointed(m, 5, 4.5, 13.5); wall(F, 0, F.L, CLERE, [h]); light(F, h, 0.6); B.poly('stone', [F.P(m - 6.4, CLERE), F.P(m + 6.4, CLERE), F.P(m, RIDGE)], F.n, STONE); B.plate('metal', [[AX0 + 2, Z0], [AX1 - 2, Z0], [AX1 - 2, TZ0], [AX0 + 2, TZ0]].map(([x, z]) => [x - O[0], z - O[1]]), CLERE - 0.05, SLATE); for (const s of [0.6, 5, F.L - 5, F.L - 0.6]) buttress(F, s, 13); 
    const V = [W(47, Z0, 47, 125.6), W(47, 125.6, 34.6, 125.6), W(34.6, 125.6, 34.6, Z0)]; for (const f of V) { const hs = f.L > 10 ? [2.5, 6.2, 9.9].map((s) => pointed(s, 1.1, 1.8, 4.6)) : [pointed(4, 1.1, 1.8, 4.6)]; wall(f, 0, f.L, 6.4, hs); for (const q of hs) light(f, q, 0.35); B.block('stone', f, -0.2, f.L + 0.2, 6.2, 6.7, -0.3, 0.25, TRIM); } B.plate('metal', [[34.6, 125.6], [47, 125.6], [47, Z0], [34.6, Z0]].map(([x, z]) => [x - O[0], z - O[1]]), 6.5, SLATE); }

  // ---- a tower with its spire: side w, stages up to y1, an octagon to y2 ----
  const tower = (cx, cz, w, yb, y1, y2, opens, doors) => {
    const h = w / 2, Fs = [W(cx - h, cz - h, cx - h, cz + h), W(cx - h, cz + h, cx + h, cz + h), W(cx + h, cz + h, cx + h, cz - h), W(cx + h, cz - h, cx - h, cz - h)];
    Fs.forEach((F, i) => {
      const m = F.L / 2, H = opens.flatMap(([a, b, q, n]) => Array.from({ length: n }, (_, k) => pointed(m + (k - (n - 1) / 2) * (q + 0.55), q, a, b))), D = doors?.[i] ? [pointed(m, 2.5, low(F, m) - 0.6, low(F, m) + 4)] : [];
      if (yb < 0) wall(F, 0, F.L, y1, [...H, ...D]); else B.wall('stone', F, 0, F.L, yb, y1, H, STONE); if (yb >= 0 && !B.far) for (let y = yb + 1.5; y < y1 - 1; y += 3) if (!H.some((p) => y > p[0][1] - 0.6 && y < Math.max(...p.map((e) => e[1])) + 0.3)) B.block('stone', F, 0, F.L, y, y + 0.45, 0, 0.035, BAND, 'ft');
      for (const p of H) { B.reveal('stone', F, p, 0, -0.6, SHADE); B.fill('paint', F, p, -0.6, 0x26282b); if (!B.far) { B.band('stone', F, p, 0.2, 0, 0.14, TRIM); const a = p[0][0], b = p[p.length - 1][0]; for (let y = p[0][1] + 0.3; y < Math.max(...p.map((e) => e[1])) - 1; y += 0.62) B.poly('stone', [F.P(a, y, -0.25), F.P(b, y, -0.25), F.P(b, y + 0.35, -0.55), F.P(a, y + 0.35, -0.55)], F.dir(0, 0.6, 1), 0x8c8474); } }
      if (D.length) door(F, m, 2.5, 4, low(F, m));
      for (const s of [0.55, F.L - 0.55]) if (yb < 0) buttress(F, s, y1 * 0.86, 1.1, 1.1); else B.block('stone', F, s - 0.6, s + 0.6, yb, y1 - 0.6, 0, 0.45, TRIM, 'flrt');
      B.block('stone', F, -0.3, F.L + 0.3, y1 - 0.5, y1 + 0.1, -0.4, 0.4, TRIM); if (!B.far) { B.block('stone', F, 0, F.L, y1 + 0.1, y1 + 0.9, -0.2, 0.15, STONE, 'fkt'); for (let s = 0.3; s < F.L - 0.3; s += 1.1) B.block('stone', F, s, s + 0.6, y1 + 0.9, y1 + 1.5, -0.2, 0.15, TRIM, 'fklrt'); }
    });
    const x = cx - O[0], z = cz - O[1], r = h * 0.98, rings = [], n = B.far ? 1 : 7; for (let i = 0; i <= n; i++) rings.push([r * (1 - i / n) + 0.06, y1 + 0.2 + ((y2 - y1) * i) / n]); // (the octagon, in bands)
    const oct = (k, a) => { const t = ((a + 0.5) * Math.PI) / 4; return [x + Math.cos(t) * rings[k][0] * 1.05, rings[k][1], z + Math.sin(t) * rings[k][0] * 1.05]; };
    for (let k = 0; k < n; k++) for (let a = 0; a < 8; a++) { const t = ((a + 1) * Math.PI) / 4; B.poly('stone', [oct(k, a), oct(k, a + 1), oct(k + 1, a + 1), oct(k + 1, a)], [Math.cos(t), 0.2, Math.sin(t)], k % 2 ? BAND : STONE); if (!B.far) B.beam('stone', oct(k, a), oct(k + 1, a), 0.22, TRIM); if (k === 0 && a % 2 && !B.far) { const q = [x + Math.cos(t) * r * 0.86, z + Math.sin(t) * r * 0.86]; const f = front(q[0] + Math.sin(t) * 0.8, q[1] - Math.cos(t) * 0.8, q[0] - Math.sin(t) * 0.8, q[1] + Math.cos(t) * 0.8); const yy = y1 + 0.6; B.block('stone', f, 0, f.L, yy, yy + 2.6, -1.4, 0.3, TRIM, 'flr'); B.fill('paint', f, pointed(f.L / 2, 0.9, yy + 0.3, yy + 2.5), 0.32, 0x26282b); B.poly('stone', [f.P(0, yy + 2.6, 0.3), f.P(f.L, yy + 2.6, 0.3), f.P(f.L / 2, yy + 4.4, 0.3)], f.n, TRIM); for (const e of [0, f.L]) B.poly('metal', [f.P(e, yy + 2.6, 0.3), f.P(f.L / 2, yy + 4.4, 0.3), f.P(f.L / 2, yy + 4.4, -1.8), f.P(e, yy + 2.6, -1.4)], f.dir(e ? 1 : -1, 1, 0), SLATE); } }
    B.lathe('metal', x, z, [[0.12, y2], [0.05, y2 + 2.4]], 0xc9a24a, 6); B.beam('metal', [x - 0.55, y2 + 1.6, z], [x + 0.55, y2 + 1.6, z], 0.1, 0xc9a24a);
    for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) B.lathe('stone', x + a * (h - 0.35), z + b * (h - 0.35), [[0.62, y1 - 0.4], [0.62, y1 + 2.4], [0.78, y1 + 2.5], [0.02, y1 + 2.5 + w * 0.55]], TRIM, 8);
  };
  tower(31.4, 203, 8.4, -4.5, 25.5, 42, [[4.8, 9, 1.2, 2], [11.5, 15, 0.9, 3], [17.5, 23.4, 1.5, 2]], [0, 1, 0, 0]); tower(51.2, 203, 8.4, -4.5, 25.5, 42, [[4.8, 9, 1.2, 2], [11.5, 15, 0.9, 3], [17.5, 23.4, 1.5, 2]], [0, 1, 0, 0]);
  tower(mx, (TZ0 + TZ1) / 2, 11.4, CLERE - 1, 45, 88, [[27.5, 32.5, 1.3, 4], [34.8, 42.6, 2, 3]]);
  // ---- the south front between them: the great window over the west door, a gable ----
  { const F = W(35.6, SZ1 - 1.4, 47, SZ1 - 1.4), m = F.L / 2, dy = low(F, m, 2), h = pointed(m, 5.4, 7.2, 17), d = pointed(m, 3.4, dy - 0.6, dy + 5.4); wall(F, 0, F.L, CLERE, [h, d]); light(F, h, 0.7, 0x4a3f6e); door(F, m, 3.4, 5.4, dy); B.poly('stone', [F.P(0, CLERE), F.P(F.L, CLERE), F.P(m, RIDGE)], F.n, STONE); for (const e of [0, F.L]) B.beam('stone', F.P(e, CLERE + 0.1, 0), F.P(m, RIDGE + 0.3, 0), 0.7, TRIM, 0.45); if (!B.far) for (const e of [-1, 1]) B.beam('stone', F.P(m + e * 2.4, dy + 4.6, 0.5), F.P(m, dy + 7.4, 0.5), 0.5, TRIM, 0.3); }
}

export function buildStPauls(group, colliders) {
  const s = LANDMARK_SITES["St Paul's Cathedral"];
  if (!s) return;
  const y = base();
  buildLod(group, 'StPauls', [O[0], y, O[1]], 260, draw);
  const lo = terrainHeight(41, 208) - 3, plan = []; for (let i = 0; i < s.ring.length; i += 2) plan.push([s.ring[i], s.ring[i + 1]]);
  colliders.push(planCollider(plan, lo, y + 26, 'stpauls', { replaces: [{ x: 24.25, z: 147.25 }, { x: 41.75, z: 168.75 }] })); // (the surveyed cathedral, and a cottage-sized block hard against its transept)
  for (const [x, z, h, t] of [[31.4, 203, 4.2, 38], [51.2, 203, 4.2, 38], [41.35, 149.5, 5.7, 80]]) colliders.push({ minX: x - h, maxX: x + h, minZ: z - h, maxZ: z + h, minY: lo, groundY: lo, maxY: y + t, landmark: 'stpauls', replaces: [] });
}
