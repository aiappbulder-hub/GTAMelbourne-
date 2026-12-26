// js/yacht.js: Vince's motor yacht (story mission 5, "The Yacht"), about 30 m, white over navy, alongside the Victoria
// Harbour quay west of Harbour Esplanade, bow north, with NONNA'S SHARE on the stern. A gangway runs from the quay up to
// the rear deck. The hull bobs a little; the deck people stand on (and every collider) stays still. Built only when
// somebody is near or ensure() is called. Four draw calls: paintwork, glass, lamps, the name.
import * as THREE from 'three/webgpu';
import { ISLAND_BOUNDS } from './city-config.js';
import { terrainHeight } from './terrain.js';
import { Kit, solid, addColliders } from './place-kit.js';

const WL = ISLAND_BOUNDS.waterLevel;
const QUAY = -1812; // the quay's edge here
const X = -1817.8, Z = -560; // the hull's middle
const DECK = 0.8, GZ = Z + 9, FOOT = QUAY + 1.0, TOP = X + 3.55;
const BUILD_AT = 320, HIDE_AT = 700;

/** Named positions (also in js/story/places.js as YT_*). */
export const YACHT_SPOTS = {
  dockStart: { x: -1797, z: GZ, heading: -Math.PI / 2 },
  gangwayFoot: { x: FOOT + 0.6, z: GZ, heading: -Math.PI / 2 },
  gangwayTop: { x: TOP - 0.5, z: GZ, y: DECK, heading: -Math.PI / 2 },
  deck: { x: X, z: Z + 11, y: DECK, heading: 0 },
  waitingMan: { x: X - 1.6, z: Z + 7, y: DECK, heading: Math.PI / 2 },
  police: { x: -1797, z: GZ + 16, heading: Math.PI }
};

// the hull's plan: [z from the middle, half beam at the deck]
const PLAN = [[-15.5, 0.06], [-13, 1.25], [-9, 2.55], [-4, 3.35], [2, 3.6], [10, 3.6], [15, 3.25]];
const NAVY = 0x14244a, WHITE = 0xf1f3f4, TEAK = 0x9a6a3c, STEEL = 0xaab4bc, BOOT = 0x6c1f1c, CUSHION = 0xe9e2d0;

export function createYacht({ scene, controllerManager, night = null }) {
  const root = new THREE.Group(); root.name = 'Yacht';
  const colliders = [];
  let built = false, t = 0, glassMat, lampMat;

  /** The deck and the gangway, for people who are up there already (never a swimmer under them). */
  const ground = (x, z, mode, y) => {
    if (mode !== 'person' || x > FOOT || x < X - 3.6 || z < Z - 9 || z > Z + 15) return null;
    let h = null;
    if (x >= TOP - 0.05) {
      if (Math.abs(z - GZ) < 0.85) { const low = terrainHeight(FOOT, GZ) + 0.22; h = DECK + (low - DECK) * Math.min(1, Math.max(0, (x - TOP) / (FOOT - TOP))); }
    } else h = DECK;
    return h !== null && (y === undefined || y > h - 1.4) ? h : null;
  };
  (controllerManager.extraGround ||= []).unshift(ground);

  function build() {
    built = true;
    const P = new Kit(), G = new Kit(), L = new Kit();
    const paint = (x0, x1, y0, y1, z0, z1, c, skip) => P.box(X + x0, X + x1, y0, y1, Z + z0, Z + z1, c, skip);
    const glass = (x0, x1, y0, y1, z0, z1) => G.box(X + x0, X + x1, y0, y1, Z + z0, Z + z1, 0xffffff);
    const lamp = (x0, x1, y0, y1, z0, z1, c = 0xffd28a) => L.box(X + x0, X + x1, y0, y1, Z + z0, Z + z1, c, '');
    const v = (x, y, z) => [X + x, y, Z + z];

    // ---- hull: keel to waterline to sheer, in bands of colour ----------------------------------------------------------
    // [beam share, height, colour of the band above this line]; the bow rises
    const SEC = [[0, WL - 0.9, BOOT], [0.72, WL - 0.45, BOOT], [0.86, WL + 0.3, WHITE], [0.875, WL + 0.55, NAVY], [0.97, DECK - 1.35, WHITE], [0.975, DECK - 1.15, NAVY], [0.985, DECK - 0.45, WHITE], [1, DECK, null]];
    const rise = (z) => (z < -4 ? ((-4 - z) / 11.5) ** 2 * 0.9 : 0);
    const pt = (i, k, side) => { const [z, w] = PLAN[i], [s, y] = SEC[k]; return v(side * w * s, y + (k > 3 ? rise(z) * (k - 3) / 4 : 0), z + (k < 3 && i === 0 ? 1.6 : 0)); };
    for (let i = 0; i + 1 < PLAN.length; i++) {
      for (let k = 0; k + 1 < SEC.length; k++) {
        P.quad(pt(i + 1, k, 1), pt(i, k, 1), pt(i, k + 1, 1), pt(i + 1, k + 1, 1), SEC[k][2]);
        P.quad(pt(i, k, -1), pt(i + 1, k, -1), pt(i + 1, k + 1, -1), pt(i, k + 1, -1), SEC[k][2]);
      }
      P.quad(pt(i + 1, 7, -1), pt(i + 1, 7, 1), pt(i, 7, 1), pt(i, 7, -1), TEAK); // the deck
    }
    const last = PLAN.length - 1; // the transom
    for (let k = 0; k + 1 < SEC.length; k++) P.quad(pt(last, k, -1), pt(last, k, 1), pt(last, k + 1, 1), pt(last, k + 1, -1), SEC[k][2]);
    paint(-2.9, 2.9, WL + 0.15, WL + 0.45, 15, 16.3, TEAK, ''); // swim platform

    // ---- saloon and fly bridge: long raked fronts that narrow forward, one dark ribbon of glass round each ----------------
    // a house from the deck y0 to its roof y1: half width wf at the front, wa aft; the front leans back by `rake`
    const house = (wf, wa, y0, y1, zf, za, rake, g0, g1) => {
      const k = 0.88; // (the sides lean in a little)
      const at = (h, end, side) => { const y = y0 + (y1 - y0) * h, w = (end ? wa : wf) * (1 - (1 - k) * h); return v(side * w, y, end ? za - h * 0.25 : zf + rake * h); };
      P.quad(at(0, 0, 1), at(0, 0, -1), at(1, 0, -1), at(1, 0, 1), WHITE);
      P.quad(at(0, 1, -1), at(0, 1, 1), at(1, 1, 1), at(1, 1, -1), WHITE);
      P.quad(at(1, 0, -1), at(1, 1, -1), at(1, 1, 1), at(1, 0, 1), WHITE);
      for (const s2 of [-1, 1]) {
        if (s2 > 0) P.quad(at(0, 1, 1), at(0, 0, 1), at(1, 0, 1), at(1, 1, 1), WHITE); else P.quad(at(0, 0, -1), at(0, 1, -1), at(1, 1, -1), at(1, 0, -1), WHITE);
        // the glass, a hand's breadth proud of the side: its front edge follows the rake
        const q = (h, t) => { const a0 = at(h, 0, s2), a1 = at(h, 1, s2); return [a0[0] + (a1[0] - a0[0]) * t + s2 * 0.03, a0[1], a0[2] + (a1[2] - a0[2]) * t]; };
        G.quad(q(g0, 0.04), q(g0, 0.9), q(g1, 0.82), q(g1, 0.05), 0xffffff);
      }
      const f = (h, side) => { const p2 = at(h, 0, side); return [X + (p2[0] - X) * 0.93, p2[1], p2[2] - 0.04]; };
      G.quad(f(g0, 1), f(g0, -1), f(g1, -1), f(g1, 1), 0xffffff); // the windscreen
    };
    house(1.5, 2.7, DECK, DECK + 2.2, -10.5, 4.5, 3.6, 0.36, 0.82);
    paint(-2.75, 2.75, DECK + 2.2, DECK + 2.36, -5.5, 7.2, WHITE, ''); // the upper deck, reaching aft over the doors
    paint(-2.78, 2.78, DECK + 2.24, DECK + 2.32, -5.5, 7.22, NAVY, 'bt');
    house(1.1, 2.0, DECK + 2.36, DECK + 3.7, -5.5, 1.6, 2.8, 0.3, 0.78);
    // the hardtop on swept legs, and the mast raked aft
    for (const s2 of [-1.7, 1.7]) P.quad(v(s2, DECK + 2.36, 3.6), v(s2, DECK + 2.36, 4.5), v(s2, DECK + 4.0, 3.0), v(s2, DECK + 4.0, 2.4), WHITE);
    paint(-1.9, 1.9, DECK + 4.0, DECK + 4.12, -1.6, 3.4, WHITE, ''); paint(-1.6, 1.6, DECK + 4.12, DECK + 4.2, -1, 2.8, NAVY);
    P.quad(v(0, DECK + 4.2, 1.6), v(0, DECK + 4.2, 2.4), v(0, DECK + 5.7, 3.1), v(0, DECK + 5.7, 2.8), WHITE);
    paint(-0.9, 0.9, DECK + 4.95, DECK + 5.02, 2.35, 2.6, STEEL, '');
    lamp(-0.08, 0.08, DECK + 5.7, DECK + 5.82, 2.85, 3.05, 0xffffff);
    glass(-2.0, 2.0, DECK + 0.05, DECK + 2.0, 4.5, 4.53);
    for (const x of [-1, 0, 1]) paint(x - 0.03, x + 0.03, DECK, DECK + 2.05, 4.52, 4.56, STEEL);
    for (const s2 of [-1, 1]) for (let z = -6; z < 9; z += 2.6) glass(Math.min(s2 * 3.3, s2 * 3.56), Math.max(s2 * 3.3, s2 * 3.56), DECK - 2.3, DECK - 1.8, z, z + 1.4); // portholes
    // the navy bulwark sweeping back from the bow, with a white capping rail
    const sheer = [[-15.5, 0.06, 1.25], [-13, 1.25, 1.1], [-9, 2.55, 0.9], [-4, 3.35, 0.7], [2, 3.6, 0.45], [5, 3.6, 0.04]];
    for (let i = 0; i + 1 < sheer.length; i++) for (const s2 of [-1, 1]) {
      const [za, wa, ha] = sheer[i], [zb, wb, hb] = sheer[i + 1], ya = DECK + rise(za), yb = DECK + rise(zb);
      P.quad(v(s2 * wa, ya, za), v(s2 * wb, yb, zb), v(s2 * wb, DECK + hb + rise(zb), zb), v(s2 * wa, DECK + ha + rise(za), za), NAVY);
      P.quad(v(s2 * wa, DECK + ha + rise(za), za), v(s2 * wb, DECK + hb + rise(zb), zb), v(s2 * wb, DECK + hb + rise(zb) + 0.09, zb), v(s2 * wa, DECK + ha + rise(za) + 0.09, za), WHITE);
    }
    // warm lamps: under the overhang, along the deck edge, in the saloon doors' frame
    for (const x of [-2, 0, 2]) lamp(x - 0.18, x + 0.18, DECK + 2.24, DECK + 2.3, 5.4, 5.75);
    for (let z = 5.6; z <= 13; z += 2.4) for (const s of [-3.3, 3.3]) if (!(s > 0 && Math.abs(z - 9) < 1.6)) lamp(s - 0.07, s + 0.07, DECK + 0.02, DECK + 0.12, z - 0.07, z + 0.07);
    for (const x of [-2.15, 2.15]) lamp(x - 0.07, x + 0.07, DECK + 1.6, DECK + 1.95, 4.5, 4.6);
    for (const x of [-2.4, 2.4]) lamp(x - 0.25, x + 0.25, WL + 0.5, WL + 0.62, 15, 15.08, 0x7fc8ff);
    // the rear deck's furniture: a curved-back lounge and a table
    paint(-2.6, -0.4, DECK, DECK + 0.5, 13.2, 14.2, CUSHION); paint(-2.6, -0.4, DECK + 0.5, DECK + 1.0, 13.95, 14.2, CUSHION);
    paint(-1.9, -1.1, DECK + 0.6, DECK + 0.68, 12, 12.7, TEAK, ''); paint(-1.55, -1.45, DECK, DECK + 0.6, 12.3, 12.4, STEEL);

    // ---- rails (and what stops you walking off) ------------------------------------------------------------------------
    const rail = (ax, az, bx, bz, ay, by, gap) => {
      const L2 = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(L2 / 1.5));
      for (let i = 0; i <= n; i++) { const x = ax + (bx - ax) * i / n, z = az + (bz - az) * i / n, y = ay + (by - ay) * i / n; if (!gap?.(z)) paint(x - 0.025, x + 0.025, y, y + 1.0, z - 0.025, z + 0.025, STEEL); }
      const w = 0.035;
      if (Math.abs(bx - ax) < Math.abs(bz - az)) P.quad(v(ax - w, ay + 1.02, az), v(ax + w, ay + 1.02, az), v(bx + w, by + 1.02, bz), v(bx - w, by + 1.02, bz), STEEL), P.quad(v(ax, ay + 0.95, az), v(bx, by + 0.95, bz), v(bx, by + 1.05, bz), v(ax, ay + 1.05, az), STEEL);
      else P.quad(v(ax, ay + 0.95, az), v(bx, by + 0.95, bz), v(bx, by + 1.05, bz), v(ax, ay + 1.05, az), STEEL);
    };
    for (const s of [-1, 1]) {
      const gap = s > 0 ? (z) => Math.abs(z - 9) < 0.9 : null;
      const run = (a, b, za, zb, ha, hb) => rail(s * a, za, s * b, zb, DECK + ha, DECK + hb);
      if (gap) { run(3.5, 3.5, 5, 8.1, 0, 0); run(3.5, 3.5, 9.9, 10, 0, 0); } else run(3.5, 3.5, 5, 10, 0, 0);
      run(3.5, 3.15, 10, 14.9, 0, 0);
    }
    rail(-3.15, 14.9, 3.15, 14.9, DECK, DECK);
    const block = (x0, x1, z0, z1, h) => colliders.push(solid(X + x0, X + x1, Z + z0, Z + z1, DECK - 1, DECK + h, 'yacht'));
    block(-3.6, -3.4, -9, 15, 1.1); block(3.4, 3.6, -9, 8.15, 1.1); block(3.4, 3.6, 9.85, 15, 1.1);
    block(-3.6, 3.6, 14.8, 15.0, 1.1); block(-3.6, 3.6, -9.2, -9, 1.1);
    block(-2.6, 2.6, -8.5, 4.5, 4); block(-2.6, -0.4, 13.2, 14.2, 1); block(-1.9, -1.1, 12, 12.7, 0.7);

    // ---- the gangway ---------------------------------------------------------------------------------------------------
    const low = terrainHeight(FOOT, GZ) + 0.22;
    const g = (x, y, z) => [x, y, z];
    P.quad(g(TOP - 0.1, DECK + 0.01, GZ + 0.75), g(FOOT, low + 0.02, GZ + 0.75), g(FOOT, low + 0.02, GZ - 0.75), g(TOP - 0.1, DECK + 0.01, GZ - 0.75), 0xb9bfc4);
    for (let i = 1; i < 9; i++) { const k = i / 9, x = TOP + (FOOT - TOP) * k, y = DECK + (low - DECK) * k; P.box(x - 0.04, x + 0.04, y, y + 0.05, GZ - 0.7, GZ + 0.7, 0x565d63); }
    for (const s of [-0.8, 0.8]) {
      rail(TOP - X, GZ - Z + s, FOOT - X, GZ - Z + s, DECK, low);
      colliders.push(solid(TOP - 0.2, FOOT, GZ + s - 0.06, GZ + s + 0.06, low - 1, DECK + 1.1, 'yacht'));
    }
    // two bollards and the mooring lines
    for (const z of [-11, 13]) {
      P.prism(QUAY + 0.6, Z + z, 0.16, low - 0.25, low + 0.3, 6, 0x23272b);
      P.quad(g(QUAY + 0.6, low + 0.2, Z + z), g(X + 2.6, DECK - 0.3, Z + z * 0.82), g(X + 2.6, DECK - 0.24, Z + z * 0.82), g(QUAY + 0.6, low + 0.26, Z + z), 0xd8d2c0);
    }

    // ---- meshes --------------------------------------------------------------------------------------------------------
    const paintMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.05, side: THREE.DoubleSide });
    glassMat = new THREE.MeshStandardNodeMaterial({ color: 0x03060a, roughness: 0.3, metalness: 0.1, emissive: 0xffb45a, emissiveIntensity: 0, side: THREE.DoubleSide });
    lampMat = new THREE.MeshBasicNodeMaterial({ vertexColors: true });
    root.add(P.mesh(paintMat, 'Yacht-paint'), G.mesh(glassMat, 'Yacht-glass'), L.mesh(lampMat, 'Yacht-lamps'));
    // the name, on the transom and on the dock-side quarter
    const c = document.createElement('canvas'); c.width = 512; c.height = 64;
    const k = c.getContext('2d');
    k.fillStyle = '#14244a'; k.fillRect(0, 0, 512, 64);
    k.fillStyle = '#f3d999'; k.font = 'italic bold 46px Georgia, serif'; k.textAlign = 'center'; k.textBaseline = 'middle';
    k.fillText('NONNA\u2019S SHARE', 256, 34, 500);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const stern = new THREE.PlaneGeometry(5.2, 0.65).translate(X, DECK - 0.82, Z + 15.04);
    const quarter = new THREE.PlaneGeometry(4.6, 0.58).rotateY(Math.PI / 2 + Math.atan(0.35 / 5) * 1).translate(X + 3.46, DECK - 0.82, Z + 12.4);
    const both = new THREE.BufferGeometry();
    for (const n of ['position', 'normal', 'uv']) both.setAttribute(n, new THREE.Float32BufferAttribute([...stern.toNonIndexed().attributes[n].array, ...quarter.toNonIndexed().attributes[n].array], n === 'uv' ? 2 : 3));
    const name = new THREE.Mesh(both, new THREE.MeshBasicNodeMaterial({ map: tex, color: 0xdddddd }));
    name.name = 'Yacht-name';
    root.add(name);
    scene.add(root);
    addColliders(controllerManager, colliders);
  }

  const api = {
    spots: YACHT_SPOTS, deckHeight: DECK, group: root, groundHeight: ground,
    get built() { return built; },
    get colliders() { return colliders; },
    ensure() { if (!built) build(); return api; },
    update(dt, { pos, cam } = {}) {
      const d = Math.min(cam ? Math.hypot(cam.x - X, cam.z - Z) : Infinity, pos ? Math.hypot(pos.x - X, pos.z - Z) : Infinity);
      if (!built) { if (d > BUILD_AT) return; build(); }
      root.visible = d < HIDE_AT;
      if (!root.visible) return;
      t += dt;
      const bob = Math.sin(t * 0.9) * 0.035;
      for (const o of root.children) { o.position.y = bob; o.updateMatrix(); }
      const n = night ? night.value : 0;
      glassMat.emissiveIntensity = Math.max(0, n - 0.45) * 0.9;
      lampMat.color.setScalar(0.45 + 1.1 * n);
    }
  };
  return api;
}
