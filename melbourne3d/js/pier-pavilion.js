// The pavilion at the end of St Kilda Pier (js/stkilda.js builds the pier), after the Edwardian kiosk of 1904: white weatherboards, a
// verandah on turned posts all round, a red hipped roof with a cupola and a flag, on a broad timber platform standing on piles that
// the pier runs straight on to. It takes the place of two surveyed blocks that stood on the water beside the pier.
import { ISLAND_BOUNDS } from './city-config.js';
import { buildLod, canvasTex, front, planCollider, planFronts, seeded, shade, signMaterial } from './landmark-kit.js';

export const PIER_DECK_Y = 1.1;
const C = [-1874, 5138], P = { x0: -1890, x1: -1858, z0: 5122, z1: 5166 }; // the platform
const BODY = [7.2, 4.8], VER = 2.4, WALL = 3.7; // the hall's half sizes, the verandah's reach
const WHITE = 0xf3f0e6, TRIM = 0x2f5f63, ROOF = 0xa63a2a, TIMBER = 0x9a7a58, PILE = 0x4a3a2c;
const JOIN = [-1876.5, -1864.5]; // where the pier comes on, along the south edge

function draw(B) {
  const X = (x) => x - C[0], Z = (z) => z - C[1], rnd = seeded(9), low = ISLAND_BOUNDS.waterLevel - 1.5 - PIER_DECK_Y, x0 = X(P.x0), x1 = X(P.x1), z0 = Z(P.z0), z1 = Z(P.z1);
  // the platform: planks, a beam round its edge, piles, a rail with a gap for the pier
  const n = B.far ? 1 : 64, w = (z1 - z0) / n; for (let i = 0; i < n; i++) B.poly('paint', [[x0, 0, z0 + i * w], [x1, 0, z0 + i * w], [x1, 0, z0 + (i + 1) * w - (B.far ? 0 : 0.05)], [x0, 0, z0 + (i + 1) * w - (B.far ? 0 : 0.05)]], [0, 1, 0], shade(TIMBER, 0.86 + rnd() * 0.24));
  B.poly('paint', [[x0, -0.06, z0], [x1, -0.06, z0], [x1, -0.06, z1], [x0, -0.06, z1]], [0, 1, 0], 0x3a2c20);
  B.poly('paint', [[x0, -0.5, z0], [x1, -0.5, z0], [x1, -0.5, z1], [x0, -0.5, z1]], [0, -1, 0], 0x4a3a2c);
  for (const F of planFronts([[x0, z0], [x1, z0], [x1, z1], [x0, z1]])) {
    B.block('paint', F, 0, F.L, -0.6, 0, -0.3, 0.05, 0x6d553d, 'f'); const south = F.n[2] > 0.5, gap = south ? JOIN.map((x) => X(x) - x0) : null;
    const m = Math.round(F.L / 2.6); for (let i = 0; i <= m; i++) { const s = (i * F.L) / m; if (!gap || s < gap[0] || s > gap[1]) B.block('paint', F, s - 0.06, s + 0.06, 0, 1.1, -0.2, -0.08, WHITE, 'fklrt'); }
    for (const [a, b] of gap ? [[0, gap[0]], [gap[1], F.L]] : [[0, F.L]]) for (const y of [0.4, 0.75, 1.1]) B.block('paint', F, a, b, y - 0.05, y + 0.03, -0.19, -0.09, WHITE, 'fktb');
  }
  for (let x = x0 + 0.6; x <= x1; x += B.far ? 10.2 : 5.1) for (let z = z0 + 0.6; z <= z1; z += B.far ? 14.2 : 7.1) B.lathe('paint', x, z, [[0.26, low], [0.22, -0.5]], PILE, 8);
  // the hall: weatherboards, sash windows and doors under fanlights, lit inside
  const [hx, hz] = BODY, walls = planFronts([[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]]);
  for (const F of walls) {
    const k = Math.round(F.L / 2.4), bw = F.L / k; B.block('paint', F, 0, F.L, 0, 0.45, -0.1, 0.06, TRIM, 'ft'); B.wall('paint', F, 0, F.L, 0.4, WALL, null, WHITE);
    if (!B.far) for (let y = 0.5; y < WALL - 0.3; y += 0.2) B.poly('paint', [F.P(0, y, 0.045), F.P(F.L, y, 0.045), F.P(F.L, y + 0.19, 0.008), F.P(0, y + 0.19, 0.008)], F.dir(0, 0.2, 1), shade(WHITE, 0.94 + (rnd() * 0.06)));
    for (let i = 0; i < k; i++) {
      const c = (i + 0.5) * bw, door = i === (k >> 1) || (F.L > 12 && (i === 0 || i === k - 1) && F.n[2] > 0), h0 = door ? 0.02 : 1, ww = door ? 1.5 : 1.35, a = c - ww / 2, b = c + ww / 2, glow = [0.75 + rnd() * 0.2, 0.05];
      B.block('paint', F, a - 0.14, b + 0.14, h0 - 0.1, 3.12, 0, 0.1, TRIM, 'flrt'); B.poly('glass', [F.P(a, h0, 0.12), F.P(b, h0, 0.12), F.P(b, 3, 0.12), F.P(a, 3, 0.12)], F.n, 0x6c7f86, glow); if (B.far) continue;
      for (const [p, q, r, s] of [[c - 0.035, c + 0.035, h0, 3], [a, b, 2.3, 2.38], [a, a + 0.09, h0, 3], [b - 0.09, b, h0, 3], [a, b, 2.92, 3], ...(door ? [[a, b, 0, 0.75]] : [[a, b, h0, h0 + 0.08], [a, b, 1.62, 1.68]])]) B.block('paint', F, p, q, r, s, 0.12, 0.17, door ? TRIM : WHITE, 'flrtb'); if (!door) B.block('paint', F, a - 0.2, b + 0.2, 0.86, 0.96, 0, 0.24, WHITE);
    }
  }
  // the verandah: posts, brackets, a frieze, its floor a step of paler boards; then the roof in one sweep over both, broken by a kick
  const vx = hx + VER, vz = hz + VER, ring = [[-vx, -vz], [vx, -vz], [vx, vz], [-vx, vz]];
  for (const F of planFronts(ring)) { const k = Math.round(F.L / 2.7), s = F.L / k; for (let i = 0; i <= k; i++) { const p = F.P(i * s, 0, -0.18); if (i < k || B.far) B.lathe('paint', p[0], p[2], [[0.13, 0], [0.13, 0.85], [0.075, 0.95], [0.065, 2.5], [0.12, 2.6], [0.12, 2.95]], WHITE, 8); if (!B.far) for (const e of [-1, 1]) if (i * s + e > 0 && i * s + e < F.L) B.beam('paint', F.P(i * s, 2.25, -0.18), F.P(i * s + e * 0.6, 2.85, -0.18), 0.07, WHITE); } B.block('paint', F, 0, F.L, 2.82, 3.05, -0.28, -0.08, TRIM, 'fkb'); if (!B.far) for (let q = 0.15; q < F.L; q += 0.3) B.block('paint', F, q - 0.05, q + 0.05, 2.62, 2.84, -0.2, -0.14, WHITE, 'fkb'); B.block('lamp', F, F.L / 2 - 0.12, F.L / 2 + 0.12, 2.6, 2.8, -1.3, -1.06, 0xffdba0, 'flrkb'); }
  const hip = (a, b, y0, c, d, y1, tone) => { const p = [[-a, -b], [a, -b], [a, b], [-a, b]], q = [[-c, -d], [c, -d], [c, d], [-c, d]], nn = [[0, -1], [1, 0], [0, 1], [-1, 0]]; for (let i = 0; i < 4; i++) { const j = (i + 1) % 4, A = [p[i][0], y0, p[i][1]], D = [p[j][0], y0, p[j][1]], E = [q[j][0], y1, q[j][1]], G = [q[i][0], y1, q[i][1]]; const rows = B.far ? 1 : 7, mix = (u, v, t) => u.map((e, h) => e + (v[h] - e) * t); for (let r = 0; r < rows; r++) B.poly('paint', [mix(A, G, r / rows), mix(D, E, r / rows), mix(D, E, (r + 1) / rows), mix(A, G, (r + 1) / rows)], [nn[i][0], 1, nn[i][1]], shade(tone, r % 2 ? 0.9 : 1.03)); B.beam('paint', A, G, 0.16, shade(tone, 0.75)); } };
  B.poly('paint', [[-vx, 2.98, -vz], [vx, 2.98, -vz], [vx, 2.98, vz], [-vx, 2.98, vz]], [0, -1, 0], 0xe9e4d4);
  hip(vx + 0.35, vz + 0.35, 2.98, hx + 0.1, hz + 0.1, WALL + 0.35, ROOF); hip(hx + 0.1, hz + 0.1, WALL + 0.35, 3, 0.9, 6.9, ROOF);
  // gables over the long fronts, with the name
  for (const e of [1, -1]) { const F = front(-2.9 * e, (hz + 0.5) * e, 2.9 * e, (hz + 0.5) * e), m = F.L / 2; B.poly('paint', [F.P(0, WALL + 0.2), F.P(F.L, WALL + 0.2), F.P(m, 6.3)], F.n, WHITE); for (const s of [0, F.L]) { B.beam('paint', F.P(s + (s ? 0.25 : -0.25), WALL + 0.1, 0.1), F.P(m, 6.5, 0.1), 0.2, TRIM); B.poly('paint', [F.P(s, WALL + 0.25, 0.15), F.P(m, 6.45, 0.15), F.P(m, 6.45, -4), F.P(s, WALL + 0.25, -1)], F.dir(s ? 1 : -1, 1, 0), ROOF); } B.block('paint', F, m - 2.1, m + 2.1, WALL + 0.36, WALL + 0.98, 0, 0.12, TRIM); B.poly('sign', [F.P(m - 2, WALL + 0.42, 0.13), F.P(m + 2, WALL + 0.42, 0.13), F.P(m + 2, WALL + 0.92, 0.13), F.P(m - 2, WALL + 0.92, 0.13)], F.n, 0xffffff, [[0, 0], [1, 0], [1, 1], [0, 1]]); }
  // the cupola, its little red cap, the flag
  for (const F of planFronts([[-1.2, -1.2], [1.2, -1.2], [1.2, 1.2], [-1.2, 1.2]])) { B.wall('paint', F, 0, F.L, 6.2, 8.7, null, WHITE); B.poly('glass', [F.P(0.35, 7.2, 0.03), F.P(F.L - 0.35, 7.2, 0.03), F.P(F.L - 0.35, 8.4, 0.03), F.P(0.35, 8.4, 0.03)], F.n, 0x6c7f86, [0.9, 0]); B.block('paint', F, F.L / 2 - 0.04, F.L / 2 + 0.04, 7.2, 8.4, 0.03, 0.08, WHITE, 'flr'); B.block('paint', F, -0.1, F.L + 0.1, 8.6, 8.8, 0, 0.2, TRIM); }
  hip(1.55, 1.55, 8.8, 0.05, 0.05, 10.6, ROOF); B.lathe('metal', 0, 0, [[0.05, 10.5], [0.04, 13.6]], 0xe8e8e8, 6); for (const e of [1, -1]) B.poly('paint', [[0, 13.5, 0], [1.7, 13.4, 0.35], [1.7, 12.5, 0.35], [0, 12.55, 0]], [0, 0, e], 0x1f3a8a);
  // benches and lamp standards on the platform
  for (const [x, z] of BENCH) { const F = front(x - C[0] - 0.9, z - C[1], x - C[0] + 0.9, z - C[1]); B.block('paint', F, 0, 1.8, 0.4, 0.47, -0.25, 0.25, TIMBER, 'flrktb'); B.block('paint', F, 0, 1.8, 0.62, 0.92, -0.28, -0.22, TIMBER, 'flrktb'); for (const s of [0.15, 1.6]) B.block('metal', F, s, s + 0.06, 0, 0.9, -0.24, 0.2, 0x26292b, 'flrk'); }
  for (const [x, z] of LAMPS) { B.lathe('metal', x - C[0], z - C[1], [[0.14, 0], [0.12, 0.5], [0.05, 0.6], [0.045, 3.5]], TRIM, 8); B.lathe('lamp', x - C[0], z - C[1], [[0.08, 3.5], [0.22, 3.72], [0.2, 3.95], [0.03, 4.1]], 0xffe2b0, 8); }
}
const BENCH = [[-1884, 5150], [-1880, 5150], [-1865, 5150]];
const LAMPS = [[-1888.5, 5164.6], [-1859.5, 5164.6], [-1888.5, 5123.4], [-1859.5, 5123.4], [-1878.5, 5152], [-1867, 5152]];

export function buildPierPavilion(group, colliders) {
  const tex = canvasTex(512, 64, (g) => { g.fillStyle = '#2f5f63'; g.fillRect(0, 0, 512, 64); g.fillStyle = '#f6efd8'; g.font = '700 40px "Playfair Display", Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('PIER  PAVILION  ·  1904', 256, 35, 490); }, false);
  buildLod(group, 'PierPavilion', [C[0], PIER_DECK_Y, C[1]], 180, draw, signMaterial(tex));
  const [hx, hz] = BODY, plan = [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]].map(([a, b]) => [C[0] + a, C[1] + b]);
  colliders.push(planCollider(plan, ISLAND_BOUNDS.waterLevel - 2, PIER_DECK_Y + 6.5, 'pier-pavilion', { replaces: [{ x: -1878.25, z: 5133.5 }, { x: -1864.25, z: 5137.75 }] }));
}
/** The platform underfoot (js/stkilda.js) */
export const onPavilion = (x, z) => (x > P.x0 && x < P.x1 && z > P.z0 && z < P.z1 ? PIER_DECK_Y : null);
