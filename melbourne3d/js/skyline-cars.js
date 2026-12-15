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
import { SPECS as FLEET_SPECS, Shell, wheelShell, buildGeometry, createFleetMaterial, fetchBin, plate } from './skyline-fleet.js';

// Highvale's (and Skyline Run's) procedural cab-over delivery truck: no mesh file, built from boxes (deliveryShell below)
const DELIVERY = { key: 'delivery', procedural: true, l: 7.2, r: [.438, .438], track: [.915, .977], z: [-2.38, 1.82] };
const SPECS = [...FLEET_SPECS, DELIVERY];

const TEX = new URL('../assets/skyline/traffic/', import.meta.url);

/** The player-car entries (gameplay.addCar), in car-button order. key = the Skyline model (js/skyline-fleet.js SPECS). */
export const SKYLINE_CARS = [
  { id: 'skyline-centenario', key: 'centenario', name: 'Lamborghini Centenario', paint: 0xe2b22b, line: 'The Centenario from Skyline Run. 350 on a clear road.' },
  { id: 'skyline-katana', key: 'katana', name: 'Lamborghini Aventador SVJ "Katana"', paint: 0xe77219, line: 'The Katana from Skyline Run. Loud, orange and very fast.' },
  // Snake's car (js/rival.js): the Katana in black, drivable once he is out of it. Not on the car button or in the garage (hidden).
  { id: 'skyline-snake', key: 'katana', name: 'Snake\'s Aventador SVJ', paint: 0x0b0c0e, hidden: true, line: 'Snake\'s black Aventador. He won\'t be needing it.' },
  { id: 'skyline-turbo', key: 'turbo', name: 'Porsche 911 Turbo S', paint: 0x225695, line: 'The 911 Turbo S from Skyline Run. Quickest off the line.' },
  { id: 'skyline-rosso', key: 'rosso', name: 'Ferrari LaFerrari', paint: 0xe50b05, line: 'The LaFerrari from Skyline Run. Rosso corsa.' },
  { id: 'skyline-zhiguli', key: 'zhiguli-red', name: 'Lada Zhiguli', paint: 0x8f1c16, line: 'A Zhiguli from Skyline Run. Built to last, not to hurry.' },
  { id: 'skyline-altezza', key: 'altezza', name: 'Toyota Altezza', paint: 0xd9d9d6, line: 'The Altezza from Skyline Run. A proper little sports sedan.' },
  { id: 'skyline-mpv', key: 'mpv', name: 'Skyline MPV', paint: 0x6d7f8f, line: 'The people mover from Skyline Run.' },
  { id: 'skyline-suv', key: 'suv', name: 'Skyline SUV', paint: 0x2e333b, line: 'The SUV from Skyline Run.' },
  { id: 'skyline-delivery', key: 'delivery', name: 'Highvale Delivery Truck', paint: 0x2f5d8a, line: 'The box truck from Highvale. Slow, tall, and it fits a lot.' }
].map((d) => {
  const s = SPECS.find((x) => x.key === d.key);
  return { ...d, wheelbase: +(s.z[1] - s.z[0]).toFixed(2), len: s.l };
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
  const data = spec.procedural ? null : await fetchBin(spec.key + '.bin');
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
  const whole = spec.procedural ? deliveryShell().geometry() : buildGeometry(spec, SPECS.indexOf(spec), data, 0, [null, null, null]);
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

// Highvale's cab-over delivery van (tools/highvale-src/src/fleet.js delivery(), near detail) with a roll-up loading door
// and a recessed chassis, in Skyline's frame (front = -z; Shell.geometry() turns it round). Roles as in the fleet:
// 1 paint (the cab), 16 the box, 2 glass, 3 rubber / black, 4 alloy, 5 headlamp, 6 / 11 / 13 tail lamps, 7 / 8 indicators.
function deliveryShell() {
  const s = new Shell(), box = s.box.bind(s);
  box(0, .59, .15, 1.54, .47, 6.43, 3);
  box(0, 2.267, 1.018, 2.338, 2.594, 4.88, 16);
  box(0, .925, 1.024, 2.4, .12, 4.94, 4);
  box(0, 3.582, 1.017, 2.39, .064, 4.938, 4);
  box(0, 2.272, 3.466, 2.345, 2.574, .054, 3);
  box(0, 2.28, 3.493, 2.14, 2.409, .042, 16);
  box(0, .729, 3.407, 2.3, .23, .231, 3);
  box(0, .366, 3.361, 2.148, .1, .172, 4);
  box(0, .746, 3.535, .517, .183, .045, 4);
  plate(s, 0, .746, 3.56, .446, 3, false);
  box(0, 1.275, -2.525, 2.138, .678, 1.928, 1);
  box(0, .674, -3.247, 2.136, .568, .539, 1);
  box(0, .846, -3.529, 1.07, .76, .048, 3);
  box(0, .42, -3.458, 2.104, .138, .199, 4);
  box(0, .418, -3.561, .462, .126, .014, 14);
  box(0, 1.981, -2.423, 2.068, .797, 1.727, 2);
  s.quad([1.027, 1.578, -3.49], [-1.027, 1.578, -3.49], [-1.014, 2.384, -3.28], [1.014, 2.384, -3.28], 2);
  box(0, 2.45, -2.404, 2.128, .176, 1.83, 1);
  box(0, 1.977, -1.663, 2.112, .93, .205, 1);
  box(0, 3.486, 3.521, .368, .043, .021, 13);
  for (const side of [-1, 1]) {
    const x = side * 1.12;
    box(x, 2.27, 3.48, .094, 2.49, .095, 4);
    box(x, 3.512, 3.528, .089, .055, .018, 6);
    box(side * .923, .735, 3.531, .249, .117, .044, 6);
    box(side * .747, .735, 3.531, .084, .117, .042, side < 0 ? 7 : 8);
    box(side * .797, .847, -3.534, .394, .181, .047, 5);
    box(side * 1.047, .831, -3.526, .072, .151, .048, side < 0 ? 7 : 8);
    box(side * .793, .539, 3.36, .085, .304, .113, 3);
    box(side * 1.094, 1.817, -3.118, .193, .041, .057, 3);
    box(side * 1.183, 1.959, -3.109, .094, .289, .108, 3);
    box(side * 1.028, 1.979, -3.256, .064, .872, .077, 1);
    box(side * .94, .46, 2.392, .414, .664, .05, 3);
    box(side * .922, .615, -.411, .367, .456, 1.99, 4);
    box(side * 1.024, 2.248, 3.525, .027, 2.297, .035, 4);
    box(side * .981, 1.102, 3.549, .178, .053, .07, 3);
    box(side * 1.058, 1.912, -2.262, .037, .682, .088, 3);
    box(side * 1.074, 1.412, -1.799, .022, .077, .174, 3);
    box(side * 1.097, .591, -.357, .043, .251, 1.741, 3);
    for (let i = 0; i < 5; i++) {
      box(side * 1.174, 1.077, -1.249 + 1.121 * i, .027, .089, .131, 17);
      box(side * 1.093, 1.317 + .46 * i, 3.542, .141, .091, .044, 4);
      box(side * 1.104, 1.317 + .46 * i, 3.567, .028, .028, .016, 3);
    }
    for (let i = 0; i < 11; i++) box(side * 1.172, 2.293, -1.287 + i * .46, .008, 2.312, .014, 18);
    for (let i = 0; i < 9; i++) box(side * (.138 + i * .122), .937, 3.503, .09, .059, .031, i % 2 ? 11 : 14);
  }
  for (let i = 0; i < 13; i++) box(0, 1.219 + i * .173, 3.515, 2.034, .009, .01, 18);
  for (let i = 0; i < 6; i++) box(0, .53 + i * .127, -3.557, .962, .022, .026, 4);
  box(0, 1.188, 3.527, .41, .062, .041, 4);
  box(0, 1.145, 3.555, .309, .04, .024, 3);
  return s;
}
