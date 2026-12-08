import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { LANDMARK_SITES } from './city-config.js';
import { terrainRange } from './terrain.js';

// Landmarks modelled with Forma (https://github.com/wrong-nebula/forma), in real metres: the scripts are in
// tools/forma/landmarks/*.forma and the models in assets/landmarks/forma/*.glb. Each stands on its OpenStreetMap site
// (js/melbourne-geodata.js `landmarks`); its collider is the site's real outline (or a box turned with the model), and
// buildings.js leaves out the surveyed building it replaces through that collider.
//
//  - Melbourne Star (Docklands): the stand, and the wheel on it, which turns (once round in about half an hour, as the real
//    one does).
//  - State Library Victoria: the sandstone block, the Swanston St portico and the reading room's dome.
//  - Melbourne Town Hall: the hall, the portico over the Swanston St footpath and the clock tower on Collins St.
//  - Southern Cross Station: the dune roof on its columns.
//  - St Patrick's Cathedral: nave, transepts, apse and the three spires.
//
// Forma works Z-up; its glTF export is Y-up (Forma's +y is the city's -z, north). yaw turns a model about its site.
const BASE = new URL('../assets/landmarks/forma/', import.meta.url).href;
const DEFS = [
  { id: 'star', site: 'Melbourne Star', file: 'melbourne-star-base', yaw: 0.6, box: [-27, 27, -13, 23], height: 122,
    spin: { file: 'melbourne-star-wheel', y: 63, period: 1800 } },
  { id: 'statelibrary', site: 'State Library Victoria', file: 'state-library', yaw: 0, ring: true, height: 50 },
  { id: 'townhall', site: 'Melbourne Town Hall', file: 'town-hall', yaw: 0, ring: true, height: 70 },
  { id: 'southerncross', site: 'Southern Cross Station', file: 'southern-cross', yaw: 0, ring: true, height: 24 },
  { id: 'stpatricks', site: "St Patrick's Cathedral", file: 'st-patricks', yaw: 0.418, ring: true, height: 106 }
];

const shadowed = (o) => o.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });

// the collider: the OSM outline (ring: [x, z, x, z, ...]), or a box in the model's own frame turned by yaw
function outline(def, s) {
  if (def.ring && s.ring) {
    const outer = [];
    for (let i = 0; i < s.ring.length; i += 2) outer.push({ x: s.ring[i], z: s.ring[i + 1] });
    return outer;
  }
  const [x0, x1, z0, z1] = def.box, c = Math.cos(def.yaw), sn = Math.sin(def.yaw);
  // a turn by yaw about y takes (x, z) to (x cos + z sin, -x sin + z cos)
  return [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].map(([x, z]) => ({ x: s.x + x * c + z * sn, z: s.z - x * sn + z * c }));
}

const wheels = []; // { w, rate }: the Star's wheel, turned by updateFormaLandmarks

/** Turns the Melbourne Star's wheel (main.js, each frame) */
export function updateFormaLandmarks(elapsed) {
  for (const { w, rate } of wheels) {
    w.rotation.z = -elapsed * rate;
    // (the landmarks are static scene children: main.js does not update their world matrices each frame, so the
    // wheel refreshes its own here, or it never turned on screen)
    if (w.parent) w.updateMatrixWorld(true);
  }
}

export async function buildFormaLandmarks(group, colliders) {
  const loader = new GLTFLoader();
  await Promise.all(DEFS.map(async (def) => {
    const s = LANDMARK_SITES[def.site];
    if (!s) return;
    let gltf, wheel = null;
    try {
      gltf = await loader.loadAsync(BASE + def.file + '.glb');
      if (def.spin) wheel = await loader.loadAsync(BASE + def.spin.file + '.glb');
    } catch (e) {
      console.warn(`[landmarks] ${def.id} failed to load`, e);
      return;
    }
    const outer = outline(def, s);
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const p of outer) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z); }
    // on a hill: lifted to the highest ground under it (less 0.3 m), as the other landmarks are
    const { lo, hi } = terrainRange(outer);
    const base = Math.max(lo, hi - 0.3);
    const holder = new THREE.Group();
    holder.name = `Forma_${def.id}`;
    holder.position.set(s.x, base, s.z);
    holder.rotation.y = def.yaw;
    shadowed(gltf.scene);
    holder.add(gltf.scene);
    if (wheel) {
      // the wheel turns about its axle (Forma's y, the city's z in the model's frame)
      const w = wheel.scene;
      shadowed(w);
      w.position.y = def.spin.y;
      wheels.push({ w, rate: (Math.PI * 2) / def.spin.period });
      holder.add(w);
    }
    group.add(holder);
    colliders.push({ minX, maxX, minZ, maxZ, minY: lo - 3, groundY: lo - 3, maxY: base + def.height, landmark: def.id, polygon: { outer, holes: [] } });
  }));
}
