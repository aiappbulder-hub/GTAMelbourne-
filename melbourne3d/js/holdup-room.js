import * as THREE from 'three/webgpu';
import { makeBuilder, signTexture } from './interiors.js';

// The one shop interior every hold-up is played in (js/holdup.js), and the shopfront put on the wall at each robbable
// store. The room is a sealed box of vertex-lit boxes (the builder of js/interiors.js) in its own frame: the door is on
// the +z side, the counter runs along x with the clerk behind it (-z). The signs take the shop's name.
export const ROOM = { x0: -4.6, x1: 4.6, z0: -3.6, z1: 3.6, y: 0, h: 3.1 };
// where people and the till are, in the room's frame
export const SPOTS = { clerk: { x: -0.2, z: -2.15 }, player: { x: -0.2, z: 0.05 }, door: { x: 2.7, z: 3.1 }, till: { x: 0.78, y: 1.12, z: -1.2 }, bag: { x: -0.75, y: 1.02, z: -1.1 } };

const C = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
const hash = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
const PACKS = [0xd6433b, 0x2f7fd0, 0xf2b01e, 0x3c9b55, 0xe8e2d0, 0x8a3fa0, 0xef7d2d, 0x2bb0a8].map(C);

const flat = (map) => { const m = new THREE.MeshBasicNodeMaterial({ map }); return m; };
const panel = (w, h, map) => new THREE.Mesh(new THREE.PlaneGeometry(w, h), flat(map));
const poster = (a, b, bg, fg = '#fff') => {
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 340;
  const g = cv.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, 256, 340);
  g.fillStyle = fg; g.textAlign = 'center';
  g.font = '900 58px Inter, Arial, sans-serif'; a.split('\n').forEach((t, i) => g.fillText(t, 128, 80 + i * 62));
  g.font = '700 34px Inter, Arial, sans-serif'; b.split('\n').forEach((t, i) => g.fillText(t, 128, 250 + i * 40));
  g.lineWidth = 8; g.strokeStyle = fg; g.strokeRect(10, 10, 236, 320);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
};

export function makeRoom() {
  const { x0, x1, z0, z1, h } = ROOM;
  const lights = [[-2.4, -1.6], [2.0, -1.6], [-2.4, 1.6], [2.0, 1.6], [0, -2.9]].map(([x, z]) => ({ x, y: h - 0.25, z, r: 5.2, i: 0.42, c: [1, 0.96, 0.88] }));
  lights.push({ x: 4.0, y: 1.6, z: -0.2, r: 3, i: 0.35, c: [0.6, 0.85, 1] });
  const B = makeBuilder(lights, [0.34, 0.33, 0.32], [{ x0: -2.8, x1: 1.5, z0: -1.5, z1: -0.9 }], true, ROOM);
  // floor: checked lino
  B.box([x0, -0.2, z0], [x1, 0, z1], (x, y, z) => ((Math.floor((x - x0) / 0.46) + Math.floor((z - z0) / 0.46)) % 2 ? C(0xb9b4a6) : C(0x8d9a92)), { step: 0.092, faces: '+y' });
  B.box([x0, h, z0], [x1, h + 0.2, z1], C(0xcfcdc4), { faces: '-y', step: 0.6 });
  const WALL = C(0xd8cfae), TRIM = C(0x1f6a52);
  for (const [[ax, az, bx, bz], face] of [[[x0 - 0.2, z0, x0, z1], '+x'], [[x1, z0, x1 + 0.2, z1], '-x'], [[x0, z0 - 0.2, x1, z0], '+z'], [[x0, z1, x1, z1 + 0.2], '-z']]) {
    B.box([ax, 0, az], [bx, 2.5, bz], WALL, { step: 0.45, faces: face });
    B.box([ax, 2.5, az], [bx, h, bz], TRIM, { step: 0.45, faces: face });
  }
  // strip lights in the ceiling
  for (const [x, z] of [[-2.4, -1.6], [2.0, -1.6], [-2.4, 1.6], [2.0, 1.6]]) B.box([x - 0.75, h - 0.06, z - 0.16], [x + 0.75, h, z + 0.16], [1.6, 1.6, 1.5], { emit: true, step: 1 });
  // the counter: a panelled front, a top, a kick rail; lolly jars and a rack on it
  B.box([-2.8, 0, -1.5], [1.5, 0.96, -0.95], C(0x7a3b24), { step: 0.3 });
  for (let x = -2.7; x < 1.4; x += 0.72) B.box([x, 0.16, -0.95], [x + 0.62, 0.82, -0.925], C(0x99522f), { step: 0.3, faces: '+z' });
  B.box([-2.9, 0.96, -1.58], [1.6, 1.02, -0.86], C(0xc9c2b0), { step: 0.3 });
  for (let i = 0; i < 4; i++) { const x = -2.55 + i * 0.27; B.cyl(x, -1.1, 1.02, 1.24, 0.1, 0.1, PACKS[i * 2 % 8], { seg: 10 }); B.cyl(x, -1.1, 1.24, 1.28, 0.11, 0.11, C(0xc0392b), { seg: 10 }); }
  for (let i = 0; i < 18; i++) { const x = -1.45 + (i % 6) * 0.075, y = 1.02 + Math.floor(i / 6) * 0.06; B.box([x, y, -1.02], [x + 0.065, y + 0.05, -0.9], PACKS[Math.floor(hash(i, 3) * 8)], { step: 1 }); }
  // the till: a drawer, a body, a screen facing the clerk, an eftpos on a stalk
  B.box([0.6, 1.02, -1.45], [1.15, 1.12, -1.02], C(0x23262b), { step: 0.3 });
  B.box([0.68, 1.12, -1.34], [1.07, 1.22, -1.12], C(0x34383f), { step: 0.3 });
  B.box([0.72, 1.22, -1.22], [1.03, 1.45, -1.18], C(0x15171a), { step: 0.3 });
  B.box([0.74, 1.25, -1.225], [1.01, 1.42, -1.22], [0.25, 0.9, 0.6], { faces: '-z', emit: true, step: 1 });
  B.cyl(1.38, -1.08, 1.02, 1.16, 0.015, 0.015, C(0x222222), { seg: 6, cap: false });
  B.box([1.31, 1.16, -1.12], [1.45, 1.19, -0.98], C(0x222222), { step: 1 });
  // behind the clerk: a wall of packets and bottles on four shelves
  B.box([-3.0, 0, z0], [1.9, 0.9, z0 + 0.4], C(0x3a3f46), { step: 0.4 });
  for (const [sy, tall] of [[0.9, 0.3], [1.35, 0.26], [1.8, 0.24], [2.22, 0.2]]) {
    B.box([-3.0, sy - 0.03, z0], [1.9, sy, z0 + 0.36], C(0x6b6f76), { step: 0.5 });
    for (let x = -2.95, n = 0; x < 1.8; n++) {
      const w = 0.09 + hash(n, sy) * 0.09, c = PACKS[Math.floor(hash(n, sy * 7) * 8)], t = tall * (0.65 + hash(n + 3, sy) * 0.35);
      B.box([x, sy, z0 + 0.08], [x + w, sy + t, z0 + 0.3], c, { step: 1, faces: '+z+y+x-x' });
      B.box([x + 0.01, sy + t * 0.35, z0 + 0.3], [x + w - 0.01, sy + t * 0.6, z0 + 0.304], C(0xf4f1e8), { step: 1, faces: '+z' });
      x += w + 0.018;
    }
  }
  // the left wall: aisle shelving of chips and tins; a freestanding shelf in the floor
  const shelving = (ax, az, bz, face) => {
    const s = face > 0 ? 1 : -1;
    B.box([ax, 0, az], [ax + 0.06 * s > ax ? ax + 0.06 : ax, 1.7, bz], C(0x4a4f57), { step: 0.6 });
    for (const sy of [0.12, 0.62, 1.12, 1.62]) {
      B.box([Math.min(ax, ax + 0.4 * s), sy - 0.03, az], [Math.max(ax, ax + 0.4 * s), sy, bz], C(0x777c84), { step: 0.6 });
      for (let z = az + 0.05, n = 0; z < bz - 0.2; n++) {
        const d = 0.14 + hash(n, sy) * 0.14, t = 0.18 + hash(n + 9, sy) * 0.2, c = PACKS[Math.floor(hash(n, sy * 13 + ax) * 8)];
        if (sy < 1.6) B.box([Math.min(ax + 0.08 * s, ax + 0.34 * s), sy, z], [Math.max(ax + 0.08 * s, ax + 0.34 * s), sy + t, z + d], c, { step: 1 });
        z += d + 0.03;
      }
    }
  };
  shelving(x0, -2.6, 2.9, 1);
  shelving(-2.6, 0.7, 2.5, 1);
  // the right wall: drink fridges, lit, with rows of bottles
  B.box([x1 - 0.55, 0, -3.0], [x1, 2.3, 1.6], C(0x1b1e23), { step: 0.5, faces: '+y+z-z' });
  B.box([x1 - 0.06, 0.15, -2.95], [x1 - 0.02, 2.1, 1.55], [0.55, 0.8, 0.95], { faces: '-x', emit: true, step: 1 });
  for (let z = -3.0; z <= 1.61; z += 1.15) B.box([x1 - 0.58, 0, z - 0.04], [x1 - 0.5, 2.3, z + 0.04], C(0x9aa0a8), { step: 1 });
  B.box([x1 - 0.58, 2.1, -3.0], [x1 - 0.5, 2.3, 1.6], C(0x9aa0a8), { step: 1 });
  for (const sy of [0.2, 0.68, 1.16, 1.64]) {
    B.box([x1 - 0.5, sy - 0.02, -3.0], [x1 - 0.05, sy, 1.6], C(0xbfc5cc), { step: 1 });
    for (let z = -2.85, n = 0; z < 1.5; z += 0.17, n++) { const c = PACKS[Math.floor(hash(Math.floor(n / 4), sy * 9) * 8)].map((v) => v * 0.9 + 0.08); B.cyl(x1 - 0.3, z, sy, sy + 0.24, 0.05, 0.05, c, { seg: 6, emit: true }); B.cyl(x1 - 0.3, z, sy + 0.24, sy + 0.32, 0.02, 0.02, c, { seg: 5, emit: true }); }
  }
  // the door in the front wall: a frame, night outside the glass, a push bar
  B.box([2.1, 0, z1 - 0.06], [3.3, 2.35, z1], C(0x2a2d33), { step: 0.5, faces: '-z' });
  B.box([2.2, 0.15, z1 - 0.07], [3.2, 2.2, z1 - 0.06], [0.05, 0.08, 0.14], { faces: '-z', emit: true, step: 1 });
  B.box([2.25, 1.05, z1 - 0.12], [3.15, 1.12, z1 - 0.07], C(0xc8ccd2), { step: 1 });
  B.box([-3.6, 0.9, z1 - 0.05], [1.2, 2.2, z1 - 0.01], [0.05, 0.08, 0.15], { faces: '-z', emit: true, step: 1 }); // the front window
  for (let x = -3.6; x <= 1.21; x += 1.2) B.box([x - 0.03, 0.9, z1 - 0.08], [x + 0.03, 2.2, z1 - 0.04], C(0x2a2d33), { step: 1, faces: '-z' });

  const group = new THREE.Group(); group.name = 'HoldupRoom';
  const mat = new THREE.MeshBasicNodeMaterial({ vertexColors: true });
  mat.color.setScalar(1.25);
  const mesh = new THREE.Mesh(B.geometry(), mat); mesh.frustumCulled = false;
  group.add(mesh);
  const sign = panel(3.4, 0.46, signTexture(' ', { fg: '#fff', bg: '#143c30', w: 1024, h: 138 }));
  sign.position.set(-0.55, 2.78, z0 + 0.02); group.add(sign);
  const posters = [];
  const put = (tex, w, px, py, pz, ry) => { const m = panel(w, w * 1.33, tex); m.position.set(px, py, pz); m.rotation.y = ry; group.add(m); posters.push(m); return m; };
  put(poster('MEAT\nPIE', '$4.50\nhot all night', '#b3261e'), 0.75, 2.55, 1.75, z0 + 0.03, 0);
  put(poster('SMILE', 'you are on\ncamera', '#1d1f24', '#ffd23f'), 0.55, 3.45, 1.7, z0 + 0.03, 0);
  put(poster('ICED\nCOFFEE', '2 for $7', '#5a3418'), 0.7, x0 + 0.03, 2.12, -0.4, Math.PI / 2);
  put(poster('LOTTO', '$30 million\nthis week', '#14509a', '#ffe14a'), 0.7, -3.75, 1.7, z0 + 0.03, 0);

  let named = null;
  return {
    group,
    /** Dress it for a shop: its sign */
    dress(shop) {
      if (named === shop.name) return;
      named = shop.name;
      sign.material.map?.dispose();
      sign.material.map = signTexture(shop.name.split(',')[0].toUpperCase(), { fg: '#fff', bg: shop.style === 'servo' ? '#8c1f1f' : '#143c30', font: '800 76px Inter, Arial, sans-serif', w: 1024, h: 138 });
      sign.material.needsUpdate = true;
    }
  };
}

/** The shop's front, to stand against a wall: built facing +z (out), its middle at the foot of the wall */
export const FRONT_OUT = 0.45;

export function makeFront(shop) {
  const g = new THREE.Group(); g.name = `Shopfront_${shop.id}`;
  const servo = shop.style === 'servo';
  const solid = (w, h, d, color, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardNodeMaterial({ color, roughness: 0.75 })); m.position.set(x, y, z); g.add(m); return m; };
  const glow = (w, h, color, x, y, z) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicNodeMaterial({ color })); m.position.set(x, y, z); g.add(m); return m; };
  // the shop's own shallow bay, standing out from the wall far enough to clear its piers and downpipes (js/shops.js puts
  // its face FRONT_OUT m off the wall): panelled face, returns back to the wall, a capped parapet, and a skirt into the slope
  solid(3.9, 3.0, FRONT_OUT + 0.3, servo ? 0x5a1c1c : 0x17463a, 0, 1.5, 0.1 - (FRONT_OUT + 0.3) / 2);
  solid(4.06, 0.14, FRONT_OUT + 0.44, 0xd9d2c3, 0, 3.07, 0.14 - (FRONT_OUT + 0.3) / 2);
  solid(3.9, 0.7, FRONT_OUT + 0.3, 0x3a3833, 0, -0.34, 0.1 - (FRONT_OUT + 0.3) / 2);
  glow(2.2, 1.55, 0xffdf9a, -0.6, 1.45, 0.11); // the lit window
  for (const [x, y, c] of [[-1.3, 1.0, 0xc0392b], [-0.9, 1.0, 0x2f7fd0], [-0.5, 1.0, 0xf2b01e], [-0.1, 1.0, 0x3c9b55], [0.2, 1.0, 0xc0392b], [-1.1, 1.55, 0x3c9b55], [-0.65, 1.55, 0xef7d2d], [-0.15, 1.55, 0x8a3fa0]]) solid(0.26, 0.3, 0.03, c, x, y, 0.13);
  solid(2.3, 0.06, 0.06, 0x23262b, -0.6, 1.33, 0.13);
  for (const x of [-1.72, -0.6, 0.52]) solid(0.08, 1.65, 0.08, 0x23262b, x, 1.45, 0.13);
  solid(1.06, 2.3, 0.08, 0x23262b, 1.2, 1.15, 0.11);
  glow(0.82, 1.85, 0xb98f5a, 1.2, 1.24, 0.16);
  solid(0.06, 0.4, 0.06, 0xd8dbe0, 0.9, 1.1, 0.19);
  const awn = solid(3.9, 0.08, 0.85, servo ? 0xc0392b : 0x1f6a52, 0, 2.47, 0.5); awn.rotation.x = 0.22;
  const sign = panel(3.7, 0.5, signTexture(shop.name.split(',')[0].toUpperCase(), { fg: '#fff', bg: servo ? '#8c1f1f' : '#143c30', font: '800 70px Inter, Arial, sans-serif', w: 1024, h: 138 }));
  sign.position.set(0, 2.82, 0.12); g.add(sign);
  const open = panel(0.55, 0.22, signTexture('OPEN', { fg: '#ff5a4a', bg: '#120808', glow: 14, font: '800 110px Inter, Arial, sans-serif', w: 320, h: 130 }));
  open.position.set(-1.3, 2.05, 0.17); g.add(open);
  return g;
}
