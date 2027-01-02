// js/story/braydens-lounge.js: the lounge of Brayden's share house (part 3 of docs/story/SCRIPT_2026.md). Built only when the
// scene wants it, vertex-lit like Nan's kitchen (js/interiors.js makeBuilder), a few hundred triangles, and hung high over the
// street so the city is never in view. Local places: x east, z south. The couch stands against the north wall, the coffee table
// in front of it, the telly and the window on the west wall, the front door in the north wall's east end.
import * as THREE from 'three/webgpu';
import { makeBuilder, signTexture } from '../interiors.js';

const C = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };

/** Where the scene puts things (js/story/rat3.js): the couch cushion's top, the table's top, and where the air fryer stands */
export const LOUNGE = { seat: 0.44, table: 0.42, fryer: [-0.34, 0.42, -1.08] };

export function buildLounge() {
  const room = { x0: -2.7, x1: 2.7, z0: -2.3, z1: 2.7, y: 0, h: 2.6 };
  const lights = [{ x: 0, y: 2.3, z: -0.3, c: [1, 0.84, 0.58], i: 1.0, r: 5.5 }, { x: -2.2, y: 1.7, z: -0.4, c: [0.75, 0.85, 1], i: 0.55, r: 3.5 }, { x: 1.9, y: 2.1, z: 1.4, c: [1, 0.82, 0.6], i: 0.45, r: 4 }];
  const { x0, x1, z0, z1, h } = room, T = 0.15;
  const solids = [{ x0: -1.3, x1: 0.9, z0, z1: -1.5 }, { x0: -0.72, x1: 0.62, z0: -1.25, z1: -0.7 }, { x0, x1: x0 + 0.55, z0: -1.25, z1: -0.25 }];
  const B = makeBuilder(lights, [0.34, 0.31, 0.29], solids, true, room);
  // old carpet, mottled and stained
  const carpet = (x, y, z) => {
    const n = Math.sin(Math.floor(x * 5) * 12.9 + Math.floor(z * 5) * 78.2) * 43758.5, v = 0.88 + (n - Math.floor(n)) * 0.2;
    const stain = Math.hypot(x - 1.1, z + 0.4) < 0.35 || Math.hypot(x + 1.4, z - 0.7) < 0.28 ? 0.68 : 1;
    const c = C(0x6e6a4e);
    return [c[0] * v * stain, c[1] * v * stain, c[2] * v * stain];
  };
  B.box([x0, -0.05, z0], [x1, 0, z1], carpet, { faces: '+y', step: 0.2 });
  B.box([x0, h, z0], [x1, h + T, z1], C(0xd9d2c0), { faces: '-y', step: 1 });
  const WALL = C(0xb9b394), SKIRT = C(0x4d3a2a);
  for (const [[ax, az, bx, bz], face] of [[[x0 - T, z0 - T, x0, z1 + T], '+x'], [[x1, z0 - T, x1 + T, z1 + T], '-x'], [[x0, z0 - T, x1, z0], '+z'], [[x0, z1, x1, z1 + T], '-z']]) {
    B.box([ax, 0, az], [bx, 0.12, bz], SKIRT, { faces: face, step: 1 });
    B.box([ax, 0.12, az], [bx, h, bz], WALL, { faces: face, step: 0.4 });
  }
  // the couch: brown, saggy, one cushion lower than the other, a crocheted rug over an arm
  const BROWN = C(0x6a452c), CUSH = C(0x7d5435), DARK = C(0x50331f);
  B.box([-1.2, 0.08, z0 + 0.04], [0.8, 0.28, -1.54], DARK);
  B.box([-1.0, 0.28, z0 + 0.25], [-0.22, LOUNGE.seat - 0.03, -1.5], CUSH, { step: 0.2 });
  B.box([-0.2, 0.28, z0 + 0.25], [0.6, LOUNGE.seat, -1.5], CUSH, { step: 0.2 });
  B.box([-1.0, 0.28, z0 + 0.04], [0.6, 0.98, z0 + 0.26], BROWN, { step: 0.25 });
  for (const [a, b] of [[-0.96, -0.24], [-0.18, 0.56]]) B.box([a, 0.46, z0 + 0.26], [b, 0.9, z0 + 0.34], CUSH, { step: 0.25 });
  for (const x of [-1.24, 0.6]) B.box([x, 0.08, z0 + 0.04], [x + 0.24, 0.62, -1.48], BROWN, { step: 0.25 });
  for (const x of [-1.15, -0.2, 0.75]) for (const z of [z0 + 0.08, -1.6]) B.box([x - 0.03, 0, z], [x + 0.03, 0.08, z + 0.06], C(0x24180f));
  for (let i = 0; i < 6; i++) B.box([-1.25, 0.62, z0 + 0.15 + i * 0.1], [-0.99, 0.65, z0 + 0.25 + i * 0.1], C([0x8a3a5a, 0x3f7a70, 0xc59a43][i % 3]), { faces: '+y+x' });
  // the coffee table
  const WOOD = C(0x8a5c36), TOP = LOUNGE.table;
  B.box([-0.7, TOP - 0.05, -1.22], [0.6, TOP, -0.72], WOOD, { step: 0.2 });
  for (const x of [-0.67, 0.52]) for (const z of [-1.19, -0.8]) B.box([x, 0, z], [x + 0.05, TOP - 0.05, z + 0.05], C(0x4a2f1c));
  // on it: a pizza box with a slice left, cans, loose nuggets, sauce tubs, the remote
  B.box([0.06, TOP, -1.14], [0.52, TOP + 0.045, -0.76], C(0xc9a572), { step: 0.2 });
  B.box([0.12, TOP + 0.045, -1.08], [0.44, TOP + 0.048, -0.82], C(0xa8452a), { faces: '+y' });
  B.box([0.2, TOP + 0.048, -1.0], [0.36, TOP + 0.06, -0.88], C(0xe8b84e));
  for (const [x, z, tone] of [[-0.6, -0.82, 0x2f8a5a], [-0.5, -1.12, 0xb8b8c0], [0.54, -0.76, 0x8a2f3a]]) { B.cyl(x, z, TOP, TOP + 0.12, 0.033, 0.033, C(tone), { seg: 8 }); B.cyl(x, z, TOP + 0.12, TOP + 0.126, 0.028, 0.028, C(0xd0d4da), { seg: 8 }); }
  for (const [x, z] of [[-0.18, -0.9], [-0.12, -1.0], [-0.08, -0.84], [-0.24, -0.8]]) B.box([x, TOP, z], [x + 0.045, TOP + 0.03, z + 0.035], C(0xc98a32));
  B.cyl(-0.36, -0.82, TOP, TOP + 0.025, 0.038, 0.042, C(0x8a1f16), { seg: 8 });
  B.box([-0.05, TOP, -0.78], [0.04, TOP + 0.02, -0.74], C(0x16171a));
  // the telly on two milk crates (west wall), on with the sound off
  for (const [z, tone] of [[-1.2, 0x2a5a9a], [-0.74, 0xa83a2a]]) {
    B.box([x0 + 0.08, 0, z], [x0 + 0.5, 0.34, z + 0.4], C(tone));
    for (const y of [0.07, 0.2]) for (let k = 0; k < 3; k++) B.box([x0 + 0.5, y, z + 0.05 + k * 0.12], [x0 + 0.505, y + 0.08, z + 0.13 + k * 0.12], C(0x101216), { faces: '+x' });
  }
  B.box([x0 + 0.12, 0.34, -1.23], [x0 + 0.24, 1.06, -0.29], C(0x141518));
  for (const [y, tone] of [[0.39, 0x3f8a4a], [0.6, 0x5a9ad0], [0.81, 0x8ac4ea]]) B.box([x0 + 0.24, y, -1.18], [x0 + 0.245, y + (y > 0.7 ? 0.2 : 0.21), -0.34], C(tone), { faces: '+x', emit: true, step: 1 });
  // the dirty window over the telly, its blind hanging crooked
  const W0 = -1.75, W1 = -0.55;
  B.box([x0, 1.18, W0], [x0 + 0.03, 2.14, W1], C(0xe4ddc8), { faces: '+x' });
  B.box([x0 + 0.03, 1.25, W0 + 0.07], [x0 + 0.04, 2.07, W1 - 0.07], (x, y, z) => C(Math.sin(y * 9 + z * 7) > 0.5 ? 0x8f9c8a : 0xaebfbd), { faces: '+x', emit: true, step: 0.2 });
  B.box([x0 + 0.04, 1.23, (W0 + W1) / 2 - 0.02], [x0 + 0.06, 2.09, (W0 + W1) / 2 + 0.02], C(0xe4ddc8), { faces: '+x' });
  for (let i = 0; i < 6; i++) B.box([x0 + 0.07, 2.03 - i * 0.08, W0 + 0.02 + i * 0.012], [x0 + 0.09, 2.08 - i * 0.08, W1 - 0.02 + i * 0.006], C(0xcfc4a4), { faces: '+x+y-y' });
  // the front door, a towel on its hook
  B.box([1.3, 0, z0], [2.32, 2.16, z0 + 0.04], C(0x3a2a1e), { faces: '+z+x-x+y' });
  B.box([1.37, 0, z0 + 0.04], [2.25, 2.08, z0 + 0.06], C(0x5f7f78), { faces: '+z' });
  for (const y of [0.25, 1.18]) B.box([1.5, y, z0 + 0.06], [2.12, y + 0.72, z0 + 0.07], C(0x6d8f86), { faces: '+z' });
  B.box([1.42, 1.0, z0 + 0.06], [1.49, 1.07, z0 + 0.1], C(0xc59a43));
  B.box([1.9, 1.1, z0 + 0.07], [2.18, 1.82, z0 + 0.1], C(0xb8554a), { faces: '+z+x-x' });
  // a heap of washing in the corner, and a sock that got away
  for (const [x, z, y, r, ht, tone] of [[-2.22, -1.9, 0, 0.44, 0.2, 0x3a5a8a], [-1.72, -1.98, 0, 0.34, 0.15, 0xa8443a], [-2.25, -1.45, 0, 0.3, 0.12, 0x4f8a5a], [-2.1, -1.86, 0.17, 0.34, 0.15, 0xd8d4c4], [-1.75, -1.68, 0.09, 0.26, 0.1, 0x55565e], [-2.18, -1.92, 0.3, 0.24, 0.1, 0xc59a43]]) B.cyl(x, z, y, y + ht, r, r * 0.72, C(tone), { seg: 7 });
  B.box([-1.5, 0, -1.25], [-1.28, 0.03, -1.17], C(0xe8e4d6));
  // cans and a cereal box on the floor
  for (const [x, z] of [[-1.42, -2.05], [0.98, -1.75], [1.1, -1.65], [-1.9, 0.5]]) B.cyl(x, z, 0, 0.12, 0.033, 0.033, C(0xb8bcc4), { seg: 8 });
  B.box([0.92, 0, -2.2], [1.16, 0.36, -2.08], C(0xd8a02a));
  // a bare-bulb light with a paper shade, and posters on the couch wall
  B.box([-0.01, 2.3, -0.31], [0.01, h, -0.29], C(0x222222));
  B.cyl(0, -0.3, 2.08, 2.34, 0.2, 0.1, C(0xf2d9a0), { seg: 10, emit: true });
  // a sunset poster: the frame and the sea here, the sun below (a disc)
  B.box([0.22, 1.18, z0], [0.86, 1.98, z0 + 0.012], C(0x2a3558), { faces: '+z', step: 0.25 });
  B.box([0.26, 1.22, z0 + 0.012], [0.82, 1.46, z0 + 0.016], C(0x2f7a8a), { faces: '+z' });
  for (const y of [1.28, 1.36]) B.box([0.4, y, z0 + 0.016], [0.68, y + 0.025, z0 + 0.018], C(0xf0a83a), { faces: '+z', emit: true });

  const g = new THREE.Group();
  g.name = 'BraydensLounge';
  g.add(new THREE.Mesh(B.geometry(), new THREE.MeshBasicNodeMaterial({ vertexColors: true, side: THREE.DoubleSide })));
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.6), new THREE.MeshBasicNodeMaterial({ map: signTexture('NAP KING', { fg: '#f2e2b0', bg: '#7a2f2a', font: '800 110px Inter, sans-serif', w: 640, h: 480 }) }));
  sign.position.set(-0.75, 1.55, z0 + 0.015);
  sign.rotation.z = 0.05;
  g.add(sign);
  const sun = new THREE.Mesh(new THREE.CircleGeometry(0.17, 20, 0, Math.PI), new THREE.MeshBasicNodeMaterial({ color: 0xe8823a }));
  sun.position.set(0.54, 1.46, z0 + 0.018);
  g.add(sun);
  return g;
}
