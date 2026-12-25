// The Victoria Police cruiser of the chases, the roadblocks, the arrest scene and the player's garage: the street traffic's
// patrol sedan (js/cars.js: lofted body with lamps, grille, plates, opaque tinted glass, wheel-arch liners, chequer band and
// POLICE lettering), as one car of its own instead of an instance.
//
// It is solid all the way round: dark glass while it stands empty, a full cabin (js/car-cabins.js) behind cut windows with a crew in it. (The first version was a bare
// lofted shell with no lamps or grille, whose windows took on the colour of the ground, so the car looked hollow.)
// The traffic's material reads its paint and its lamp state from attributes, so they are baked into the geometry here and
// the material (and its compiled shader) is shared with the traffic. 6 draw calls: body, bar and four wheels.
//
// The pursuit cars' light bar and flashing are js/police.js's (`dress`); the two halo sprites over it follow the light bar of
// Red Clay Chase's police cruiser (https://github.com/noclipepe/red-clay-chase, MIT, Copyright (c) 2026 noclipepe).
import * as THREE from 'three/webgpu';
import { BODY_SPECS, buildCarGeometry, buildSteerableWheelGeo, carLayout, carStyleCode, createCarWheelMaterial, createLoftedCarMaterial } from './cars.js';

const SPEC = BODY_SPECS.sedan;
const STYLE = carStyleCode({ livery: 1, metallic: 0, trim: 2, wheel: 3 }); // (as the traffic's patrol cars: js/traffic.js)
const WHITE = new THREE.Color(0xf4f6f8);
let shared = null;

function halo(hex) {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.3, 'rgba(255,255,255,0.35)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.SpriteNodeMaterial({ map: t, color: hex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 });
  m.fog = false;
  return m;
}
function build() {
  const body = buildCarGeometry(SPEC, false), n = body.attributes.position.count;
  const paint = new Float32Array(n * 3), state = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { WHITE.toArray(paint, i * 3); state[i * 4 + 3] = STYLE; }
  body.setAttribute('paintColor', new THREE.BufferAttribute(paint, 3));
  body.setAttribute('carState', new THREE.BufferAttribute(state, 4));
  // the same body with its windows cut out (carState.x + 2), worn over a cabin while there are officers in it
  const cut = new THREE.BufferGeometry(), open = state.slice();
  for (let i = 0; i < n; i++) open[i * 4] = 2;
  cut.setIndex(body.index);
  for (const [k, a] of Object.entries(body.attributes)) cut.setAttribute(k, a);
  cut.setAttribute('carState', new THREE.BufferAttribute(open, 4));
  const z = SPEC.cabin.roofFront + (SPEC.cabin.roofRear - SPEC.cabin.roofFront) * 0.32, c = carLayout(SPEC).cabin(z);
  return {
    body, cut, bodyM: createLoftedCarMaterial(SPEC),
    wheelL: buildSteerableWheelGeo(SPEC, -1), wheelR: buildSteerableWheelGeo(SPEC, 1),
    wheelM: createCarWheelMaterial({ style: STYLE, wheelRadius: SPEC.wheelRadius }),
    roof: { y: c.railY + c.h + 0.015, z },
    halos: { red: halo(0xff1a10), blue: halo(0x2a60ff) }
  };
}
/** Fades the two halos (0..1) with the light bar's flashing; shared by every cruiser */
export function setPoliceHalos(red, blue) { if (!shared) return; shared.halos.red.opacity = red; shared.halos.blue.opacity = blue; }

/** { root, wheels }: +z forward, +x left; wheels: front left, front right, back left, back right, groups to spin about x (and
 *  steer about y). root.userData.policeRoof is where the bar goes. */
export function buildPoliceCruiser() {
  const s = shared || (shared = build());
  const root = new THREE.Group(); root.name = 'RccPolice'; root.rotation.order = 'YXZ';
  const mesh = (g, m, name) => { const o = new THREE.Mesh(g, m); o.name = name; o.castShadow = o.receiveShadow = true; return o; };
  root.add(mesh(s.body, s.bodyM, 'police-body'));
  root.userData.livery = 'victoria-police';
  const wheels = [];
  for (const [side, z] of [[1, SPEC.wheelZ], [-1, SPEC.wheelZ], [1, -SPEC.wheelZ], [-1, -SPEC.wheelZ]]) {
    const g = new THREE.Group(); g.rotation.order = 'YXZ'; g.position.set(side * SPEC.wheelX, SPEC.wheelRadius, z);
    g.add(mesh(side < 0 ? s.wheelL : s.wheelR, s.wheelM, 'police-wheel'));
    root.add(g); wheels.push(g);
  }
  root.userData.policeRoof = { ...s.roof };
  root.userData.halos = s.halos;
  root.userData.setWindows = (clear) => { root.getObjectByName('police-body').geometry = clear ? s.cut : s.body; }; // (js/pursuit.js, with its officers aboard)
  return { root, wheels };
}

/** An unlit light bar for a cruiser that is only parked somewhere (js/police-hq.js) */
export function addParkedBar(root) {
  const r = root.userData.policeRoof;
  for (const [w, h, d, x, y, hex] of [[1.0, 0.05, 0.3, 0, 0.025, 0x121417], [0.46, 0.085, 0.26, -0.25, 0.085, 0x8e0d14], [0.46, 0.085, 0.26, 0.25, 0.085, 0x0f3c9a]]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardNodeMaterial({ color: hex, roughness: 0.25 }));
    m.position.set(x, r.y + y + 0.005, r.z + 0.05); root.add(m);
  }
}
