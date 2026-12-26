// The racing line: the GPS route (the same one the map draws, mapSystem.updateRoute, so it follows re-routing) painted on the
// road ahead of the player's car, in the left lane, with chevrons flowing forward. Green where the speed can be held, yellow
// then red ahead of a bend the car is too fast for. One mesh, one draw call, buffers made once and rewritten 10 times a second.
import * as THREE from 'three/webgpu';
import { attribute, uniform, smoothstep, fract, step, mix, float, abs } from 'three/tsl';
import { settings } from './settings.js';

const STEP = 2, AHEAD = 160, N = 101, HALF = 0.55, LIFT = 0.07; // (N samples of STEP m: AHEAD and a little to brake for)
const GRIP = 7, BRAKE = 6; // m/s2: what a bend may be taken at, and how hard the car can slow for it
const MODES = { car: 1, motorbike: 1, bicycle: 1 };

export function createRoadLine({ scene, cm, mapSystem, autoDrive = null, missions = () => null }) {
  const pos = new Float32Array(N * 9), col = new Float32Array(N * 12), along = new Float32Array(N * 3), side = new Float32Array(N * 3), index = [];
  for (let i = 0; i < N; i++) {
    side[i * 3] = -1; side[i * 3 + 2] = 1;
    if (i + 1 < N) for (const k of [0, 1]) { const a = i * 3 + k; index.push(a, a + 1, a + 3, a + 1, a + 4, a + 3); }
  }
  const geo = new THREE.BufferGeometry();
  const attr = (name, a, n) => { const b = new THREE.BufferAttribute(a, n); b.setUsage(THREE.DynamicDrawUsage); geo.setAttribute(name, b); return b; };
  const aPos = attr('position', pos, 3), aCol = attr('color', col, 4), aAlong = attr('along', along, 1);
  geo.setAttribute('side', new THREE.BufferAttribute(side, 1));
  geo.setIndex(index);
  const uCar = uniform(0), uTime = uniform(0);
  const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 });
  mat.name = 'RoadLine';
  const c = attribute('color', 'vec4'), s = attribute('along', 'float'), d = s.sub(uCar);
  const chevron = step(fract(s.add(abs(attribute('side', 'float')).mul(1.1)).sub(uTime.mul(5)).div(3.4)), float(0.5));
  mat.colorNode = c.rgb;
  mat.opacityNode = c.a.mul(mix(float(0.25), float(0.9), chevron)).mul(smoothstep(3.5, 10, d)).mul(float(1).sub(smoothstep(AHEAD - 50, AHEAD, d)));
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'RoadLine'; mesh.frustumCulled = false; mesh.visible = false; mesh.renderOrder = 2;
  scene.add(mesh);

  // the window of the way being drawn: samples every STEP m
  const xs = new Float64Array(N), zs = new Float64Array(N), ys = new Float64Array(N), deck = new Float64Array(N), lim = new Float64Array(N), tmpX = new Float64Array(N), tmpZ = new Float64Array(N);
  let count = 0, clock = 0, last = null, odo = 0, base = 0, carS = 0, lastAt = 0;

  const offsetOf = (x, z) => { // metres left of the street's centreline (as js/auto-drive.js leftOf)
    const g = mapSystem.gps?.snap(x, z);
    if (!g || g.d > 6) return 0;
    const w = Math.min(24, g.link.w || 8), lanes = Math.max(1, g.link.lanes || 1);
    if (g.link.dir) return lanes > 1 && !(lanes % 2) ? w / (2 * lanes) : 0;
    return Math.min(w / 4, 4.5);
  };

  // samples from the route's points (centrelines: moved into the left lane) or from auto drive's own path (already there)
  function sample(pts, from, lane) {
    let n = 0, carry = 0;
    for (let i = from; i + 1 < pts.length && n < N; i++) {
      const a = pts[i], b = pts[i + 1], L = Math.hypot(b.x - a.x, b.z - a.z);
      if (L < 1e-6) continue;
      const up = a.y !== undefined && b.y !== undefined;
      let t = carry;
      for (; t < L && n < N; t += STEP, n++) {
        xs[n] = a.x + (b.x - a.x) * t / L; zs[n] = a.z + (b.z - a.z) * t / L; deck[n] = up ? a.y + (b.y - a.y) * t / L : NaN;
      }
      carry = t - L;
    }
    if (lane && n > 1) {
      for (let i = 0; i < n; i++) {
        const a = Math.max(0, i - 2), b = Math.min(n - 1, i + 2), dx = xs[b] - xs[a], dz = zs[b] - zs[a], L = Math.hypot(dx, dz) || 1;
        const o = Number.isNaN(deck[i]) ? offsetOf(xs[i], zs[i]) : 0; // (a freeway's points run down its left lane already)
        tmpX[i] = xs[i] + dz / L * o; tmpZ[i] = zs[i] - dx / L * o;
      }
      for (let i = 0; i < n; i++) { // corners rounded
        const k = Math.min(3, i, n - 1 - i);
        let x = 0, z = 0;
        for (let j = i - k; j <= i + k; j++) { x += tmpX[j]; z += tmpZ[j]; }
        xs[i] = x / (2 * k + 1); zs[i] = z / (2 * k + 1);
      }
    }
    return n;
  }

  function rebuild(car) {
    const path = autoDrive?.path || null;
    let pts = path, from = 0;
    if (!path) {
      const r = mapSystem.updateRoute(car);
      if (!r || !r.found) return false;
      pts = r.pts;
    } else {
      mapSystem.updateRoute(car); // (keeps the map's own route fresh)
      from = Math.max(0, autoDrive.at - 6);
    }
    // the car's place along the way, so the samples start a little behind it
    let best = 1e18, bi = from;
    for (let i = from; i + 1 < pts.length; i++) {
      const a = pts[i], b = pts[i + 1], dx = b.x - a.x, dz = b.z - a.z, t = Math.max(0, Math.min(1, ((car.position.x - a.x) * dx + (car.position.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
      const q = (a.x + dx * t - car.position.x) ** 2 + (a.z + dz * t - car.position.z) ** 2;
      if (q < best) { best = q; bi = i; }
      else if (q > best + 40000) break;
    }
    count = sample(pts, Math.max(0, bi - (path ? 4 : 1)), !path);
    if (count < 2) return false;
    // where the car is among the samples
    let near = 1e18, at = 0, f = 0;
    for (let i = 0; i + 1 < count; i++) {
      const dx = xs[i + 1] - xs[i], dz = zs[i + 1] - zs[i], l2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((car.position.x - xs[i]) * dx + (car.position.z - zs[i]) * dz) / l2));
      const q = (xs[i] + dx * t - car.position.x) ** 2 + (zs[i] + dz * t - car.position.z) ** 2;
      if (q < near) { near = q; at = i; f = t; }
    }
    carS = (at + f) * STEP; base = odo - carS;
    // how fast each place may be taken: the bend there, and braking in time for those after it
    for (let i = count - 1; i >= 0; i--) {
      const a = Math.max(0, i - 3), b = Math.min(count - 1, i + 3), m = (a + b) >> 1;
      const h0 = Math.atan2(xs[m] - xs[a], zs[m] - zs[a]), h1 = Math.atan2(xs[b] - xs[m], zs[b] - zs[m]);
      const turn = m > a && b > m ? Math.abs(Math.atan2(Math.sin(h1 - h0), Math.cos(h1 - h0))) : 0;
      const v = Math.sqrt(GRIP / Math.max(turn / ((b - a) / 2 * STEP || 1), 1e-4));
      lim[i] = i === count - 1 ? v : Math.min(v, Math.sqrt(lim[i + 1] ** 2 + 2 * BRAKE * STEP));
    }
    // on the road: the same ground the cars stand on (bridges, ramps, decks and tunnels need the height asked from)
    let y = car.position.y;
    for (let i = at; i < count; i++) ys[i] = y = cm.getGroundHeight(xs[i], zs[i], 'car', Number.isNaN(deck[i]) ? y : deck[i]);
    y = car.position.y;
    for (let i = at - 1; i >= 0; i--) ys[i] = y = cm.getGroundHeight(xs[i], zs[i], 'car', Number.isNaN(deck[i]) ? y : deck[i]);
    const v = Math.abs(car.speed);
    for (let i = 0; i < N; i++) {
      const j = Math.min(i, count - 1), a = Math.max(0, j - 1), b = Math.min(count - 1, j + 1), dx = xs[b] - xs[a], dz = zs[b] - zs[a], L = Math.hypot(dx, dz) || 1;
      const nx = dz / L * HALF, nz = -dx / L * HALF, over = v / Math.max(lim[j], 4);
      const r = over > 0.95 ? 1 : 0.05, g = over > 1.2 ? 0.08 : over > 0.95 ? 0.75 : 0.95, bl = over > 0.95 ? 0.03 : over > 0.7 ? 0.35 : 0.8;
      for (let k = 0; k < 3; k++) {
        const q = i * 3 + k, o = k - 1;
        pos[q * 3] = xs[j] + nx * o; pos[q * 3 + 1] = ys[j] + LIFT; pos[q * 3 + 2] = zs[j] + nz * o;
        col[q * 4] = r; col[q * 4 + 1] = g; col[q * 4 + 2] = bl; col[q * 4 + 3] = i < count ? 1 : 0;
        along[q] = base + j * STEP;
      }
    }
    aPos.needsUpdate = aCol.needsUpdate = aAlong.needsUpdate = true;
    return true;
  }

  const wanted = () => {
    if (!settings.get('roadLine') || !mapSystem.waypoint || !MODES[cm.activeMode]) return false;
    const cls = document.body.classList;
    if (cls.contains('cinematic') || cls.contains('cutscene') || cls.contains('in-room') || cls.contains('roo-on')) return false;
    const st = missions()?.step;
    return !(st?.lead || st?.roo?.chase);
  };

  function update(dt) {
    if (!wanted()) { mesh.visible = false; clock = 0; return; }
    const car = cm.entities[cm.activeMode] || cm.entities.car, v = Math.abs(car.speed || 0);
    uTime.value = (uTime.value + dt) % 3400;
    odo += v * dt; carS += v * dt;
    if ((clock -= dt) <= 0) {
      clock = 0.1;
      if (odo > 6800) odo -= 6800; // (a whole number of chevrons: they do not jump)
      mesh.visible = rebuild(car);
      last = car; lastAt = performance.now();
    }
    uCar.value = base + carS;
  }
  return { update, mesh, get count() { return count; }, get builtAt() { return lastAt; }, get car() { return last; },
    points: () => Array.from({ length: count }, (_, i) => ({ x: xs[i], y: ys[i], z: zs[i] })) };
}
