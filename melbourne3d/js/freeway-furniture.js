// The tunnels' insides and the freeways' signs (used by js/freeways.js while it builds):
//  - tunnelLining(): one segment of a tube: kerbs with a walkway, a dark skirting, white enamel wall panels with a coloured
//    stripe (blue in the Burnley Tunnel, green in the Domain), a curved shoulder, the ceiling, and a cable tray each side. The
//    panel joints and the two rows of ceiling lights, 8 m apart with their pools of light on the walls and road, are painted by
//    the tunnel's material (js/freeway-look.js createTunnelMaterial) from `fw` (y metres along, z metres over the road) and
//    `lines` (x = -1 wall, -2 ceiling, -3 plain), so the lights stream past for no extra geometry.
//  - tunnelFittings(): jet fans, emergency doors, hose cabinets and lane signals. portal(): the concrete frame of a mouth.
//  - createSignMesh(): every sign on one 1024 px atlas and in one mesh, one draw call: portal names, lane signals, doors, speed
//    limits, exit and entry boards, chevrons at the splits, arrows on the road (placed by js/freeway-ramp-signs.js).
import * as THREE from 'three/webgpu';
import { texture, uv, attribute, vec3, mix, smoothstep } from 'three/tsl';
import { cityUniforms } from './tsl-materials.js';

const WALL = -1, CEIL = -2, PLAIN = -3;
const K = {
  kerb: [0.42, 0.42, 0.4], walk: [0.3, 0.3, 0.3], skirt: [0.2, 0.21, 0.23], panel: [0.86, 0.87, 0.84], upper: [0.4, 0.41, 0.42], ceil: [0.15, 0.155, 0.165],
  tray: [0.33, 0.34, 0.36], trayUnder: [0.2, 0.2, 0.21], fan: [0.62, 0.64, 0.66], fanDark: [0.05, 0.05, 0.06], door: [0.07, 0.42, 0.22], frame: [0.9, 0.9, 0.86], red: [0.72, 0.08, 0.06], black: [0.03, 0.03, 0.035],
  blue: [0.12, 0.34, 0.62], green: [0.1, 0.46, 0.34], portal: [0.6, 0.585, 0.55], portalDark: [0.36, 0.355, 0.34]
};
export const tunnelName = (w) => (/City Road/i.test(w.name) ? 'city' : w.S[w.S.length - 1].x > w.S[0].x ? 'burnley' : 'domain');

// a quad whose corners carry their height over the road (Buf.quad stores a-c-b, a-d-c)
function quad(B, code, a, b, c, d, ha, hb, hc, hd, col) {
  const k = B.count, l = B.lines;
  B.lines = [code, 0];
  B.quad(a, b, c, d, col);
  B.lines = l;
  [ha, hc, hb, ha, hd, hc].forEach((h, i) => { B.f[(k + i) * 4 + 2] = h; });
}
function box(B, ...a) { const k = B.count, l = B.lines; B.lines = [PLAIN, 0]; B.box(...a); B.lines = l; for (let i = k; i < B.count; i++) B.f[i * 4 + 2] = 3; }

/** One segment of the tube between samples a and b (ceilings ca, cb): `side[0|1]` false leaves that wall out (a merge) */
export function tunnelLining(B, a, b, ca, cb, walls, stripe) {
  const P = (s, o, y) => [s.x + s.nx * o, y, s.z + s.nz * o];
  const col = K[stripe] || K.blue;
  // [height over the road, metres in from the wall] up the wall, then the curved shoulder; the ceiling joins the last points
  const prof = (s, c) => { const H = c - s.y; return [[-0.1, -0.02], [0.18, -0.02], [0.18, 0.5], [0.9, 0.5], [1.05, 0.5], [H - 1.75, 0.5], [H - 1.6, 0.5], [H - 0.85, 0.5], [H - 0.3, 0.8], [H, 1.4]]; };
  const pa = prof(a, ca), pb = prof(b, cb);
  const codes = [PLAIN, PLAIN, WALL, WALL, WALL, WALL, PLAIN, PLAIN, PLAIN], cols = [K.kerb, K.walk, K.skirt, col, K.panel, col, K.upper, K.upper, K.upper];
  for (const [i, sd] of [[0, -1], [1, 1]]) {
    if (!walls[i]) continue;
    // (offsets run from the kerb line hw - 0.02 out to the wall hw + 0.5, then back in over the shoulder)
    const at = (s, p, k) => P(s, sd * (k < 2 ? s.hw : k < 8 ? s.hw + 0.5 : s.hw + 0.5 - (p[k][1] - 0.5)), s.y + p[k][0]);
    for (let k = 0; k + 1 < pa.length; k++) {
      const p = at(a, pa, k), q = at(b, pb, k), r = at(b, pb, k + 1), t = at(a, pa, k + 1);
      if (sd < 0) quad(B, codes[k], p, t, r, q, pa[k][0], pa[k + 1][0], pb[k + 1][0], pb[k][0], cols[k]);
      else quad(B, codes[k], p, q, r, t, pa[k][0], pb[k][0], pb[k + 1][0], pa[k + 1][0], cols[k]);
    }
    // the cable tray along the shoulder: its face and its underside
    const T = (s, c, o, y) => P(s, sd * (s.hw + o), c - y);
    const f = [T(a, ca, 0.05, 1.02), T(b, cb, 0.05, 1.02), T(b, cb, 0.05, 0.86), T(a, ca, 0.05, 0.86)], u = [T(a, ca, 0.5, 1.02), T(b, cb, 0.5, 1.02), T(b, cb, 0.05, 1.02), T(a, ca, 0.05, 1.02)];
    for (const [q, c] of [[f, K.tray], [u, K.trayUnder]]) (sd < 0 ? quad(B, PLAIN, q[0], q[3], q[2], q[1], 4, 4, 4, 4, c) : quad(B, PLAIN, q[0], q[1], q[2], q[3], 4, 4, 4, 4, c));
  }
  const oa = (i, s) => (walls[i] ? s.hw - 0.4 : s.hw + 0.6);
  const k = B.count;
  quad(B, CEIL, P(a, -oa(0, a), ca), P(a, oa(1, a), ca), P(b, oa(1, b), cb), P(b, -oa(0, b), cb), 5, 5, 5, 5, K.ceil);
  [-oa(0, a), oa(1, b), oa(1, a), -oa(0, a), -oa(0, b), oa(1, b)].forEach((x, i) => { B.f[(k + i) * 4] = x; }); // (metres off the middle, for the lights' rows)
}

/** Jet fans, doors, hose cabinets and lane signals along a tunnel way. `cell(x, z)` gives the glow buffer there, `ctx(i)` sets it up */
export function tunnelFittings(w, { cum, ceilingAt, buffer, signs, open }) {
  const S = w.S, name = tunnelName(w);
  let fan = 40, door = 30, cab = 60, sig = 20, limit = 90;
  for (let i = 1; i + 1 < S.length; i++) {
    const s = S[i];
    if (!s.cov || !S[i - 1].cov || !S[i + 1].cov) continue;
    const d = cum[i], c = ceilingAt(s), H = c - s.y;
    const P = (o, y, f = 0) => [s.x + s.nx * o + s.ux * f, y, s.z + s.nz * o + s.uz * f];
    const B = () => buffer(i);
    if (d > fan && H > 5.2 && name !== 'city') {
      fan = d + 88;
      for (const o of [-1.5, 1.5]) jetFan(B(), P(o, c - 0.62), s);
    } else if (d > sig && H > 4.7) { // (a fan or a gantry of signals, never both)
      sig = d + 132;
      const n = w.nl, lw = w.laneW, y0 = c - 0.98, y1 = c - 0.2;
      box(B(), s.x + s.ux * 0.12, y1 - 0.02, s.z + s.uz * 0.12, s.nx, s.nz, s.hw - 0.6, 0.05, y1 + 0.1, K.tray);
      for (let k = 0; k < n; k++) { const o = -s.hw + 0.7 + lw * (k + 0.5); signs.board(P(o, 0), s, 0.78, y0, y1, 'go', 1, true); }
    }
    for (const sd of [-1, 1]) {
      const wall = sd * (s.hw + 0.46);
      if (!open(i, sd)) continue;
      if (sd < 0 && d > door) {
        door = d + 96;
        flat(B(), s, wall, sd, 1.5, s.y + 0.18, s.y + 2.55, K.frame, 0); flat(B(), s, wall - sd * 0.02, sd, 1.2, s.y + 0.18, s.y + 2.42, K.door, 0);
        signs.wall(s, wall - sd * 0.03, sd, 1.5, s.y + 2.62, s.y + 3.1, 'exit', 1);
      }
      if (sd > 0 && d > cab) {
        cab = d + 72;
        flat(B(), s, wall - sd * 0.02, sd, 0.9, s.y + 0.95, s.y + 1.95, K.red, 0);
        signs.wall(s, wall - sd * 0.03, sd, 0.62, s.y + 1.2, s.y + 1.7, 'sos', 1);
      }
      if (sd < 0 && d > limit) { limit = d + 260; signs.wall(s, wall - sd * 0.03, sd, 1.1, s.y + 1.7, s.y + 2.8, 'limit', 1, 4); }
    }
  }
}
// a flat panel on a wall: `o` across, facing the road (sd = the wall's side), `len` along
function flat(B, s, o, sd, len, y0, y1, col) {
  const P = (f, y) => [s.x + s.nx * o + s.ux * f, y, s.z + s.nz * o + s.uz * f], h = len / 2;
  if (sd > 0) quad(B, PLAIN, P(-h, y0), P(h, y0), P(h, y1), P(-h, y1), 2, 2, 2, 2, col); else quad(B, PLAIN, P(-h, y0), P(-h, y1), P(h, y1), P(h, y0), 2, 2, 2, 2, col);
}
function jetFan(B, c, s) {
  const N = 8, R = 0.46, L = 1.7, ring = (f, r) => Array.from({ length: N }, (_, k) => { const t = (k / N) * Math.PI * 2 + Math.PI / 8, u = Math.cos(t) * r, v = Math.sin(t) * r; return [c[0] + s.nx * u + s.ux * f, c[1] + v, c[2] + s.nz * u + s.uz * f]; });
  const A = ring(-L, R), Z = ring(L, R), ai = ring(-L + 0.05, R * 0.8), zi = ring(L - 0.05, R * 0.8);
  const l = B.lines; B.lines = [PLAIN, 0];
  const k0 = B.count;
  for (let k = 0; k < N; k++) {
    const j = (k + 1) % N, sh = 0.62 + 0.38 * Math.max(0, -Math.sin(((k + 0.5) / N) * Math.PI * 2 + Math.PI / 8)), col = K.fan.map((v) => v * sh); // (lit from the road and the ceiling lights)
    B.quad(A[k], Z[k], Z[j], A[j], col); B.quad(A[j], Z[j], Z[k], A[k], col);
    B.quad2(A[k], A[j], ai[j], ai[k], K.fan); B.quad2(Z[k], Z[j], zi[j], zi[k], K.fan);
  }
  for (const r of [ai, zi]) for (let k = 1; k + 1 < N; k++) { B.tri(r[0], r[k], r[k + 1], K.fanDark); B.tri(r[0], r[k + 1], r[k], K.fanDark); }
  for (const f of [-1, 1]) B.box(c[0] + s.ux * f, c[1] + R - 0.04, c[2] + s.uz * f, s.nx, s.nz, 0.3, 0.05, c[1] + 0.62, K.tray);
  B.lines = l;
  for (let i = k0; i < B.count; i++) B.f[i * 4 + 2] = 4.4;
}

/** A tunnel mouth's concrete frame, in the lit buffer: `s` the end sample, `out` +1/-1 the way out along it, `ce` the ceiling, `o` the wall's inner offset */
export function portal(L, s, out, ce, o, top, signs, w) {
  const P = (off, y, f = 0) => [s.x + s.nx * off + s.ux * out * f, y, s.z + s.nz * off + s.uz * out * f];
  const Q = (a, b, c, d, col) => L.quad2(a, b, c, d, col);
  const F = 0.9, oo = o + 1.5; // (the frame stands 0.9 m out of the headwall)
  L.noLamp = true;
  // the jambs and the lintel: front faces, reveals, outer sides and top
  for (const sd of [-1, 1]) {
    Q(P(sd * o, s.y - 0.4, F), P(sd * oo, s.y - 0.4, F), P(sd * oo, top + 0.5, F), P(sd * o, top + 0.5, F), K.portal);
    Q(P(sd * o, s.y - 0.4, 0), P(sd * o, s.y - 0.4, F), P(sd * o, ce, F), P(sd * o, ce, 0), K.portalDark);
    Q(P(sd * oo, s.y - 0.4, 0), P(sd * oo, s.y - 0.4, F), P(sd * oo, top + 0.5, F), P(sd * oo, top + 0.5, 0), K.portalDark);
  }
  Q(P(-o, ce, F), P(o, ce, F), P(o, top + 0.5, F), P(-o, top + 0.5, F), K.portal);
  Q(P(-o, ce, 0), P(o, ce, 0), P(o, ce, F), P(-o, ce, F), K.portalDark);
  Q(P(-oo, top + 0.5, -0.3), P(oo, top + 0.5, -0.3), P(oo, top + 0.5, F), P(-oo, top + 0.5, F), K.portal);
  L.noLamp = false;
  // signs face out of the mouth: only over the end the traffic drives in by, the back of the other end stays plain
  const face = { x: s.x, z: s.z, y: s.y, ux: -s.ux * out, uz: -s.uz * out, nx: -s.nx * out, nz: -s.nz * out, hw: s.hw };
  const name = tunnelName(w), at = (f) => [s.x + s.ux * out * f, 0, s.z + s.uz * out * f];
  signs.board(at(F + 0.05), face, 2 * o, ce + 0.02, ce + 0.36, 'height', 0.4, false, 0);
  if (name !== 'city' && out < 0) signs.board(at(F + 0.06), face, Math.min(9.6, 2 * o - 2), ce + 0.45, ce + 1.65, name, 0.6, false, 0);
}

// --- the signs' atlas: 1024 x 1024, 8 rows of 128 px ---------------------------------------------------------------------------
const A = 1024, R = 128;
const CELLS = { // [x, y, w, h] in pixels
  burnley: [0, 0, 1024, R], domain: [0, R, 1024, R], height: [0, 2 * R, 1024, 40], chevron: [0, 2 * R + 44, 512, 84], exit: [512, 2 * R + 44, 256, 84], entry: [768, 2 * R + 44, 256, 84],
  go: [0, 3 * R, R, R], stop: [R, 3 * R, R, R], sos: [2 * R, 3 * R, R, R], limit: [3 * R, 3 * R, R, R], dark: [6 * R + 16, 3 * R + 16, 64, 64], white: [7 * R + 16, 3 * R + 16, 64, 64]
};
export const BOARDS = ['Footscray Rd|Docklands', 'Williamstown Rd|Yarraville', 'Flemington Rd|Parkville', 'Batman Ave|Sports Precinct', 'Todd Rd|Port Melbourne', 'Cook St|Port Melbourne', 'CityLink|Tullamarine', 'West Gate Fwy|Geelong', 'Burnley Tunnel|Monash Fwy', 'CityLink|City', 'Melbourne Rd|Spotswood', 'West Gate Fwy|City'];
BOARDS.forEach((b, i) => { CELLS['b' + i] = [(i % 3) * 341, 4 * R + Math.floor(i / 3) * R, 340, R - 2]; });

function atlas() {
  const cv = document.createElement('canvas'); cv.width = cv.height = A;
  const c = cv.getContext('2d', { alpha: false }), F = 'Barlow, Arial, Helvetica, sans-serif';
  c.fillStyle = '#2b2e31'; c.fillRect(0, 0, A, A); c.textBaseline = 'middle';
  const cell = (k, bg) => { const r = CELLS[k]; c.fillStyle = bg; c.fillRect(...r); return r; };
  for (const [k, t, bg] of [['burnley', 'BURNLEY TUNNEL', '#0b3f78'], ['domain', 'DOMAIN TUNNEL', '#0d5a41']]) { const [x, y, w, h] = cell(k, bg); c.strokeStyle = '#fff'; c.lineWidth = 5; c.strokeRect(x + 8, y + 8, w - 16, h - 16); c.fillStyle = '#fff'; c.textAlign = 'center'; c.font = `bold 92px ${F}`; c.fillText(t, x + w / 2, y + h / 2 + 5, w - 60); }
  { const [x, y, w, h] = cell('height', '#f3c81e'); c.fillStyle = '#17181a'; for (let i = -1; i < 26; i++) { if (i > 9 && i < 15) continue; c.beginPath(); c.moveTo(x + i * 40, y + h); c.lineTo(x + i * 40 + 20, y + h); c.lineTo(x + i * 40 + 44, y); c.lineTo(x + i * 40 + 24, y); c.fill(); } c.textAlign = 'center'; c.font = `bold 34px ${F}`; c.fillText('LOW CLEARANCE 4.6 m', x + w / 2, y + h / 2 + 2, 220); }
  { const [x, y, w, h] = cell('chevron', '#f3c81e'); c.fillStyle = '#17181a'; for (let i = 0; i < 6; i++) { const u = x + i * 86; c.beginPath(); c.moveTo(u, y); c.lineTo(u + 40, y); c.lineTo(u + 76, y + h / 2); c.lineTo(u + 40, y + h); c.lineTo(u, y + h); c.lineTo(u + 36, y + h / 2); c.fill(); } }
  { const [x, y, w, h] = cell('exit', '#0d8a45'); c.fillStyle = '#fff'; c.textAlign = 'left'; c.font = `bold 56px ${F}`; c.fillText('EXIT', x + 92, y + h / 2 + 3); // (the running figure)
    c.strokeStyle = '#fff'; c.lineWidth = 9; c.lineCap = 'round'; c.beginPath(); c.arc(x + 54, y + 17, 6, 0, 7); c.fill(); c.moveTo(x + 48, y + 30); c.lineTo(x + 42, y + 50); c.lineTo(x + 56, y + 60); c.lineTo(x + 50, y + 74); c.moveTo(x + 42, y + 50); c.lineTo(x + 28, y + 66); c.moveTo(x + 48, y + 32); c.lineTo(x + 66, y + 42); c.moveTo(x + 46, y + 32); c.lineTo(x + 30, y + 40); c.stroke(); }
  { const [x, y, w, h] = cell('entry', '#0f6a3e'); c.fillStyle = '#fff'; c.textAlign = 'center'; c.font = `bold 44px ${F}`; c.fillText('FREEWAY', x + w / 2, y + 26, w - 12); c.fillText('ENTRANCE', x + w / 2, y + 62, w - 12); }
  const arrow = (x, y, k, col, turn = 0) => { c.save(); c.translate(x + 64, y + 64); c.rotate(turn); c.scale(k, k); c.fillStyle = col; c.beginPath(); c.moveTo(-9, 48); c.lineTo(-9, -8); c.lineTo(-32, -8); c.lineTo(0, -48); c.lineTo(32, -8); c.lineTo(9, -8); c.lineTo(9, 48); c.fill(); c.restore(); };
  { const [x, y] = cell('go', '#050607'); arrow(x, y, 1, '#2bff6a', Math.PI); }
  { const [x, y] = cell('stop', '#050607'); c.strokeStyle = '#ff2a22'; c.lineWidth = 14; c.beginPath(); c.moveTo(x + 28, y + 28); c.lineTo(x + 100, y + 100); c.moveTo(x + 100, y + 28); c.lineTo(x + 28, y + 100); c.stroke(); }
  { const [x, y] = cell('sos', '#f4f4f0'); c.fillStyle = '#c3120d'; c.fillRect(x + 6, y + 6, 116, 116); c.fillStyle = '#fff'; c.textAlign = 'center'; c.font = `bold 50px ${F}`; c.fillText('SOS', x + 64, y + 46); c.font = `bold 34px ${F}`; c.fillText('FIRE', x + 64, y + 92); }
  { const [x, y] = cell('limit', '#f6f6f2'); c.strokeStyle = '#cf1b14'; c.lineWidth = 13; c.beginPath(); c.arc(x + 64, y + 64, 50, 0, 7); c.stroke(); c.fillStyle = '#141414'; c.textAlign = 'center'; c.font = `bold 64px ${F}`; c.fillText('80', x + 64, y + 68); }
  cell('white', '#e6e2d6');
  BOARDS.forEach((b, i) => { const [x, y, w, h] = cell('b' + i, '#0f6a3e'), [l1, l2] = b.split('|'); c.strokeStyle = '#f4f8f2'; c.lineWidth = 4; c.strokeRect(x + 6, y + 6, w - 12, h - 12); c.fillStyle = '#f4f8f2'; c.textAlign = 'left'; c.font = `bold 50px ${F}`; c.fillText(l1, x + 20, y + 42, w - 40); c.font = `bold 34px ${F}`; c.fillText(l2, x + 20, y + 92, w - 100); c.save(); c.translate(x + w - 46, y + 86); c.rotate(-0.7); c.fillRect(-5, -14, 10, 34); c.beginPath(); c.moveTo(-17, -10); c.lineTo(0, -32); c.lineTo(17, -10); c.fill(); c.restore(); });
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.userData.minCap = 1024;
  return t;
}

/** Collects sign faces; mesh() makes the one mesh. Boards face back along `s` (at the traffic coming up to them) */
export function createSigns() {
  const pos = [], uvs = [], nor = [], lit = [];
  const put = (a, b, c, d, cell, n, glow) => {
    const [x, y, w, h] = CELLS[cell], u0 = (x + 1) / A, u1 = (x + w - 1) / A, v1 = 1 - (y + 1) / A, v0 = 1 - (y + h - 1) / A, P = [a, b, c, d], U = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
    for (const k of [0, 1, 2, 0, 2, 3]) { pos.push(...P[k]); uvs.push(...U[k]); nor.push(...n); lit.push(glow); }
  };
  return {
    // upright, across the road at p, `w` wide between heights y0 and y1; its left is the drivers' left; `back` adds a dark back
    board(p, s, w, y0, y1, cell, glow = 0, back = false, off = 0) {
      const P = (o, y, f) => [p[0] + s.nx * (o + off) + s.ux * f, y, p[2] + s.nz * (o + off) + s.uz * f], h = w / 2;
      const from = pos.length / 3;
      put(P(-h, y0, 0), P(h, y0, 0), P(h, y1, 0), P(-h, y1, 0), cell, [-s.ux, 0, -s.uz], glow);
      if (back) put(P(h, y0, 0.08), P(-h, y0, 0.08), P(-h, y1, 0.08), P(h, y1, 0.08), 'dark', [s.ux, 0, s.uz], 0);
      return [from, pos.length / 3 - from]; // (its vertices, for a sign that can be knocked down)
    },
    // flat on a wall on side sd, `f` metres along
    wall(s, o, sd, w, y0, y1, cell, glow = 0, f = 0) {
      const P = (u, y) => [s.x + s.nx * o + s.ux * (f + u * -sd), y, s.z + s.nz * o + s.uz * (f + u * -sd)], h = w / 2;
      put(P(-h, y0), P(h, y0), P(h, y1), P(-h, y1), cell, [-sd * s.nx, 0, -sd * s.nz], glow);
    },
    // a painted arrow on the road, 3.6 m long, `o` across, pointing along s; y(x, z) is the road there
    arrow(s, o, y) {
      const [cx, cy] = CELLS.white, u = (cx + 32) / A, v = 1 - (cy + 32) / A;
      const P = (a, f) => { const x = s.x + s.nx * (o + a) + s.ux * f, z = s.z + s.nz * (o + a) + s.uz * f; return [x, y(x, z), z]; };
      const tri = (...q) => { for (const p of q) { pos.push(...p); uvs.push(u, v); nor.push(0, 1, 0); lit.push(0); } };
      const a = P(-0.13, 0), b = P(0.13, 0), c = P(0.13, 2.2), d = P(-0.13, 2.2);
      tri(a, b, c); tri(a, c, d); tri(P(-0.5, 2.2), P(0.5, 2.2), P(0, 3.6));
    },
    mesh() {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setAttribute('glow', new THREE.Float32BufferAttribute(lit, 1));
      // (kept on the page on Low too, js/free-geometry.js: a knocked sign is copied out of here and put back)
      for (const a of Object.values(g.attributes)) a.setUsage(THREE.DynamicDrawUsage);
      g.computeBoundingSphere();
      const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.6, metalness: 0, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
      m.name = 'FreewayRampSigns';
      const t = texture(atlas(), uv()).rgb, k = attribute('glow', 'float'), night = smoothstep(0.35, 1.3, cityUniforms.uInteriorGlow);
      // (glow 1: inside a tunnel, lit by its lights whatever the time; 0: out in the open, faintly retro-reflective at night)
      m.colorNode = t.mul(mix(vec3(1), vec3(0.25), k));
      m.emissiveNode = t.mul(mix(night.mul(0.5), 0.8, k));
      const mesh = new THREE.Mesh(g, m); mesh.name = 'FreewayRampSigns';
      return mesh;
    },
    get triangles() { return pos.length / 9; }
  };
}
