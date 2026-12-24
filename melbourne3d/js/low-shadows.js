// Ground shadows when there are no shadow maps (Low, or shadows stepped down): one instanced draw of soft quads stretched
// away from the sun (vehicles, people, trees, poles and lamp posts), plus one strip of contact darkening along the feet of
// nearby buildings. Nothing is drawn while the sun casts real shadows, so there are never two shadows. ?noblobs turns it off.
import * as THREE from 'three/webgpu';
import { Fn, abs, attribute, length, max, min, smoothstep, uv, vec3, positionWorld } from 'three/tsl';
import { terrainHeight } from './terrain.js';

const MAX = 1400, STATIC_R = 90, MOVE_R = 110, LIFT = 0.035, MAX_COT = 2.6, WALL_R = 80, WALL_W = 0.9, WALL_VERTS = 24000;

export function createLowShadows({ scene, sun, cm, traffic, trees = [], lamps = [] }) {
  if (new URLSearchParams(location.search).has('noblobs')) return { update() {} };
  const material = (alphaNode) => {
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    m.colorNode = vec3(0.008, 0.012, 0.025);
    m.opacityNode = alphaNode;
    return m;
  };
  const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const data = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 2), 2); // (alpha, corner roundness)
  data.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('shade', data);
  const mesh = new THREE.InstancedMesh(geo, material(Fn(() => {
    const s = attribute('shade', 'vec2');
    const q = abs(uv().mul(2).sub(1)).sub(s.y.oneMinus());
    const d = length(max(q, 0)).add(min(max(q.x, q.y), 0)).sub(s.y);
    // fades out with distance, where the list ends
    const far = smoothstep(70, 105, length(positionWorld.sub(THREE.TSL.cameraPosition).xz)).oneMinus();
    return smoothstep(-0.5, 0.04, d).oneMinus().mul(s.x).mul(far);
  })()), MAX);
  mesh.name = 'LowShadows'; mesh.frustumCulled = false; mesh.renderOrder = 997; mesh.count = 0;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

  const wallGeo = new THREE.BufferGeometry();
  const wallPos = new THREE.BufferAttribute(new Float32Array(WALL_VERTS * 3), 3), wallA = new THREE.BufferAttribute(new Float32Array(WALL_VERTS), 1);
  wallGeo.setAttribute('position', wallPos); wallGeo.setAttribute('dark', wallA); wallGeo.setDrawRange(0, 0);
  const walls = new THREE.Mesh(wallGeo, material(attribute('dark', 'float')));
  walls.name = 'LowContact'; walls.frustumCulled = false; walls.renderOrder = 996;
  scene.add(mesh, walls);

  let n = 0, nStatic = 0, timer = 0, lastX = 1e9, lastZ = 1e9, lastStrength = -1;
  let sx = 0, sz = 0, cot = 1, strength = 0; // unit direction the shadows fall, metres of shadow per metre of height, 0..1
  const m = mesh.instanceMatrix.array, a = data.array;
  // a quad: centre, its two full-extent axes (any parallelogram), alpha and corner roundness
  function quad(cx, cy, cz, ax, ay, az, bx, by, bz, alpha, round) {
    if (n >= MAX) return;
    const o = n * 16;
    m[o] = ax; m[o + 1] = ay; m[o + 2] = az; m[o + 3] = 0;
    m[o + 4] = 0; m[o + 5] = 1; m[o + 6] = 0; m[o + 7] = 0;
    m[o + 8] = bx; m[o + 9] = by; m[o + 10] = bz; m[o + 11] = 0;
    m[o + 12] = cx; m[o + 13] = cy + LIFT; m[o + 14] = cz; m[o + 15] = 1;
    a[n * 2] = alpha; a[n * 2 + 1] = round; n++;
  }
  // from (x, y, z) running len metres away from the sun, width w, following the ground
  function streak(x, y, z, from, len, w, alpha, round) {
    const dy = terrainHeight(x + sx * (from + len), z + sz * (from + len)) - terrainHeight(x + sx * from, z + sz * from);
    const y0 = y + terrainHeight(x + sx * from, z + sz * from) - terrainHeight(x, z), c = from + len / 2;
    quad(x + sx * c, y0 + dy / 2, z + sz * c, sx * len, dy, sz * len, -sz * w, 0, sx * w, alpha, round);
  }
  // a vehicle: its footprint (axes a and b) sheared along whichever axis lies nearer the sun's line, so it stays car-shaped
  function vehicle(x, y, z, ax, ay, az, bx, by, bz, h) {
    const len = h * cot, da = (ax * sx + az * sz) / (Math.hypot(ax, az) || 1), db = (bx * sx + bz * sz) / (Math.hypot(bx, bz) || 1);
    const ox = sx * len, oz = sz * len;
    if (Math.abs(da) > Math.abs(db)) { const k = da < 0 ? -1 : 1; ax += ox * k; az += oz * k; } else { const k = db < 0 ? -1 : 1; bx += ox * k; bz += oz * k; }
    quad(x + ox / 2, y, z + oz / 2, ax * 1.08, ay, az * 1.08, bx * 1.08, by, bz * 1.08, 0.6 * strength, 0.45);
  }

  const poles = [];
  let poleMesh = null;
  function statics(px, pz) {
    n = 0;
    if (strength > 0) {
      if (!poleMesh && (poleMesh = scene.getObjectByName('TramPoles'))) {
        const e = poleMesh.instanceMatrix.array;
        for (let i = 0; i < poleMesh.count; i++) poles.push({ x: e[i * 16 + 12], z: e[i * 16 + 14] });
      }
      const near = (p, r) => Math.abs(p.x - px) < r && Math.abs(p.z - pz) < r;
      for (const t of trees) {
        if (!near(t, STATIC_R)) continue;
        const y = t.y ?? terrainHeight(t.x, t.z);
        streak(t.x, y, t.z, 0, 3.6 * cot + 0.3, 0.45, 0.42 * strength, 0.6);
        streak(t.x, y, t.z, 5.5 * cot - 2.6, 5.2 + 1.6 * cot, 5.2, 0.45 * strength, 1); // the crown
      }
      const post = (p) => { if (!p.down && near(p, STATIC_R)) streak(p.x, terrainHeight(p.x, p.z), p.z, 0, 8 * cot + 0.3, 0.32, 0.4 * strength, 0.5); };
      for (const p of poles) post(p);
      for (const p of lamps) post(p);
    }
    nStatic = n;
  }

  const fleets = [];
  function dynamics(px, pz) {
    n = nStatic;
    const near = (x, z) => Math.abs(x - px) < MOVE_R && Math.abs(z - pz) < MOVE_R;
    if (strength > 0) {
      if (!fleets.length) for (const [name, h] of [['CarShadows', 1.15], ['BusShadows', 2.8]]) { const o = scene.getObjectByName(name); if (o) fleets.push({ o, h }); }
      for (const { o, h } of fleets) {
        const e = o.instanceMatrix.array;
        for (let i = 0, k = 0; i < o.count; i++, k += 16) {
          if ((e[k] === 0 && e[k + 2] === 0) || !near(e[k + 12], e[k + 14])) continue;
          vehicle(e[k + 12], e[k + 13] - 0.02, e[k + 14], e[k], e[k + 1], e[k + 2], e[k + 8], e[k + 9], e[k + 10], h);
        }
      }
      const car = cm.entities.car;
      if (car && near(car.position.x, car.position.z)) {
        const s = Math.sin(car.heading), c = Math.cos(car.heading), p = car.position;
        vehicle(p.x, p.y, p.z, c * 2, 0, -s * 2, s * 4.7, 0, c * 4.7, 1.15);
      }
    }
    // people keep a faint patch under their feet whatever the sky
    const person = (x, y, z) => {
      quad(x, y, z, 0.75, 0, 0, 0, 0, 0.75, 0.3, 1);
      if (strength > 0) { const len = 1.6 * cot + 0.35; quad(x + sx * len / 2, y, z + sz * len / 2, sx * len, 0, sz * len, -sz * 0.6, 0, sx * 0.6, 0.55 * strength, 1); }
    };
    for (const p of traffic.peds || []) if (p.placed && !p.dead && near(p.x, p.z)) person(p.x, p.y ?? p.gy ?? terrainHeight(p.x, p.z), p.z);
    const me = cm.activeMode === 'person' ? cm.entities.person : null;
    if (me) person(me.position.x, me.position.y, me.position.z);
  }

  function wallStrips(px, pz) {
    let v = 0;
    const pos = wallPos.array, dk = wallA.array;
    const put = (x, y, z, d) => { pos[v * 3] = x; pos[v * 3 + 1] = y; pos[v * 3 + 2] = z; dk[v] = d; v++; };
    const seen = new Set();
    for (const c of cm.nearColliders(px, pz, WALL_R)) {
      const ring = c.polygon?.outer;
      if (!ring || seen.has(c.polygon)) continue;
      seen.add(c.polygon);
      for (let i = 0; i < ring.length; i++) {
        const p = ring[i], q = ring[(i + 1) % ring.length];
        const ax = p.x ?? p[0], az = p.z ?? p[1], bx = q.x ?? q[0], bz = q.z ?? q[1];
        const len = Math.hypot(bx - ax, bz - az);
        if (!(len > 0.5) || Math.hypot((ax + bx) / 2 - px, (az + bz) / 2 - pz) > WALL_R) continue;
        const nx = -(bz - az) / len * WALL_W, nz = (bx - ax) / len * WALL_W, steps = Math.ceil(len / 8);
        for (let k = 0; k < steps && v + 12 <= WALL_VERTS; k++) {
          const x0 = ax + (bx - ax) * k / steps, z0 = az + (bz - az) * k / steps, x1 = ax + (bx - ax) * (k + 1) / steps, z1 = az + (bz - az) * (k + 1) / steps;
          const y0 = terrainHeight(x0, z0) + LIFT, y1 = terrainHeight(x1, z1) + LIFT;
          for (const s of [1, -1]) { // (either side: the inner one is hidden by the wall itself)
            const o0 = terrainHeight(x0 + nx * s, z0 + nz * s) + LIFT, o1 = terrainHeight(x1 + nx * s, z1 + nz * s) + LIFT;
            put(x0, y0, z0, 0.45); put(x1, y1, z1, 0.45); put(x1 + nx * s, o1, z1 + nz * s, 0);
            put(x0, y0, z0, 0.45); put(x1 + nx * s, o1, z1 + nz * s, 0); put(x0 + nx * s, o0, z0 + nz * s, 0);
          }
        }
      }
    }
    wallGeo.setDrawRange(0, v);
    wallPos.needsUpdate = wallA.needsUpdate = true;
  }

  function update(dt, camera) {
    const on = !sun.castShadow;
    mesh.visible = walls.visible = on;
    if (!on) return;
    const d = sun.position, horiz = Math.hypot(d.x, d.z), elev = d.y / (Math.hypot(horiz, d.y) || 1);
    cot = Math.min(MAX_COT, horiz / Math.max(0.05, d.y));
    sx = -d.x / (horiz || 1); sz = -d.z / (horiz || 1);
    // direct light: full on a clear day, fainter at dusk, none under overcast or moonlight
    const t = Math.min(1, Math.max(0, (sun.intensity - 2.3) / 2.5));
    strength = elev > 0.05 ? t * (cot > 1.6 ? 0.82 : 1) : 0;
    const focus = cm.entities[cm.activeMode]?.position || camera.position;
    const px = focus.x, pz = focus.z;
    const moved = Math.hypot(px - lastX, pz - lastZ);
    if ((timer -= dt) <= 0 || moved > 12 || Math.abs(strength - lastStrength) > 0.05) {
      if (moved > 12 || timer < -5 || lastStrength < 0) wallStrips(px, pz);
      if (moved > 12) { lastX = px; lastZ = pz; }
      lastStrength = strength; timer = 0.5;
      statics(px, pz);
    }
    dynamics(px, pz);
    mesh.count = n;
    mesh.instanceMatrix.clearUpdateRanges(); mesh.instanceMatrix.addUpdateRange(0, n * 16); mesh.instanceMatrix.needsUpdate = true;
    data.clearUpdateRanges(); data.addUpdateRange(0, n * 2); data.needsUpdate = true;
  }
  return { update, mesh, walls, debug: () => ({ n, nStatic, strength, cot, sx, sz, sun: sun.intensity, on: !sun.castShadow, trees: trees.length, poles: poles.length, lamps: lamps.length, walls: wallGeo.drawRange.count }) };
}
