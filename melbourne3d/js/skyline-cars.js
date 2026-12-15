// Skyline Run's traffic cars as DRIVABLE player cars (the Lamborghini Centenario, Aventador SVJ "Katana", Porsche 911
// Turbo S, LaFerrari "Rosso", a Lada Zhiguli, the Toyota Altezza, the MPV and the SUV), next to the Mustang GT-R
// (js/skyline-mustang.js) on the car button and parked in a row as the "Skyline garage" on Flinders St.
//
// Built from the same decoder as the freeway traffic (js/skyline-fleet.js, near LOD). Differences from the traffic:
//  - The wheels are NOT baked in: Skyline's wheels were never part of the .bin meshes (the decoder adds them at run time
//    at each car's axle positions from extraFleet.js), so here each wheel is its own mesh at its axle, spun and steered
//    by gameplay.js like any player car's (rotation.x spin, rotation.y steer, order YXZ).
//  - The glass (role 2) is split out into its own glossy, slightly see-through physical material.
//  - Paint, brake lamps and the night switch are uniforms instead of per-instance attributes: one paint per car, the
//    tail lamps light up on the brake and the head / tail lamps glow at night (lightingSystem.uNightFactor, like the Mustang).
// Handling and audio: js/vehicle-specs.js under each car's id ('skyline-<key>').
//
// Usage (js/main.js):
//   import { SKYLINE_CARS, buildSkylineCar } from './skyline-cars.js';
//   for (const d of SKYLINE_CARS) gameplay.addCar({ ...d, load: () => buildSkylineCar(d.id, { night }) }, ...);
// Credits: melbourne3d/CREDITS.md (Skyline Run's traffic models). Main thread only.
import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { SPECS, Shell, wheelShell, buildGeometry, createFleetMaterial, fetchBin } from './skyline-fleet.js';

const TEX = new URL('../assets/skyline/traffic/', import.meta.url);

/** The player-car entries (gameplay.addCar), in car-button order. key = the Skyline model (js/skyline-fleet.js SPECS). */
export const SKYLINE_CARS = [
  { id: 'skyline-centenario', key: 'centenario', name: 'Lamborghini Centenario', paint: 0xe2b22b, line: 'The Centenario from Skyline Run. 350 on a clear road.' },
  { id: 'skyline-katana', key: 'katana', name: 'Lamborghini Aventador SVJ "Katana"', paint: 0xe77219, line: 'The Katana from Skyline Run. Loud, orange and very fast.' },
  { id: 'skyline-turbo', key: 'turbo', name: 'Porsche 911 Turbo S', paint: 0x225695, line: 'The 911 Turbo S from Skyline Run. Quickest off the line.' },
  { id: 'skyline-rosso', key: 'rosso', name: 'Ferrari LaFerrari', paint: 0xe50b05, line: 'The LaFerrari from Skyline Run. Rosso corsa.' },
  { id: 'skyline-zhiguli', key: 'zhiguli-red', name: 'Lada Zhiguli', paint: 0x8f1c16, line: 'A Zhiguli from Skyline Run. Built to last, not to hurry.' },
  { id: 'skyline-altezza', key: 'altezza', name: 'Toyota Altezza', paint: 0xd9d9d6, line: 'The Altezza from Skyline Run. A proper little sports sedan.' },
  { id: 'skyline-mpv', key: 'mpv', name: 'Skyline MPV', paint: 0x6d7f8f, line: 'The people mover from Skyline Run.' },
  { id: 'skyline-suv', key: 'suv', name: 'Skyline SUV', paint: 0x2e333b, line: 'The SUV from Skyline Run.' }
].map((d) => {
  const s = SPECS.find((x) => x.key === d.key);
  return { ...d, wheelbase: +(s.z[1] - s.z[0]).toFixed(2) };
});

const cache = new Map();

/**
 * Builds one Skyline car (once per id; later calls return the same promise).
 * @param {string} id an SKYLINE_CARS id
 * @param {{ night?: object }} opts night: a TSL float uniform 0 (day) .. 1 (night) that lights the lamps
 * @returns {Promise<{ root: THREE.Group, wheels: object }>} root faces +z with the tyres on y = 0; wheels keyed
 *   'wheel-front-left' etc. (rotation.x spins, rotation.y steers); root.userData.drive({ brake }) lights the brake lamps.
 * @example const { root } = await buildSkylineCar('skyline-katana', { night: lightingSystem.uNightFactor });
 */
export function buildSkylineCar(id, opts = {}) {
  if (!cache.has(id)) cache.set(id, build(id, opts));
  return cache.get(id);
}

async function build(id, { night = null } = {}) {
  const def = SKYLINE_CARS.find((d) => d.id === id);
  if (!def) throw new Error('Skyline car: unknown id ' + id);
  const spec = SPECS.find((s) => s.key === def.key);
  const data = await fetchBin(spec.key + '.bin');
  let map = null;
  if (spec.map) {
    map = await new THREE.TextureLoader().loadAsync(new URL(spec.map, TEX).href);
    map.colorSpace = THREE.SRGBColorSpace; map.flipY = false; map.anisotropy = 8;
  }
  const uBrake = uniform(0);
  const paintColor = new THREE.Color(def.paint);
  const uPaint = uniform(paintColor);
  const nightNode = night || uniform(0);
  const material = createFleetMaterial(map, { paint: uPaint, brake: uBrake, night: nightNode });
  material.name = 'Skyline_' + spec.key;
  material.envMapIntensity = 1.2;
  const glass = new THREE.MeshPhysicalNodeMaterial({ name: 'Skyline_glass', color: 0x0b1116, roughness: 0.05, metalness: 0.2,
    clearcoat: 1, clearcoatRoughness: 0.03, transparent: true, opacity: 0.82, depthWrite: false, side: THREE.DoubleSide });
  glass.envMapIntensity = 1.4;

  // Body (wheels left out), split into the opaque shell and the glass
  const whole = buildGeometry(spec, SPECS.indexOf(spec), data, 0, [null, null, null]);
  const [body, windows] = splitGlass(whole);
  const root = new THREE.Group();
  root.name = 'SkylineCar_' + spec.key;
  const bodyMesh = new THREE.Mesh(body, material);
  bodyMesh.name = root.name + '_body';
  bodyMesh.castShadow = bodyMesh.receiveShadow = true;
  root.add(bodyMesh);
  if (windows) {
    const g = new THREE.Mesh(windows, glass);
    g.name = root.name + '_glass';
    g.renderOrder = 1;
    root.add(g);
  }

  // Wheels: Skyline's wheel at each axle (spec.z front / rear in Skyline's -z-forward frame, track = half track),
  // built in the same frame as the body then turned round, so each sits centred on its own origin
  const unit = wheelShell(0);
  const wheels = {};
  for (let axis = 0; axis < 2; axis++) for (const side of [-1, 1]) {
    const r = spec.r[axis];
    const s = new Shell();
    s.append(unit, r, side < 0, 0, 0, 0);
    const geo = s.geometry();
    const w = new THREE.Mesh(geo, material);
    // Melbourne frame (the half turn): x = -side * track, z = -axle z (+x is the car's left when it faces +z)
    w.position.set(-side * spec.track[axis], r, -spec.z[axis]);
    w.rotation.order = 'YXZ';
    w.castShadow = true;
    w.name = `${root.name}_wheel_${axis ? 'back' : 'front'}_${side}`;
    root.add(w);
    const lr = w.position.x > 0 ? 'left' : 'right';
    wheels[`wheel-${axis ? 'back' : 'front'}-${lr}`] = w;
  }
  root.userData.drive = ({ brake = 0 } = {}) => { uBrake.value = brake; };
  return { root, wheels };
}

/** Splits a fleet geometry by role: [everything but the glass, the glass (role 2) or null] */
function splitGlass(g) {
  const panel = g.getAttribute('panel').array, idx = g.getIndex().array;
  const opaque = [], clear = [];
  for (let i = 0; i < idx.length; i += 3) {
    const isGlass = Math.abs(panel[idx[i]] - 2) < 0.25;
    (isGlass ? clear : opaque).push(idx[i], idx[i + 1], idx[i + 2]);
  }
  const make = (list) => {
    const out = new THREE.BufferGeometry();
    for (const name of ['position', 'normal', 'uv', 'panel']) out.setAttribute(name, g.getAttribute(name));
    out.setIndex(list);
    out.computeBoundingBox(); out.computeBoundingSphere();
    return out;
  };
  return [make(opaque), clear.length ? make(clear) : null];
}
