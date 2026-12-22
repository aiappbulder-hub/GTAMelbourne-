// The street doors of Crown (js/casino.js) and Eureka Tower (js/penthouse.js), and Crown's shopfronts (js/crown-complex.js).
// Each entrance is built in its door's own frame (the facade at z = 0, the street towards -z): stone piers with bronze trims, a glass wall
// with the lobby's lights and floor behind it, a canopy hung on rods with no posts in the way, planters.
import * as THREE from 'three/webgpu';
import { Kit, canvasTex, front, seeded, shade, signMaterial } from './landmark-kit.js';

const BRONZE = 0xb08a48, DARK = 0x1d1c1e;

// the lobby seen through the glass, painted in perspective: columns, a desk, chandeliers, a shining floor
function lobbyTex(warm, floor, stone, accent) {
  return canvasTex(1024, 512, (g, w, h) => {
    const cx = w / 2, vy = h * 0.52, k = g.createLinearGradient(0, 0, 0, h); k.addColorStop(0, warm[0]); k.addColorStop(0.5, warm[1]); k.addColorStop(1, warm[2]); g.fillStyle = k; g.fillRect(0, 0, w, h);
    g.fillStyle = stone; g.fillRect(cx - 190, vy - 120, 380, 175); g.fillStyle = accent; g.fillRect(cx - 120, vy - 88, 240, 90); // the far wall and what hangs on it
    g.fillStyle = floor; g.beginPath(); g.moveTo(cx - 190, vy + 55); g.lineTo(cx + 190, vy + 55); g.lineTo(w * 1.1, h); g.lineTo(-w * 0.1, h); g.fill();
    g.strokeStyle = 'rgba(255,240,210,.28)'; g.lineWidth = 2; for (let i = -9; i <= 9; i++) { g.beginPath(); g.moveTo(cx + i * 21, vy + 55); g.lineTo(cx + i * 66, h); g.stroke(); } for (let i = 1; i < 6; i++) { const y = vy + 55 + (h - vy - 55) * (i / 6) ** 1.8; g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
    for (const [d, s] of [[230, 0.55], [320, 0.8], [440, 1.15]]) for (const e of [-1, 1]) { const x = cx + e * d, c = g.createLinearGradient(x - 26 * s, 0, x + 26 * s, 0); c.addColorStop(0, '#6d4f2c'); c.addColorStop(0.4, '#f6dfae'); c.addColorStop(1, '#8a6538'); g.fillStyle = c; g.fillRect(x - 24 * s, vy - 230 * s, 48 * s, 330 * s); g.fillStyle = '#3a2a18'; g.fillRect(x - 30 * s, vy + 88 * s, 60 * s, 14 * s); }
    g.fillStyle = '#4a2f1a'; g.fillRect(cx - 90, vy + 22, 180, 40); g.fillStyle = '#e8c98a'; g.fillRect(cx - 94, vy + 16, 188, 8);
    for (const [x, y, r] of [[cx, vy - 170, 46], [cx - 210, vy - 205, 34], [cx + 210, vy - 205, 34]]) { const q = g.createRadialGradient(x, y, 2, x, y, r * 3); q.addColorStop(0, 'rgba(255,248,225,1)'); q.addColorStop(0.3, 'rgba(255,225,160,.75)'); q.addColorStop(1, 'rgba(255,210,140,0)'); g.fillStyle = q; g.fillRect(x - r * 3, y - r * 3, r * 6, r * 6); g.fillStyle = '#fffbe9'; for (let i = 0; i < 22; i++) g.fillRect(x + ((i % 8) - 3.5) * r * 0.24, y + Math.floor(i / 8) * r * 0.3 - 6, 3, r * 0.3); }
    g.fillStyle = 'rgba(30,22,16,.85)'; for (const [x, s] of [[cx - 150, 0.9], [cx + 128, 0.85], [cx + 330, 1.3], [cx - 380, 1.4]]) { g.beginPath(); g.arc(x, vy + 6 - 36 * (s - 1), 8 * s, 0, 7); g.fill(); g.beginPath(); g.roundRect(x - 13 * s, vy + 16 - 36 * (s - 1), 26 * s, 80 * s, 8 * s); g.fill(); } // people
  }, false);
}

/**
 * One entrance as a group: half (the glass wall's half width), h (its height), door (the half width kept for the working leaves),
 * reach/span/at (the canopy), stone (the piers), z (how far the glass stands out, just behind the door leaves).
 */
function entrance({ half, h, door, reach, span, at, stone, trim, z, lobby }) {
  const K = new Kit(), W = span, F = front(W, 0, -W, 0), S = (x) => W - x, X = (a, b) => [S(Math.max(a, b)), S(Math.min(a, b))];
  const bl = (k, x0, x1, y0, y1, i, o, t, f) => K.block(k, F, ...X(x0, x1), y0, y1, i, o, t, f);
  // the piers, their bases, bronze edges; the beam over
  for (const e of [-1, 1]) {
    bl('stone', e * half, e * (half + 1.5), -1, at, 0, 0.95, stone, 'flr'); bl('metal', e * half, e * (half + 0.12), 0, at, 0.95, 1.0, trim, 'flr'); bl('metal', e * (half + 1.38), e * (half + 1.5), 0, at, 0.95, 1.0, trim, 'flr'); bl('metal', e * (half - 0.02), e * (half + 1.54), -1, 0.5, 0, 1.02, DARK, 'flrt');
    // a lantern on each pier
    bl('metal', e * (half + 0.55), e * (half + 0.95), 2.35, 2.5, 0.95, 1.3, trim, 'flrtb'); bl('lamp', e * (half + 0.6), e * (half + 0.9), 2.5, 3.3, 1.0, 1.26, 0xffdca0, 'flr'); bl('metal', e * (half + 0.55), e * (half + 0.95), 3.3, 3.42, 0.95, 1.3, trim, 'flrtb');
    // a planter with clipped box beside the way in
    const px = e * (half + 0.75); bl('stone', px - 0.75, px + 0.75, -0.6, 0.62, 1.15, 2.2, 0x55524e, 'flrtk'); K.lathe('paint', px, -1.68, [[0.3, 0.6], [0.62, 0.95], [0.62, 1.4], [0.34, 1.75], [0.02, 1.84]], 0x33592c, 9);
  }
  bl('metal', -half, half, h, at, 0, 0.7, DARK, 'fb'); bl('metal', -half, half, h, h + 0.1, 0.7, 0.76, trim, 'ftb'); bl('stone', -half - 1.5, half + 1.5, at, at + 1.9, 0, 0.6, stone, 'flrt');
  // the glass: the lobby behind it, mullions, a transom, side leaves with bar handles (the middle pair are the game's own doors)
  K.poly('sign', [F.P(S(half), 0, z), F.P(S(-half), 0, z), F.P(S(-half), h, z), F.P(S(half), h, z)], F.n, 0xffffff, [[0, 0], [1, 0], [1, 1], [0, 1]]);
  const n = Math.round((half - door) / 1.25), w = (half - door) / n;
  for (const e of [-1, 1]) for (let i = 0; i <= n; i++) { const x = e * (door + i * w); bl('metal', x - 0.045, x + 0.045, 0, h, z, z + 0.12, trim, 'flr'); if (i < n) { bl('metal', x, x + e * w, 0, 0.28, z, z + 0.07, trim, 'ft'); const hx = x + e * (i % 2 ? 0.14 : w - 0.14); bl('metal', hx - 0.02, hx + 0.02, 0.8, 1.7, z + 0.05, z + 0.13, 0xf0dcae, 'flr'); } }
  bl('metal', -half, half, 3.02, 3.14, z, z + 0.12, trim, 'ftb'); for (let x = -half + 1.2; x < half - 0.5; x += 1.2) bl('metal', x - 0.02, x + 0.02, 3.14, h, z, z + 0.08, trim, 'flr');
  // the canopy: bronze lip, a coffered soffit with lamps, hung on rods
  bl('metal', -span, span, at, at + 0.42, 0.3, reach, DARK, 'flrtb'); bl('metal', -span - 0.05, span + 0.05, at - 0.06, at + 0.1, 0.3, reach + 0.05, trim, 'flr'); bl('metal', -span - 0.05, span + 0.05, at + 0.36, at + 0.46, 0.3, reach + 0.05, trim, 'flrt');
  const c = Math.round((span * 2) / 2.2), q = (span * 2) / c, r = Math.max(2, Math.round(reach / 2.2)), d = (reach - 0.7) / r;
  for (let i = 0; i < c; i++) for (let j = 0; j < r; j++) { const x = -span + (i + 0.5) * q, o = 0.6 + (j + 0.5) * d; bl('paint', x - q / 2 + 0.14, x + q / 2 - 0.14, at - 0.03, at - 0.01, o - d / 2 + 0.1, o + d / 2 - 0.1, shade(trim, 0.55), 'b'); bl('lamp', x - 0.17, x + 0.17, at - 0.06, at - 0.04, o - 0.17, o + 0.17, 0xffe9c2, 'b'); }
  for (const x of [-span + 0.8, span - 0.8]) K.beam('metal', F.P(S(x), at + 0.4, reach - 0.8), F.P(S(x), at + 3.6, 0.2), 0.1, trim);
  // the paving's threshold
  bl('stone', -half, half, -0.5, 0.025, 0, 1.4, 0x6d6862, 'ft');
  const g = K.meshes(signMaterial(lobby)); g.name = 'GrandEntrance'; return { group: g, kit: K };
}

/** Crown's river doors; the red carpet, and bollards with ropes at its sides, lie clear of the way in */
export function crownEntrance() {
  const e = entrance({ half: 4.4, h: 4.7, door: 2.3, reach: 6, span: 6.2, at: 5.1, stone: 0x5b4a3c, trim: 0xc09a52, z: 0.12, lobby: lobbyTex(['#7a4a1c', '#e2a552', '#8c4f22'], '#7d2020', '#a87436', '#d8b25e') });
  const K = new Kit(), F = front(3, 0, -3, 0); K.poly('paint', [F.P(1.5, 0.045, 0.2), F.P(4.5, 0.045, 0.2), F.P(4.5, 0.045, 6), F.P(1.5, 0.045, 6)], [0, 1, 0], 0x7a0e18); for (const s of [1.55, 4.38]) K.poly('metal', [F.P(s, 0.05, 0.2), F.P(s + 0.07, 0.05, 0.2), F.P(s + 0.07, 0.05, 6), F.P(s, 0.05, 6)], [0, 1, 0], BRONZE);
  for (const x of [-2.1, 2.1]) { for (const z of [-1.6, -3.6, -5.6]) K.lathe('metal', x, z, [[0.2, 0.02], [0.2, 0.06], [0.05, 0.1], [0.035, 0.92], [0.075, 0.97], [0.02, 1.06]], 0xd2ab5c, 10); for (const z of [-1.6, -3.6]) { const y = (t) => 0.86 - Math.sin(t * Math.PI) * 0.2; for (let i = 0; i < 6; i++) K.beam('paint', [x, y(i / 6), z - (i / 6) * 2], [x, y((i + 1) / 6), z - ((i + 1) / 6) * 2], 0.055, 0x7a0c18); } }
  const g = new THREE.Group(); g.add(e.group, K.meshes()); return g;
}
/** Eureka's lobby on Riverside Quay */
export const eurekaEntrance = () => entrance({ half: 5.2, h: 5.6, door: 1.3, reach: 4.6, span: 7, at: 6.1, stone: 0x2c3a52, trim: 0xc9a24a, z: 0.06, lobby: lobbyTex(['#8a8d92', '#e8e2d2', '#a79c86'], '#4a4f57', '#28406a', '#d9b456') }).group;

/** The follow camera kept on the street side of Eureka's front: no more looking out through the lobby from inside the tower */
export function keepOutOfEureka(camera, look, FACE = 576) {
  const p = camera.position; if (Math.abs(p.x + 381.2) > 26 || p.z < FACE - 0.7 || p.z > FACE + 44 || look.z > FACE - 0.9 || p.y > 60) return;
  const t = (FACE - 0.7 - look.z) / (p.z - look.z); p.x = look.x + (p.x - look.x) * t; p.z = FACE - 0.7; p.y = Math.max(p.y, look.y + 0.6) + (1 - t) * 0.8; camera.lookAt(look);
}

/** Crown's podium along the street: shopfronts under awnings in place of flat lit squares. walls: { ax, az, ux, uz, nx, nz, L }; skip(x, z): keep clear */
export function crownShopfronts(walls, out, ground, skip) {
  const near = new Kit(), rnd = seeded(47), AWN = [0x6b1420, 0x1d2a44, 0x3a2a1e, 0x14463a];
  const tex = canvasTex(1024, 512, (g) => { g.textAlign = 'center'; g.textBaseline = 'middle'; [['MAISON LUMIÈRE', '#1a1613', '#e8c98a'], ['THE OYSTER ROOM', '#0f2f3a', '#f1e6cf'], ['JADE LANTERN', '#5a1018', '#ffd98a'], ['ATELIER NOVA', '#f1ece0', '#1a1613'], ['HARBOUR GRILL', '#23211f', '#ffffff'], ['GELATO BELLA', '#d9728a', '#ffffff'], ['BARON WATCHES', '#101a14', '#d8b25e'], ['RIVER BAR', '#162447', '#ffffff']].forEach(([t, b, c], i) => { const x = (i % 2) * 512, y = (i >> 1) * 128; g.fillStyle = b; g.fillRect(x, y, 512, 128); g.fillStyle = c; g.font = '700 56px "Playfair Display", Georgia, serif'; g.fillText(t, x + 256, y + 68, 480); }); }, false);
  let k = 0;
  for (const w of walls) {
    if (w.L < 5) continue; const ax = w.ax + w.nx * out, az = w.az + w.nz * out, f0 = front(ax, az, ax + w.ux * w.L, az + w.uz * w.L), F = f0.n[0] * w.nx + f0.n[2] * w.nz > 0 ? f0 : front(ax + w.ux * w.L, az + w.uz * w.L, ax, az), n = Math.floor(w.L / 6), bw = w.L / Math.max(1, n);
    for (let i = 0; i < n; i++) {
      const a = i * bw, b = a + bw, c = (a + b) / 2, p = F.P(c, 0, 1); if (skip(p[0], p[2])) continue; const y = Math.max(ground(p[0], p[2]), 0), top = 8.2; if (top - y < 3.4) continue; k++;
      const h = Math.min(4.1, top - y - 1), warm = [0.45 + rnd() * 0.5, rnd() * 0.25];
      for (const s of [a, b - 0.5]) { near.block('stone', F, s, s + 0.5, y - 1, top, 0, 0.42, 0x6a5a4a, 'flr'); near.block('metal', F, s - 0.02, s + 0.52, y - 1, y + 0.55, 0, 0.47, DARK, 'flrt'); }
      const P = 4, W = bw - 1; for (let j = 0; j < P; j++) { const q = a + 0.5 + (j * W) / P, r = q + W / P; near.poly('glass', [F.P(q, y - 0.3, 0.06), F.P(r, y - 0.3, 0.06), F.P(r, y + h, 0.06), F.P(q, y + h, 0.06)], F.n, [0x4d5a5e, 0x5c5648, 0x4a5560][k % 3], [warm[0] * (0.75 + rnd() * 0.4), warm[1]]); if (j) near.block('metal', F, q - 0.04, q + 0.04, y - 0.3, y + h, 0.06, 0.18, BRONZE, 'flr'); if (j === 1 || j === 2) near.block('metal', F, j === 1 ? r - 0.16 : q + 0.12, j === 1 ? r - 0.12 : q + 0.16, y + 0.85, y + 1.6, 0.1, 0.22, 0xe8d2a0, 'flr'); else near.block('stone', F, q, r, y - 0.3, y + 0.4, 0.06, 0.2, DARK, 'ft'); }
      near.block('metal', F, a + 0.5, b - 0.5, y + 2.75, y + 2.84, 0.06, 0.18, BRONZE, 'ftb'); near.block('metal', F, a + 0.5, b - 0.5, y + h, y + h + 0.75, 0, 0.32, DARK, 'fb');
      { const u = (k % 2) / 2, v = 1 - (((k >> 1) % 4) + 1) / 4, sw = Math.min(W - 0.4, 3), sh = 0.68; near.poly('sign', [F.P(c - sw / 2, y + h + 0.03, 0.34), F.P(c + sw / 2, y + h + 0.03, 0.34), F.P(c + sw / 2, y + h + 0.03 + sh, 0.34), F.P(c - sw / 2, y + h + 0.03 + sh, 0.34)], F.n, 0xffffff, [[u, v], [u + 0.5, v], [u + 0.5, v + 0.25], [u, v + 0.25]]); }
      if (k % 3) { const t = AWN[k % 4], y1 = y + h - 0.05, q = a + 0.6, r = b - 0.6; near.poly('paint', [F.P(q, y1, 0.3), F.P(r, y1, 0.3), F.P(r, y1 - 0.75, 1.35), F.P(q, y1 - 0.75, 1.35)], F.dir(0, 1, 0.6), t); near.poly('paint', [F.P(q, y1, 0.29), F.P(r, y1, 0.29), F.P(r, y1 - 0.76, 1.34), F.P(q, y1 - 0.76, 1.34)], F.dir(0, -1, -0.6), shade(t, 0.6)); near.poly('paint', [F.P(q, y1 - 0.75, 1.35), F.P(r, y1 - 0.75, 1.35), F.P(r, y1 - 1.0, 1.35), F.P(q, y1 - 1.0, 1.35)], F.n, shade(t, 1.4)); }
      if (top - y - h > 2) near.block('metal', F, a + 0.5, b - 0.5, top - 0.35, top, 0, 0.4, BRONZE, 'ftb');
      // the storey's upper lights, where the ground is low
      if (top - y - h - 0.75 > 1.6) near.poly('glass', [F.P(a + 0.5, y + h + 0.95, 0.05), F.P(b - 0.5, y + h + 0.95, 0.05), F.P(b - 0.5, top - 0.45, 0.05), F.P(a + 0.5, top - 0.45, 0.05)], F.n, 0x44525c, [rnd() < 0.6 ? 0.5 : 0.05, 0.2]);
    }
  }
  const g = near.meshes(signMaterial(tex)); g.name = 'CrownShopfronts'; return { group: g, tris: near.tris };
}
