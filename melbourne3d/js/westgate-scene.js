// "Little G": the job's opening scene, stuck in peak hour on the West Gate Freeway (js/missions.js, scene: 'westgate').
//
// Little G (a white bloke with black curly hair, vaping) drives, the player rides beside him. Lines, voices, captions and Skip are the job system's;
// this module is what is seen: a jam of cars, a truck and a speed gantry on a real stretch of the freeway (js/freeways.js, the
// viaduct coming into Southbank), the concrete verge on the driver's side littered with dead vapes, a cabin built to be filmed from
// inside, the vape and its cloud, and one shot (SHOTS) for each line. Their car stands still, so nothing in it can jitter; the other
// lanes creep past. Everything is built the first time (prepare()) and hidden when the scene is over.
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const WAY_START = { x: -2168.9, z: 463.7 }; // the way it is on: found by its first point
const S0 = 190;             // m along it to the car
const WHEEL = { x: -0.4, y: 1.09, z: 0.33 }; // (near enough to be held with a bent elbow)
const LEDGE_Y = 0.74, WALL_Y = 2.9;
const G = 'cut_Little G', YOU = 'cut_You'; // (the names people.js knows a speaker by)
const KINDS = ['comodo', 'barrina', 'territorial', 'strainger', 'clubbie'];
const PAINT = [0xf2f3f3, 0xf2f3f3, 0xb9bdc1, 0x8a8f94, 0x2b2d30, 0x17181a, 0x8d1f1f, 0xb9bdc1, 0x24406b, 0xd8d3c4, 0xf2f3f3];
const VAPES = [0xe0b63c, 0xe0b63c, 0xd9a93a, 0xc4975c, 0xb88950, 0xa98554, 0xc99a5a, 0xc99a5a, 0xb88950, 0x3f7fd0, 0xd8467c, 0x3d9c6a, 0x2b2b2e, 0xe8e2d0];
const FAR_PARTS = new Set(['Body', 'Glass', 'Trim', 'TailLens', 'TailLight', 'Tyre', 'Under']);

// what is seen on each line of the job's `cut`: the shot, what Little G's vape hand does, and the least time the line is held (s)
const SHOTS = [
  { shot: 'wide', hold: 5 }, { shot: 'dash', drag: 1, hold: 3.4 }, { shot: 'g' }, { shot: 'you', cloud: 1 },
  { shot: 'g', show: 1 }, { shot: 'you', drag: 1, hold: 2.4 }, { shot: 'dash' }, { shot: 'g' }, { shot: 'you', drag: 1, hold: 2.4 },
  { shot: 'back' }, { shot: 'g', show: 1 }, { shot: 'throw', hold: 4.2 }, { shot: 'you' }, { shot: 'verge', hold: 5.5 },
  { shot: 'dash' }, { shot: 'g' }, { shot: 'back', hold: 3 }
];

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const smooth = (k) => { k = clamp01(k); return k * k * (3 - 2 * k); };
const std = (color, roughness = 0.85, o = {}) => new THREE.MeshStandardNodeMaterial({ color, roughness, ...o });

export function createWestgateScene({ scene, cast, cameraSystem, freeways, highwayTraffic, lightingSystem, selectTime, castIds }) {
  let root = null, ready = null, on = false, prevTime = null, clock = 0;
  let steering = null;
  let hero = null, vape = null, shared = [], lanes = [], truck = null, path = null, hw = 6.5;
  const puffs = [];
  const eye = new THREE.Vector3(), look = new THREE.Vector3(), tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();
  const rnd = (() => { let s = 7; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; })();

  // ---- the road: a point s m along the way, `lat` m to the right of its middle ------------------------------------------
  function buildPath() {
    const way = freeways.ways.reduce((b, w) => { const p = w.S[0], d = Math.hypot(p.x - WAY_START.x, p.z - WAY_START.z); return !b || d < b.d ? { w, d } : b; }, null).w;
    hw = way.hw;
    const S = way.S, cum = [0];
    for (let i = 1; i < S.length; i++) cum.push(cum[i - 1] + Math.hypot(S[i].x - S[i - 1].x, S[i].z - S[i - 1].z));
    path = (s, lat = 0, y = 0) => {
      s = Math.max(0, Math.min(cum[cum.length - 1] - 0.01, s));
      let i = 0;
      while (i < S.length - 2 && cum[i + 1] <= s) i++;
      const a = S[i], b = S[i + 1], L = cum[i + 1] - cum[i] || 1, k = (s - cum[i]) / L, dx = (b.x - a.x) / L, dz = (b.z - a.z) / L;
      const nx = a.nx + (b.nx - a.nx) * k, nz = a.nz + (b.nz - a.nz) * k;
      return { x: a.x + (b.x - a.x) * k + nx * lat, y: a.y + (b.y - a.y) * k + y, z: a.z + (b.z - a.z) * k + nz * lat, h: Math.atan2(dx, dz), pitch: -Math.atan2(b.y - a.y, L) };
    };
    path.end = cum[cum.length - 1];
  }

  // ---- the concrete: a low barrier, the verge behind it and a high wall ----------------------------------------------------
  function concreteTexture() {
    const c = document.createElement('canvas');
    c.width = c.height = 512;
    const g = c.getContext('2d');
    g.fillStyle = '#c9baa2';
    g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 5200; i++) { const v = rnd(); g.fillStyle = `rgba(${v > 0.5 ? '255,246,228' : '84,70,52'},${0.03 + rnd() * 0.09})`; const r = 0.5 + rnd() * 2.4; g.fillRect(rnd() * 512, rnd() * 512, r, r); }
    for (let i = 0; i < 13; i++) { const x = rnd() * 512, w = 6 + rnd() * 26, h = 80 + rnd() * 330, l = g.createLinearGradient(0, 0, 0, h); l.addColorStop(0, 'rgba(70,58,42,.1)'); l.addColorStop(1, 'rgba(70,58,42,0)'); g.fillStyle = l; g.fillRect(x, 0, w, h); }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  }
  function buildVerge() {
    const L = hw - 3.3, R = hw - 0.5;
    const prof = [[L, 0], [L + 0.05, 0.12], [L + 0.2, 0.36], [L + 0.27, 0.93], [L + 0.43, 0.93], [L + 0.46, LEDGE_Y], [R, LEDGE_Y], [R + 0.02, 1.35], [R + 0.06, 1.38], [R + 0.08, WALL_Y], [R + 0.36, WALL_Y], [R + 0.36, 0]];
    const pos = [], uv = [], idx = [], from = S0 - 70, to = Math.min(path.end - 2, S0 + 190);
    let along = 0;
    for (let j = 0; j + 1 < prof.length; j++) {
      const [a, ya] = prof[j], [b, yb] = prof[j + 1], w = Math.hypot(b - a, yb - ya), base = pos.length / 3;
      let n = 0;
      for (let s = from; s <= to; s += 3, n++) {
        for (const [o, y, v] of [[a, ya, along], [b, yb, along + w]]) { const p = path(s, o, y); pos.push(p.x, p.y, p.z); uv.push(s / 4, -v / 4); }
        if (n) { const k = base + n * 2; idx.push(k - 2, k, k - 1, k - 1, k, k + 1); }
      }
      along += w;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, std(0xffffff, 0.95, { map: concreteTexture(), side: THREE.DoubleSide }));
    m.receiveShadow = m.castShadow = true;
    root.add(m);
    // the joints between the wall's panels and the barrier's, and the white edge line
    const seam = std(0x5f5444, 1), joints = [];
    for (let s = from + 2; s < to; s += 7) joints.push([s, R + 0.06, (WALL_Y + LEDGE_Y) / 2, 0.06, WALL_Y - LEDGE_Y], [s, L + 0.24, 0.66, 0.1, 0.54]);
    const J = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 0.025), seam, joints.length), o = new THREE.Object3D();
    joints.forEach(([s, lat, y, w, h], i) => { const p = path(s, lat, y); o.position.set(p.x, p.y, p.z); o.rotation.set(0, p.h, 0); o.scale.set(w, h, 1); o.updateMatrix(); J.setMatrixAt(i, o.matrix); });
    J.frustumCulled = false;
    const line = new THREE.InstancedMesh(new THREE.BoxGeometry(0.14, 0.012, 3.02), std(0xeeeeea, 0.8), Math.ceil((to - from) / 3));
    for (let i = 0; i < line.count; i++) { const p = path(from + i * 3 + 1.5, L - 0.22, 0.035); o.position.set(p.x, p.y, p.z); o.rotation.set(p.pitch, p.h, 0); o.scale.set(1, 1, 1); o.updateMatrix(); line.setMatrixAt(i, o.matrix); }
    line.frustumCulled = false;
    root.add(J, line);
    // the dead vapes: thick on the verge beside and ahead of the car, thinning out, with a few that missed
    const N = 520, body = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.016, 0.075, 3, 8).rotateX(Math.PI / 2), std(0xffffff, 0.45), N);
    const tip = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.0095, 0.0135, 0.03, 8).rotateX(Math.PI / 2).translate(0, 0, 0.066), std(0x1b1b1d, 0.5), N);
    const col = new THREE.Color();
    for (let i = 0; i < N; i++) {
      const miss = rnd() < 0.05, d = -6 + Math.pow(rnd(), 1.5) * 42;
      const lat = miss ? L - 0.05 - rnd() * 0.5 : L + 0.55 + (R - L - 0.65) * (0.5 + (rnd() + rnd() - 1) * 0.5), p = path(S0 + d, lat, (miss ? 0.03 : LEDGE_Y) + 0.017);
      o.position.set(p.x, p.y, p.z); o.rotation.set(0, rnd() * 6.283, 0); o.scale.setScalar(1.15 + rnd() * 0.35); o.updateMatrix();
      body.setMatrixAt(i, o.matrix); tip.setMatrixAt(i, o.matrix);
      body.setColorAt(i, col.setHex(VAPES[Math.floor(rnd() * VAPES.length)]).multiplyScalar(0.7 + rnd() * 0.35));
    }
    for (const q of [body, tip]) { q.frustumCulled = false; q.castShadow = true; root.add(q); }
  }

  // ---- the jam -------------------------------------------------------------------------------------------------------------
  const gltf = new GLTFLoader();
  const template = (id) => gltf.loadAsync(new URL(`../../models/custom/${id}.json`, import.meta.url).href).then((g) => { g.scene.updateMatrixWorld(true); return g.scene; });
  function instanced(tpl, count, far) {
    const matrix = new THREE.InstancedBufferAttribute(new Float32Array(count * 16), 16);
    matrix.setUsage(THREE.DynamicDrawUsage);
    const out = { matrix, bodies: [] };
    tpl.traverse((m) => {
      if (!m.isMesh || far && !FAR_PARTS.has(m.material.name)) return;
      const paint = m.material.name === 'Body', mat = paint ? m.material.clone() : m.material;
      if (paint) mat.color.set(0xffffff);
      const im = new THREE.InstancedMesh(m.geometry.clone().applyMatrix4(m.matrixWorld), mat, count);
      im.instanceMatrix = matrix;
      im.frustumCulled = false;
      im.castShadow = paint;
      im.receiveShadow = true;
      if (paint) out.bodies.push(im);
      root.add(im);
    });
    return out;
  }
  function buildJam(tpls) {
    const cars = [], c0 = hw - 4.85;
    lanes = [{ lat: c0, v: 0, off: 0 }, { lat: c0 - 3.35, v: 0.5, off: 0 }, { lat: c0 - 6.6, v: 0.8, off: 0 }];
    lanes.forEach((l, li) => {
      if (l.lat < -hw + 1) return;
      for (let d = -62 + li * 2.3; d < 150; d += 6.6 + rnd() * 1.5) {
        if (li === 0 && Math.abs(d) < 6.4) continue; // (theirs)
        if (li === 1 && d > 10 && d < 31) continue; // (the truck)
        cars.push({ li, d, kind: Math.floor(rnd() * tpls.length), far: d > 32 || d < -20, paint: PAINT[Math.floor(rnd() * PAINT.length)], j: (rnd() - 0.5) * 0.35 });
      }
    });
    shared = [];
    tpls.forEach((tpl, kind) => { for (const far of [false, true]) {
      const list = cars.filter((c) => c.kind === kind && c.far === far);
      if (!list.length) continue;
      const inst = instanced(tpl, list.length, far), col = new THREE.Color();
      list.forEach((c, i) => { for (const b of inst.bodies) b.setColorAt(i, col.setHex(c.paint)); });
      shared.push({ inst, list });
    } });
    // the truck ahead in the next lane: a white box trailer with dark doors' frames
    truck = new THREE.Group();
    const add = (w, h, d, x, y, z, mat) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.castShadow = true; truck.add(m); };
    const white = std(0xe9e6de, 0.6), brown = std(0x6d3b30, 0.7), dark = std(0x1c1d20, 0.8), red = std(0xc01414, 0.4, { emissive: 0xff1a10, emissiveIntensity: 1.6 });
    add(2.5, 2.9, 12, 0, 2.75, 0, white); add(2.54, 0.16, 0.1, 0, 4.16, -6, brown); add(0.12, 2.9, 0.1, 1.2, 2.75, -6.02, brown); add(0.12, 2.9, 0.1, -1.2, 2.75, -6.02, brown);
    add(0.05, 2.8, 0.06, 0, 2.75, -6.03, brown); for (const x of [-0.75, -0.45, 0.45, 0.75]) add(0.045, 2.7, 0.05, x, 2.75, -6.05, std(0x9a9a98, 0.4));
    add(2.3, 0.35, 11.5, 0, 1.12, 0, dark); add(2.4, 0.16, 0.12, 0, 0.62, -5.95, dark); for (const x of [-0.95, 0.95]) add(0.34, 0.14, 0.05, x, 0.95, -6, red);
    for (const z of [-4.6, -3.3, 4.2]) for (const x of [-1, 1]) { const w = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.45, 20).rotateZ(Math.PI / 2), dark); w.position.set(x, 0.5, z); truck.add(w); }
    root.add(truck);
    // the gantry: a dark beam over the lanes, a 60 in a red ring for each
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = '#0c0c0d'; g.fillRect(0, 0, 128, 128); g.strokeStyle = '#ff2618'; g.lineWidth = 13; g.beginPath(); g.arc(64, 64, 49, 0, 7); g.stroke();
    g.fillStyle = '#fff4dc'; g.font = '900 54px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('60', 64, 67);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const sign = new THREE.MeshBasicNodeMaterial({ map: tex }), p = path(S0 + 52), gan = new THREE.Group(), steel = std(0x4b5054, 0.6);
    const put = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); gan.add(m); return m; };
    put(new THREE.BoxGeometry(hw * 2 + 1.4, 0.7, 0.6), steel, 0, 6.6, 0);
    for (const x of [-1, 1]) put(new THREE.BoxGeometry(0.4, 6.6, 0.4), steel, x * (hw + 0.45), 3.3, 0);
    for (const l of lanes) { put(new THREE.BoxGeometry(1.2, 1.2, 0.2), std(0x111214), -l.lat, 6.6, -0.4); put(new THREE.PlaneGeometry(1.1, 1.1), sign, -l.lat, 6.6, -0.51).rotation.y = Math.PI; }
    gan.position.set(p.x, p.y, p.z); gan.rotation.y = p.h;
    root.add(gan);
  }
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ'), _one = new THREE.Vector3(1, 1, 1);
  function placeJam(dt) {
    for (const [i, l] of lanes.entries()) if (l.v) l.off += dt * l.v * (0.5 + 0.5 * Math.sin(clock * 0.45 + i * 2)) * 2; // (stop and go)
    for (const { inst, list } of shared) {
      list.forEach((c, i) => {
        const l = lanes[c.li], p = path(S0 + c.d + l.off, l.lat + c.j);
        _m.compose(tmp.set(p.x, p.y + 0.02, p.z), _q.setFromEuler(_e.set(p.pitch, p.h, 0)), _one).toArray(inst.matrix.array, i * 16);
      });
      inst.matrix.needsUpdate = true;
    }
    const p = path(S0 + 21 + lanes[1].off, lanes[1].lat);
    truck.position.set(p.x, p.y, p.z);
    truck.rotation.set(p.pitch, p.h, 0, 'YXZ');
  }

  // ---- their car: the four-wheel drive with its windows down and a cabin to film in (x: + is the left, the passenger's side) -----
  // the model's own steering wheel (part of a trim mesh) goes: the cabin has its own
  function dropWheel(m) {
    const g = m.geometry, P = g.attributes.position, I = g.index;
    if (!I) return;
    const inside = (i) => { tmp.fromBufferAttribute(P, i).applyMatrix4(m.matrixWorld); return Math.abs(tmp.x) < 0.72 && tmp.y > 0.95 && tmp.y < 1.72 && tmp.z > -1.6 && tmp.z < 0.95 && !(Math.abs(tmp.x) > 0.68 && tmp.y > 1.6); };
    const keep = [];
    for (let i = 0; i < I.count; i += 3) { const a = I.getX(i), b = I.getX(i + 1), c = I.getX(i + 2); if (!(inside(a) && inside(b) && inside(c))) keep.push(a, b, c); }
    if (keep.length < I.count) { m.geometry = g.clone(); m.geometry.setIndex(keep); }
  }
  function buildHero(tpl) {
    hero = new THREE.Group();
    hero.rotation.order = 'YXZ';
    const body = tpl.clone(true), drop = [];
    body.traverse((m) => {
      if (!m.isMesh) return;
      m.castShadow = m.receiveShadow = true;
      if (m.material.name === 'Glass' || m.material.name === 'Interior') drop.push(m);
      if (m.material.name !== 'Tyre' && m.material.name !== 'Body') dropWheel(m);
    });
    for (const m of drop) m.visible = false;
    hero.add(body);
    const trim = std(0x26282b, 0.9), soft = std(0x35373b, 0.95), seat = std(0x3d3f45, 0.95), lining = std(0xb9b4a8, 1), chrome = std(0x9ba0a5, 0.35, { metalness: 0.7 });
    const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.receiveShadow = true; hero.add(m); return m; };
    const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
    const pad = (w, h, d, r = 0.05) => { const s = new THREE.Shape(), a = w / 2 - r, b = h / 2 - r; s.absarc(a, b, r, 0, Math.PI / 2); s.absarc(-a, b, r, Math.PI / 2, Math.PI); s.absarc(-a, -b, r, Math.PI, Math.PI * 1.5); s.absarc(a, -b, r, Math.PI * 1.5, Math.PI * 2);
      return new THREE.ExtrudeGeometry(s, { depth: d - 0.04, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 2, curveSegments: 6 }).translate(0, 0, -d / 2 + 0.02); };
    add(box(1.7, 0.05, 3.2), trim, 0, 0.52, -0.3); // floor
    add(box(1.56, 0.03, 2.6), lining, 0, 1.765, -0.75); // roof lining
    add(pad(1.66, 0.3, 0.42, 0.09), soft, 0, 1.03, 0.92); // dashboard
    add(pad(0.5, 0.2, 0.05, 0.03), std(0x0a0c10, 0.25), 0, 1.14, 0.69); // its screen, with a map on
    add(box(0.42, 0.14, 0.01), new THREE.MeshBasicNodeMaterial({ color: 0x173a52 }), 0, 1.14, 0.655);
    add(box(0.03, 0.12, 0.012), new THREE.MeshBasicNodeMaterial({ color: 0xff3b2a }), 0.02, 1.14, 0.652);
    add(pad(0.46, 0.13, 0.2, 0.06), soft, -0.4, 1.19, 0.8); // the binnacle
    add(box(0.26, 0.3, 0.9), trim, 0, 0.74, 0.2); // console
    for (const x of [-0.8, 0.8]) { // doors (cards, arm rests, sills) and the pillars either side of the open windows
      add(box(0.09, 0.62, 2.7), soft, x, 0.83, -0.35); add(box(0.13, 0.05, 2.7), trim, x, 1.14, -0.35); add(box(0.12, 0.05, 0.6), trim, x * 0.9, 0.98, 0.1);
      add(box(0.06, 0.88, 0.09), lining, x * 0.985, 1.46, 0.72, -0.76, 0, x * 0.13); add(box(0.06, 0.64, 0.13), lining, x * 0.99, 1.45, -0.48, 0, 0, x * 0.13); add(box(0.06, 0.64, 0.13), lining, x * 0.99, 1.45, -1.55, 0, 0, x * 0.13);
    }
    for (const x of [-0.4, 0.4]) {
      add(pad(0.52, 0.17, 0.52, 0.07), seat, x, 0.68, 0.0); add(pad(0.5, 0.66, 0.15, 0.09), seat, x, 1.02, -0.36, -0.2); add(pad(0.27, 0.19, 0.1, 0.06), seat, x, 1.47, -0.45, -0.14);
      for (const q of [-0.05, 0.05]) add(new THREE.CylinderGeometry(0.008, 0.008, 0.14, 6), chrome, x + q, 1.35, -0.43);
    }
    add(pad(1.5, 0.2, 0.5, 0.08), seat, 0, 0.7, -1.15); add(pad(1.5, 0.58, 0.16, 0.09), seat, 0, 1.02, -1.5, -0.2);
    hero.userData.mirror = [add(pad(0.24, 0.065, 0.03, 0.03), trim, 0, 1.68, 0.42), add(box(0.21, 0.045, 0.004), std(0xaebac4, 0.1, { metalness: 0.9 }), 0, 1.68, 0.402)]; // the mirror
    const wheel = steering = new THREE.Group();
    wheel.add(new THREE.Mesh(new THREE.TorusGeometry(0.185, 0.016, 10, 36), trim), new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 0.04, 16).rotateX(Math.PI / 2), trim));
    for (const a of [0, Math.PI, -Math.PI / 2]) { const s = new THREE.Mesh(box(0.15, 0.03, 0.015), trim); s.position.set(Math.cos(a) * 0.1, Math.sin(a) * 0.1, 0); s.rotation.z = a; wheel.add(s); }
    wheel.position.set(WHEEL.x, WHEEL.y, WHEEL.z); wheel.rotation.x = 0.42;
    hero.add(wheel);
    add(new THREE.CylinderGeometry(0.035, 0.05, 0.3, 12).rotateX(Math.PI / 2), trim, WHEEL.x, WHEEL.y - 0.07, WHEEL.z + 0.16, 0.42); // its column
    const p = path(S0, hw - 4.85, 0.02);
    hero.position.set(p.x, p.y, p.z); hero.rotation.set(p.pitch, p.h, 0);
    root.add(hero);
    hero.updateMatrixWorld(true);
    hero.userData.h = p.h;
    // the vape: a squat bright bar with a dark mouthpiece and a light
    vape = new THREE.Group();
    vape.add(new THREE.Mesh(new THREE.CapsuleGeometry(0.0145, 0.066, 4, 12), std(0xe0b63c, 0.35)));
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.0125, 0.026, 10), std(0x17171a, 0.4)); m.position.y = 0.058; vape.add(m);
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.004, 8, 6), new THREE.MeshBasicNodeMaterial({ color: 0x59d0ff })); led.position.set(0, -0.02, 0.0145); vape.add(led);
    vape.userData.led = led;
    root.add(vape);
  }

  // ---- the cloud -----------------------------------------------------------------------------------------------------------
  function buildPuffs() {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d');
    for (let i = 0; i < 22; i++) { const a = rnd() * 6.28, r = rnd() * 26, x = 64 + Math.cos(a) * r, y = 64 + Math.sin(a) * r, q = 16 + rnd() * 20, l = g.createRadialGradient(x, y, 0, x, y, q); l.addColorStop(0, 'rgba(255,255,255,.2)'); l.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = l; g.fillRect(0, 0, 128, 128); }
    const map = new THREE.CanvasTexture(c), geo = new THREE.PlaneGeometry(1, 1);
    for (let i = 0; i < 26; i++) {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicNodeMaterial({ map, color: 0xe8ecf0, transparent: true, depthWrite: false, opacity: 0 }));
      m.visible = false; m.renderOrder = 12; m.frustumCulled = false;
      root.add(m);
      puffs.push({ m, t: 9, life: 1, p: new THREE.Vector3(), v: new THREE.Vector3(), spin: 0 });
    }
  }
  let puffNext = 0, puffT = 0;
  function puff(x, y, z, vx, vy, vz, size = 1) { // (in the car's space)
    const q = puffs[puffNext++ % puffs.length];
    q.t = 0; q.life = 1.7 + Math.random() * 1.1; q.size = size; q.p.set(x, y, z); q.v.set(vx + (Math.random() - 0.5) * 0.12, vy + (Math.random() - 0.5) * 0.1, vz + (Math.random() - 0.5) * 0.12); q.spin = Math.random() * 6;
  }
  function stepPuffs(dt, cam) {
    for (const q of puffs) {
      q.t += dt;
      const k = q.t / q.life;
      if (k >= 1) { q.m.visible = false; continue; }
      q.v.multiplyScalar(Math.exp(-1.6 * dt)); q.v.y += 0.05 * dt; q.v.x -= 0.1 * dt; // (it drifts out of his window)
      q.p.addScaledVector(q.v, dt);
      q.m.visible = true;
      q.m.position.copy(hero.localToWorld(tmp.copy(q.p)));
      q.m.quaternion.copy(cam.quaternion); q.m.rotateZ(q.spin + q.t * 0.3);
      q.m.scale.setScalar((0.06 + 0.34 * Math.sqrt(k)) * q.size);
      q.m.material.opacity = 0.62 * Math.min(1, k * 8) * (1 - k) ** 1.3;
    }
  }

  /** Load and build everything (once); resolves when it can be filmed */
  function prepare() {
    cast.preload([castIds.G, cast.playerModel]);
    return ready ||= Promise.all(KINDS.map(template)).then((tpls) => {
      root = new THREE.Group();
      root.name = 'WestgateScene';
      root.visible = false;
      scene.add(root);
      buildPath(); buildVerge(); buildJam(tpls); buildHero(tpls[2]); buildPuffs();
    }).catch((e) => { ready = null; throw e; });
  }
  const ok = () => !!root && !!hero;
  function begin() {
    if (!ok() || on) return;
    on = true; clock = 0; lineK = -1; lineT = 0; thrown = 0;
    for (const l of lanes) l.off = 0;
    for (const q of puffs) q.t = 9;
    prevTime = lightingSystem?.activePresetId ?? null;
    selectTime?.('golden');
    root.visible = true;
    placeJam(0);
  }
  function end() {
    if (!on) return;
    on = false;
    root.visible = false;
    for (const k of [G, YOU]) { cast.setHand?.(k, 'right', null); cast.setHand?.(k, 'left', null); cast.setLips?.(k, null); cast.setSpeaking(k, false); cast.setActor(k, null, null); }
    cast.setConversation?.(null);
    if (highwayTraffic?.group) highwayTraffic.group.visible = true;
    if (prevTime && prevTime !== 'golden') selectTime?.(prevTime);
  }

  // ---- one frame of line k -------------------------------------------------------------------------------------------------
  let lineK = -1, lineT = 0, thrown = 0;
  const you = { talk: 0, wave: 0 };
  const from = new THREE.Vector3();
  const world = (x, y, z, o = new THREE.Vector3()) => hero.localToWorld(o.set(x, y, z));
  // where their hips go: on the seats (js/people.js pose.hips)
  const HIPS = { [G]: [-0.4, 0.74, -0.16], [YOU]: [0.4, 0.74, -0.16] };
  /** Where a head is, in the car's space */
  function headOf(key, fallbackX) {
    let b = null;
    cast.actor(key)?.root.traverse((o) => { if (!b && o.isBone && /(^|_)Head$/.test(o.name)) b = o; });
    return b ? hero.worldToLocal(b.getWorldPosition(new THREE.Vector3())) : new THREE.Vector3(fallbackX, 1.4, -0.08);
  }
  /** The shot for line k (js/missions.js applyCamera): poses everything and moves the camera. line = [who, text] */
  function camera(k, line, dt, talk = null) {
    if (!on) begin();
    if (!on) return false;
    dt = Math.min(dt, 0.1);
    clock += dt;
    if (k !== lineK) { lineK = k; lineT = 0; }
    lineT += dt;
    const t = lineT, sh = SHOTS[k] || SHOTS[SHOTS.length - 1], who = line[0], gTalks = who !== 'You';
    if (highwayTraffic?.group) highwayTraffic.group.visible = false;
    placeJam(dt);
    // the two of them
    const h = hero.userData.h;
    const gs = world(...HIPS[G]), ys = world(...HIPS[YOU]);
    const gHead = headOf(G, -0.4), yHead = headOf(YOU, 0.4), mouth = tmp2.set(gHead.x - 0.02, gHead.y + 0.045, gHead.z + 0.135);
    // his vape hand (the right, by the window): on the sill, up to the mouth and back, held up to look at, or out of the window
    const rest = new THREE.Vector3(-0.53, 1.13 + Math.sin(clock * 1.3) * 0.006, 0.2), hand = rest.clone();
    let drag = 0, show = 0, outside0 = 0, held = !thrown && k <= 11;
    // his real lips, in the car's space (last frame's: they hardly move)
    if (cast.mouthAt?.(G, tmp)) mouth.copy(hero.worldToLocal(tmp));
    if (thrown) hand.set(-0.54, 1.06, 0.18);
    let blow = 0;
    if (sh.drag) {
      drag = smooth((t - 0.1) / 0.6) * (1 - smooth((t - 1.65) / 0.65));
      blow = smooth((t - 1.95) / 0.2) * (1 - smooth((t - 3) / 0.3));
      if (t > 2.05 && t < 3.0 && (puffT -= dt) <= 0) { puffT = 0.055; puff(mouth.x, mouth.y, mouth.z + 0.02, 0.1, -0.02, 0.62); }
    }
    if (sh.cloud && t < 0.9 && (puffT -= dt) <= 0) { puffT = 0.09; puff(-0.05, 1.42, 0.25, 0.5, 0.02, 0.0, 1.25); } // (it reaches the passenger)
    if (sh.show) { show = smooth((t - 0.2) / 0.5) * (1 - smooth((t - 3) / 0.6)); hand.lerp(new THREE.Vector3(-0.5, 1.33, 0.34), show); }
    const R0 = 1.3; // the throw: s into the line he lets go
    if (sh.shot === 'throw') {
      const back = smooth(t / 0.45), out = smooth((t - 0.6) / 0.55), home = smooth((t - 2.2) / 0.8);
      show = back * (1 - out); outside0 = out * (1 - home);
      hand.lerp(new THREE.Vector3(-0.5, 1.36, 0.22), back).lerp(new THREE.Vector3(-1.12, 1.42, 0.34), out).lerp(new THREE.Vector3(-0.54, 1.06, 0.18), home);
    }
    // the hand is turned as well as placed: the fingers' way, the palm's way, and which way the vape points (in the car's space: x to
    // their left, z ahead), at rest, held up, out of the window, and at his lips, where the mouthpiece itself goes to the mouth
    const F = new THREE.Vector3(0.3, 0.12, 0.95), P = new THREE.Vector3(0.95, -0.2, -0.25), A = new THREE.Vector3(0.25, 0.95, -0.15);
    const turn = (f, p, a, w) => { if (w > 0) { F.lerp(f, w); P.lerp(p, w); A.lerp(a, w); } };
    turn(new THREE.Vector3(0.45, 0.8, 0.35), new THREE.Vector3(0.75, -0.3, -0.5), new THREE.Vector3(-0.1, 0.9, -0.4), show);
    turn(new THREE.Vector3(-0.95, 0.3, 0.1), new THREE.Vector3(0.05, -0.3, 0.9), new THREE.Vector3(0.1, 0.95, 0.1), outside0);
    turn(new THREE.Vector3(0.5, 0.75, 0.3), new THREE.Vector3(0.8, -0.35, -0.3), new THREE.Vector3(0.12, 0.42, -0.9), drag);
    const lip = smooth((drag - 0.35) / 0.65); // (from holding the bar to steering its tip)
    if (drag > 0) hand.lerp(mouth.clone().add(new THREE.Vector3(-0.03, -0.035, 0.09)), Math.min(1, drag * 1.3)).lerp(mouth.clone().add(new THREE.Vector3(0, 0, 0.004)), lip);
    const dir = (v) => v.clone().transformDirection(hero.matrixWorld);
    const gw = hero.localToWorld(hand.clone());
    // the other hand round the rim at ten to: the thumb up along it, the fingers over the far side
    const steer = 0.11 * Math.sin(clock * 0.75) + 0.05 * Math.sin(clock * 1.9 + 1); // (crawling: small corrections, and the elbow gives with them)
    steering.rotation.z = steer;
    const ra = 0.3 + steer, tilt = 0.42, cr = Math.cos(ra), sr = Math.sin(ra), ct = Math.cos(tilt), st = Math.sin(tilt);
    const lw = world(WHEEL.x + 0.185 * cr, WHEEL.y + 0.185 * sr * ct, WHEEL.z + 0.185 * sr * st);
    const inw = new THREE.Vector3(-cr, -sr * ct, -sr * st), ahead = new THREE.Vector3(0, -st, ct);
    const lF = ahead.clone().multiplyScalar(0.85).addScaledVector(inw, -0.4), lP = inw.clone().multiplyScalar(0.85).addScaledVector(ahead, 0.5);
    const letGo = sh.shot === 'throw' && t > R0 - 0.03;
    cast.setHand?.(G, 'right', held && !letGo ? 'vape' : letGo && t < R0 + 0.7 ? 'open' : null, held && !letGo ? { prop: vape, grip: -0.012, blend: 0.2 } : { blend: letGo ? 0.06 : 0.3 });
    cast.setHand?.(G, 'left', 'wheel');
    // his lips: parted for it, closed on it, then blowing the cloud out
    const on1 = smooth((drag - 0.9) / 0.1), near1 = smooth((drag - 0.45) / 0.4) * (1 - on1);
    cast.setLips?.(G, drag > 0.4 || blow > 0.01 ? { jaw: 0.3 * near1 + 0.12 * on1 + 0.22 * blow, round: 0.35 * near1 + 0.55 * on1 + 0.75 * blow, close: 0.15 * on1, w: Math.max(smooth((drag - 0.4) / 0.2), blow) } : null);
    cast.setActor(G, castIds.G, { x: gs.x, y: gs.y, z: gs.z, hips: true, upright: 0.05, heading: h, reach: [{ x: gw.x, y: gw.y, z: gw.z, w: 1, left: false, f: dir(F), p: dir(P), along: dir(A), grip: 'pinch', pole: dir(new THREE.Vector3(0.08 - 0.35 * outside0, -1, 0.05)), up: (0.071 + 0.012) * lip }, { x: lw.x, y: lw.y, z: lw.z, w: 1, left: true, f: dir(lF), p: dir(lP), grip: 'fist' }] }, gTalks ? 'sit_talk' : 'sit_listen');
    // the passenger's hands: on his thighs, clear of the door on his left, lifting off them a little as he talks; waving the cloud off
    // takes the right one. All of it eased (the clips' own hands went into the door, and jumped as one clip gave way to the next)
    const ease = (v, to, sec) => v + (to - v) * (1 - Math.exp(-dt / sec));
    you.talk = ease(you.talk, gTalks ? 0 : 1, 0.35);
    you.wave = ease(you.wave, sh.cloud && t > 0.15 && t < 2.1 ? 1 : 0, 0.22);
    const lift = you.talk * (0.5 + 0.5 * Math.sin(clock * 1.7)), lift2 = you.talk * (0.5 + 0.5 * Math.sin(clock * 1.25 + 2)), br = Math.sin(clock * 1.2) * 0.003;
    const yr = new THREE.Vector3(0.29, 0.93 + br + 0.1 * lift, 0.1 + 0.05 * lift).lerp(new THREE.Vector3(0.2 + Math.sin(clock * 4.2) * 0.055, 1.34, 0.22), you.wave);
    const yl = new THREE.Vector3(0.53, 0.93 + br + 0.055 * lift2, 0.09 + 0.03 * lift2), up = lift * 0.5;
    const yReach = [
      { p0: yr, left: false, f: new THREE.Vector3(0.12, -0.2 + up + 1.1 * you.wave, 1), p: new THREE.Vector3(0.25 * up, -1 + 0.8 * you.wave, -0.15 + 1.1 * you.wave), pole: new THREE.Vector3(-0.3, -1, -0.35) },
      { p0: yl, left: true, f: new THREE.Vector3(-0.12, -0.2 + lift2 * 0.3, 1), p: new THREE.Vector3(-0.15 * lift2, -1, -0.15), pole: new THREE.Vector3(0.12, -1, -0.35) }
    ].map((q) => { const w = hero.localToWorld(q.p0.clone()); return { x: w.x, y: w.y, z: w.z, w: 1, left: q.left, f: dir(q.f.normalize()), p: dir(q.p.normalize()), pole: dir(q.pole.normalize()) }; });
    cast.setActor(YOU, cast.playerModel, { x: ys.x, y: ys.y, z: ys.z, hips: true, upright: 0.03, heading: h, reach: yReach }, !gTalks ? 'sit_talk' : 'sit_listen');
    cast.setSpeaking(G, gTalks); cast.setSpeaking(YOU, !gTalks);
    if (talk) cast.setConversation?.(talk);
    // the vape: in his hand, in the air, or on the verge with the others
    vape.userData.led.visible = drag > 0.8;
    const landS = 2.3, land = path(S0 + landS, hw - 2.2, LEDGE_Y + 0.016);
    if (sh.shot === 'throw' && t > R0) {
      if (!thrown) { thrown = 1; from.copy(vape.position); }
      const u = (t - R0) / 0.62, b = clamp01((u - 1) / 0.5); // (one arc, then a small hop and a roll)
      const x = smooth(Math.min(1, u) * 0.5 + (u >= 1 ? 0.5 : 0)), f = Math.min(1, u);
      vape.position.set(from.x + (land.x - from.x) * f, from.y + (land.y - from.y) * f * f + Math.sin(f * Math.PI) * 0.22 + (u > 1 ? Math.sin(b * Math.PI) * 0.09 : 0), from.z + (land.z - from.z) * f);
      vape.rotation.set(b >= 1 ? Math.PI / 2 : Math.PI / 2 + (1 - f) * 11 + (1 - b) * 4, h + 0.9, x * 0);
    } else if (thrown || k > 11) {
      thrown = 1;
      vape.position.set(land.x, land.y, land.z); vape.rotation.set(Math.PI / 2, h + 0.9, 0);
    } // (in his fingers until then: js/hand-poses.js puts it there each frame)
    if (!held || letGo) vape.visible = true;
    // the camera, in the car's space
    const cam = cameraSystem.camera, push = Math.min(1, t / 9), sway = Math.sin(clock * 0.8) * 0.004;
    let fov = 40, outside = false;
    for (const m of hero.userData.mirror) m.visible = sh.shot === 'back';
    if (sh.shot === 'wide') { eye.set(3.4 - push * 0.8, 4.3 - push * 0.5, -10.5 + push * 2.2); look.set(-0.7, 1.9, 10); fov = 50; outside = true; }
    else if (sh.shot === 'dash') { eye.set(0.02 + sway, 1.47, 1.12 - push * 0.08); look.set(0, 1.27, -0.3); fov = 66; }
    else if (sh.shot === 'g') { eye.set(0.2 + sway, 1.45, 0.78 - push * 0.07); look.set(gHead.x, gHead.y + 0.02, gHead.z + 0.03); fov = 42; }
    else if (sh.shot === 'you') { eye.set(-0.24 + sway, 1.45, 0.78 - push * 0.07); look.set(yHead.x, yHead.y + 0.02, yHead.z + 0.03); fov = 42; }
    else if (sh.shot === 'back') { eye.set(0.02 + sway, 1.5, -0.74 + push * 0.06); look.set(-0.08, 1.36, 3); fov = 68; }
    else if (sh.shot === 'verge') { eye.set(-0.98, 1.72, 1.4 + push * 0.7); look.set(-2.75, 1.0, 9); fov = 58; outside = true; } // (the photo: the verge, the wall, the truck, the gantry)
    else if (t < R0 + 0.12) { eye.set(0.34, 1.5, 0.2); look.set(-1.1, 1.36, 0.36); fov = 52; }
    else { const p = path(S0 + landS + 1.15, hw - 1.75, LEDGE_Y + 0.3); eye.copy(hero.worldToLocal(new THREE.Vector3(p.x, p.y, p.z))); look.copy(hero.worldToLocal(tmp.copy(vape.position))); look.lerp(new THREE.Vector3(-1.2, 1.15, 0.6), 0.25); fov = 48; outside = true; }
    hero.localToWorld(eye); hero.localToWorld(look);
    cameraSystem.currentPos.copy(eye); cameraSystem.currentLookAt.copy(look);
    cam.position.copy(eye); cam.lookAt(look);
    cam.fov = fov; cam.near = outside ? 0.12 : 0.05; // (js/cameras.js sets its own again every frame)
    cam.updateProjectionMatrix(); cam.updateMatrixWorld();
    stepPuffs(dt, cam);
    return true;
  }
  return { prepare, begin, end, camera, hold: (k) => SHOTS[k]?.hold || 0, get on() { return on; }, get ok() { return ok(); }, debug: () => ({ hero: hero?.position.toArray(), lineK, lineT, thrown, vape: vape?.position.toArray(), g: cast.actor(G)?.group.visible, you: cast.actor(YOU)?.group.visible }) };
}
