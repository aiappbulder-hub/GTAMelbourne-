// Tyre skid marks for the player's car, ported from skyline/src/skids.js (the owner's Skyline Run).
// The game had none. A ring buffer of dark ribbon quads (one mesh, one draw call, bounded) is laid behind each rear
// wheel while the car slides sideways, takes the handbrake at speed, or brakes hard. Each slot owns its own four
// vertices, so reusing a slot never joins two separate skids. Plain MeshBasicMaterial with a per-vertex alpha: it
// works on WebGPU and WebGL2. Skyline's tread texture (grooves and a rubber-weight mask) is kept as an alpha map.
//   const skids = createSkidMarks(scene);  skids.update(dt, { x, y, z, heading, speed, slipSpeed, hand, brake, wet })
//   skids.reset()  (when the car is teleported)  skids.count  (segments laid, for tests)
import * as THREE from 'three/webgpu';

export const SKID = {
  budget: 600,        // ribbon segments kept (the oldest are overwritten)
  spacing: 0.4,       // metres between points along a wheel's track
  halfWidth: 0.14,    // half the tyre's contact width (m)
  axle: 1.3,          // rear axle behind the car's origin (m)
  track: 0.78,        // half the track (m)
  lift: 0.03,         // height above the road (m)
  slipStart: 2.2,     // m/s sideways slide where marks begin
  slipFull: 6,        // m/s for full darkness
  minSpeed: 5,        // m/s: no marks below this
  brakeSpeed: 14,     // m/s: hard braking marks above this
  maxAlpha: 0.62,
  wetFactor: 0.45     // marks are fainter on a wet road
};

// Skyline's tread, 64 x 128: shoulders and a centre groove carry less rubber, with streaks along the tyre
function treadTexture() {
  const w = 64, h = 128, data = new Uint8Array(w * h * 4);
  let seed = 7223;
  const rnd = () => ((seed = Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let x = 0; x < w; x++) {
    const u = (x + 0.5) / w - 0.5, groove = Math.min(Math.abs(u), Math.abs(Math.abs(u) - 0.237));
    const pressure = (0.87 + 0.13 * rnd()) * (0.51 + 0.49 * Math.min(1, Math.max(0, (groove - 0.013) * 76)));
    for (let y = 0; y < h; y++) {
      const edge = Math.min(1, Math.max(0, (0.492 - Math.abs(u) + 0.021 * (rnd() - 0.5)) * 13));
      const a = Math.min(1, pressure * edge * (0.76 + 0.34 * rnd())) * 255;
      const i = (y * w + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = 255; data[i + 3] = a;
    }
  }
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

export function createSkidMarks(scene, opts = {}) {
  const C = { ...SKID, ...opts };
  const n = C.budget * 4;
  const pos = new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const col = new THREE.BufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage);
  const uv = new THREE.BufferAttribute(new Float32Array(n * 2), 2).setUsage(THREE.DynamicDrawUsage);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', pos); geo.setAttribute('color', col); geo.setAttribute('uv', uv);
  const idx = [];
  for (let i = 0; i < n; i += 4) idx.push(i, i + 1, i + 2, i + 2, i + 1, i + 3);
  geo.setIndex(idx);
  geo.setDrawRange(0, 0);
  const mat = new THREE.MeshBasicMaterial({
    color: 0x070706, vertexColors: true, transparent: true, depthWrite: false, alphaMap: null,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide
  });
  mat.map = treadTexture();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'Tyre skid marks';
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  mesh.matrixAutoUpdate = false;
  scene.add(mesh);

  let slot = 0, count = 0, v = 0;
  const wheels = [{ side: 1, on: false, x: 0, y: 0, z: 0 }, { side: -1, on: false, x: 0, y: 0, z: 0 }];
  const api = { mesh, get count() { return count; }, get slot() { return slot; } };

  api.reset = () => { slot = count = 0; for (const w of wheels) w.on = false; geo.setDrawRange(0, 0); };

  function lay(w, x, y, z, dx, dz, alpha, along) {
    // a ribbon from the wheel's last point to this one: 4 vertices, perpendicular to travel
    const len = Math.hypot(dx, dz) || 1, px = -dz / len * C.halfWidth, pz = dx / len * C.halfWidth;
    const i = slot * 4;
    const set = (k, X, Z, Y, u, vv) => {
      pos.setXYZ(i + k, X, Y, Z);
      col.setXYZW(i + k, 1, 1, 1, alpha);
      uv.setXY(i + k, u, vv);
    };
    set(0, w.x - px, w.z - pz, w.y, 0, v);
    set(1, w.x + px, w.z + pz, w.y, 1, v);
    set(2, x - px, z - pz, y, 0, v + along);
    set(3, x + px, z + pz, y, 1, v + along);
    v = (v + along) % 64;
    slot = (slot + 1) % C.budget;
    count = Math.min(count + 1, C.budget);
    pos.needsUpdate = col.needsUpdate = uv.needsUpdate = true;
    geo.setDrawRange(0, count * 6);
  }

  /** s: { x, y, z, heading, speed (m/s, signed), slipSpeed (m/s sideways), hand (0/1), brake (0/1), wet (0..1) } */
  api.update = (dt, s) => {
    const fwd = Math.abs(s.speed);
    let strength = 0;
    if (fwd > C.minSpeed || Math.abs(s.slipSpeed || 0) > C.slipStart && fwd > 2) {
      const slide = Math.min(1, Math.max(0, (Math.abs(s.slipSpeed || 0) - C.slipStart) / (C.slipFull - C.slipStart)));
      const handbrake = s.hand ? 0.85 : 0;
      const hard = s.brake && fwd > C.brakeSpeed ? Math.min(1, 0.35 + (fwd - C.brakeSpeed) / 25) : 0;
      strength = Math.max(slide, handbrake, hard);
    }
    strength *= C.maxAlpha * (1 - C.wetFactor * (s.wet || 0));
    const sin = Math.sin(s.heading), cos = Math.cos(s.heading);
    for (const w of wheels) {
      if (strength <= 0.02) { w.on = false; continue; }
      // the rear wheel: behind the origin along the car, to its left (+) or right (-)
      const x = s.x - sin * C.axle + cos * C.track * w.side, z = s.z - cos * C.axle - sin * C.track * w.side, y = s.y + C.lift;
      if (!w.on) { w.on = true; w.x = x; w.y = y; w.z = z; continue; }
      const dx = x - w.x, dz = z - w.z, d = Math.hypot(dx, dz);
      if (d > 8) { w.x = x; w.y = y; w.z = z; continue; } // (a teleport)
      if (d < C.spacing) continue;
      lay(w, x, y, z, dx, dz, strength, d / 2);
      w.x = x; w.y = y; w.z = z;
    }
  };
  api.dispose = () => { scene.remove(mesh); geo.dispose(); mat.dispose(); mat.map.dispose(); };
  return api;
}
