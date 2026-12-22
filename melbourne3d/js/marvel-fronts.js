// Marvel Stadium at street level. The bowl, roof and trusses are the Forma model (js/forma-landmarks.js); this dresses what a
// walker sees: the raised concourse round it, which the survey has as a plain block (a windowless brick wall in the game), becomes a
// glazed podium of shops, gates under canopies and a lit ribbon, with a glass balustrade on top; and the bowl's own wall gets its
// concourse glazing, fins and louvres.
import { LANDMARK_SITES } from './city-config.js';
import { REAL_BUILDINGS } from './city-buildings.js';
import { polygonContains } from './building-collision.js';
import { terrainHeight, terrainRange } from './terrain.js';
import { buildLod, canvasTex, planCollider, planFronts, seeded, shade, signMaterial } from './landmark-kit.js';

const DECK = [-1615.5, -416.5]; // the surveyed concourse block, by its centre
const EDGE = [-1756.5, -440.75]; // a sliver of it along Harbour Esplanade
const CONC = 0xc6c6c1, STEEL = 0xdfe3e6, DARK = 0x2b2f34, GLASS = 0x466475, RED = 0xb3202a;
const row = (i) => [[0, 1 - (i + 1) / 8], [1, 1 - (i + 1) / 8], [1, 1 - i / 8], [0, 1 - i / 8]];
const gateUv = (i) => { const u = (i % 8) / 8; return [[u, 1 / 8], [u + 1 / 8, 1 / 8], [u + 1 / 8, 2 / 8], [u, 2 / 8]]; };
function sheet() {
  return canvasTex(1024, 1024, (g) => {
    g.textAlign = 'center'; g.textBaseline = 'middle';
    [['MARVEL STADIUM', '#b3202a', '#fff'], ['FOOTY  ·  CONCERTS  ·  BIG NIGHTS', '#14181d', '#ffd23f'], ['NEXT MATCH  SATURDAY 7.25', '#0c2a4a', '#fff'], ['BUNYIP BITTER', '#0f3b2e', '#fbe6a6'], ['DOCKLANDS DUMPLINGS', '#7a1f2b', '#fff'], ['CHIPS  &  GRAVY', '#e9b23a', '#3a1010']].forEach(([t, bg, c], i) => { g.fillStyle = bg; g.fillRect(0, i * 128, 1024, 128); g.fillStyle = c; g.font = '900 84px Inter, Arial, sans-serif'; g.fillText(t, 512, i * 128 + 68, 960); });
    for (let i = 0; i < 8; i++) { g.fillStyle = '#b3202a'; g.fillRect(i * 128, 768, 128, 128); g.fillStyle = '#fff'; g.font = '900 34px Inter, Arial, sans-serif'; g.fillText('GATE', i * 128 + 64, 768 + 34); g.font = '900 72px Inter, Arial, sans-serif'; g.fillText(String(i + 1), i * 128 + 64, 768 + 86); }
  }, false);
}

export function buildMarvelFronts(group, colliders) {
  const s = LANDMARK_SITES['Marvel Stadium'], deck = REAL_BUILDINGS.find((b) => Math.abs(b.cx - DECK[0]) < 2 && Math.abs(b.cz - DECK[1]) < 2);
  if (!s || !deck) return;
  const plan = deck.polygons[0].outer.map((p) => [p.x, p.z]), { lo, hi } = terrainRange(deck.polygons[0].outer), top = Math.max(lo, hi - 0.3) + deck.height;
  const near = REAL_BUILDINGS.filter((b) => b !== deck && Math.abs(b.cx - EDGE[0]) > 1 && b.maxX > deck.minX - 5 && b.minX < deck.maxX + 5 && b.maxZ > deck.minZ - 5 && b.minZ < deck.maxZ + 5);
  const builtOn = (x, z) => near.some((b) => b.polygons.some((p) => polygonContains(p, x, z)));
  const ring = []; for (let i = 0; i < s.ring.length; i += 2) ring.push([s.ring[i], s.ring[i + 1]]);
  const rr = terrainRange(ring.map(([x, z]) => ({ x, z }))), bowl = Math.max(rr.lo, rr.hi - 0.3) - top; // the bowl's floor, from the deck's top
  const L = ([x, z]) => [x - s.x, z - s.z], G = (p) => terrainHeight(p[0] + s.x, p[2] + s.z) + 0.22 - top;

  const draw = (B) => {
    const rnd = seeded(63), lit = () => [rnd() < 0.7 ? 0.4 + rnd() * 0.5 : 0.05, rnd() * 0.4]; let gate = 0, k = 0;
    // ---- the podium: y = 0 is the deck's top ----
    for (const F of planFronts(plan.map(L))) {
      const m = F.P(F.L / 2, 0, 1.5), g0 = Math.min(G(F.P(0, 0, 0.6)), G(F.P(F.L, 0, 0.6))); if (F.L < 0.4) continue;
      if (builtOn(m[0] + s.x, m[2] + s.z)) { B.wall('concrete', F, 0, F.L, g0 - 2, 0, null, CONC); continue; }
      const n = Math.max(1, Math.round(F.L / 6)), w = F.L / n;
      for (let i = 0; i < n; i++, k++) {
        const a = i * w, b = a + w, c = a + w / 2, p = F.P(c, 0, 0.6), g = G(p), H = -g, big = w > 3.5 && H > 3.3, isGate = big && k % 7 === 3, wide = big && !isGate && k % 7 !== 0;
        const head = Math.min(isGate ? 4 : 3.7, H - 1), y1 = g + head;
        if (!big) { B.wall('concrete', F, a, b, g0 - 2, 0, null, CONC); B.block('concrete', F, a, b, -0.9, 0.05, 0, 0.5, STEEL, 'ftb'); continue; }
        // piers and the deck's edge
        B.block('concrete', F, a - 0.4, a + 0.4, g0 - 2, 0, 0, 0.55, CONC, 'flr'); if (i === n - 1) B.block('concrete', F, b - 0.4, b + 0.02, g0 - 2, 0, 0, 0.55, CONC, 'flr');
        B.block('metal', F, a, b, -0.95, 0.06, 0, 0.95, STEEL, 'ftb'); B.block('lamp', F, a, b, -0.62, -0.46, 0.95, 0.98, k % 2 ? 0x3a7bff : 0xff4a52, 'f');
        // over the ground floor: louvres where there is room for another storey, a panel where not
        const y2 = y1 + 0.7; B.block(isGate ? 'metal' : 'metal', F, a, b, y1, y2, -0.3, 0.3, isGate ? RED : DARK, 'fb');
        if (-0.95 - y2 > 1.4) { B.poly('glass', [F.P(a, y2, 0.02), F.P(b, y2, 0.02), F.P(b, -0.95, 0.02), F.P(a, -0.95, 0.02)], F.n, shade(GLASS, 0.8 + rnd() * 0.4), lit()); if (!B.far) for (let y = y2 + 0.3; y < -1.1; y += 0.55) B.block('metal', F, a + 0.4, b - 0.4, y, y + 0.12, 0.05, 0.4, STEEL, 'ftb'); }
        else B.wall('metal', F, a, b, y2, -0.95, null, 0x8d949a, 0.02);
        const o = -0.9; // the shops and gates are set back under it
        if (isGate || wide) {
          for (const [q, u] of [[a + 0.4, 1], [b - 0.4, -1]]) B.poly('concrete', [F.P(q, g - 1, o), F.P(q, g - 1, 0), F.P(q, y1, 0), F.P(q, y1, o)], F.dir(u, 0, 0), shade(CONC, 0.8));
          B.poly('paint', [F.P(a, y1, o), F.P(b, y1, o), F.P(b, y1, 0.3), F.P(a, y1, 0.3)], [0, -1, 0], 0xd7d7d2); if (!B.far) B.block('lamp', F, a + 0.9, b - 0.9, y1 - 0.05, y1 - 0.01, -0.5, -0.3, 0xffe6bd, 'b');
          const N = B.far ? 1 : 4, W = w - 0.8, gl = [0.55 + rnd() * 0.4, rnd() * 0.3];
          for (let j = 0; j < N; j++) { const p0 = a + 0.4 + (j * W) / N, p1 = p0 + W / N; B.poly('glass', [F.P(p0, g - 0.6, o), F.P(p1, g - 0.6, o), F.P(p1, y1, o), F.P(p0, y1, o)], F.n, shade(GLASS, 0.8 + rnd() * 0.5), gl); if (B.far) continue; B.block('metal', F, p0 - 0.05, p0 + 0.05, g - 0.6, y1, o, o + 0.13, DARK, 'flr'); B.block('metal', F, p0, p1, g + 2.4, g + 2.5, o, o + 0.12, DARK, 'ftb'); if (isGate) B.block('metal', F, j % 2 ? p0 + 0.12 : p1 - 0.18, j % 2 ? p0 + 0.18 : p1 - 0.12, g + 0.8, g + 1.5, o + 0.05, o + 0.2, STEEL, 'flr'); else B.block('stone', F, p0, p1, g - 0.6, g + 0.45, o, o + 0.1, 0x55585d, 'ft'); }
        } else { B.wall('concrete', F, a, b, g0 - 2, y1, null, shade(CONC, 0.9), -0.1); if (!B.far) for (let y = g + 0.3; y < y1 - 0.2; y += 0.34) B.block('metal', F, a + 1, b - 1, y, y + 0.27, -0.1, -0.03, 0x9aa0a5, 'ft'); } // (a roller door)
        if (isGate) { // a canopy on struts, the gate's number, turnstiles
          B.block('metal', F, a - 0.3, b + 0.3, y1 + 0.15, y1 + 0.4, 0, 2.6, RED, 'flrtb'); if (!B.far) for (const q of [a + 0.3, b - 0.3]) B.beam('metal', F.P(q, y2 + 0.5, 0.2), F.P(q, y1 + 0.4, 2.4), 0.1, STEEL);
          const u = gateUv(gate++); B.block('metal', F, c - 0.75, c + 0.75, y1 + 0.42, y1 + 1.92, 1.5, 1.62, DARK, 'flrtk'); B.poly('sign', [F.P(c - 0.7, y1 + 0.47, 1.64), F.P(c + 0.7, y1 + 0.47, 1.64), F.P(c + 0.7, y1 + 1.87, 1.64), F.P(c - 0.7, y1 + 1.87, 1.64)], F.n, 0xffffff, u);
          if (!B.far) for (const q of [-1.2, 0, 1.2]) { B.block('metal', F, c + q - 0.1, c + q + 0.1, g - 0.4, g + 1.05, -0.7, 0.3, 0xb8bec2, 'flrt'); B.block('lamp', F, c + q - 0.07, c + q + 0.07, g + 1.0, g + 1.07, 0, 0.25, 0x55e07a, 'ft'); }
        } else if (wide && !B.far) { const sw = Math.min(4.4, w - 1.2), hid = y2 > -0.9, sy = hid ? -0.93 : y1 + 0.08, so = hid ? 1.0 : 0.32; B.poly('sign', [F.P(c - sw / 2, sy, so), F.P(c + sw / 2, sy, so), F.P(c + sw / 2, sy + 0.55, so), F.P(c - sw / 2, sy + 0.55, so)], F.n, 0xffffff, row(k % 6)); }
      }
      if (!B.far) { B.block('metal', F, 0, F.L, 1.05, 1.12, 0.1, 0.18, STEEL, 'fktb'); for (let q = 0; q <= F.L; q += Math.max(1.5, F.L / Math.ceil(F.L / 2))) B.block('metal', F, q - 0.03, q + 0.03, 0, 1.05, 0.1, 0.16, STEEL, 'fklr'); B.poly('glass', [F.P(0, 0.12, 0.14), F.P(F.L, 0.12, 0.14), F.P(F.L, 1, 0.14), F.P(0, 1, 0.14)], F.n, 0x8fb0bd, [0.04, 1]); }
    }
    B.plate('concrete', plan.map(L), 0, 0xb5b3ad);
    // ---- the bowl's wall over the deck ----
    let r = 0;
    for (const F of planFronts(ring.map(L))) {
      if (F.L < 2.5) continue; const n = Math.max(1, Math.round(F.L / 6.5)), w = F.L / n, y = bowl, o = 0.12, door = F.L > 15 && ++r;
      for (let i = 0; i < n; i++) {
        const a = i * w, b = a + w;
        for (const [p, q, e] of [[Math.max(0, bowl) + 0.3, y + 10.4, 0.8], [y + 15.2, y + 20.4, 0.5]]) { B.poly('glass', [F.P(a, p, o), F.P(b, p, o), F.P(b, q, o), F.P(a, q, o)], F.n, shade(GLASS, 0.75 + rnd() * 0.5), [rnd() < e ? 0.4 + rnd() * 0.45 : 0.06, 0.15]); if (!B.far) { for (const v of [0.33, 0.66]) B.block('metal', F, a + w * v - 0.05, a + w * v + 0.05, p, q, o, o + 0.15, STEEL, 'flr'); B.block('metal', F, a, b, (p + q) / 2 - 0.07, (p + q) / 2 + 0.07, o, o + 0.15, STEEL, 'ftb'); } }
        B.block('metal', F, a, b, y + 10.4, y + 11.2, 0, 1.6, STEEL, 'ftb'); B.block('metal', F, a, b, y + 20.4, y + 20.9, 0, 0.7, STEEL, 'ftb');
        const m = F.P(a, 0), named = Math.abs(F.n[0]) > 0.75 && Math.abs(m[2]) < 39; // (the model's own name hangs there: the fins stop under it)
        B.block('metal', F, a - 0.22, a + 0.22, 0, y + (named ? 22 : 33.4), 0, 1.25, STEEL, 'flrt');
        if (!B.far) { for (let q = y + 11.8; q < y + 15; q += 0.65) B.block('metal', F, a + 0.25, b - 0.25, q, q + 0.2, 0, 0.35, 0xaab0b5, 'ftb'); for (let q = y + 22; q < y + 32.5; q += 1.5) B.block('metal', F, a + 0.25, b - 0.25, q, q + 0.14, 0, 0.28, 0x9da4a9, 'ftb'); }
      }
      if (door && F.L > 30 && Math.abs(F.n[2]) > 0.4) { const c = F.L / 2, sw = 26, u = row(0); B.block('metal', F, c - sw / 2 - 0.4, c + sw / 2 + 0.4, y + 22.3, y + 26.4, 0, 1.4, RED, 'flrtb'); B.poly('sign', [F.P(c - sw / 2, y + 22.7, 1.43), F.P(c + sw / 2, y + 22.7, 1.43), F.P(c + sw / 2, y + 25.95, 1.43), F.P(c - sw / 2, y + 25.95, 1.43)], F.n, 0xffffff, u); }
    }
  };
  buildLod(group, 'MarvelFronts', [s.x, top, s.z], 330, draw, signMaterial(sheet()));
  colliders.push(planCollider(plan, lo - 3, top + 0.05, 'marvel-deck', { replaces: [DECK, EDGE].map(([x, z]) => ({ x, z })) }));
}
