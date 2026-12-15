// The Ford Mustang GT-R from Skyline Run (the owner's expressway game, mirrored in skyline/), as one of the player's cars.
// Model: "Ford Mustang GT-R" by blakebella, CC BY-SA 4.0 (https://sketchfab.com/3d-models/ford-mustang-gt-r-09680acc97da4d8eba10a2aa62e08312),
// as adapted for Skyline Run (geometry reduction, axles split out). Assets in assets/skyline/mustang/.
//
// Ported from skyline/src/car.js (createMustang). The file layout is the same:
//  - model.json: a list of { id, wheel, tex, nv, ni }, one per mesh. `id` is the material id, `wheel` 0 for the body or
//    1..4 for a wheel, `tex` whether <id>.png is its label texture, nv / ni the vertex and index counts.
//  - model.bin: for each entry in turn, nv x 8 floats (position, normal, uv, interleaved), then ni uint32 indices.
// Changes from Skyline Run: its GLSL ShaderMaterial (lit by the expressway's own lamps and sky cube) is replaced by three's
// node materials (WebGPU and WebGL2) lit by the city: the `params` table's colour, `coat` as clearcoat and `rough` as
// roughness. Meshes are merged by material (one draw per material for the body, one per material per wheel). The model
// faces -z in Skyline Run; here it sits in a group turned round so it faces +z like every other car in the game.
// The exhaust, vapour and brake-glow effects of Skyline Run are left out.
//
// Usage (js/main.js does this):
//   import { buildMustang, MUSTANG } from './skyline-mustang.js';
//   gameplay.addCar({ ...MUSTANG, load: () => buildMustang({ night: lightingSystem.uNightFactor }) });
// The returned root's userData.drive({ brake, reverse }) lights the brake and reversing lamps (gameplay.js calls it each
// frame while the car is driven). Not thread-safe (main thread only, like all scene code).
import * as THREE from 'three/webgpu';
import { uniform, vec3, float, positionLocal, step, texture, uv } from 'three/tsl';

const BASE = new URL('../assets/skyline/mustang/', import.meta.url).href;

/** The car's entry for gameplay.addCar (handling in js/vehicle-specs.js under the same id) */
export const MUSTANG = {
  id: 'skyline-mustang',
  name: 'Ford Mustang GT-R',
  wheelbase: 2.72,
  line: 'The Mustang GT-R from Skyline Run. Space to throw it sideways.'
};

// Per material id: [r, g, b, coat, rough] (linear colour), from Skyline Run's car.js
const PARAMS = {
  10: [.006, .006, .007, .74, .009], 2: [.14, .13, .12, .21, .27],
  14: [.004, .009, .012, .73, .019], 13: [.002, .004, .005, .117, .074],
  7: [.32, .34, .39, .043, .67], 8: [.034, .028, .024, .028, .71], 1: [.026, .027, .028, .05, .69],
  16: [.34, .023, .002, .37, .20], 17: [.024, .014, .008, .093, .44], 19: [.32, .32, .33, .29, .16],
  21: [.156, .147, .14, .49, .17], 22: [.019, .022, .024, .16, .52], 23: [.064, .064, .066, .2, .3],
  24: [.018, .017, .017, .112, .44], 26: [.006, .008, .009, .18, .37], 27: [1, .003, .008, .18, .13],
  28: [.73, .715, .692, .48, .137], 29: [.23, .217, .2, .26, .39], 30: [.24, .215, .201, .51, .22],
  31: [.129, .006, .002, .28, .201], 32: [.246, .225, .187, .49, .14], 33: [.48, .48, .49, .034, .69]
};
const DEFAULT = [.73, .73, .73, .118, .271];
const GLASS = new Set([13, 14]);
const TAIL = 27, HEAD = 34, LAMP_CLUSTER = 9, BRAKE_DISC = 29;

// Wheel centres (model space, -z forward) and the spin axes measured from the four tyres (they are cambered).
// Index = layout `wheel` - 1: front left, rear left, front right, rear right (left = +x in the model's own frame).
const WHEELS = [0, 1, 2, 3].map((i) => {
  const front = i % 2 === 0, sign = i < 2 ? 1 : -1;
  return {
    front, sign,
    pos: new THREE.Vector3(sign * (front ? 0.891 : 0.919), front ? 0.318 : 0.317, front ? -1.43642 : 1.28396),
    axis: new THREE.Vector3(1, sign * (front ? 0.0539 : 0.0524), 0).normalize()
  };
});

let cache = null;

/**
 * Loads and builds the Mustang (once; later calls return the same promise).
 * @param {{ night?: object }} opts night: a TSL float uniform 0 (day) .. 1 (night) that turns the lamps on
 * @returns {Promise<{ root: THREE.Group, wheels: object }>} root faces +z with the tyres on y = 0; `wheels` is keyed
 *   'wheel-front-left' etc.; each entry's rotation.x spins the wheel and rotation.y (front ones) steers it, the way
 *   gameplay.js drives the wheels of the player's cars.
 * @example const { root, wheels } = await buildMustang({ night: lightingSystem.uNightFactor }); scene.add(root);
 */
export function buildMustang(opts = {}) {
  if (!cache) cache = build(opts);
  return cache;
}

async function build({ night = null } = {}) {
  const [layout, buffer] = await Promise.all([
    fetch(BASE + 'model.json').then((r) => { if (!r.ok) throw new Error('Mustang: missing model.json'); return r.json(); }),
    fetch(BASE + 'model.bin').then((r) => { if (!r.ok) throw new Error('Mustang: missing model.bin'); return r.arrayBuffer(); })
  ]);
  const uBrake = uniform(0), uReverse = uniform(0);
  const uNight = night || uniform(0);

  // Gather each mesh's slices of the buffer, grouped by (wheel, material id)
  const groups = new Map();
  let offset = 0;
  for (const e of layout) {
    const verts = new Float32Array(buffer, offset, e.nv * 8); offset += e.nv * 32;
    const index = new Uint32Array(buffer, offset, e.ni); offset += e.ni * 4;
    const key = e.wheel + ':' + e.id;
    if (!groups.has(key)) groups.set(key, { id: e.id, wheel: e.wheel, tex: e.tex, parts: [] });
    groups.get(key).parts.push({ verts, index });
  }

  // Materials (one per id), label textures loaded alongside
  const loader = new THREE.TextureLoader();
  const ids = [...new Set(layout.map((e) => e.id))];
  const texIds = new Set(layout.filter((e) => e.tex).map((e) => e.id));
  const maps = new Map(await Promise.all([...texIds].map(async (id) => {
    const t = await loader.loadAsync(BASE + id + '.png');
    t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
    return [id, t];
  })));
  const mats = new Map(ids.map((id) => [id, material(id, maps.get(id), { uBrake, uReverse, uNight })]));

  // The model, turned to face +z
  const root = new THREE.Group();
  root.name = 'SkylineMustang';
  const model = new THREE.Group();
  model.rotation.y = Math.PI;
  root.add(model);
  const pivots = WHEELS.map((w) => {
    const pivot = new THREE.Group(), spin = new THREE.Group();
    pivot.position.copy(w.pos);
    pivot.add(spin);
    model.add(pivot);
    return { ...w, pivot, spin };
  });
  for (const g of groups.values()) {
    const mesh = new THREE.Mesh(merge(g.parts, g.wheel ? pivots[g.wheel - 1].pos : null), mats.get(g.id));
    mesh.name = `Mustang ${g.id}${g.wheel ? ' wheel ' + g.wheel : ''}`;
    mesh.castShadow = !GLASS.has(g.id);
    mesh.receiveShadow = true;
    if (GLASS.has(g.id)) mesh.renderOrder = 1;
    (g.wheel ? pivots[g.wheel - 1].spin : model).add(mesh);
  }

  // gameplay.js sets rotation.x (spin, + rolling forward in the game's +z-forward frame) and rotation.y (steer) on
  // these. In the turned-round model, rolling forward is a turn the other way about the wheel's own (cambered) axle.
  const wheels = {};
  const keyOf = (w) => `wheel-${w.front ? 'front' : 'back'}-${w.sign > 0 ? 'right' : 'left'}`; // (model +x is the car's right once turned)
  for (const w of pivots) {
    let spinA = 0;
    w.pivot.rotation.order = 'YXZ';
    wheels[keyOf(w)] = {
      rotation: {
        get x() { return spinA; },
        set x(v) { spinA = v; w.spin.quaternion.setFromAxisAngle(w.axis, -v); },
        get y() { return w.pivot.rotation.y; },
        set y(v) { w.pivot.rotation.y = v; }
      }
    };
  }
  /** Lamps from the car's state: { brake: 0..1, reverse: 0..1 } */
  root.userData.drive = ({ brake = 0, reverse = 0 } = {}) => { uBrake.value = brake; uReverse.value = reverse; };
  return { root, wheels };
}

/** One material id's node material: paint and trim with clearcoat, glass, label maps, lamps */
function material(id, map, { uBrake, uNight }) {
  const [r, g, b, coat, rough] = PARAMS[id] || DEFAULT;
  const glass = GLASS.has(id);
  const physical = coat >= 0.2 || glass;
  const M = physical ? THREE.MeshPhysicalNodeMaterial : THREE.MeshStandardNodeMaterial;
  const m = new M({ name: 'Mustang_' + id, side: THREE.DoubleSide });
  m.color.setRGB(r, g, b); // (linear, as Skyline Run's shader used them)
  // Bright, glossy trim reads as metal (chrome, alloy); everything else is paint, plastic or rubber
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  m.metalness = !glass && lum > 0.12 && coat > 0.25 ? 0.85 : 0;
  m.roughness = glass ? 0.04 : Math.min(0.95, Math.max(0.08, coat > 0.3 ? 0.25 + rough : rough + 0.15));
  if (physical && !glass) { m.clearcoat = coat; m.clearcoatRoughness = Math.max(0.03, rough); }
  if (map) { m.map = map; m.alphaTest = 0.11; }
  if (glass) {
    m.transparent = true;
    m.opacity = id === 14 ? 0.5 : 0.7;
    m.depthWrite = false;
    m.clearcoat = 1; m.clearcoatRoughness = 0.02;
  }
  m.envMapIntensity = 1.35;
  // Lamps: Skyline Run lit them with its own `enabled` (headlights on) and `brake` uniforms; here night and braking
  if (id === TAIL) m.emissiveNode = vec3(1, 0.004, 0.011).mul(float(0.08).add(uNight.mul(1.6)).add(uBrake.mul(3.2)));
  else if (id === HEAD) m.emissiveNode = vec3(4, 4.2, 4.9).mul(uNight.mul(0.9).add(0.03));
  else if (id === LAMP_CLUSTER && map) {
    // the front lamp clusters (z < -1.95 in the model, the nose) glow at night
    const front = step(positionLocal.z, float(-1.95));
    m.emissiveNode = texture(map, uv()).rgb.mul(vec3(r, g, b)).mul(uNight.mul(front).mul(2));
  } else if (id === BRAKE_DISC) m.emissiveNode = vec3(1, 0.107, 0.009).mul(uBrake.mul(0.15));
  return m;
}

/** Concatenates interleaved [pos, normal, uv] slices into one indexed geometry, moved by -origin (a wheel's centre) */
function merge(parts, origin) {
  let nv = 0, ni = 0;
  for (const p of parts) { nv += p.verts.length / 8; ni += p.index.length; }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uvs = new Float32Array(nv * 2);
  const index = new Uint32Array(ni);
  const ox = origin ? origin.x : 0, oy = origin ? origin.y : 0, oz = origin ? origin.z : 0;
  let v = 0, k = 0;
  for (const p of parts) {
    const src = p.verts, count = src.length / 8;
    for (let i = 0; i < count; i++) {
      const s = i * 8, d = (v + i) * 3;
      pos[d] = src[s] - ox; pos[d + 1] = src[s + 1] - oy; pos[d + 2] = src[s + 2] - oz;
      nor[d] = src[s + 3]; nor[d + 1] = src[s + 4]; nor[d + 2] = src[s + 5];
      uvs[(v + i) * 2] = src[s + 6]; uvs[(v + i) * 2 + 1] = src[s + 7];
    }
    for (let i = 0; i < p.index.length; i++) index[k + i] = p.index[i] + v;
    v += count; k += p.index.length;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  g.computeBoundingSphere();
  return g;
}
