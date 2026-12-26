// js/pentridge.js: Pentridge Prison, which in this game never closed (story mission 6, "Breakout"). The real one stands in
// Coburg, past the north edge of the map (z = -4573, and only a narrow point of the map reaches that far), so it stands
// on flat open ground east of Poplar Road near that edge, with a gravel drive to the road from the gatehouse and the
// east service gate.
// Dark bluestone walls 6 m high, a gatehouse with two octagonal towers, corner watch towers, D Division, the exercise
// yard, the laundry and the east gate. Nothing is built until somebody is within BUILD_AT metres or ensure() is called.
// Eight draw calls: stone, painted things, the laundry roof, lit glass, razor wire, the gate leaves, spot pools, beams.
import * as THREE from 'three/webgpu';
import { terrainHeight } from './terrain.js';
import { Kit, solid, addColliders } from './place-kit.js';

export const PENTRIDGE_CENTRE = { x: -70, z: -4306 };
const CX = PENTRIDGE_CENTRE.x, CZ = PENTRIDGE_CENTRE.z;
const HW = 38, HD = 32, WALL = 6, THICK = 1.2;
const BUILD_AT = 380, HIDE_AT = 600, ANIMATE_AT = 260;
const at = (x, z, more) => ({ x: CX + x, z: CZ + z, ...more });
const LIFT = 0.45; // the prison's ground stands this high: over the park's walks (0.26 m) and lawn beds (0.41 m) under it
/** Whether (x, z) is on the prison's ground or its drive: the park's trees are not planted there (js/street-details.js). */
export const onPentridge = (x, z) => x > CX - 66 && x < CX + 53 && z > CZ - 39 && z < CZ + 49;

/** Named positions (also in js/story/places.js as PR_*). Headings: forward is (sin h, cos h). */
export const PENTRIDGE_SPOTS = {
  start: at(-15, -20, { heading: Math.PI / 2 }),
  cover: [at(-9, -13.6), at(-4.5, -3.6), at(1.5, -9.6), at(1, 6.4), at(7.6, 5.2), at(20, 6.6)],
  laundryDoor: at(10.6, 10, { heading: Math.PI / 2 }),
  laundryBack: at(29.6, 13, { heading: Math.PI / 2 }),
  eastGate: at(38, 10, { heading: Math.PI / 2 }),
  getawayCar: at(44.5, 10, { heading: 0 }),
  gatehouse: at(-8, 42, { heading: Math.PI }),
  towers: [at(HW, -HD), at(-HW, HD), at(-HW, -HD), at(HW, HD)]
};
/** Two guards' rounds (walk the points in turn, then start again). Clear of every collider. */
export const PENTRIDGE_PATROLS = [
  [at(-12, -26), at(8, -26), at(8, -20.5), at(-12, -20.5)],
  [at(-12, 24), at(22, 24), at(22, 27), at(-12, 27)]
];
// the two sweeping lights: from the north-east and south-west towers. Each pool wanders about (x, z) on two slow sines.
const LIGHTS = [
  { tower: 0, x: -2, z: -11, ax: 11, az: 8, wx: 0.34, wz: 0.23, p: 0, r: 4.2 },
  { tower: 1, x: 1, z: 11, ax: 10, az: 9, wx: 0.27, wz: 0.39, p: 2.1, r: 4.2 }
];
const LAMP_Y = 11.4;

const ARCH = 0xfffaee, STONE = 0xe6e5e0, CAP = 0xb8b7b2, SLATE = 0x2c333d, TIMBER = 0x5b3a22, IRON = 0x23272b, GROUND = 0x6e6c66, GRAVEL = 0x8b8272,
  PAINT = 0xe8e4d8, CRATE = 0x8a6a3e, LINEN = 0xd9d6cc, TRUCK = 0x39523f, ORANGE = 0xd9661f, DARK = 0x10151c, METAL = 0x8e969c;

function stoneTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#6d7076'; g.fillRect(0, 0, 512, 512);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  // the city's bluestone picture, shrunk to 512, with coursed block joints ruled over it (4 m to the picture)
  const joints = () => {
    let s = 7; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let j = 0; j < 8; j++) {
      for (let x = (j % 2) * 40; x < 512;) {
        const w = 64 + r() * 60, v = r();
        g.fillStyle = v < 0.5 ? `rgba(0,0,0,${v * 0.45})` : `rgba(190,200,215,${(v - 0.5) * 0.28})`; g.fillRect(x, j * 64, w, 64);
        g.fillStyle = 'rgba(12,14,18,.75)'; g.fillRect(x, j * 64, 3, 64); x += w;
      }
      g.fillStyle = 'rgba(12,14,18,.75)'; g.fillRect(0, j * 64, 512, 4);
      g.fillStyle = 'rgba(200,205,215,.18)'; g.fillRect(0, j * 64 + 4, 512, 2);
    }
    t.needsUpdate = true;
  };
  const grey = () => { g.globalCompositeOperation = 'saturation'; g.fillStyle = '#808080'; g.fillRect(0, 0, 512, 512); g.globalCompositeOperation = 'screen'; g.fillStyle = '#303030'; g.fillRect(0, 0, 512, 512); g.globalCompositeOperation = 'source-over'; };
  joints();
  const img = new Image();
  img.onload = () => { g.drawImage(img, 0, 0, 512, 512); grey(); joints(); };
  img.src = new URL('../assets/pbr/bluestone/color.jpg', import.meta.url).href;
  return t;
}

export function createPentridge({ scene, controllerManager, night = null }) {
  const Y = terrainHeight(CX, CZ) + LIFT - 0.03; // (the ground everything stands on)
  const root = new THREE.Group(); root.name = 'Pentridge';
  const colliders = [], gates = {}, circles = LIGHTS.map((l) => ({ x: CX + l.x, z: CZ + l.z, r: l.r }));
  let built = false, t = 0, stoneMat, glowMat, roof, leaves, discs, beams;
  // people and cars stand on the laid ground, not sunk into it
  (controllerManager.extraGround ||= []).unshift((x, z) => {
    const dx = x - CX, dz = z - CZ;
    return (Math.abs(dx) < HW && Math.abs(dz) < HD) || (dz >= HD && dz < 44 && dx > -63 && dx < 48.1 && (dz > 37 || (dx > -11.4 && dx < -4.6))) || (dx >= HW && dx < 48.1 && dz > 0 && dz < 44) ? Y + 0.03 : null;
  });

  // the pools move whether or not anything is drawn
  const moveLights = () => {
    for (let i = 0; i < LIGHTS.length; i++) {
      const l = LIGHTS[i], c = circles[i];
      c.x = CX + l.x + Math.sin(t * l.wx + l.p) * l.ax;
      c.z = CZ + l.z + Math.sin(t * l.wz + l.p * 1.7) * l.az;
    }
  };
  moveLights();

  function build() {
    built = true;
    const S = new Kit(0.25), P = new Kit(), R = new Kit(), G = new Kit(), wire = [];
    const X = (x) => CX + x, Z = (z) => CZ + z;
    // local-coordinate helpers
    const stone = (x0, x1, y0, y1, z0, z1, c = STONE, skip) => S.box(X(x0), X(x1), Y + y0, Y + y1, Z(z0), Z(z1), c, skip);
    const paint = (x0, x1, y0, y1, z0, z1, c, skip) => P.box(X(x0), X(x1), Y + y0, Y + y1, Z(z0), Z(z1), c, skip);
    const glass = (x0, x1, y0, y1, z0, z1, c = 0xffd58a) => G.box(X(x0), X(x1), Y + y0, Y + y1, Z(z0), Z(z1), c);
    const block = (x0, x1, z0, z1, h) => colliders.push(solid(X(x0), X(x1), Z(z0), Z(z1), Y, Y + h, 'pentridge'));
    const flat = (x0, x1, z0, z1, over, c, lift = over) => P.quad([X(x0), Y + lift, Z(z1)], [X(x1), Y + lift, Z(z1)], [X(x1), Y + lift, Z(z0)], [X(x0), Y + lift, Z(z0)], c);

    // ---- lettering: a 5 x 7 face in little quads, on a wall facing +z (`face` 's') or -x ('w') ----------------------------
    const FONT = { A: '0e11111f111111', D: '1e11111111111e', E: '1f10101e10101f', G: '0e11101713110f', H: '1111111f111111', I: '0e04040404040e', L: '1010101010101f', M: '111b1515111111',
      N: '11191513111111', O: '0e11111111110e', P: '1e11111e101010', R: '1e11111e141211', S: '0f10100e01011e', T: '1f040404040404', U: '1111111111110e', Y: '11110a04040404', '.': '00000000000004' };
    const letters = (text, mid, y, depth, px, color, face = 's') => {
      const w = (text.length * 6 - 1) * px;
      [...text].forEach((ch, i) => {
        const rows = FONT[ch];
        if (!rows) return;
        for (let r = 0; r < 7; r++) {
          const bits = parseInt(rows.slice(r * 2, r * 2 + 2), 16);
          for (let c = 0; c < 5; c++) {
            if (!(bits & (16 >> c))) continue;
            const a = -w / 2 + (i * 6 + c) * px, y1 = y - r * px, q = face === 's'
              ? [[mid + a, y1 - px, depth], [mid + a + px, y1 - px, depth], [mid + a + px, y1, depth], [mid + a, y1, depth]]
              : [[depth, y1 - px, mid + a], [depth, y1 - px, mid + a + px], [depth, y1, mid + a + px], [depth, y1, mid + a]];
            P.quad(...q.map(([x, yy, z]) => [X(x), Y + yy, Z(z)]), color);
          }
        }
      });
    };

    // ---- ground, drives -----------------------------------------------------------------------------------------------
    flat(-HW, HW, -HD, HD, 0.03, GROUND);
    // one gravel drive: out of the gatehouse and west to Poplar Road, and round from the east service gate to meet it
    const gravel = (x0, x1, z0, z1) => flat(x0, x1, z0, z1, 0.05, GRAVEL);
    gravel(-11.4, -4.6, HD, 37); gravel(-63, 48.1, 37, 44); gravel(41, 48.1, 20, 37);
    flat(HW, 48.1, 0, 20, 0.04, GRAVEL);

    // ---- the walls ----------------------------------------------------------------------------------------------------
    const merlons = (x0, x1, z0, z1, y) => {
      const alongX = x1 - x0 > z1 - z0, L = alongX ? x1 - x0 : z1 - z0, n = Math.floor(L / 2.6);
      for (let i = 0; i < n; i++) {
        const a = (i + 0.25) * L / n, b = a + 1.2;
        if (alongX) stone(x0 + a, x0 + b, y, y + 0.55, z0, z1, CAP); else stone(x0, x1, y, y + 0.55, z0 + a, z0 + b, CAP);
      }
    };
    const wall = (x0, x1, z0, z1) => {
      stone(x0, x1, 0, WALL, z0, z1);
      const ax = x1 - x0 > z1 - z0, o = 0.14;
      stone(x0 - (ax ? 0 : o), x1 + (ax ? 0 : o), WALL - 0.35, WALL, z0 - (ax ? o : 0), z1 + (ax ? o : 0), CAP, ''); // coping
      stone(x0 - (ax ? 0 : o), x1 + (ax ? 0 : o), 0, 0.7, z0 - (ax ? o : 0), z1 + (ax ? o : 0), CAP); // plinth
      block(x0, x1, z0, z1, WALL + 1);
      // razor wire: a coil along the top
      const L = ax ? x1 - x0 : z1 - z0, mid = ax ? (z0 + z1) / 2 : (x0 + x1) / 2, n = Math.floor(L / 0.2);
      let prev = null;
      for (let i = 0; i <= n; i++) {
        const s = i / n * L, a = i * 1.15, u = Math.cos(a) * 0.34, v = Math.sin(a) * 0.34;
        const q = ax ? [X(x0 + s + v * 0.5), Y + WALL + 0.36 + u, Z(mid + v)] : [X(mid + v), Y + WALL + 0.36 + u, Z(z0 + s + v * 0.5)];
        if (prev) wire.push(...prev, ...q);
        prev = q;
      }
    };
    wall(-HW, HW, -HD - THICK / 2, -HD + THICK / 2); // north
    wall(-HW - THICK / 2, -HW + THICK / 2, -HD, HD); // west
    wall(-HW, -16.5, HD - THICK / 2, HD + THICK / 2); wall(0.5, HW, HD - THICK / 2, HD + THICK / 2); // south, either side of the gatehouse
    wall(HW - THICK / 2, HW + THICK / 2, -HD, 7.6); wall(HW - THICK / 2, HW + THICK / 2, 12.4, HD); // east, with the service gate
    // the east gate's piers and lintel
    for (const z of [7.1, 12.4]) stone(HW - 1, HW + 1, 0, WALL + 0.8, z, z + 0.5, CAP);
    stone(HW - 0.7, HW + 0.7, 4.4, 5.6, 7.6, 12.4, STONE, '');

    // ---- the gatehouse ------------------------------------------------------------------------------------------------
    for (const tx of [-13, -3]) {
      S.prism(X(tx), Z(HD), 3.4, Y, Y + 11, 8, STONE);
      S.prism(X(tx), Z(HD), 3.6, Y, Y + 1.1, 8, CAP);
      S.prism(X(tx), Z(HD), 3.75, Y + 10.2, Y + 11, 8, CAP);
      for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; const x = tx + Math.sin(a) * 3.4, z = HD + Math.cos(a) * 3.4; stone(x - 0.55, x + 0.55, 11, 11.9, z - 0.45, z + 0.45, CAP); }
      for (const y of [3.2, 6.6]) { glass(tx - 0.28, tx + 0.28, y, y + 1.5, HD + 3.36, HD + 3.44); paint(tx - 0.03, tx + 0.03, y, y + 1.5, HD + 3.44, HD + 3.47, IRON); }
      block(tx - 3.4, tx + 3.4, HD - 3.4, HD + 3.4, 12);
    }
    stone(-9.8, -6.2, 5.6, 9, HD - 1.6, HD + 1.6, STONE, ''); // over the arch
    merlons(-9.8, -6.2, HD + 1.1, HD + 1.6, 9); merlons(-9.8, -6.2, HD - 1.6, HD - 1.1, 9);
    // the arch: stepped voussoirs round a half circle of radius 1.8 springing at 3.6 m
    for (const zf of [HD + 1.6, HD - 1.6]) {
      const out = zf > HD ? 0.18 : -0.18, z0 = Math.min(zf, zf + out), z1 = Math.max(zf, zf + out);
      for (let i = 0; i < 9; i++) {
        const a = (i + 0.5) / 9 * Math.PI, x = -8 - Math.cos(a) * 2.15, y = 3.6 + Math.sin(a) * 2.0;
        stone(x - 0.42, x + 0.42, y - 0.36, y + 0.36, z0, z1, i % 2 ? CAP : ARCH, '');
      }
      for (const x of [-10.15, -5.85]) stone(x - 0.42, x + 0.42, 0, 3.6, z0, z1, ARCH);
    }
    paint(-9.8, -6.2, 3.6, 5.6, HD - 0.15, HD + 0.05, TIMBER); // the fixed timber head over the leaves
    for (const x of [-9.3, -8.65, -8, -7.35, -6.7]) paint(x - 0.03, x + 0.03, 3.6, 5.5, HD + 0.05, HD + 0.09, IRON);
    for (const y of [3.65, 4.5]) paint(-9.8, -6.2, y, y + 0.14, HD + 0.05, HD + 0.11, IRON);
    stone(-12, -4, 9, 9.3, HD - 0.3, HD + 0.3, CAP, '');
    paint(-9.75, -6.25, 6.15, 7.85, HD + 1.6, HD + 1.82, PAINT, ''); // the name, on a pale board over the arch
    letters('H.M. PRISON', -8, 7.65, HD + 1.84, 0.045, IRON);
    letters('PENTRIDGE', -8, 6.9, HD + 1.84, 0.058, IRON);
    for (const x of [-10.6, -5.4]) glass(x - 0.2, x + 0.2, 3.9, 4.45, HD + 3.0, HD + 3.3);

    // ---- corner watch towers ------------------------------------------------------------------------------------------
    for (const [tx, tz] of [[HW, -HD], [-HW, HD], [-HW, -HD], [HW, HD]]) {
      S.prism(X(tx), Z(tz), 2.2, Y, Y + 8.4, 8, STONE);
      S.prism(X(tx), Z(tz), 2.9, Y + 8.4, Y + 8.9, 8, CAP);
      G.prism(X(tx), Z(tz), 2.05, Y + 9.7, Y + 11, 8, 0xffd58a, false); // the lit cabin
      P.prism(X(tx), Z(tz), 2.15, Y + 8.9, Y + 9.7, 8, 0x3d4348, false);
      for (let i = 0; i < 8; i++) { const a = (i + 0.5) / 8 * Math.PI * 2, x = tx + Math.sin(a) * 2.25, z = tz + Math.cos(a) * 2.25; paint(x - 0.09, x + 0.09, 9.7, 11, z - 0.09, z + 0.09, IRON); }
      P.prism(X(tx), Z(tz), 2.9, Y + 11, Y + 11.2, 8, IRON);
      P.prism(X(tx), Z(tz), 2.8, Y + 11.2, Y + 13, 8, SLATE, false, 0.02);
      block(tx - 2.2, tx + 2.2, tz - 2.2, tz + 2.2, 9);
    }
    // floodlight masts inside the walls
    for (const [x, z] of [[-18, -29], [20, -29], [34, -4], [6, 29.5]]) {
      paint(x - 0.12, x + 0.12, 0, 9, z - 0.12, z + 0.12, METAL);
      paint(x - 0.8, x + 0.8, 9, 9.5, z - 0.2, z + 0.2, IRON);
      for (const dx of [-0.45, 0.45]) glass(x + dx - 0.25, x + dx + 0.25, 9.05, 9.45, z - 0.26, z + 0.26, 0xfff4d6);
      block(x - 0.15, x + 0.15, z - 0.15, z + 0.15, 9);
    }

    // ---- D Division: two storeys, barred windows, a pitched slate roof -------------------------------------------------
    const bx0 = -32, bx1 = -18, bz0 = -27, bz1 = 9, eave = 7.4, ridge = 10.6, bm = (bx0 + bx1) / 2;
    stone(bx0, bx1, 0, eave, bz0, bz1, 0xd4d3ce);
    stone(bx0 - 0.15, bx1 + 0.15, 0, 0.6, bz0 - 0.15, bz1 + 0.15, CAP);
    stone(bx0 - 0.15, bx1 + 0.15, 3.7, 3.95, bz0 - 0.15, bz1 + 0.15, CAP, '');
    block(bx0, bx1, bz0, bz1, eave + 2);
    const v = (x, y, z) => [X(x), Y + y, Z(z)];
    P.quad(v(bx1 + 0.5, eave, bz1 + 0.3), v(bx1 + 0.5, eave, bz0 - 0.3), v(bm, ridge, bz0 - 0.3), v(bm, ridge, bz1 + 0.3), SLATE);
    P.quad(v(bx0 - 0.5, eave, bz0 - 0.3), v(bx0 - 0.5, eave, bz1 + 0.3), v(bm, ridge, bz1 + 0.3), v(bm, ridge, bz0 - 0.3), 0x353d49);
    S.tri(v(bx0, eave, bz1), v(bx1, eave, bz1), v(bm, ridge, bz1), STONE); S.tri(v(bx1, eave, bz0), v(bx0, eave, bz0), v(bm, ridge, bz0), STONE);
    paint(bm - 0.15, bm + 0.15, ridge - 0.05, ridge + 0.2, bz0 - 0.3, bz1 + 0.3, IRON);
    for (const z of [-20, -6, 4]) { stone(bm - 0.5, bm + 0.5, 9.2, 11.6, z - 0.5, z + 0.5, CAP); }
    // cell windows on both long sides: sill, dark or lit glass, three bars
    for (let i = 0; i < 11; i++) {
      const z = bz0 + 2.4 + i * 3.1;
      for (const [y, side] of [[1.7, 1], [5.1, 1], [1.7, -1], [5.1, -1]]) {
        const x = side > 0 ? bx1 : bx0;
        if (side > 0 && y < 3 && Math.abs(z + 20) < 2) continue; // (the door)
        const lit = (i * 7 + y * 3 + side) % 5 < 1;
        const a = Math.min(x, x + side * 0.05), b = Math.max(x, x + side * 0.05);
        if (lit) glass(a, b, y, y + 1.1, z - 0.42, z + 0.42); else paint(a, b, y, y + 1.1, z - 0.42, z + 0.42, DARK);
        for (const d of [-0.22, 0, 0.22]) paint(Math.min(x, x + side * 0.12), Math.max(x, x + side * 0.12), y, y + 1.1, z + d - 0.025, z + d + 0.025, IRON);
        stone(Math.min(x, x + side * 0.22), Math.max(x, x + side * 0.22), y - 0.18, y, z - 0.6, z + 0.6, CAP, '');
        stone(Math.min(x, x + side * 0.12), Math.max(x, x + side * 0.12), y + 1.1, y + 1.36, z - 0.56, z + 0.56, CAP, '');
      }
    }
    paint(bx1, bx1 + 0.08, 0, 2.6, -20.8, -19.2, 0x2f4a55); // the door, left open onto the yard
    stone(bx1, bx1 + 0.35, 2.6, 3.0, -21.2, -18.8, CAP, '');
    glass(bx1, bx1 + 0.3, 3.05, 3.3, -20.3, -19.7);
    paint(bx1, bx1 + 0.06, 4.0, 4.7, -13.5, -8.5, PAINT); // "D DIVISION" board
    for (let i = 0; i < 9; i++) paint(bx1 + 0.06, bx1 + 0.08, 4.15, 4.55, -13.2 + i * 0.52, -12.85 + i * 0.52, IRON);

    // ---- the yard: a marked court, a hoop, cover ------------------------------------------------------------------------
    const line = (x0, x1, z0, z1) => flat(x0, x1, z0, z1, 0.055, PAINT);
    const cx0 = -10, cx1 = 6, cz0 = -24, cz1 = 2;
    flat(cx0 - 1, cx1 + 1, cz0 - 1, cz1 + 1, 0.042, 0x55605a);
    line(cx0, cx1, cz0, cz0 + 0.14); line(cx0, cx1, cz1 - 0.14, cz1); line(cx0, cx0 + 0.14, cz0, cz1); line(cx1 - 0.14, cx1, cz0, cz1);
    line(cx0, cx1, -11.07, -10.93);
    for (let i = 0; i < 14; i++) { const a = i / 14 * Math.PI * 2; line(-2 + Math.cos(a) * 1.8 - 0.22, -2 + Math.cos(a) * 1.8 + 0.22, -11 + Math.sin(a) * 1.8 - 0.08, -11 + Math.sin(a) * 1.8 + 0.08); }
    line(-13, -12.8, -29, 24); // the yellow-line walk
    paint(-2.1, -1.9, 0, 3.3, -23.8, -23.6, METAL); paint(-2.9, -1.1, 2.8, 3.95, -23.6, -23.5, PAINT); // the hoop
    P.prism(X(-2), Z(-23.1), 0.34, Y + 3.0, Y + 3.06, 8, ORANGE, false, 0.36);
    for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; paint(-2 + Math.sin(a) * 0.26 - 0.012, -2 + Math.sin(a) * 0.26 + 0.012, 2.6, 3.0, -23.1 + Math.cos(a) * 0.26 - 0.012, -23.1 + Math.cos(a) * 0.26 + 0.012, PAINT); }
    block(-2.15, -1.85, -23.85, -23.55, 3.3);
    const crate = (x, z, s, y = 0) => {
      paint(x - s / 2, x + s / 2, y, y + s, z - s / 2, z + s / 2, CRATE);
      for (const k of [0.05, s - 0.13]) paint(x - s / 2 - 0.02, x + s / 2 + 0.02, y + k, y + k + 0.08, z - s / 2 - 0.02, z + s / 2 + 0.02, TIMBER, 'bt');
      for (const dx of [-s / 2, 0, s / 2]) for (const dz of [-s / 2 - 0.015, s / 2 + 0.015]) paint(x + dx - 0.04, x + dx + 0.04, y, y + s, z + dz - 0.012, z + dz + 0.012, TIMBER, 'bt');
      for (const dx of [-s / 2 - 0.015, s / 2 + 0.015]) paint(x + dx - 0.012, x + dx + 0.012, y, y + s, z - 0.04, z + 0.04, TIMBER, 'bt');
    };
    const stack = (x, z) => { crate(x, z, 1.2); crate(x + 1.25, z, 1.2); crate(x + 0.5, z, 1.0, 1.2); block(x - 0.6, x + 1.85, z - 0.6, z + 0.6, 2.2); };
    const trolley = (x, z) => {
      paint(x - 0.8, x + 0.8, 0.3, 1.15, z - 0.5, z + 0.5, 0x54707c, '');
      paint(x - 0.7, x + 0.7, 1.15, 1.45, z - 0.42, z + 0.42, LINEN);
      for (const dx of [-0.65, 0.65]) for (const dz of [-0.4, 0.4]) paint(x + dx - 0.08, x + dx + 0.08, 0, 0.3, z + dz - 0.08, z + dz + 0.08, IRON);
      block(x - 0.8, x + 0.8, z - 0.5, z + 0.5, 1.45);
    };
    const lowWall = (x0, x1, z0, z1) => { stone(x0, x1, 0, 1.15, z0, z1); stone(x0 - 0.06, x1 + 0.06, 1.15, 1.3, z0 - 0.06, z1 + 0.06, CAP, ''); block(x0, x1, z0, z1, 1.3); };
    stack(-10, -15); // cover 1
    lowWall(-7, -2, -5.2, -4.6); // cover 2
    trolley(0.5, -10.8); trolley(2.5, -10.6); // cover 3
    // cover 4: a delivery truck
    paint(-1.5, 2.6, 0.7, 3.0, 8, 10.4, TRUCK, ''); paint(-3.3, -1.6, 0.7, 2.4, 8.1, 10.3, TRUCK, '');
    paint(-3.32, -3.3, 1.55, 2.2, 8.3, 10.1, DARK); paint(-3.3, 2.6, 0.45, 0.7, 8.2, 10.2, IRON);
    paint(-1.5, 2.6, 1.6, 1.9, 7.98, 10.42, PAINT, 'bt');
    for (const x of [-2.5, 0.2, 1.7]) for (const z of [8.05, 10.35]) paint(x - 0.45, x + 0.45, 0, 0.9, z - 0.18, z + 0.18, DARK, '');
    block(-3.3, 2.6, 8, 10.4, 3);
    stack(7, 3.6); // cover 5
    trolley(20, 5); // cover 6 (inside the laundry)
    lowWall(-12, -7, 16, 16.6); lowWall(4, 4.6, -19, -13);
    for (const [x, z] of [[-14, 20], [10, -22]]) { paint(x - 1.1, x + 1.1, 0.45, 0.55, z - 0.25, z + 0.25, TIMBER, ''); for (const d of [-0.9, 0.9]) paint(x + d - 0.06, x + d + 0.06, 0, 0.45, z - 0.2, z + 0.2, IRON); block(x - 1.1, x + 1.1, z - 0.25, z + 0.25, 0.55); }

    // ---- the laundry: in at the west door, out at the back -----------------------------------------------------------------
    const lx0 = 12, lx1 = 28, lz0 = 2, lz1 = 20, LH = 4.2, T = 0.4;
    const lwall = (x0, x1, z0, z1, y0 = 0) => { stone(x0, x1, y0, LH, z0, z1, 0xc4c0b8, ''); if (!y0) block(x0, x1, z0, z1, LH); };
    lwall(lx0, lx1, lz0, lz0 + T); lwall(lx0, lx1, lz1 - T, lz1);
    lwall(lx0, lx0 + T, lz0 + T, 9); lwall(lx0, lx0 + T, 11.2, lz1 - T); lwall(lx0, lx0 + T, 9, 11.2, 2.6);
    lwall(lx1 - T, lx1, lz0 + T, 12); lwall(lx1 - T, lx1, 14.2, lz1 - T); lwall(lx1 - T, lx1, 12, 14.2, 2.6);
    flat(lx0, lx1, lz0, lz1, 0.06, 0x9a9690);
    R.box(X(lx0 - 0.3), X(lx1 + 0.3), Y + LH, Y + LH + 0.3, Z(lz0 - 0.3), Z(lz1 + 0.3), 0x454b52, '');
    for (const z of [6, 11, 16]) R.box(X(16), X(24), Y + LH + 0.3, Y + LH + 0.8, Z(z - 0.6), Z(z + 0.6), METAL);
    for (let i = 0; i < 6; i++) { // washers along the north wall, driers along the south
      const x = 14 + i * 2.2;
      for (const [z, d] of [[lz0 + 1, 1], [lz1 - 1, -1]]) {
        paint(x - 0.8, x + 0.8, 0, 1.6, z - 0.6, z + 0.6, METAL);
        P.quad(...[[-0.35, 0.45], [0.35, 0.45], [0.35, 1.15], [-0.35, 1.15]].map(([dx, y]) => v(x + dx * d, y, z + 0.61 * d)), DARK);
      }
    }
    // their round doors: a chrome rim and dark glass, on the faces toward the room
    for (let i = 0; i < 6; i++) for (const [z, d] of [[lz0 + 1.6, 1], [lz1 - 1.6, -1]]) {
      const x = 14 + i * 2.2, ring = (r, c, out) => { for (let k = 0; k < 10; k++) { const a = k / 10 * Math.PI * 2, b = (k + 1) / 10 * Math.PI * 2; P.tri(v(x, 0.8, z + out * d), v(x + Math.cos(a) * r, 0.8 + Math.sin(a) * r, z + out * d), v(x + Math.cos(b) * r, 0.8 + Math.sin(b) * r, z + out * d), c); } };
      ring(0.52, 0xe4e8ec, 0.02); ring(0.38, 0x1a2430, 0.035); ring(0.16, 0x6a86a8, 0.05);
    }
    block(13.2, 25.8, lz0 + T, lz0 + 1.6, 1.6); block(13.2, 25.8, lz1 - 1.6, lz1 - T, 1.6);
    for (const x of [15, 21]) { paint(x, x + 3, 0.85, 0.95, 16, 17, METAL, ''); paint(x + 0.3, x + 1.6, 0.95, 1.2, 16.1, 16.9, LINEN); for (const dx of [0.1, 2.9]) paint(x + dx - 0.05, x + dx + 0.05, 0, 0.85, 16.1, 16.9, IRON); block(x, x + 3, 16, 17, 1.2); }
    for (const x of [15, 20, 25]) glass(x - 0.6, x + 0.6, 3.6, 3.75, 10.9, 11.1, 0xf2f6ff);
    const STEELDOOR = 0x2b333b;
    const doorway = (x0, x1, z0, z1) => { for (const z of [z0 - 0.14, z1]) paint(x0, x1, 0, 2.74, z, z + 0.14, STEELDOOR); paint(x0, x1, 2.6, 2.74, z0, z1, STEELDOOR, ''); };
    doorway(lx0 - 0.06, lx0 + T + 0.06, 9, 11.2); doorway(lx1 - T - 0.06, lx1 + 0.06, 12, 14.2);
    paint(lx0 - 0.14, lx0 - 0.04, 0.02, 2.6, 11.36, 13.46, STEELDOOR); // the steel door, swung right back against the wall
    for (const y of [0.3, 1.3, 2.3]) paint(lx0 - 0.17, lx0 - 0.14, y, y + 0.08, 11.4, 13.4, METAL);
    paint(lx0 - 0.19, lx0 - 0.14, 1.1, 1.2, 13.05, 13.3, METAL);
    paint(lx0 - 0.08, lx0, 2.9, 3.7, 8.3, 11.9, STEELDOOR);
    letters('LAUNDRY', 10.1, 3.58, lx0 - 0.1, 0.08, PAINT, 'w');
    paint(lx1, lx1 + 1.2, 0, 2.5, 14.34, 14.46, STEELDOOR); // the back door, open
    glass(lx1, lx1 + 0.2, 2.8, 3.05, 12.8, 13.4);
    for (const z of [4, 17]) { paint(lx0 - 0.05, lx0, 1.8, 3, z, z + 1.4, DARK); for (const d of [0.35, 0.7, 1.05]) paint(lx0 - 0.09, lx0 - 0.05, 1.8, 3, z + d - 0.025, z + d + 0.025, IRON); }

    // ---- meshes -------------------------------------------------------------------------------------------------------
    const lambert = (o = {}) => new THREE.MeshLambertNodeMaterial({ vertexColors: true, ...o });
    const paintMat = lambert({ side: THREE.DoubleSide });
    const tex = stoneTexture();
    root.add(S.mesh((stoneMat = new THREE.MeshLambertNodeMaterial({ vertexColors: true, map: tex, emissiveMap: tex, emissive: 0x404040 })), 'Pentridge-stone'), P.mesh(paintMat, 'Pentridge-paint'));
    roof = R.mesh(paintMat, 'Pentridge-laundry-roof');
    glowMat = new THREE.MeshBasicNodeMaterial({ vertexColors: true });
    root.add(roof, G.mesh(glowMat, 'Pentridge-glass'));
    const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute(wire, 3)); wg.computeBoundingSphere();
    const wm = new THREE.LineSegments(wg, new THREE.LineBasicNodeMaterial({ color: 0x9aa3ab })); wm.name = 'Pentridge-wire';
    root.add(wm);

    // the gate leaves: one unit leaf (hinge at its end, 1 wide toward +x), instanced
    const L = new Kit();
    L.box(0, 1, 0, 1, -0.5, 0.5, 0x7a4e2a, '');
    for (const y of [0.15, 0.51, 0.87]) for (const x of [0.12, 0.37, 0.62, 0.87]) L.box(x - 0.02, x + 0.02, y - 0.01, y + 0.01, -0.95, 0.95, 0x8e969c, ''); // studs
    for (const y of [0.12, 0.48, 0.84]) L.box(0, 0.99, y, y + 0.05, -0.75, 0.75, IRON, '');
    for (const x of [0.25, 0.5, 0.75]) L.box(x - 0.012, x + 0.012, 0, 1, -0.6, 0.6, 0x2e1d10, 'bt');
    leaves = new THREE.InstancedMesh(L.geometry(), lambert({ emissive: 0x140c06 }), 4); leaves.name = 'Pentridge-gates';
    root.add(leaves);

    const n = LIGHTS.length;
    const add = (o) => new THREE.MeshBasicNodeMaterial({ color: 0xfff1c4, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: o, side: THREE.DoubleSide });
    const disc = new THREE.CircleGeometry(1, 28).rotateX(-Math.PI / 2);
    discs = new THREE.InstancedMesh(disc, add(0.3), n); discs.name = 'Pentridge-pools';
    const cone = new THREE.CylinderGeometry(0.06, 1, 1, 16, 1, true).translate(0, -0.5, 0);
    beams = new THREE.InstancedMesh(cone, add(0.07), n); beams.name = 'Pentridge-beams';
    discs.frustumCulled = beams.frustumCulled = false;
    root.add(discs, beams);

    for (const name of Object.keys(GATES)) { colliders.push(gates[name].collider); setLeaves(name); }
    placeLights();
    scene.add(root);
    addColliders(controllerManager, colliders);
  }

  // ---- gates ------------------------------------------------------------------------------------------------------------
  // each leaf: its hinge, the yaw when shut (local +x points along the leaf), the yaw when open, its width, height and thickness
  const GATES = {
    main: { box: [-9.8, -6.2, HD - 0.25, HD + 0.25], h: 3.6, first: 0, leaves: [{ x: -9.8, z: HD, shut: 0, open: Math.PI * 0.53, w: 1.8 }, { x: -6.2, z: HD, shut: Math.PI, open: Math.PI * 0.47, w: 1.8 }] },
    east: { box: [HW - 0.25, HW + 0.25, 7.6, 12.4], h: 4.4, first: 2, leaves: [{ x: HW, z: 7.6, shut: -Math.PI / 2, open: -0.08, w: 2.4 }, { x: HW, z: 12.4, shut: Math.PI / 2, open: 0.08, w: 2.4 }] }
  };
  for (const [name, g] of Object.entries(GATES)) {
    const [x0, x1, z0, z1] = g.box;
    gates[name] = { open: false, k: 0, collider: solid(CX + x0, CX + x1, CZ + z0, CZ + z1, Y, Y + 8, 'pentridge-gate') };
  }
  const dummy = new THREE.Object3D();
  function setLeaves(name) {
    if (!leaves) return;
    const g = GATES[name], k = gates[name].k;
    g.leaves.forEach((l, i) => {
      dummy.position.set(CX + l.x, Y + 0.05, CZ + l.z);
      dummy.rotation.set(0, l.shut + (l.open - l.shut) * k, 0);
      dummy.scale.set(l.w, g.h, 0.16);
      dummy.updateMatrix();
      leaves.setMatrixAt(g.first + i, dummy.matrix);
    });
    leaves.instanceMatrix.needsUpdate = true;
    leaves.boundingSphere = null;
  }
  /** Opens or shuts a gate ('east' or 'main'). The way is clear (or shut) at once; the leaves swing after. */
  function setGate(name, open, now = false) {
    const s = gates[name];
    if (!s) return;
    s.open = !!open;
    s.collider.maxY = open ? Y - 10 : Y + 8;
    if (!built || now) { s.k = open ? 1 : 0; setLeaves(name); }
  }

  const DOWN = new THREE.Vector3(0, -1, 0), dir = new THREE.Vector3();
  function placeLights() {
    const towers = PENTRIDGE_SPOTS.towers;
    circles.forEach((c, i) => {
      dummy.position.set(c.x, Y + 0.09, c.z); dummy.rotation.set(0, 0, 0); dummy.scale.set(c.r, 1, c.r); dummy.updateMatrix();
      discs.setMatrixAt(i, dummy.matrix);
      const from = towers[LIGHTS[i].tower];
      dummy.position.set(from.x + (i ? 2.3 : -2.3), Y + LAMP_Y, from.z + (i ? -2.3 : 2.3));
      dir.set(c.x, Y, c.z).sub(dummy.position);
      const len = dir.length();
      dummy.quaternion.setFromUnitVectors(DOWN, dir.divideScalar(len)); dummy.scale.set(c.r * 0.92, len, c.r * 0.92); dummy.updateMatrix();
      beams.setMatrixAt(i, dummy.matrix);
    });
    discs.instanceMatrix.needsUpdate = beams.instanceMatrix.needsUpdate = true;
  }

  const api = {
    centre: PENTRIDGE_CENTRE, spots: PENTRIDGE_SPOTS, patrols: PENTRIDGE_PATROLS, group: root,
    get built() { return built; },
    get colliders() { return colliders; },
    ensure() { if (!built) build(); return api; },
    setGate,
    gateOpen: (name) => !!gates[name]?.open,
    /** The two lit circles on the ground this frame: [{x, z, r}] (the same objects every call). */
    spotlights: () => circles,
    /** Whether (x, z) stands in either pool. */
    lit: (x, z) => circles.some((c) => (x - c.x) ** 2 + (z - c.z) ** 2 < c.r * c.r),
    update(dt, { pos, cam } = {}) {
      const d = Math.min(cam ? Math.hypot(cam.x - CX, cam.z - CZ) : Infinity, pos ? Math.hypot(pos.x - CX, pos.z - CZ) : Infinity);
      t += dt;
      moveLights();
      if (!built) { if (d > BUILD_AT) return; build(); }
      root.visible = d < HIDE_AT;
      if (d > ANIMATE_AT) return;
      for (const name in gates) {
        const s = gates[name], want = s.open ? 1 : 0;
        if (s.k !== want) { s.k = want > s.k ? Math.min(want, s.k + dt * 0.7) : Math.max(want, s.k - dt * 0.7); setLeaves(name); }
      }
      roof.visible = !(pos && pos.x > CX + 12 && pos.x < CX + 28 && pos.z > CZ + 2 && pos.z < CZ + 20);
      const n = night ? night.value : 0;
      glowMat.color.setScalar(0.22 + 1.6 * n);
      stoneMat.emissive.setScalar(0.06 * (1 - 0.85 * n)); // (the joints still read on a wall in shade)
      discs.material.opacity = 0.14 + 0.3 * n; beams.material.opacity = 0.015 + 0.08 * n;
      placeLights();
    }
  };
  return api;
}
