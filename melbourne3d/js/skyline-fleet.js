// Skyline Run traffic cars for the Melbourne game (ported from skyline/src/traffic.js + extraFleet.js).
//
// The owner's expressway game ships its cars as compact indexed meshes (assets/skyline/traffic/*.bin: 14 bytes per
// vertex: int16 x/y/z in 0.1 mm, int8 normal, a uint8 material "role" and int16 uv; then a uint16 index list). This
// module decodes them, adds the plates / lamp boxes / wheels the original added at run time, turns them round to the
// Melbourne car frame (front = +Z, Skyline's is -Z) and builds ONE BufferGeometry per model and level of detail:
//   [0] near (full wheels), [1] mid (the "-far" mesh with 10-sided wheels), [2] far (same mesh, tiny wheel blobs).
// Every wheel is baked into the body (no steering or spin), so a model is one instanced draw per LOD.
//
// Materials are TSL node materials (MeshStandardNodeMaterial), so they run on WebGPU and on the WebGL2 fallback. The
// role attribute `panel` picks the colour / roughness / metalness / emissive of each part; the paint colour and the
// brake state come from the same per-instance attributes the procedural cars use (`paintColor` vec3, `carState` vec4).
//
// Usage (js/traffic.js createHighwayTraffic):
//   const fleet = await loadSkylineFleet();            // { models: [{ key, spec, geometries, material, ... }] }
//   const geo = fleet.models[0].geometries[0];         // add paintColor / carState InstancedBufferAttributes, then
//   new THREE.InstancedMesh(geo, fleet.models[0].material, n);
//
// Credits: melbourne3d/CREDITS.md. Engine-side only: no gameplay imports.
import * as THREE from 'three/webgpu';
import {
  attribute, float, vec3, abs, step, mix, smoothstep, texture, positionLocal
} from 'three/tsl';
import { cityUniforms } from './tsl-materials.js';

const BASE = new URL('../assets/skyline/traffic/', import.meta.url);
const P = Math.PI;

// Dimensions in metres in each model's own axle frame (Skyline's: front = -Z). z = [front axle, rear axle],
// tail / head = [lateral offset, height, longitudinal offset], plate = [x, y, z] (coupes).
export const SPECS = [
  { key: 'altezza', l: 4.70, w: 1.92, h: 1.38, r: [.314, .314], track: [.774, .732], z: [-1.441, 1.229], tail: [.65, .707, 2.18], head: [.62, .535, -2.17], kind: 'imported', ix: 0, far: true, weight: 4 },
  { key: 'mpv', l: 4.36, w: 1.98, h: 1.7, r: [.319, .319], track: [.68, .68], z: [-1.484, 1.209], tail: [.74, .894, 2.11], head: [.62, .677, -2.14], kind: 'imported', ix: 1, far: false, weight: 1, suvLike: true },
  { key: 'suv', l: 4.79, w: 1.98, h: 1.83, r: [.347, .347], track: [.742, .742], z: [-1.478, 1.226], tail: [.74, .98, 2.12], head: [.62, .715, -2.14], kind: 'imported', ix: 2, far: false, weight: 1, suvLike: true },
  { key: 'centenario', l: 4.98, w: 2.2, h: 1.16, r: [.355, .377], track: [.864, .86], z: [-1.227, 1.466], tail: [.66, .69, 2.35], head: [.68, .523, -2.14], plate: [0, .49, 2.391], kind: 'sport', far: true, weight: 1, paint: [0xe2b22b, 0x20459c] },
  { key: 'katana', l: 4.75, w: 2.14, h: 1.01, r: [.295, .316], track: [.858, .88], z: [-1.213, 1.358], tail: [.66, .665, 1.955], head: [.672, .46, -2.03], plate: [0, .486, 2.031], kind: 'sport', far: true, weight: 1, paint: [0xd3351b, 0xe77219, 0x454750], noTailBoxes: true },
  { key: 'turbo', l: 4.56, w: 2.04, h: 1.306, r: [.34, .359], track: [.795, .806], z: [-1.26, 1.19], tail: [.606, .78, 2.097], head: [.68, .697, -1.82], plate: [0, .476, 2.24], kind: 'sport', far: true, weight: 1, paint: [0x225695, 0xc3c3bf, 0xb4b8c2] },
  { key: 'rosso', l: 4.74, w: 2.115, h: 1.128, r: [.322, .357], track: [.85, .839], z: [-1.162, 1.493], tail: [.759, .718, 2.193], head: [.78, .497, -1.939], plate: [0, .485, 2.279], kind: 'sport', far: true, weight: 1, paint: [0x18181a, 0xe50b05, 0xcae1cc] },
  ...['gray', 'blue', 'green', 'red'].map((color, i) => {
    const blue = i === 1, round = i === 3;
    return {
      key: i ? 'zhiguli-' + color : 'zhiguli', l: [4.13, 4.38, 4.24, 4.24][i], w: 1.81, h: 1.43, r: [.304, .304],
      track: [.704, .704], z: [-1.399, 1.072], tail: blue ? [.702, .658, 2.019] : [.514, .595, 2.049],
      head: round ? [.597, .618, -1.989] : [.574, .615, -1.956], plate: [0, blue ? .677 : .599, blue ? 2.032 : 2.033],
      kind: 'classic', blue, round, far: false, weight: 1, map: 'zhiguli-' + color + (round ? '.jpg' : '.png')
    };
  })
];

// Role table (the Skyline shader's per-part finishes): linear base colour, roughness, metalness, optional emissive.
//  0/1 paint; 2 glass; 3 rubber / black; 4 alloy / chrome; 5 headlamp; 6, 11, 13 tail lamp; 7, 8 indicator;
//  9 brake disc; 12 painted by the model's own texture map; 14 plate; 15 plate badge; 16..18 trim.
export const ROLES = [
  [[2], [.013, .023, .031], .126, .48],
  [[3], [.010, .011, .013], .66, 0],
  [[4], [.53, .525, .51], .265, .79],
  [[5], [.45, .5, .54], .118, .42],
  [[6, 11, 13], [.205, .003, .006], .16, .34],
  [[7, 8], [.193, .061, .004], .3, .3],
  [[9], [.054, .048, .045], .46, .54],
  [[14], [.764, .738, .66], .385, .115],
  [[15], [.002, .049, .217], .41, .14],
  [[16], [.728, .742, .758], .347, .25],
  [[17], [.9, .32, .003], .3, .3],
  [[18], [.36, .364, .372], .4, .2]
];

// ---------------------------------------------------------------------------------------------------------------
// Mesh assembly
// ---------------------------------------------------------------------------------------------------------------
export class Shell {
  constructor() { this.p = []; this.n = []; this.r = []; this.uv = []; this.idx = []; }
  vertex(x, y, z, role, nx, ny, nz, u = 0, v = 0) {
    this.p.push(x, y, z); this.n.push(nx, ny, nz); this.uv.push(u, v); this.r.push(role);
  }
  quad(a, b, c, d, role) {
    const i = this.r.length;
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    for (const t of [a, b, c, d]) this.vertex(t[0], t[1], t[2], role, nx, ny, nz);
    this.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  box(x, y, z, w, h, l, role) {
    const a = x - w * .5, b = x + w * .5, c = y - h * .5, d = y + h * .5, e = z - l * .5, f = z + l * .5;
    this.quad([a, c, f], [b, c, f], [b, d, f], [a, d, f], role);
    this.quad([b, c, e], [a, c, e], [a, d, e], [b, d, e], role);
    this.quad([a, d, f], [b, d, f], [b, d, e], [a, d, e], role);
    this.quad([b, c, f], [a, c, f], [a, c, e], [b, c, e], role);
    this.quad([b, c, f], [b, c, e], [b, d, e], [b, d, f], role);
    this.quad([a, c, e], [a, c, f], [a, d, f], [a, d, e], role);
  }
  read(data) {
    const view = new DataView(data), n = view.getUint32(0, true);
    for (let i = 0; i < n; i++) {
      const o = i * 14 + 4;
      this.vertex(view.getInt16(o, true) * .0001, view.getInt16(o + 2, true) * .0001, view.getInt16(o + 4, true) * .0001,
        view.getUint8(o + 9), view.getInt8(o + 6) / 127, view.getInt8(o + 7) / 127, view.getInt8(o + 8) / 127,
        view.getInt16(o + 10, true) * .0001, view.getInt16(o + 12, true) * .0001);
    }
    const idx = new Uint16Array(data, n * 14 + 4);
    for (let i = 0; i < idx.length; i++) this.idx.push(idx[i]);
    return this;
  }
  // Appends another shell's vertices through (scale, optional half turn about Y, translation)
  append(o, scale, flip, tx, ty, tz) {
    const base = this.r.length;
    for (let i = 0; i < o.r.length; i++) {
      let x = o.p[i * 3] * scale, z = o.p[i * 3 + 2] * scale, nx = o.n[i * 3], nz = o.n[i * 3 + 2];
      if (flip) { x = -x; z = -z; nx = -nx; nz = -nz; }
      this.vertex(x + tx, o.p[i * 3 + 1] * scale + ty, z + tz, o.r[i], nx, o.n[i * 3 + 1], nz);
    }
    for (const i of o.idx) this.idx.push(base + i);
  }
  // Turns the finished car round to the Melbourne frame (front = +Z): a half turn about Y
  geometry() {
    const n = this.r.length;
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = -this.p[i * 3]; pos[i * 3 + 1] = this.p[i * 3 + 1]; pos[i * 3 + 2] = -this.p[i * 3 + 2];
      nor[i * 3] = -this.n[i * 3]; nor[i * 3 + 1] = this.n[i * 3 + 1]; nor[i * 3 + 2] = -this.n[i * 3 + 2];
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('panel', new THREE.Float32BufferAttribute(this.r, 1));
    g.setIndex(this.idx);
    g.computeBoundingBox();
    return g;
  }
}

const BARS = { ' ': 0, 0: 119, 1: 36, 2: 93, 3: 109, 4: 46, 5: 107, 6: 123, 7: 37, 8: 127, 9: 111,
  A: 63, C: 83, E: 91, H: 62, J: 116, K: 58, L: 82, R: 26, T: 90, U: 118 };
// A seven-segment licence plate (Skyline's own serials); far LODs get the blank plate only
export function plate(s, x, y, z, w, type, far) {
  s.box(x, y, z, w, .126, .018, 14);
  if (far) return;
  s.box(x - w * .44, y, z + .011, w * .102, .121, .005, 15);
  const serial = ['TE 8874', 'UA 9173', 'AJ 2260', 'CT 4926'][type % 4];
  for (let i = 0; i < 7; i++) {
    const dx = x + w * (-.325 + i * .122), size = w * .065, bits = BARS[serial[i]];
    for (let j = 0; j < 7; j++) if (bits & (1 << j)) {
      const vertical = j % 3 !== 0;
      const px = vertical ? dx + ((j % 3) - 1.5) * size : dx;
      const py = y + [.033, .016, .016, 0, -.016, -.016, -.033][j];
      const hw = vertical ? .0035 : size * .5, hh = vertical ? .016 : .0035;
      s.quad([px - hw, py - hh, z + .010], [px + hw, py - hh, z + .010], [px + hw, py + hh, z + .010], [px - hw, py + hh, z + .010], 3);
    }
  }
}

// Unit-radius wheel, +X outboard (Skyline's wheelGeometry)
export function wheelShell(lod) {
  const s = new Shell(), segments = lod === 0 ? 24 : 10;
  const ring = (x0, r0, x1, r1, role, n = segments) => {
    const xy = (x, r, j) => [x, r * Math.cos(j * P * 2 / n), r * Math.sin(j * P * 2 / n)];
    for (let i = 0; i < n; i++) s.quad(xy(x0, r0, i), xy(x1, r1, i), xy(x1, r1, i + 1), xy(x0, r0, i + 1), role);
  };
  if (lod === 2) {
    ring(-.33, 1, .33, 1, 3, 7);
    ring(.33, 1, .33, .56, 3, 7);
    ring(.33, .56, .33, .001, 4, 7);
    return s;
  }
  ring(-.33, .965, .252, 1, 3);
  ring(.252, 1, .33, .901, 3);
  ring(.33, .901, .33, .698, 3);
  ring(.33, .698, .317, .631, 4);
  ring(.317, .631, .174, .631, 3);
  ring(.16, .632, .16, .01, 9);
  ring(.317, .185, .317, .001, 4, lod ? 8 : 16);
  const spokes = lod ? 5 : 10;
  for (let i = 0; i < spokes; i++) {
    const a = i * 2 * P / spokes, v = (r, b) => [.309, r * Math.cos(a + b), r * Math.sin(a + b)];
    s.quad(v(.14, -.261), v(.673, -.102), v(.673, .041), v(.14, .249), 4);
  }
  return s;
}

// Body (decoded + the extra boxes the original added) with wheels baked in, as a Melbourne-frame geometry
export function buildGeometry(spec, index, data, lod, wheels) {
  const s = new Shell().read(data);
  const far = lod > 0;
  if (spec.kind === 'imported') {
    for (let i = 0; i < s.r.length; i++) if (s.r[i] === 7 && s.p[i * 3] > 0) s.r[i] = 8;
    const t = spec.ix;
    plate(s, t === 2 ? -.42 : 0, [.67, .76, .63][t], [2.186, 2.16, 2.164][t], .335, t, far);
    s.box(0, .31, -[2.281, 2.16, 2.166][t], .321, .156, .018, 14);
    if (t === 0) {
      s.box(0, 1.007, 1.743, .326, .018, .027, 13);
      for (const side of [-1, 1]) {
        s.box(side * .539, .611, 2.162, .125, .028, .015, side < 0 ? 7 : 8);
        s.box(side * .631, .673, 2.134, .115, .027, .022, 13);
      }
    }
  } else if (spec.kind === 'sport') {
    plate(s, spec.plate[0], spec.plate[1], spec.plate[2], .344, index, far);
    if (!spec.noTailBoxes) {
      const [x, y, z] = spec.tail;
      for (const side of [-1, 1]) s.box(side * x, y - .063, z + .007, .065, .026, .016, side < 0 ? 7 : 8);
    }
  } else { // classic (Zhiguli): plate, lamp boxes (Skyline's classicBody)
    plate(s, spec.plate[0], spec.plate[1], spec.plate[2], .492, index, far);
    for (const side of [-1, 1]) {
      const [x, y, z] = spec.tail;
      s.box(side * x, y, z, spec.blue ? .141 : .217, .109, .021, 6);
      s.box(side * (spec.blue ? .75 : .608), y, z + .012, .041, .092, .011, side < 0 ? 7 : 8);
      const [hx, hy, hz] = spec.head;
      if (spec.round) {
        const base = s.r.length;
        for (let j = 0; j < 16; j++) {
          const a = j * P / 8;
          s.vertex(side * hx + .079 * Math.cos(a), hy + .079 * Math.sin(a), hz, 5, 0, 0, -1);
          if (j >= 2) s.idx.push(base, base + j, base + j - 1);
        }
      } else s.box(side * hx, hy, hz, .218, .121, .067, 5);
    }
  }
  const wlod = lod;
  const ws = wheels[wlod];
  for (let axis = 0; axis < 2; axis++) for (const side of [-1, 1]) {
    const r = spec.r[axis];
    ws && s.append(ws, r, side < 0, side * spec.track[axis], r, spec.z[axis]);
  }
  return s.geometry();
}

// ---------------------------------------------------------------------------------------------------------------
// Materials
// ---------------------------------------------------------------------------------------------------------------
// opts (js/skyline-cars.js, the drivable versions): paint (vec3 node), brake (float node), night (float node 0..1), side
export function createFleetMaterial(map = null, opts = {}) {
  const panel = attribute('panel', 'float');
  const paint = opts.paint || attribute('paintColor', 'vec3');
  const brakeNode = opts.brake || attribute('carState', 'vec4').x;
  const is = (ks) => ks.map((k) => step(abs(panel.sub(k)), 0.25)).reduce((a, b) => a.add(b));
  let col = paint, rough = float(.207), metal = float(.4);
  if (map) col = mix(col, texture(map).rgb, is([12]));
  else col = mix(col, vec3(1, 1, 1), is([12]));
  for (const [ks, c, r, m] of ROLES) {
    const mask = is(ks);
    col = mix(col, vec3(c[0], c[1], c[2]), mask);
    rough = mix(rough, float(r), mask);
    metal = mix(metal, float(m), mask);
  }
  // Contact occlusion along rocker panels and under the body (keeps wheel arches dark)
  const ao = mix(float(.58), float(1), smoothstep(.12, .65, positionLocal.y));
  const night = opts.night || smoothstep(0.60, 1.15, cityUniforms.uInteriorGlow);
  const brake = brakeNode;
  // Headlamps glow a little by day, strongly at night; tail lamps glow dim, bright when braking
  let emissive = vec3(.9, .96, 1).mul(is([5])).mul(night.mul(1.6).add(.25));
  emissive = emissive.add(vec3(1, .011, .003).mul(is([6])).mul(night.mul(.8).add(.35).add(brake.mul(3.2))));
  emissive = emissive.add(vec3(1, .011, .003).mul(is([11])).mul(night.mul(.25).add(.1)));
  emissive = emissive.add(vec3(1, .011, .003).mul(is([13])).mul(brake.mul(3.6)));
  const mat = new THREE.MeshStandardNodeMaterial({ side: opts.side ?? THREE.DoubleSide });
  mat.envMapIntensity = .91;
  mat.colorNode = col.mul(ao);
  mat.roughnessNode = rough;
  mat.metalnessNode = metal;
  mat.emissiveNode = emissive;
  return mat;
}

// ---------------------------------------------------------------------------------------------------------------
// Loading
// ---------------------------------------------------------------------------------------------------------------
export async function fetchBin(name) {
  const response = await fetch(new URL(name, BASE));
  if (!response.ok) throw new Error(name + ' ' + response.status);
  return response.arrayBuffer();
}

/**
 * Loads and builds the whole Skyline fleet.
 * @returns {Promise<{models: Array<{key:string, spec:object, geometries:THREE.BufferGeometry[], material:THREE.Material,
 *   weight:number, suvLike:boolean, paints:number[]|null}>}>} geometries = [near, mid, far], not yet instanced
 *   (callers add `paintColor` / `carState` InstancedBufferAttributes). `spec` carries what the highway code
 *   needs from a BODY_SPECS entry: zFront, zRear, headlight [x, y], taillight [x, y], lamps, lampX, len, engine.
 * @example
 *   const { models } = await loadSkylineFleet();
 *   const m = models.find((x) => x.key === 'katana');
 */
export async function loadSkylineFleet() {
  const wheels = [wheelShell(0), wheelShell(1), wheelShell(2)];
  const loader = new THREE.TextureLoader();
  const sharedMaterial = createFleetMaterial();
  const models = await Promise.all(SPECS.map(async (spec, index) => {
    const nearData = await fetchBin(spec.key + '.bin');
    const farData = spec.far ? await fetchBin(spec.key + '-far.bin') : nearData;
    let material = sharedMaterial;
    if (spec.map) {
      const tex = await loader.loadAsync(new URL(spec.map, BASE).href);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.flipY = false;
      tex.anisotropy = 4;
      material = createFleetMaterial(tex);
    }
    const geometries = [
      buildGeometry(spec, index, nearData, 0, wheels),
      buildGeometry(spec, index, farData, 1, wheels),
      buildGeometry(spec, index, farData, 2, wheels)
    ];
    const box = geometries[0].boundingBox;
    const out = {
      zFront: box.max.z, zRear: box.min.z, len: box.max.z - box.min.z,
      headlight: [spec.head[0], spec.head[1], .24, .05], taillight: [spec.tail[0], spec.tail[1], .25, .05],
      lamps: [spec.head[1], spec.tail[1]], lampX: [spec.head[0], spec.tail[0]],
      engine: spec.suvLike && spec.key === 'suv' ? 'suv' : 'sedan'
    };
    return { key: spec.key, spec: out, geometries, material, weight: spec.weight, suvLike: !!spec.suvLike, paints: spec.paint || null };
  }));
  return { models };
}
