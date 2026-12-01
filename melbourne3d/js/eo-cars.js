// Drivable cars from Earth Online's first release (assets/vehicles/eo/*.glb, see assets/vehicles/eo/LICENSE and CREDITS.md):
//   Earth Online, https://github.com/duolahypercho/earthonline, commit 0e2aaaa, MIT License, Copyright (c) 2026 Duola
// Their "fleet-v3" LOD1 / LOD2 models (metres, +z forward, +x left, wheels at ground level, so scale 1 and no lift). They are
// US models: the steering wheel is on the left. Each wheel is a node `Wheel_FL` (steer, with the brake caliper) holding a
// `Wheel_FL_Spin` (disc, rim, tyre) that turns; gameplay.js drives a wheel entry by setting rotation.x (spin) and, for the
// 'wheel-front-*' ones, rotation.y (steer), so each entry here is a small proxy that splits the two onto the right nodes.
// Changes: MeshPhysicalMaterial (clearcoat, sheen, anisotropy) is flattened to MeshStandardMaterial (the cars are one
// player car at a time but the glTF has ~150 meshes); per-car paint; Victoria Police livery on the patrol sedan: white body,
// blue-and-white chequered (Sillitoe) band along both sides and "POLICE" on the doors, as in js/rcc-police.js.
// The GLBs load the first time a car is wanted (gameplay's CUSTOM_CARS `load`), not at start-up.
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { QUALITY } from './quality.js';

const BASE = new URL('../assets/vehicles/eo/', import.meta.url).href;
// ?eolod=1|2 forces a detail level; otherwise the Low tier takes the lighter LOD2 (about 6k triangles against 20k)
const LOD = (() => {
  const f = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('eolod') : null;
  return f === '1' || f === '2' ? Number(f) : QUALITY === 'low' ? 2 : 1;
})();

// handling: [top speed, acceleration, grip] for gameplay.js's drive(); wheelbase from the GLB's wheel nodes (FL.z - RL.z)
export const EO_CARS = [
  { id: 'eo-compactHatch', file: 'compactHatch', name: 'Compact hatch', paint: 0x1f5fbf, handling: [48, 6, 12], wheelbase: 2.56, line: 'A little hatch. Fits anywhere.' },
  { id: 'eo-sedan', file: 'sedan', name: 'Family sedan', paint: 0xb9bdc3, handling: [53, 6.3, 11.5], wheelbase: 2.82, line: 'A family sedan. Sensible.' },
  { id: 'eo-wagon', file: 'wagon', name: 'Station wagon', paint: 0x2d5a42, handling: [50, 5.8, 11], wheelbase: 2.79, line: 'The wagon. Room for the whole footy team.' },
  { id: 'eo-compactSuv', file: 'compactSuv', name: 'Compact SUV', paint: 0xe9e9e5, handling: [49, 5.6, 10.5], wheelbase: 2.68, line: 'A compact SUV. School-run special.' },
  { id: 'eo-pickup', file: 'pickup', name: 'Pickup ute', paint: 0xa8241b, handling: [46, 5.3, 9.5], wheelbase: 3.68, line: 'A ute. Tradie royalty.' },
  { id: 'eo-deliveryVan', file: 'deliveryVan', name: 'Delivery van', paint: 0xf0f0ee, handling: [40, 4.3, 8.5], wheelbase: 3.3, line: 'A delivery van. Not fast, but it carries.' },
  { id: 'eo-boxTruck', file: 'boxTruck', name: 'Box truck', paint: 0xe0a21b, handling: [34, 3.2, 7], wheelbase: 4.32, line: 'A box truck. Mind the clearance.' },
  { id: 'eo-patrolSedan', file: 'patrolSedan', name: 'Victoria Police patrol sedan', police: true, handling: [62, 7.8, 12.5], wheelbase: 3.05, line: 'A patrol car. Bold.' }
];

const stdCache = new Map();
/** MeshStandardMaterial from a glTF material (the loader makes MeshPhysicalMaterial for the clearcoat / sheen extensions) */
function flatten(m) {
  if (!m.isMeshPhysicalMaterial) return m;
  let s = stdCache.get(m);
  if (!s) {
    s = new THREE.MeshStandardMaterial({ name: m.name, color: m.color, metalness: m.metalness, roughness: m.roughness, emissive: m.emissive, emissiveIntensity: m.emissiveIntensity, transparent: m.transparent, opacity: m.opacity, side: m.side, depthWrite: m.depthWrite });
    stdCache.set(m, s);
  }
  return s;
}

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
/** Victoria Police livery for the patrol sedan: white paint, tartan band and lettering on both flanks */
function policeLivery(meshes, root, bounds) {
  for (const o of meshes) if (o.material.name === 'VehicleLiveryBodyBlack' || o.material.name === 'VehicleLiveryWhite') o.material.color.setHex(0xf2f4f6);
  const hw = bounds.hw + 0.004;
  const plane = (w, h, x, y, z, sx) => { const g = new THREE.PlaneGeometry(w, h); g.rotateY(sx * Math.PI / 2); g.translate(x, y, z); return g; };
  const tartan = canvasTex(256, 16, (g) => { for (let r = 0; r < 2; r++) for (let k = 0; k < 32; k++) { g.fillStyle = (k + r) % 2 ? '#ffffff' : '#12399c'; g.fillRect(k * 8, r * 8, 8, 8); } });
  tartan.magFilter = THREE.NearestFilter;
  const lettering = canvasTex(256, 64, (g, w, h) => { g.clearRect(0, 0, w, h); g.fillStyle = '#12399c'; g.font = '900 52px Arial, Helvetica, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('POLICE', 128, 34, 240); });
  const decal = (geoms, map, extra) => {
    const m = new THREE.MeshStandardMaterial({ map, roughness: 0.4, metalness: 0.1, polygonOffset: true, polygonOffsetFactor: -2, ...extra });
    for (const [g, name] of geoms) { const mesh = new THREE.Mesh(g, m); mesh.name = name; root.add(mesh); }
  };
  const bz = bounds.bandZ, bandLen = bz[1] - bz[0], zc = (bz[0] + bz[1]) / 2;
  decal([[plane(bandLen, 0.15, hw, bounds.bandY, zc, 1), 'check-band-L'], [plane(bandLen, 0.15, -hw, bounds.bandY, zc, -1), 'check-band-R']], tartan);
  decal([[plane(0.8, 0.2, hw, bounds.textY, bounds.textZ, 1), 'POLICE-L'], [plane(0.8, 0.2, -hw, bounds.textY, bounds.textZ, -1), 'POLICE-R']], lettering, { transparent: true, alphaTest: 0.4 });
}
// where the livery sits on the patrol sedan's flanks (metres; half-width of the doors, band z span, heights)
const POLICE_FIT = { hw: 0.93, bandZ: [-0.95, 1.05], bandY: 0.62, textY: 0.42, textZ: -0.15 };


/** Replace position/normal attributes stored as quantized integers (KHR_mesh_quantization) with plain floats */
function floatAttributes(g) {
  for (const name of ['position', 'normal']) {
    const at = g.attributes[name];
    if (!at || (at.array instanceof Float32Array && !at.isInterleavedBufferAttribute)) continue;
    const f = new Float32Array(at.count * at.itemSize);
    for (let i = 0; i < at.count; i++) for (let c = 0; c < at.itemSize; c++) f[i * at.itemSize + c] = at.getComponent(i, c);
    g.setAttribute(name, new THREE.BufferAttribute(f, at.itemSize));
  }
}
/** Merge every mesh outside the wheel nodes into one mesh per material (a car is a handful of draw calls, not ~150) */
function mergeByMaterial(root) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const groups = new Map(), gone = [];
  root.traverse((o) => {
    if (!o.isMesh) return;
    for (let a = o.parent; a; a = a.parent) if (/^Wheel_(FL|FR|RL|RR)(_Spin)?$/.test(a.name)) return;
    let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    floatAttributes(g); // (meshopt-quantized: Int16/Int8 normalized, which applyMatrix4 would clamp to the unit box)
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
    const only = new THREE.BufferGeometry();
    only.setAttribute('position', g.attributes.position);
    if (g.attributes.normal) only.setAttribute('normal', g.attributes.normal); else { g.computeVertexNormals(); only.setAttribute('normal', g.attributes.normal); }
    if (!groups.has(o.material)) groups.set(o.material, []);
    groups.get(o.material).push(only);
    gone.push(o);
  });
  for (const o of gone) o.removeFromParent();
  const out = [];
  for (const [m, list] of groups) {
    const mesh = new THREE.Mesh(mergeGeometries(list), m);
    mesh.name = 'merged-' + m.name; mesh.castShadow = m.name !== 'VehicleGlass' && m.name !== 'VehicleGlassTint'; mesh.receiveShadow = true;
    mesh.renderOrder = m.transparent ? 1 : 0;
    root.add(mesh); out.push(mesh);
  }
  return out;
}
/** The roof bar's red and blue flash in police.js's rhythm (0.8 s alternation, 12 Hz strobe), driven by the draw */
function flashBar(meshes) {
  const red = meshes.find((m) => m.material.name === 'VehicleEmergencyRed'), blue = meshes.find((m) => m.material.name === 'VehicleEmergencyBlue');
  if (!red || !blue) return;
  const tick = () => {
    const t = performance.now() / 1000, ph = (t * 1.25) % 1, strobe = (t * 12) % 1 < 0.5;
    red.material.emissiveIntensity = ph < 0.5 && strobe ? 5 : 0.08;
    blue.material.emissiveIntensity = ph >= 0.5 && strobe ? 6 : 0.08;
  };
  red.onBeforeRender = tick;
}

const cache = new Map();
/** { root, wheels } for gameplay.addCar's `load` */
export function loadEoCar(def) {
  if (cache.has(def.id)) return cache.get(def.id);
  const p = (async () => {
    const { gltfLoader } = await import('./gltf-loaders.js');
    const gltf = await gltfLoader.loadAsync(`${BASE}${def.file}-lod${LOD}.glb`);
    const root = gltf.scene;
    root.name = 'EoCar_' + def.id;
    const flat = new Map();
    root.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = o.material.name !== 'VehicleGlass' && o.material.name !== 'VehicleGlassTint';
      o.receiveShadow = true;
      const key = o.material;
      if (!flat.has(key)) { const m = flatten(key).clone(); flat.set(key, m); }
      o.material = flat.get(key);
      if (def.paint !== undefined && (o.material.name === 'VehiclePaint')) o.material.color.setHex(def.paint);
    });
    const merged = mergeByMaterial(root);
    if (def.police) { policeLivery(merged, root, POLICE_FIT); flashBar(merged); }
    // wheels: the steer node (Wheel_FL) and the spin node under it
    const wheels = {};
    for (const [key, id] of [['wheel-front-left', 'FL'], ['wheel-front-right', 'FR'], ['wheel-back-left', 'RL'], ['wheel-back-right', 'RR']]) {
      const steer = root.getObjectByName('Wheel_' + id), spin = root.getObjectByName(`Wheel_${id}_Spin`);
      if (!steer || !spin) continue;
      spin.rotation.order = 'XYZ';
      steer.rotation.order = 'YXZ';
      wheels[key] = { rotation: { set x(v) { spin.rotation.x = v; }, get x() { return spin.rotation.x; }, set y(v) { steer.rotation.y = v; }, get y() { return steer.rotation.y; } } };
    }
    return { root, wheels };
  })();
  cache.set(def.id, p);
  return p;
}
