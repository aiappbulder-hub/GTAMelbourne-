// The Melbourne Cricket Ground: a ring of 96 bays round the oval, after the real ground: the Great Southern Stand's concrete
// frame, deep slab edges, louvres and open concourses to the south, the Northern Stand's glass and white fins to the north, white
// cantilevered roofs hung from masts, three tiers of seats, six light towers standing on the ground outside.
// Eight gates go right through under the seats on to the grass, which is open: walk or drive in.
import * as THREE from 'three/webgpu';
import { texture, uv } from 'three/tsl';
import { LANDMARK_SITES } from './city-config.js';
import { terrainHeight, terrainRange, drapeGeometry } from './terrain.js';
import { buildLod, canvasTex, front, planCollider, seeded, shade, signMaterial, uNight } from './landmark-kit.js';

const RX = 132, RZ = 118, N = 96, DEEP = 41; // the outside's half axes, the bays, wall to fence
const GATE_EVERY = 12, GATE_H = 5.6;
const L1 = 6.4, L2 = 12.4, L3 = 18.4, TOP = 25.6;
const CONC = 0xc9c4b8, PALE = 0xe2ded4, DARK = 0x34373b, STEEL = 0xe9ecee, GLASS = 0x3f6272, SPANDREL = 0x55707c;
const TOWERS = [10, 65, 115, 190, 245, 295]; // degrees round from east by south: clear of Barassi Way

const SH = { mcg: [0, 0, 1024, 256], full: [0, 256, 2048, 128], board: [0, 384, 1024, 512], ad0: [1024, 384, 1024, 128], ad1: [1024, 512, 1024, 128], ad2: [1024, 640, 1024, 128], ad3: [1024, 768, 1024, 128], gates: [0, 896, 2048, 128], blade: [1024, 0, 1024, 256] };
function sheet() {
  return canvasTex(2048, 1024, (g) => {
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const box = (k, bg) => { const [x, y, w, h] = SH[k]; g.fillStyle = bg; g.fillRect(x, y, w, h); return [x + w / 2, y + h / 2 + 4]; };
    const T = (t, x, y, f, c, w) => { g.font = f; g.fillStyle = c; g.fillText(t, x, y, w); };
    T('MCG', ...box('mcg', '#12233f'), '900 230px Inter, Arial, sans-serif', '#ffffff', 960);
    T('MELBOURNE CRICKET GROUND', ...box('full', '#12233f'), '800 92px Inter, Arial, sans-serif', '#ffffff', 1960);
    { const [cx, cy] = box('blade', '#0f4a3a'); T('THE  PEOPLE’S  GROUND', cx, cy - 34, '800 78px Inter, Arial, sans-serif', '#f4e7bf', 960); T('EST. 1853', cx, cy + 62, '600 54px Inter, Arial, sans-serif', '#d7e6dc', 960); }
    { const [x, y] = SH.board; box('board', '#05080d'); T('HAWTHORN', x + 250, y + 90, '800 74px Inter, Arial', '#ffd23f', 420); T('RICHMOND', x + 774, y + 90, '800 74px Inter, Arial', '#ffd23f', 420); T('12.8  80', x + 250, y + 210, '700 110px Inter, Arial', '#fff'); T('11.13  79', x + 774, y + 210, '700 110px Inter, Arial', '#fff'); T('Q4   02:14', x + 512, y + 350, '700 96px Inter, Arial', '#66e08a'); T('MAKE SOME NOISE', x + 512, y + 455, '800 64px Inter, Arial', '#ff6a5a'); }
    [['BUNYIP BITTER', '#0f3b2e', '#fbe6a6'], ['SPINIFEX TYRES', '#c4371f', '#ffffff'], ['MAGPIE PIES', '#f4c430', '#1b1b1b'], ['YARRA MUTUAL', '#1b3f8f', '#ffffff']].forEach(([t, bg, c], i) => T(t, ...box('ad' + i, bg), '900 92px Inter, Arial, sans-serif', c, 960));
    for (let i = 0; i < 8; i++) { g.fillStyle = '#12233f'; g.fillRect(i * 256, 896, 256, 128); g.fillStyle = '#f4c430'; g.fillRect(i * 256, 896 + 116, 256, 12); T(`GATE ${i + 1}`, i * 256 + 128, 896 + 60, '800 62px Inter, Arial, sans-serif', '#fff', 236); }
  }, false);
}
const uvOf = ([x, y, w, h]) => [[x / 2048, 1 - (y + h) / 1024], [(x + w) / 2048, 1 - (y + h) / 1024], [(x + w) / 2048, 1 - y / 1024], [x / 2048, 1 - y / 1024]];

const pt = (t, d) => [(RX - d) * Math.cos(t), (RZ - d) * Math.sin(t)];
const bayT = (i) => Math.PI / 2 + ((i - 0.5) * Math.PI * 2) / N; // bay i starts here; bay 0 is the middle of the south side
const isGate = (i) => i % GATE_EVERY === 0;

function draw(B, base, ground) {
  const far = B.far, rnd = seeded(91), g0 = (p) => ground(p[0], p[1]) - base;
  const Q0 = (t, d, y) => at(t, d, y), at = (t, d, y) => { const p = pt(t, d); return [p[0], y, p[1]]; };
  for (let i = 0; i < N; i++) {
    const t0 = bayT(i), t1 = bayT(i + 1), tm = (t0 + t1) / 2, a = pt(t1, 0), b = pt(t0, 0), F = front(...a, ...b), L = F.L, n = [Math.cos(tm), 0, Math.sin(tm)], into = [-n[0], 0, -n[2]];
    const gate = isGate(i), north = Math.sin(tm) < -0.3, gi = i / GATE_EVERY, lit = () => (rnd() < 0.6 ? 0.35 + rnd() * 0.5 : 0.04), white = north ? STEEL : PALE;
    // the frame: a fin at the bay's edge, slab edges, the parapet
    B.block('concrete', F, -0.45, 0.45, -3, TOP + 0.4, 0, north ? 1.9 : 1.5, white, 'flrt');
    for (const y of [L1, L2, L3]) B.block('concrete', F, 0, L, y - 0.55, y + 0.45, 0, north ? 0.5 : 1.9, north ? SPANDREL : CONC, 'ftb');
    B.block('concrete', F, 0, L, TOP - 1.2, TOP, -0.4, north ? 0.6 : 1.9, white, 'ftb');
    // ground floor
    if (!gate) {
      const kind = [2, 0, 0, 1, 0, 2][i % 6], w0 = 0.45, w1 = L - 0.45;
      if (far) B.poly(kind ? 'glass' : 'paint', [F.P(0, -3, -1), F.P(L, -3, -1), F.P(L, L1, -1), F.P(0, L1, -1)], F.n, kind ? GLASS : shade(CONC, 0.8), kind ? [0.5, 0] : null);
      else if (kind) { // a glazed bar or shop under the overhang, set back
        const o = -1.6, k0 = lit() + 0.25;
        for (const [s, u] of [[w0, 1], [w1, -1]]) B.poly('concrete', [F.P(s, -3, o), F.P(s, -3, 0), F.P(s, L1, 0), F.P(s, L1, o)], F.dir(u, 0, 0), shade(CONC, 0.8));
        B.block('stone', F, w0, w1, -3, 0.55, o - 0.4, o + 0.12, 0x4c4f55, 'ft');
        for (let q = 0; q < 5; q++) { const s0 = w0 + (q * (w1 - w0)) / 5, s1 = w0 + ((q + 1) * (w1 - w0)) / 5; B.poly('glass', [F.P(s0, 0.5, o), F.P(s1, 0.5, o), F.P(s1, 4.4, o), F.P(s0, 4.4, o)], F.n, shade(GLASS, 0.8 + rnd() * 0.5), [k0 * (0.8 + rnd() * 0.4), 0]); B.block('metal', F, s0 - 0.05, s0 + 0.05, 0.5, 4.4, o, o + 0.14, DARK, 'flr'); }
        B.block('metal', F, w0, w1, 4.4, 5.3, o - 0.1, o + 0.5, kind === 1 ? 0x1d5b46 : 0x12233f, 'fb'); B.poly('paint', [F.P(w0, 5.3, o), F.P(w1, 5.3, o), F.P(w1, L1, o), F.P(w0, L1, o)], F.n, DARK);
        B.block('lamp', F, L / 2 - 1.6, L / 2 + 1.6, L1 - 0.62, L1 - 0.56, 0.2, 0.5, 0xffe2b0, 'b');
      } else { // precast panels with a louvred plant grille over and a poster frame
        B.poly('concrete', [F.P(0, -3, -0.5), F.P(L, -3, -0.5), F.P(L, 4.2, -0.5), F.P(0, 4.2, -0.5)], F.n, shade(CONC, 0.86));
        B.poly('paint', [F.P(0, 4.2, -0.95), F.P(L, 4.2, -0.95), F.P(L, L1, -0.95), F.P(0, L1, -0.95)], F.n, 0x25282b);
        for (let q = 0; q < 4; q++) B.block('metal', F, w0, w1, 4.25 + q * 0.42, 4.5 + q * 0.42, -0.9, -0.4, 0x6b7074, 'ft');
        if (i % 2) { const ad = uvOf(SH['ad' + (i >> 1) % 4]); B.block('metal', F, L / 2 - 2.9, L / 2 + 2.9, 1.7, 3.35, -0.5, -0.36, DARK, 'flrtb'); B.poly('sign', [F.P(L / 2 - 2.75, 1.82, -0.35), F.P(L / 2 + 2.75, 1.82, -0.35), F.P(L / 2 + 2.75, 3.23, -0.35), F.P(L / 2 - 2.75, 3.23, -0.35)], F.n, 0xffffff, ad); }
      }
    } else gatePassage(B, F, i, gi, t0, t1, into, g0);
    // first floor: offices and dining rooms, all glass
    const pane = (y0, y1, o, k, div) => { const m = far ? 1 : div; for (let q = 0; q < m; q++) { const s0 = (q * L) / m, s1 = ((q + 1) * L) / m; B.poly('glass', [F.P(s0, y0, o), F.P(s1, y0, o), F.P(s1, y1, o), F.P(s0, y1, o)], F.n, shade(k, 0.75 + rnd() * 0.5), [lit(), rnd() * 0.25]); if (!far && q) B.block('metal', F, s0 - 0.05, s0 + 0.05, y0, y1, o, o + 0.13, north ? STEEL : DARK, 'flr'); } };
    pane(L1 + 0.45, L2 - 0.55, north ? 0.05 : -0.5, GLASS, 5);
    if (north) { pane(L2 + 0.45, L3 - 0.55, 0.05, GLASS, 5); pane(L3 + 0.45, TOP - 1.2, 0.05, 0x4d7a7c, 5); }
    else {
      // louvres over the second concourse, then the open one: a rail, the dark of the stand and its raking beams behind
      B.poly('paint', [F.P(0, L2, -0.9), F.P(L, L2, -0.9), F.P(L, L3, -0.9), F.P(0, L3, -0.9)], F.n, 0x2a2d31);
      if (far) B.poly('paint', [F.P(0, L2 + 1, 0), F.P(L, L2 + 1, 0), F.P(L, L3 - 1, 0), F.P(0, L3 - 1, 0)], F.n, 0x8f9698);
      else for (let q = 0; q < 6; q++) { const y = L2 + 0.75 + q * 0.78; B.poly('metal', [F.P(0.45, y, 0.55), F.P(L - 0.45, y, 0.55), F.P(L - 0.45, y + 0.5, 0.1), F.P(0.45, y + 0.5, 0.1)], F.dir(0, 0.6, 1), 0xb4babb); B.poly('metal', [F.P(0.45, y, 0.55), F.P(L - 0.45, y, 0.55), F.P(L - 0.45, y + 0.5, 0.1), F.P(0.45, y + 0.5, 0.1)], F.dir(0, -0.6, -1), 0x6a7072); }
      B.poly('paint', [F.P(0, L3, -4.5), F.P(L, L3, -4.5), F.P(L, TOP, -1.8), F.P(0, TOP, -1.8)], F.n, 0x4a4c4e);
      if (!far) {
        B.poly('concrete', [F.P(0, L3 + 0.45, -4.5), F.P(L, L3 + 0.45, -4.5), F.P(L, L3 + 0.45, 1.9), F.P(0, L3 + 0.45, 1.9)], [0, 1, 0], CONC);
        for (const y of [0.55, 1.05]) B.block('metal', F, 0.4, L - 0.4, L3 + 0.45 + y - 0.05, L3 + 0.45 + y, 1.5, 1.56, STEEL, 'ftb');
        B.beam('concrete', F.P(L / 2, L3 + 0.4, -4), F.P(L / 2, TOP - 1, 0.2), 0.5, shade(CONC, 0.9), 0.8);
        B.block('lamp', F, L / 2 - 1, L / 2 + 1, TOP - 1.3, TOP - 1.24, -1, -0.7, 0xffe2b0, 'b');
      }
    }
    // over the parapet: the back of the top tier, clad, and the open slot under the roof
    B.poly('metal', [F.P(0, TOP - 0.3, -0.4), F.P(L, TOP - 0.3, -0.4), F.P(L, 33.2, -3.2), F.P(0, 33.2, -3.2)], F.n, north ? 0xb9c4c8 : 0xa9aca8);
    B.poly('paint', [Q0(t1, 3.8, 33), Q0(t0, 3.8, 33), Q0(t0, 3.8, 38.4), Q0(t1, 3.8, 38.4)], n, 0x3f4245);
    if (!far) for (const y of [27.8, 30.2]) { const o = -0.4 - (2.8 * (y - TOP)) / 7.6; B.block('metal', F, 0, L, y, y + 0.16, o - 0.1, o + 0.22, 0x7d8486, 'ftb'); }
    B.beam('metal', F.P(0, TOP, 0.9), F.P(0, 38.4, -1.6), 0.55, STEEL);
    // the roof: a white wing from behind the wall to over the front rows, its underside ribbed, lamps along its lip
    const r0 = -2.2, r1 = 23, y0 = 37.6, y1 = 40.2, Q = (t, d, y) => at(t, d, y);
    B.poly('metal', [Q(t1, r0, y0 + 0.8), Q(t0, r0, y0 + 0.8), Q(t0, r1, y1 + 0.5), Q(t1, r1, y1 + 0.5)], [0, 1, 0], 0xf0f1ee);
    B.poly('paint', [Q(t1, r0, y0), Q(t0, r0, y0), Q(t0, r1, y1), Q(t1, r1, y1)], [0, -1, 0], 0xb9bcbc);
    B.poly('metal', [Q(t1, r0, y0), Q(t0, r0, y0), Q(t0, r0, y0 + 0.8), Q(t1, r0, y0 + 0.8)], n, STEEL); B.poly('metal', [Q(t1, r1, y1), Q(t0, r1, y1), Q(t0, r1, y1 + 0.5), Q(t1, r1, y1 + 0.5)], into, STEEL);
    if (!far) { B.beam('metal', Q(t0, r0, y0 - 0.25), Q(t0, r1 - 1, y1 - 0.3), 0.35, 0xd9dcdc, 0.7); B.poly('lamp', [Q(t1, r1 - 2.2, y1 - 0.05), Q(t0, r1 - 2.2, y1 - 0.05), Q(t0, r1 - 1.6, y1 - 0.05), Q(t1, r1 - 1.6, y1 - 0.05)], [0, -1, 0], 0xf4f7ff); }
    if (i % 4 === 2) { const m0 = Q(t0, 0.4, y0 + 0.5), m1 = Q(t0, -1.2, 50); B.beam('metal', m0, m1, 0.75, STEEL); for (const d of [12, 22]) B.beam('metal', m1, Q(t0, d, y1 - (22 - d) * 0.1 + 0.4), 0.2, STEEL); B.beam('metal', m1, Q(t0, -2.1, TOP + 6), 0.2, STEEL); }
    // the seats: three tiers, facing the grass
    const tier = (d0, y0, d1, y1, tone, u) => { const v = Math.hypot(d1 - d0, y1 - y0) / 0.8 / 6; B.poly('seats', [Q(t1, d0, y0), Q(t0, d0, y0), Q(t0, d1, y1), Q(t1, d1, y1)], [into[0], 1.6, into[2]], tone, [[0, v], [u, v], [u, 0], [0, 0]].map(([a, b]) => [a, b])); };
    const seat = [0x27508f, 0x27508f, 0x2f5f9e, 0x27508f, 0x8a9199, 0x27508f][i % 6];
    const cut = gate ? 28.4 : DEEP - 0.6, low = (d) => 1.5 + ((DEEP - 0.6 - d) * 11.2) / 26.4; // (over a gate the lowest rows give way to its mouth)
    tier(cut, low(cut), 14, 12.7, seat, 1.2);
    if (gate) B.poly('concrete', [Q(t1, cut, GATE_H), Q(t0, cut, GATE_H), Q(t0, cut, low(cut) + 0.9), Q(t1, cut, low(cut) + 0.9)], into, PALE);
    tier(27, 16.4, 9, 24.6, seat, 1.1); tier(21.5, 26.6, 4, 35, shade(seat, 1.15), 1);
    for (const [d, a0, a1] of [[27, 15.2, 17.3], [21.5, 25.4, 27.5]]) B.poly('concrete', [Q(t1, d, a0), Q(t0, d, a0), Q(t0, d, a1), Q(t1, d, a1)], into, PALE);
    B.poly('paint', [Q(t1, 27, 15.2), Q(t0, 27, 15.2), Q(t0, 12, 17), Q(t1, 12, 17)], [0, -1, 0], 0x5b5d60); B.poly('paint', [Q(t1, 21.5, 25.4), Q(t0, 21.5, 25.4), Q(t0, 8, 27), Q(t1, 8, 27)], [0, -1, 0], 0x5b5d60);
    for (const [d, a0, a1, k] of [[14, 12.7, 17, 0x3f4245], [9, 24.6, 27, 0x3f4245], [4, 35, 38.4, 0x3f4245]]) B.poly('paint', [Q(t1, d, a0), Q(t0, d, a0), Q(t0, d, a1), Q(t1, d, a1)], into, k);
    // the fence round the grass, with its advertising
    if (!gate) { const yb = Math.min(g0(pt(t0, DEEP)), g0(pt(t1, DEEP))); B.poly('paint', [Q(t1, DEEP, yb - 0.6), Q(t0, DEEP, yb - 0.6), Q(t0, DEEP, 1.5), Q(t1, DEEP, 1.5)], into, 0xf2f3f0); if (!far) { const u = uvOf(SH['ad' + ((i + 1) % 4)]); B.poly('sign', [Q(t0, DEEP + 0.05, 0.45), Q(t1, DEEP + 0.05, 0.45), Q(t1, DEEP + 0.05, 1.35), Q(t0, DEEP + 0.05, 1.35)], into, 0xffffff, u); } B.poly('concrete', [Q(t1, DEEP, 1.5), Q(t0, DEEP, 1.5), Q(t0, DEEP - 0.7, 1.5), Q(t1, DEEP - 0.7, 1.5)], [0, 1, 0], PALE); }
  }
  // the big signs: MCG over the south and north gates, the ground's full name beside, a scoreboard at each end
  const plate = (tc, half, y0, y1, o, key) => { const F = front(...pt(tc + half, -o), ...pt(tc - half, -o)); B.block('metal', F, -0.25, F.L + 0.25, y0 - 0.25, y1 + 0.25, -0.5, -0.06, 0x12233f, 'flrtb'); B.poly('sign', [F.P(0, y0), F.P(F.L, y0), F.P(F.L, y1), F.P(0, y1)], F.n, 0xffffff, uvOf(SH[key])); };
  const S = Math.PI / 2, st = (Math.PI * 2) / N;
  for (const c of [S, -S]) plate(c, st * 1.35, L2 + 0.4, L3 - 0.5, 2.5, 'mcg');
  for (const [c, k] of [[S + st * 4.2, 'full'], [S - st * 4.2, 'full'], [0, 'mcg'], [Math.PI, 'mcg'], [Math.PI * 0.75, 'blade'], [Math.PI * 0.25, 'blade']]) plate(c, k === 'full' ? st * 2.4 : st * 1.35, k === 'full' ? L2 + 1.6 : L2 + 0.4, k === 'full' ? L2 + 4 : L3 - 0.5, k === 'full' ? 3.7 : 2.6, k);
  for (const c of [0.62, Math.PI + 0.62]) { // (backs to the stands, faces to the grass)
    const F = front(...pt(c - 0.13, 19), ...pt(c + 0.13, 19)); B.block('metal', F, -0.6, F.L + 0.6, 27.6, 38.6, -0.9, -0.05, DARK, 'flrtbk'); B.poly('sign', [F.P(0, 28.1), F.P(F.L, 28.1), F.P(F.L, 38.1), F.P(0, 38.1)], F.n, 0xffffff, uvOf(SH.board)); }
  // the light towers: a tapering mast from a plinth on the ground, a ladder of lamps on its head leaning to the grass
  for (const deg of TOWERS) {
    const t = (deg * Math.PI) / 180, [x, z] = pt(t, -6.5), y0 = g0([x, z]), k = Math.hypot(x, z), to = [-x / k, 0, -z / k], sd = [-to[2], 0, to[0]];
    B.lathe('concrete', x, z, [[2.6, y0 - 1.5], [2.6, y0 + 1.1], [2.2, y0 + 1.3], [2.2, y0 + 1.31], [0, y0 + 1.32]], CONC, 16);
    B.lathe('metal', x, z, [[1.5, y0 + 1.2], [1.15, 30], [0.8, 70]], 0xdfe3e4, 14);
    const C = (s, u, o) => [x + sd[0] * s + to[0] * (o - u * 0.25), 74 + u, z + sd[2] * s + to[2] * (o - u * 0.25)];
    for (const s of [-6, -2, 2, 6]) B.beam('metal', C(s, -6, 0.6), C(s, 6, 0.6), 0.35, 0xcfd4d6);
    for (const u of [-6, -2, 2, 6]) B.beam('metal', C(-6.6, u, 0.6), C(6.6, u, 0.6), 0.35, 0xcfd4d6);
    B.poly('metal', [C(-6.6, -6.3, 0.85), C(6.6, -6.3, 0.85), C(6.6, 6.3, 0.85), C(-6.6, 6.3, 0.85)], [-to[0], 0.2, -to[2]], 0x8c9396); B.poly('metal', [C(-6.6, -6.3, 0.9), C(6.6, -6.3, 0.9), C(6.6, 6.3, 0.9), C(-6.6, 6.3, 0.9)], [to[0], -0.2, to[2]], 0x5a5f62);
    if (far) B.poly('lamp', [C(-6, -5.6, 1), C(6, -5.6, 1), C(6, 5.6, 1), C(-6, 5.6, 1)], to, 0xf6f8ff);
    else for (let u = 0; u < 7; u++) for (let s = 0; s < 8; s++) { const a = -6.2 + s * 1.57, c = -5.8 + u * 1.7; B.poly('lamp', [C(a, c, 1.05), C(a + 1.25, c, 1.05), C(a + 1.25, c + 1.25, 1.05), C(a, c + 1.25, 1.05)], to, 0xf6f8ff); }
  }
}

// a gate: the way through under the seats, its portal, lamps, turnstiles pushed back to the sides (match day is over)
function gatePassage(B, F, i, gi, t0, t1, into, g0) {
  const L = F.L, w0 = 0.45, w1 = L - 0.45, P = F.P, wall = 0xd9d4c7;
  for (const [t, dirn] of [[t1, 1], [t0, -1]]) { // side walls, stepping down under the raking seats
    const e = dirn > 0 ? w0 : w1, a = P(e, 0, 0), q = pt(t, DEEP), eb = [q[0] + F.u[0] * dirn * 0.45, 0, q[1] + F.u[2] * dirn * 0.45], m = [a[0] + (eb[0] - a[0]) * 0.69, 0, a[2] + (eb[2] - a[2]) * 0.69], n = F.dir(dirn, 0, 0);
    const Y = (p, y) => [p[0], y, p[2]];
    B.poly('concrete', [Y(a, -3), Y(m, -3), Y(m, GATE_H), Y(a, GATE_H)], n, wall); B.poly('concrete', [Y(m, -3), Y(eb, -3), Y(eb, 1.5), Y(m, GATE_H + 0.5)], n, wall);
    if (!B.far) { B.poly('paint', [Y(a, 1), Y(m, 1), Y(m, 1.35), Y(a, 1.35)].map((p) => [p[0] + n[0] * 0.03, p[1], p[2] + n[2] * 0.03]), n, 0x1b3f8f); }
  }
  // the roof of it, and lamps along
  const c0 = P(0, GATE_H, 0), c1 = P(L, GATE_H, 0), k0 = pt(t0, 28.4), k1 = pt(t1, 28.4);
  B.poly('paint', [c0, c1, [k0[0], GATE_H, k0[1]], [k1[0], GATE_H, k1[1]]], [0, -1, 0], 0xb7b3a8);
  if (!B.far) for (let q = 0; q < 5; q++) { const d = 3 + q * 5.4, c = P(L / 2, GATE_H - 0.04, -d); B.poly('lamp', [[-0.9, -0.12], [0.9, -0.12], [0.9, 0.12], [-0.9, 0.12]].map(([a, b]) => [c[0] + F.u[0] * a + into[0] * b, c[1], c[2] + F.u[2] * a + into[2] * b]), [0, -1, 0], 0xfff0d0); }
  // the portal standing proud, its name over it
  for (const [a, b] of [[-0.2, 0.75], [L - 0.75, L + 0.2]]) B.block('concrete', F, a, b, -3, 7.2, 0, 2.4, 0x12233f, 'flrtb');
  B.block('concrete', F, -0.2, L + 0.2, GATE_H, 7.2, -0.3, 2.4, 0x12233f, 'ftb');
  B.poly('sign', [P(L / 2 - 1.45, GATE_H + 0.06, 2.43), P(L / 2 + 1.45, GATE_H + 0.06, 2.43), P(L / 2 + 1.45, GATE_H + 1.52, 2.43), P(L / 2 - 1.45, GATE_H + 1.52, 2.43)], F.n, 0xffffff, uvOf([gi * 256, 896, 256, 128]));
  B.block('lamp', F, 0.9, L - 0.9, GATE_H - 0.06, GATE_H - 0.02, 1.2, 1.6, 0xffe2b0, 'b');
  const y = g0([F.P(L / 2, 0)[0], F.P(L / 2, 0)[2]]);
  if (!B.far) for (const s of [0.95, 1.5, L - 1.5, L - 0.95]) { B.block('metal', F, s - 0.09, s + 0.09, y - 0.3, y + 1.05, -2.2, -0.9, 0xb9bec0, 'flrtk'); B.block('lamp', F, s - 0.06, s + 0.06, y + 1.0, y + 1.07, -1.2, -0.95, 0x55e07a, 'ft'); }
}

// the grass: mown in rings and stripes, the boundary, the square, the pitch, behind it the asphalt round the fence
function field(s) {
  const ax = RX - DEEP + 0.4, az = RZ - DEEP + 0.4, shape = new THREE.Shape();
  for (let i = 0; i < 72; i++) { const a = (i / 72) * Math.PI * 2; shape[i ? 'lineTo' : 'moveTo'](s.x + Math.cos(a) * ax, -(s.z + Math.sin(a) * az)); }
  const geo = new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2), p = geo.attributes.position, uvs = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) uvs.setXY(i, (p.getX(i) - s.x) / (2 * ax) + 0.5, 0.5 - (p.getZ(i) - s.z) / (2 * az));
  const tex = canvasTex(1024, 1024, (g, w) => {
    const X = (m) => w / 2 + (m / ax) * (w / 2), Y = (m) => w / 2 + (m / az) * (w / 2), r = seeded(5);
    g.fillStyle = '#55803f'; g.fillRect(0, 0, w, w);
    for (let i = -12; i < 12; i++) { g.fillStyle = i & 1 ? 'rgba(130,165,85,.26)' : 'rgba(20,70,20,.16)'; g.fillRect(X(i * 7.6), 0, X(7.6) - X(0), w); }
    for (let i = 0; i < 5000; i++) { g.fillStyle = `rgba(${r() < 0.5 ? '20,50,12' : '170,200,90'},${r() * 0.14})`; g.fillRect(r() * w, r() * w, 2 + r() * 5, 2 + r() * 5); }
    g.fillStyle = '#b8a06a'; g.fillRect(X(-10.5), Y(-1.6), X(10.5) - X(-10.5), Y(1.6) - Y(-1.6)); // the pitch
    g.strokeStyle = '#ffffff'; g.lineWidth = 3;
    g.beginPath(); g.ellipse(w / 2, w / 2, X(ax - 4) - w / 2, Y(az - 4) - w / 2, 0, 0, 7); g.stroke();
    g.strokeRect(X(-25), Y(-25), X(25) - X(-25), Y(25) - Y(-25)); g.beginPath(); g.ellipse(w / 2, w / 2, X(5) - w / 2, Y(5) - w / 2, 0, 0, 7); g.stroke();
    for (const e of [-1, 1]) { const gx = e * (ax - 4.5); g.strokeRect(Math.min(X(gx), X(gx - e * 9)), Y(-3.2), Math.abs(X(9) - X(0)), Y(3.2) - Y(-3.2)); g.beginPath(); g.ellipse(X(gx), w / 2, X(50) - w / 2, Y(50) - w / 2, 0, e > 0 ? 2.07 : -1.07, e > 0 ? 4.21 : 1.07); g.stroke(); }
  }, false);
  tex.userData.maxCap = 512; // (Low and Potato: mown stripes and white lines need no more)
  const turf = new THREE.MeshStandardNodeMaterial({ map: tex, roughness: 0.95 });
  turf.emissiveNode = texture(tex, uv()).rgb.mul(uNight.mul(0.3)); // (under the lights)
  const m = new THREE.Mesh(drapeGeometry(geo, { maxEdge: 14, lift: 0.27 }), turf);
  m.name = 'McgField'; m.receiveShadow = true;
  return m;
}

export function buildMcg(group, colliders) {
  const s = LANDMARK_SITES['Melbourne Cricket Ground'];
  if (!s) return;
  const ring = []; for (let i = 0; i < 48; i++) for (const d of [0, DEEP]) { const [x, z] = pt((i / 48) * Math.PI * 2, d); ring.push({ x: s.x + x, z: s.z + z }); }
  const { lo, hi } = terrainRange(ring), base = (lo + hi) / 2 + 0.22, ground = (x, z) => terrainHeight(s.x + x, s.z + z) + 0.22;
  buildLod(group, 'MCG', [s.x, base, s.z], 380, (B) => draw(B, base, ground), signMaterial(sheet()));
  group.add(field(s));
  // the posts: four at each end, and the wickets are away for the winter
  const posts = [], mat = new THREE.MeshStandardNodeMaterial({ color: 0xffffff, roughness: 0.5 }), geo = new THREE.CylinderGeometry(0.14, 0.16, 1, 10);
  for (const e of [-1, 1]) for (const [q, h] of [[-9.6, 10], [-3.2, 15], [3.2, 15], [9.6, 10]]) { const x = e * (RX - DEEP - 4.2), y = ground(x, q); posts.push([s.x + x, y, s.z + q, h]); }
  const pm = new THREE.InstancedMesh(geo, mat, posts.length), M = new THREE.Matrix4();
  posts.forEach(([x, y, z, h], i) => { pm.setMatrixAt(i, M.makeScale(1, h, 1).setPosition(x, y + h / 2, z)); colliders.push({ minX: x - 0.2, maxX: x + 0.2, minZ: z - 0.2, maxZ: z + 0.2, minY: y - 1, groundY: y - 1, maxY: y + h, landmark: 'mcg-post' }); });
  pm.castShadow = true; pm.name = 'McgPosts'; group.add(pm);
  // solid: the stands between the gates, one wedge each
  const st = (Math.PI * 2) / N;
  for (let g = 0; g < N / GATE_EVERY; g++) {
    const out = [], inn = [], from = bayT(g * GATE_EVERY + 1), n = GATE_EVERY - 1;
    for (let k = 0; k <= n; k++) { const t = from + k * st; let a = pt(t, -1.2), b = pt(t, DEEP); const e = k === 0 ? 0.5 : k === n ? -0.5 : 0; if (e) { const tx = -Math.sin(t) * e, tz = Math.cos(t) * e; a = [a[0] - tx, a[1] - tz]; b = [b[0] - tx, b[1] - tz]; } out.push([s.x + a[0], s.z + a[1]]); inn.push([s.x + b[0], s.z + b[1]]); }
    colliders.push(planCollider([...out, ...inn.reverse()], lo - 3, base + 38, 'mcg', { replaces: [] }));
  }
  for (const deg of TOWERS) { const [x, z] = pt((deg * Math.PI) / 180, -6.5), y = terrainHeight(s.x + x, s.z + z); colliders.push({ minX: s.x + x - 2.3, maxX: s.x + x + 2.3, minZ: s.z + z - 2.3, maxZ: s.z + z + 2.3, minY: y - 2, groundY: y - 2, maxY: y + 78, landmark: 'mcg-tower' }); }
}
