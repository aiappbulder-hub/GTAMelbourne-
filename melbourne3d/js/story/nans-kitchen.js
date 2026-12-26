// js/story/nans-kitchen.js: Nan's kitchen in Carlton (part 7 of docs/story/SCRIPT_2026.md) and her front door. Built only when
// a scene wants them, vertex-lit like the Quiet Room (js/interiors.js makeBuilder), a few hundred triangles. The kitchen is hung
// high over the street like the other rooms, so the city is never in view. Local places: x east, z south, the table at (0, 0);
// the stove and bench along the west wall, the front door in the east wall, Brayden's swag over the loose board in the south-east.
import * as THREE from 'three/webgpu';
import { makeBuilder, signTexture } from '../interiors.js';

const C = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
const mesh = (B) => new THREE.Mesh(B.geometry(), new THREE.MeshBasicNodeMaterial({ vertexColors: true, side: THREE.DoubleSide }));
export const BOARD = { x: 1.9, z: 1.5 };

export function buildKitchen() {
  const room = { x0: -2.9, x1: 2.9, z0: -2.5, z1: 2.5, y: 0, h: 2.7 };
  const lights = [{ x: 0, y: 2.3, z: 0.1, c: [1, 0.82, 0.55], i: 1.1, r: 5.5 }, { x: -2.2, y: 2, z: -1.4, c: [1, 0.9, 0.75], i: 0.5, r: 3.5 }, { x: 2.2, y: 2, z: 1.2, c: [1, 0.85, 0.65], i: 0.4, r: 3.5 }];
  const B = makeBuilder(lights, [0.3, 0.27, 0.25], [{ x0: -0.85, x1: 0.85, z0: -0.45, z1: 0.45 }], true, room);
  const { x0, x1, z0, z1, h } = room, T = 0.15;
  // lino: cream and green squares
  const lino = (x, y, z) => ((Math.floor(x / 0.4 + 20) + Math.floor(z / 0.4 + 20)) % 2 ? C(0xd8cdae) : C(0x6f8f78));
  for (let x = x0; x < x1 - 0.01; x += 0.4) for (let z = z0; z < z1 - 0.01; z += 0.4) {
    const xb = Math.min(x1, x + 0.4), zb = Math.min(z1, z + 0.4);
    if (x + 0.2 > BOARD.x - 0.45 && x + 0.2 < BOARD.x + 0.45 && z + 0.2 > BOARD.z - 0.35 && z + 0.2 < BOARD.z + 0.35) continue; // the hole under the board
    B.box([x, -0.05, z], [xb, 0, zb], lino((x + xb) / 2, 0, (z + zb) / 2), { faces: '+y', step: 0.4 });
  }
  B.box([BOARD.x - 0.6, -0.4, BOARD.z - 0.5], [BOARD.x + 0.6, -0.38, BOARD.z + 0.5], C(0x1a120c), { faces: '+y' });
  B.box([x0, h, z0], [x1, h + T, z1], C(0xe8e0cc), { faces: '-y', step: 1 });
  const WALL = C(0xd9b977), TILE = C(0x9fc1bd), SKIRT = C(0x6b4a2e);
  for (const [[ax, az, bx, bz], face] of [[[x0 - T, z0 - T, x0, z1 + T], '+x'], [[x1, z0 - T, x1 + T, z1 + T], '-x'], [[x0, z0 - T, x1, z0], '+z'], [[x0, z1, x1, z1 + T], '-z']]) {
    B.box([ax, 0, az], [bx, 0.14, bz], SKIRT, { faces: face, step: 1 });
    B.box([ax, 0.14, az], [bx, h, bz], (x, y, z) => { const v = 0.94 + (Math.floor(x * 4 + z * 4) % 2) * 0.06; return [WALL[0] * v, WALL[1] * v, WALL[2] * v]; }, { faces: face, step: 0.5 });
  }
  // the bench, stove and tiles (west wall)
  B.box([x0, 0, -2.3], [x0 + 0.6, 0.9, 1.0], C(0xf0ead8));
  B.box([x0, 0.9, -2.32], [x0 + 0.64, 0.94, 1.02], C(0x8a3f34));
  for (let z = -2.1; z < 0.9; z += 0.6) B.box([x0 + 0.6, 0.55, z], [x0 + 0.63, 0.58, z + 0.3], C(0x9a9da4));
  B.box([x0, 0.94, -2.3], [x0 + 0.03, 1.55, 1.0], TILE, { faces: '+x', step: 0.3 });
  B.box([x0 + 0.05, 0.94, -1.0], [x0 + 0.55, 0.96, -0.4], C(0x222428)); // hotplates
  B.box([x0, 1.75, -2.3], [x0 + 0.38, 2.4, -1.2], C(0xf0ead8)); // cupboards
  B.box([x0, 1.75, 0.1], [x0 + 0.38, 2.4, 1.0], C(0xf0ead8));
  // kettle
  B.cyl(x0 + 0.32, 0.45, 0.94, 1.14, 0.11, 0.09, C(0xc8ccd4), { seg: 10 });
  B.box([x0 + 0.29, 1.14, 0.38], [x0 + 0.35, 1.19, 0.52], C(0x1a1c20));
  // fridge
  B.box([x0, 0, 1.25], [x0 + 0.7, 1.75, 2.0], C(0xf4f4f0));
  B.box([x0 + 0.7, 0.9, 1.32], [x0 + 0.73, 1.35, 1.36], C(0x8d9096));
  // the table with its plastic cloth, and four chairs
  B.box([-0.85, 0.72, -0.45], [0.85, 0.76, 0.45], (x, y, z) => ((Math.floor(x / 0.17 + 40) + Math.floor(z / 0.17 + 40)) % 2 ? C(0xc8433a) : C(0xf2e9da)), { step: 0.17 });
  for (const [x, z] of [[-0.78, -0.38], [0.74, -0.38], [-0.78, 0.34], [0.74, 0.34]]) B.box([x, 0, z], [x + 0.05, 0.72, z + 0.05], C(0x7a5232));
  for (const [x, z, s] of [[-0.42, 0.72, 1], [0.45, 0.72, 1], [-0.1, -0.72, -1], [0.62, -0.72, -1]]) {
    B.box([x - 0.21, 0.42, z - 0.2], [x + 0.21, 0.46, z + 0.2], C(0x8a5c36));
    B.box([x - 0.21, 0.46, z + s * 0.17], [x + 0.21, 0.94, z + s * 0.2], C(0x8a5c36));
    for (const dx of [-0.19, 0.15]) for (const dz of [-0.18, 0.14]) B.box([x + dx, 0, z + dz], [x + dx + 0.04, 0.42, z + dz + 0.04], C(0x5e3d24));
  }
  // the lasagne tray at Nan's end, plates, bread on a board
  B.box([-0.72, 0.76, -0.18], [-0.36, 0.83, 0.1], C(0x8a3426));
  B.box([-0.70, 0.83, -0.16], [-0.38, 0.845, 0.08], C(0xd8872f), { faces: '+y' });
  for (const [x, z] of [[-0.42, 0.27], [0.45, 0.27], [-0.1, -0.27], [0.62, -0.27]]) B.cyl(x, z, 0.76, 0.775, 0.1, 0.13, C(0xf4f2ea), { seg: 10 });
  B.box([0.02, 0.76, -0.14], [0.32, 0.785, 0.06], C(0xa06d3c));
  for (let i = 0; i < 4; i++) B.box([0.05 + i * 0.065, 0.785, -0.1], [0.1 + i * 0.065, 0.85, 0.02], C(0xd9a45c));
  // the front door (east wall) and a window with the night in it (north)
  B.box([x1 - 0.06, 0, -1.55], [x1, 2.15, -0.55], C(0x2f4c3c), { faces: '-x+z-z+y' });
  B.box([x1 - 0.1, 0.98, -0.72], [x1 - 0.06, 1.06, -0.66], C(0xc59a43));
  B.box([-0.9, 1.15, z0], [0.9, 2.15, z0 + 0.03], C(0xf0ead8), { faces: '+z' });
  B.box([-0.82, 1.22, z0 + 0.03], [0.82, 2.08, z0 + 0.04], C(0x8fb6d8), { faces: '+z', emit: true });
  B.box([-0.03, 1.2, z0 + 0.04], [0.03, 2.1, z0 + 0.05], C(0xf0ead8), { faces: '+z' });
  // curtains on a rod, a clock over the fridge, a crucifix over the door, family photos, the teapot's cups
  B.box([-1.2, 2.2, z0 + 0.06], [1.2, 2.24, z0 + 0.09], C(0x5a3b24));
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) { const x = s * (0.78 + i * 0.1); B.box([x - 0.055, 0.98, z0 + 0.04 + (i % 2) * 0.03], [x + 0.055, 2.2, z0 + 0.07 + (i % 2) * 0.03], C(i % 2 ? 0xb8433a : 0x9a342e)); }
  B.cyl(x0 + 0.05, 1.62, 2.02, 2.06, 0.2, 0.2, C(0x5a3b24), { seg: 12 });
  B.box([x0 + 0.02, 1.92, 1.42], [x0 + 0.05, 2.32, 1.82], C(0x5a3b24)); B.box([x0 + 0.05, 1.97, 1.47], [x0 + 0.06, 2.27, 1.77], C(0xf6f2e4), { emit: true });
  B.box([x0 + 0.062, 2.12, 1.61], [x0 + 0.068, 2.24, 1.63], C(0x141414), { emit: true }); B.box([x0 + 0.062, 2.11, 1.63], [x0 + 0.068, 2.13, 1.71], C(0x141414), { emit: true });
  B.box([x1 - 0.04, 2.24, -1.08], [x1, 2.62, -1.02], C(0x3a2314)); B.box([x1 - 0.04, 2.48, -1.17], [x1, 2.53, -0.93], C(0x3a2314));
  for (const [x, y, w, h2, tone] of [[-2.1, 1.5, 0.34, 0.44, 0xc9b08a], [-1.6, 1.65, 0.26, 0.32, 0xa9b4bd], [-1.2, 1.45, 0.3, 0.24, 0xbfa58c], [0.9, 1.6, 0.4, 0.3, 0xc2a98f]]) {
    B.box([x, y, z1 - 0.04], [x + w, y + h2, z1], C(0x5a3b24), { faces: '-z+x-x+y-y' });
    B.box([x + 0.04, y + 0.04, z1 - 0.05], [x + w - 0.04, y + h2 - 0.04, z1 - 0.04], C(tone), { faces: '-z' });
    B.cyl(x + w / 2, z1 - 0.055, y + h2 * 0.45, y + h2 * 0.7, 0.05, 0.04, C(0x4a3426), { seg: 8 });
  }
  for (const [x, z] of [[-0.62, 0.3], [0.2, 0.3], [0.3, -0.32]]) { B.cyl(x, z, 0.76, 0.84, 0.035, 0.042, C(0xf1efe8), { seg: 8 }); B.cyl(x, z, 0.835, 0.842, 0.036, 0.036, C(0x8a5a2a), { seg: 8 }); }
  // the light over the table
  B.box([-0.02, 2.35, 0.08], [0.02, h, 0.12], C(0x222222));
  B.cyl(0, 0.1, 2.2, 2.37, 0.22, 0.07, C(0xd1782f), { seg: 10, emit: true });

  const g = new THREE.Group();
  g.name = 'NansKitchen';
  g.add(mesh(B));
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.22), new THREE.MeshBasicNodeMaterial({ map: signTexture('BLESS THIS KITCHEN', { fg: '#5a2a1a', bg: '#efe2c0', w: 768, h: 180 }) }));
  sign.position.set(1.7, 1.8, z0 + 0.02);
  g.add(sign);
  return g;
}

/** The loose board with Brayden's swag on it (swings up on its far edge: rotation.x), and what's under it */
export function buildBoard() {
  const B = makeBuilder([{ x: 0, y: 2, z: 0, c: [1, 0.85, 0.6], i: 0.8, r: 4 }], [0.35, 0.3, 0.28], [], false, { x0: -3, x1: 3, z0: -3, z1: 3, y: 0, h: 3 });
  for (let i = 0; i < 4; i++) B.box([-0.45, -0.02, i * 0.175], [0.45, 0.015, i * 0.175 + 0.165], C(0x8a5f38));
  B.box([-0.43, 0.015, 0.06], [0.43, 0.1, 0.62], C(0x3f5a8a)); // the swag
  B.box([-0.4, 0.1, 0.45], [0.0, 0.17, 0.62], C(0xe7e2d4)); // the pillow
  const lid = new THREE.Group();
  lid.add(mesh(B));
  const M = makeBuilder([{ x: 0, y: 1, z: 0, c: [1, 0.85, 0.6], i: 1, r: 3 }], [0.45, 0.4, 0.35], [], false, { x0: -2, x1: 2, z0: -2, z1: 2, y: -0.4, h: 2 });
  for (let i = 0; i < 6; i++) for (let k = 0; k < 4; k++) for (let j = 0; j < 4; j++) {
    const x = -0.4 + i * 0.135, z = -0.29 + k * 0.15, y = -0.36 + j * 0.07;
    M.box([x, y, z], [x + 0.12, y + 0.06, z + 0.12], C(j % 2 ? 0x4f9a63 : 0x458a58), { step: 0.2, faces: '+x-x+y+z-z' });
    if (j === 3) M.box([x + 0.045, y + 0.06, z - 0.002], [x + 0.075, y + 0.063, z + 0.122], C(0xe7e2cf), { step: 0.2, faces: '+y' });
  }
  return { lid, cash: mesh(M) };
}

/** Nan's front: a narrow terrace face with the door open on a hall, a window and an iron-lace verandah. Faces +z, its door at x 0 */
export function buildNanFront() {
  const B = makeBuilder([{ x: 0, y: 2.6, z: 1, c: [1, 0.8, 0.5], i: 0.8, r: 4 }], [0.55, 0.52, 0.5], [], false, { x0: -4, x1: 4, z0: -2, z1: 3, y: 0, h: 4 });
  const BRICK = C(0x9a5540), TRIM = C(0xe8dcc0), IRON = C(0x1d2b24);
  const brick = (x, y) => { const v = 0.85 + ((Math.floor(y / 0.12) * 7 + Math.floor(x / 0.25) * 3) % 5) * 0.06; return [BRICK[0] * v, BRICK[1] * v, BRICK[2] * v]; };
  for (const [ax, bx, ay, by] of [[-2.3, -1.9, 0, 3.4], [-0.6, 0.0, 0, 3.4], [-1.9, -0.6, 0, 0.9], [-1.9, -0.6, 2.2, 3.4], [1.0, 1.5, 0, 3.4], [0.0, 1.0, 2.25, 3.4]]) B.box([ax, ay, -0.25], [bx, by, 0], brick, { step: 0.12, faces: '+z+x-x+y' });
  B.box([0, 0, -1.2], [1.0, 2.25, -1.15], C(0x3a2416), { faces: '+z' }); // the hall behind the door
  B.box([0, 0, -1.2], [0.02, 2.25, -0.25], C(0xc9a96a), { faces: '+x' });
  B.box([0.98, 0, -1.2], [1.0, 2.25, -0.25], C(0xc9a96a), { faces: '-x' });
  B.box([0.02, 0, -1.2], [0.98, 0.03, 0], C(0x6b4a2e), { faces: '+y' });
  B.box([-1.9, 0.9, -0.18], [-0.6, 2.2, -0.14], C(0xffd98a), { faces: '+z', emit: true });
  B.box([-1.29, 0.9, -0.14], [-1.21, 2.2, -0.11], TRIM);
  for (const y of [0.86, 2.2]) B.box([-2.0, y, -0.05], [-0.5, y + 0.08, 0.06], TRIM);
  B.box([-2.35, 3.4, -0.3], [1.55, 3.55, 0.1], TRIM);
  B.box([-2.3, 2.75, 0], [1.5, 2.82, 0.85], C(0x55666a)); // verandah
  for (const x of [-2.25, 1.42]) B.box([x, 0, 0.78], [x + 0.06, 2.75, 0.84], IRON);
  for (let x = -2.2; x < 1.4; x += 0.2) { B.box([x, 2.55, 0.8], [x + 0.03, 2.75, 0.82], IRON); B.box([x, 2.55, 0.8], [x + 0.2, 2.58, 0.82], IRON); }
  const g = new THREE.Group();
  g.name = 'NanFront';
  g.add(mesh(B));
  const num = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.2), new THREE.MeshBasicNodeMaterial({ map: signTexture('47', { fg: '#f2e6c4', bg: '#14251c', w: 192, h: 128 }) }));
  num.position.set(1.22, 1.8, 0.01);
  g.add(num);
  return g;
}
