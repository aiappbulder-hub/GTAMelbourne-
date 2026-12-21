// The Russell Street police headquarters (Melbourne): a stepped brick tower of the 1940s with a radio mast, on the corner of
// Russell and La Trobe Streets where Victoria Police's old HQ stands. A permanent building: on the map, in the teleport list, and
// where the arrest scene (js/bust-scene.js) lets the player go. Our own design in the style of the real one.
//
// It takes the place of the surveyed block on the corner (js/buildings.js leaves that out: `replaces`). Everything stands proud
// of the wall behind it, so nothing shares a plane. 4 draw calls (brick, windows, sign, lamps) and two parked cruisers.
import * as THREE from 'three/webgpu';
import { attribute, color, smoothstep } from 'three/tsl';
import { terrainHeight } from './terrain.js';
import { cityUniforms } from './tsl-materials.js';
import { buildPoliceCruiser, addParkedBar } from './rcc-police.js';

/** The front doors (they face +z, on to La Trobe St): people come out at z + 1 */
export const STATION = { x: 261.5, z: -718 };
const REPLACES = [{ x: 261, z: -753.25 }];
const BRICK = 0x8a4b35, BRICK2 = 0x7a4130, CREAM = 0xd9cdb0, STONE = 0x6c6a66, BLUE = 0x0a3d9c, WHITE = 0xf2f2f0, DARK = 0x24282d, ROOF = 0x55534f;

export function buildPoliceHQ(group, colliders) {
  const base = terrainHeight(STATION.x, STATION.z + 1) + 0.23; // (level with the footpath at the doors)
  const g = new THREE.Group(); g.name = 'PoliceStation'; group.add(g);
  const pos = [], col = [], idx = [], wp = [], wl = [], wi = [], lp = [], lc = [], li = [], tones = {};
  const tone = (hex) => (tones[hex] ||= new THREE.Color(hex));
  const quad = (P, C, I, a, b, c, d, hex) => { const k = P.length / 3, t = tone(hex); for (const q of [a, b, c, d]) { P.push(...q); C.push(t.r, t.g, t.b); } I.push(k, k + 1, k + 2, k, k + 2, k + 3); };
  const box = (x0, x1, z0, z1, y0, y1, hex, P = pos, C = col, I = idx) => { // y over the doors' level
    y0 += base; y1 += base;
    const f = (a, b, c, d) => quad(P, C, I, a, b, c, d, hex);
    f([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]); f([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]);
    f([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]); f([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]);
    f([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]); f([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]);
  };
  // one face of a mass: from (ax, az) to (bx, bz), left to right as seen from outside. `at` places a box on it: s0..s1 along, out m proud
  function face(ax, az, bx, bz) {
    const L = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / L, uz = (bz - az) / L, nx = -uz, nz = ux;
    const pt = (s, o) => [ax + ux * s + nx * o, az + uz * s + nz * o];
    const at = (s0, s1, y0, y1, o0, o1, hex) => { const p = pt(s0, o0), q = pt(s1, o1); box(Math.min(p[0], q[0]), Math.max(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[1], q[1]), y0, y1, hex); };
    const glass = (s0, s1, y0, y1, lit) => {
      const p = pt(s0, 0.05), q = pt(s1, 0.05), k = wp.length / 3;
      wp.push(p[0], base + y0, p[1], q[0], base + y0, q[1], q[0], base + y1, q[1], p[0], base + y1, p[1]);
      wl.push(lit, lit, lit, lit); wi.push(k, k + 1, k + 2, k, k + 2, k + 3);
    };
    return { L, at, glass };
  }
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

  /** A brick mass with rows of steel windows between piers on each side. skip(side, s, y): leave that window out */
  function mass(x0, x1, z0, z1, y0, y1, { floors, from, bay = 4.1, skip = () => false }) {
    box(x0, x1, z0, z1, y0, y1, BRICK);
    box(x0 + 0.5, x1 - 0.5, z0 + 0.5, z1 - 0.5, y1, y1 + 0.12, ROOF);
    const h = (y1 - 1.3 - from) / floors;
    [['s', x0, z1, x1, z1], ['e', x1, z1, x1, z0], ['n', x1, z0, x0, z0], ['w', x0, z0, x0, z1]].forEach(([side, ax, az, bx, bz]) => {
      const F = face(ax, az, bx, bz), n = Math.max(1, Math.round((F.L - 1.6) / bay)), w = (F.L - 1.6) / n;
      F.at(-0.12, F.L + 0.12, y1 - 0.7, y1 + 0.75, -0.3, 0.14, CREAM); // the parapet
      F.at(0, F.L, y1 - 1.25, y1 - 1.0, 0, 0.1, CREAM);
      for (let i = 0; i <= n; i++) if (!skip(side, 0.8 + i * w, from, true)) F.at(0.8 + i * w - 0.38, 0.8 + i * w + 0.38, from - 0.5, y1 - 1.25, 0, 0.32, BRICK2);
      for (let f = 0; f < floors; f++) for (let i = 0; i < n; i++) {
        const s = 0.8 + (i + 0.5) * w, y = from + f * h;
        if (skip(side, s, y, false)) continue;
        const hw = w / 2 - 0.75;
        F.glass(s - hw, s + hw, y + 0.35, y + h - 0.95, rnd() < 0.55 ? 0.5 + rnd() * 0.5 : 0);
        F.at(s - hw - 0.12, s + hw + 0.12, y + 0.15, y + 0.33, 0, 0.18, CREAM);
        F.at(s - 0.04, s + 0.04, y + 0.35, y + h - 0.95, 0, 0.1, DARK);
        F.at(s - hw, s + hw, y + h * 0.52, y + h * 0.52 + 0.07, 0, 0.09, DARK);
      }
    });
  }
  const doorway = (side, s, y) => side === 's' && Math.abs(s - 12.5) < 6 && y < 6;
  mass(238.5, 284.5, -768, -727, -3, 16, { floors: 4, from: 0.6 });
  mass(249, 274, -727.4, -719, -3, 21, { floors: 5, from: 0.6, skip: (side, s, y) => side === 'n' || doorway(side, s, y) });
  mass(243, 280, -763, -731, 15.5, 40, { floors: 6, from: 17.4 });
  mass(249, 274, -757, -737, 39.5, 49, { floors: 2, from: 41.2 });
  box(255, 268, -752, -742, 49, 52, BRICK2); box(254.7, 268.3, -752.3, -741.7, 52, 52.6, CREAM);
  // the radio mast: four legs drawing in, with cross bars, and a red lamp
  for (let i = 0; i < 8; i++) {
    const r0 = 1.3 * (1 - i / 9), y = 52.6 + i * 3;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(261.5 + sx * r0 - 0.08, 261.5 + sx * r0 + 0.08, -747 + sz * r0 - 0.08, -747 + sz * r0 + 0.08, y, y + 3, WHITE);
    for (const s of [-1, 1]) { box(261.5 - r0, 261.5 + r0, -747 + s * r0 - 0.05, -747 + s * r0 + 0.05, y + 2.9, y + 3.02, 0xb8342a); box(261.5 + s * r0 - 0.05, 261.5 + s * r0 + 0.05, -747 - r0, -747 + r0, y + 2.88, y + 3.0, 0xb8342a); }
  }
  box(261.42, 261.58, -747.08, -746.92, 76.6, 81, WHITE);
  box(261.3, 261.7, -747.2, -746.8, 81, 81.4, 0xff2a1a, lp, lc, li);

  // the stone base and the blue and white chequer over the ground floor, along the front
  for (const [x0, x1, z] of [[238.5, 249, -727], [249, 256, -719], [267, 274, -719], [274, 284.5, -727]]) {
    box(x0 + 0.02, x1 - 0.02, z, z + 0.42, -2.5, 0.55, STONE);
  }
  for (const [x0, x1, z] of [[238.5, 248.9, -727], [249, 274, -719], [274.1, 284.5, -727]]) {
    const n = Math.round((x1 - x0) / 0.5), w = (x1 - x0) / n;
    for (let i = 0; i < n; i++) for (let r = 0; r < 2; r++) box(x0 + i * w, x0 + (i + 1) * w, z, z + 0.4, 4.45 + r * 0.3, 4.75 + r * 0.3, (i + r) % 2 ? BLUE : WHITE);
  }
  // the entrance: a cream portal, glass doors, a canopy, the sign and two blue lamps
  const X = STATION.x, Z = -719;
  box(X - 5.4, X - 3.4, Z, Z + 0.55, -2.5, 7.2, CREAM); box(X + 3.4, X + 5.4, Z, Z + 0.55, -2.5, 7.2, CREAM);
  box(X - 5.4, X + 5.4, Z, Z + 0.56, 7.2, 8.0, CREAM); box(X - 3.4, X + 3.4, Z, Z + 0.3, 3.1, 7.2, STONE);
  { const F = face(X - 3.4, Z + 0.02, X + 3.4, Z + 0.02); F.glass(0, 6.8, 0, 3.1, 1); for (let i = 0; i <= 4; i++) F.at(i * 1.7 - 0.06, i * 1.7 + 0.06, 0, 3.1, 0.02, 0.16, WHITE); F.at(0, 6.8, 2.35, 2.45, 0.02, 0.14, WHITE); for (const s of [1.5, 1.9, 4.9, 5.3]) F.at(s - 0.03, s + 0.03, 0.8, 1.5, 0.05, 0.22, 0xc6cace); }
  box(X - 6, X + 6, Z + 0.56, Z + 3.0, 3.35, 3.65, DARK); // the canopy
  for (let i = 0; i < 24; i++) box(X - 6 + i * 0.5, X - 5.5 + i * 0.5, Z + 3.0, Z + 3.06, 3.35, 3.65, i % 2 ? BLUE : WHITE);
  box(X - 3, X + 3, Z + 0.8, Z + 1.0, 3.33, 3.349, 0xfff2d8, lp, lc, li);
  box(X - 3.3, X + 3.3, Z + 0.3, Z + 0.5, 4.3, 6.5, BLUE);
  for (const s of [-1, 1]) { const x = X + s * 6.8; box(x - 0.07, x + 0.07, Z + 1.6, Z + 1.74, -0.3, 2.6, DARK); box(x - 0.25, x + 0.25, Z + 1.42, Z + 1.92, 2.6, 3.2, 0x3a86ff, lp, lc, li); box(x - 0.3, x + 0.3, Z + 1.37, Z + 1.97, 3.2, 3.3, DARK); }
  // the two bays beside the front, where the patrol cars stand
  for (const x of [241.2, 246.4, 276.6, 281.8]) box(x - 0.06, x + 0.06, -726.3, -719.3, -0.4, 0.03 + terrainHeight(x, -723) + 0.22 - base, WHITE);

  const geo = (P, I) => { const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); q.setIndex(I); return q; };
  const bg = geo(pos, idx); bg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); bg.computeVertexNormals();
  const body = new THREE.Mesh(bg, new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.86 }));
  body.name = 'PoliceHQ-body'; body.castShadow = body.receiveShadow = true;
  const wg = geo(wp, wi); wg.setAttribute('lit', new THREE.Float32BufferAttribute(wl, 1)); wg.computeVertexNormals();
  const wm = new THREE.MeshStandardNodeMaterial({ color: 0x1c2a36, roughness: 0.16, metalness: 0.45 });
  wm.emissiveNode = color(0xffd9a0).mul(attribute('lit', 'float')).mul(smoothstep(0.45, 1.1, cityUniforms.uInteriorGlow)).mul(0.8);
  const win = new THREE.Mesh(wg, wm); win.name = 'PoliceHQ-windows'; win.receiveShadow = true;
  const lg = geo(lp, li); lg.setAttribute('color', new THREE.Float32BufferAttribute(lc, 3));
  const lamp = new THREE.Mesh(lg, new THREE.MeshBasicNodeMaterial({ vertexColors: true })); lamp.name = 'PoliceHQ-lamps';
  const c = document.createElement('canvas'); c.width = 768; c.height = 256;
  const x = c.getContext('2d');
  x.fillStyle = '#0a3d9c'; x.fillRect(0, 0, 768, 256); x.strokeStyle = '#fff'; x.lineWidth = 9; x.strokeRect(12, 12, 744, 232);
  x.fillStyle = '#fff'; x.font = '900 168px Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('POLICE', 384, 138, 690);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 2.1), new THREE.MeshBasicNodeMaterial({ map: tex }));
  sign.name = 'PoliceSign'; sign.position.set(X, base + 5.4, Z + 0.52);
  g.add(body, win, lamp, sign);

  const outer = [[238.5, -768], [238.5, -727], [249, -727], [249, -719], [274, -719], [274, -727], [284.5, -727], [284.5, -768]].map(([px, pz]) => ({ x: px, z: pz }));
  colliders.push({ minX: 238.5, maxX: 284.5, minZ: -768, maxZ: -719, minY: base - 4, groundY: base - 4, maxY: base + 49, landmark: 'policehq', polygon: { outer, holes: [] }, replaces: REPLACES });
  for (const cx of [243.8, 279.2]) {
    const { root } = buildPoliceCruiser(); addParkedBar(root);
    const y = terrainHeight(cx, -723) + 0.23;
    root.position.set(cx, y, -722.9); g.add(root);
    colliders.push({ minX: cx - 0.95, maxX: cx + 0.95, minZ: -725.2, maxZ: -720.6, minY: y - 1, groundY: y - 1, maxY: y + 1.45, landmark: 'policehq', replaces: [] });
  }
  return g;
}
