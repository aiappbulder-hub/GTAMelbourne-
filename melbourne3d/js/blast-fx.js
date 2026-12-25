// What flies out of an explosion, in few draw calls: every kind of thing is one InstancedMesh, so a street of burning cars costs the same
// five calls as one car. Used by js/car-fire.js (which keeps the fireball flipbook, the flames and the lights).
//   smoke    billboards turned to the camera, sorted back to front; a puff can start as fire (`hot`) and roll over into black smoke
//   sparks   thin bright streaks along the way they fly, a bounce, gone in a second
//   chunks   doors, a bonnet, a boot lid, panels and glass: tumble, bounce, lie on the road, shrink away
//   wheels   come off, bounce, roll away upright and fall over
//   ring     the shock wave's ring of dust on the ground (two in the pool); scorch marks on the road (six), laid to its slope
import * as THREE from 'three/webgpu';
import { attribute, texture, uv, vec4 } from 'three/tsl';
import { QUALITY, POTATO } from './quality.js';

const LOW = QUALITY === 'low';
const N = POTATO ? { smoke: 44, sparks: 24, chunks: 18, wheels: 4 } : LOW ? { smoke: 60, sparks: 34, chunks: 26, wheels: 6 } : { smoke: 110, sparks: 70, chunks: 44, wheels: 8 };
const rnd = (a, b) => a + Math.random() * (b - a);
const G = 13;

function canvasTex(size, draw) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function createBlastFx({ scene, smokeTex, camera = () => null, ground = () => 0 }) {
  const zero = new THREE.Matrix4().makeScale(0, 0, 0), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), qc = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), v = new THREE.Vector3();
  const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
  let warm = 90; // (each kind is drawn, too small to see, for its first frames, so its shader isn't compiled in the middle of the first blast)
  function pool(name, geo, mat, n, tint) {
    const mesh = new THREE.InstancedMesh(geo, mat, n);
    mesh.name = name; mesh.frustumCulled = false; mesh.castShadow = false; mesh.receiveShadow = false; mesh.userData.noCull = true;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < n; i++) mesh.setMatrixAt(i, zero);
    const col = new THREE.InstancedBufferAttribute(new Float32Array(n * 4).fill(1), 4); col.setUsage(THREE.DynamicDrawUsage);
    if (tint) geo.setAttribute('tint', col);
    mesh.count = 1; scene.add(mesh);
    return { mesh, col, items: Array.from({ length: n }, () => ({ t: 0 })), next: 0, live: 0 };
  }
  const take = (P) => { // a free one, or the one nearest its end
    let best = P.items[0]; for (const it of P.items) { if (it.t <= 0) return it; if (it.t < best.t) best = it; } return best;
  };
  const tint = attribute('tint', 'vec4');
  const smokeMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
  smokeMat.colorNode = vec4(tint.rgb, texture(smokeTex).a.pow(1.7).mul(tint.a));
  const smoke = pool('BlastSmoke', new THREE.PlaneGeometry(1, 1), smokeMat, N.smoke, true); smoke.mesh.renderOrder = 2;
  const sparkMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  sparkMat.colorNode = vec4(tint.rgb, tint.a);
  const sparks = pool('BlastSparks', new THREE.BoxGeometry(1, 1, 1), sparkMat, N.sparks, true); sparks.mesh.renderOrder = 3;
  const chunkMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.7, metalness: 0.35 });
  chunkMat.colorNode = vec4(tint.rgb, 1);
  const chunks = pool('BlastChunks', new THREE.BoxGeometry(1, 1, 1), chunkMat, N.chunks, true);
  // a burnt wheel: the tyre and a paler rim, 0.66 m across
  const tyre = new THREE.LatheGeometry([[0.0, -0.05], [0.17, -0.06], [0.2, -0.1], [0.3, -0.11], [0.33, -0.07], [0.33, 0.07], [0.3, 0.11], [0.2, 0.1], [0.17, 0.06], [0.0, 0.05]].map(([r, y]) => new THREE.Vector2(r, y)), 12);
  { const pos = tyre.attributes.position, c = new Float32Array(pos.count * 3); for (let i = 0; i < pos.count; i++) c.fill(Math.hypot(pos.getX(i), pos.getZ(i)) < 0.19 ? 0.16 : 0.018, i * 3, i * 3 + 3); tyre.setAttribute('color', new THREE.BufferAttribute(c, 3)); }
  const wheels = pool('BlastWheels', tyre, new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide }), N.wheels, false);

  const flat = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
  const ringTex = canvasTex(128, (g, S) => { const r = g.createRadialGradient(S / 2, S / 2, S * 0.3, S / 2, S / 2, S / 2); r.addColorStop(0, 'rgba(255,240,215,0)'); r.addColorStop(0.72, 'rgba(255,236,205,.55)'); r.addColorStop(0.86, 'rgba(255,250,240,.95)'); r.addColorStop(1, 'rgba(255,240,215,0)'); g.fillStyle = r; g.fillRect(0, 0, S, S); });
  const rings = [0, 1].map(() => { const m = new THREE.Mesh(flat, new THREE.MeshBasicNodeMaterial({ map: ringTex, transparent: true, depthWrite: false, opacity: 0 })); m.name = 'BlastRing'; m.frustumCulled = false; m.renderOrder = 2; m.scale.setScalar(0.001); m.userData.t = 0; scene.add(m); return m; });
  const scorchTex = canvasTex(128, (g, S) => {
    const soft = (x, y, r, a) => { const k = g.createRadialGradient(x, y, 0, x, y, r); k.addColorStop(0, `rgba(8,7,6,${a})`); k.addColorStop(0.55, `rgba(10,8,7,${a * 0.6})`); k.addColorStop(1, 'rgba(12,10,8,0)'); g.fillStyle = k; g.fillRect(0, 0, S, S); };
    soft(S / 2, S / 2, S * 0.36, 0.95);
    for (let i = 0; i < 26; i++) { const a = (i / 26) * 6.283 + rnd(-0.1, 0.1), r = rnd(0.2, 0.36) * S; soft(S / 2 + Math.cos(a) * r, S / 2 + Math.sin(a) * r, S * rnd(0.05, 0.12), 0.5); }
    g.lineCap = 'round'; for (let i = 0; i < 22; i++) { const a = rnd(0, 6.283), r = rnd(0.34, 0.47) * S; g.strokeStyle = `rgba(10,8,7,${rnd(0.12, 0.35)})`; g.lineWidth = rnd(1, 3.5); g.beginPath(); g.moveTo(S / 2 + Math.cos(a) * S * 0.2, S / 2 + Math.sin(a) * S * 0.2); g.lineTo(S / 2 + Math.cos(a) * r, S / 2 + Math.sin(a) * r); g.stroke(); }
  });
  const scorches = Array.from({ length: LOW ? 4 : 6 }, () => { const m = new THREE.Mesh(flat, new THREE.MeshBasicNodeMaterial({ map: scorchTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })); m.name = 'BlastScorch'; m.visible = false; m.renderOrder = 1; m.userData.t = 0; scene.add(m); return m; });
  let rn = 0, sc = 0;

  /** One puff. dark 0..1, hot 0..1 (starts as fire), vel an extra push [x, y, z] */
  function puff(x, y, z, big = 1, dark = 0.5, life = 1.8, hot = 0, vel = null) {
    const u = take(smoke);
    u.x = x + rnd(-0.3, 0.3); u.y = y; u.z = z + rnd(-0.3, 0.3); u.t = u.life = life * rnd(0.8, 1.2); u.big = big; u.hot = hot; u.shade = 0.02 + 0.3 * (1 - dark) ** 1.5;
    u.vx = rnd(0.2, 0.9) + (vel ? vel[0] : 0); u.vy = rnd(1.2, 2.2) + (vel ? vel[1] : 0); u.vz = vel ? vel[2] : 0; u.a = rnd(0, 6.28); u.w = rnd(-0.6, 0.6) * (1 + hot); u.drag = vel ? 2.2 : 0;
  }
  function spark(x, y, z, vx, vy, vz, life = 0.9) { const u = take(sparks); Object.assign(u, { x, y, z, vx, vy, vz, t: life, life, fl: ground(x, z, y) + 0.03 }); }
  /** Sparks where metal scrapes the road */
  function scrape(x, y, z, vx, vz, n = 6) { for (let i = 0; i < n; i++) spark(x + rnd(-0.7, 0.7), y + 0.08, z + rnd(-0.7, 0.7), vx * 0.5 + rnd(-3, 3), rnd(1, 4), vz * 0.5 + rnd(-3, 3), rnd(0.3, 0.6)); }
  function chunk(x, y, z, sx, sy, sz, col, sp, up, life) {
    const u = take(chunks), a = rnd(0, 6.28);
    u.q ||= new THREE.Quaternion(); u.ax ||= new THREE.Vector3();
    u.x = x + Math.cos(a) * 0.6; u.y = y; u.z = z + Math.sin(a) * 0.6; u.vx = Math.cos(a) * sp; u.vz = Math.sin(a) * sp; u.vy = up; u.sx = sx; u.sy = sy; u.sz = sz; u.col = col; u.t = u.life = life;
    u.q.setFromAxisAngle(Y, a); u.ax.set(rnd(-1, 1), rnd(-0.4, 0.4), rnd(-1, 1)).normalize(); u.w = rnd(5, 13); u.fl = ground(u.x, u.z, y); u.rest = false; u.next = 0;
  }
  function wheel(x, y, z) {
    const u = take(wheels), a = rnd(0, 6.28), sp = rnd(4, 8.5);
    Object.assign(u, { x, y: y + 0.4, z, a, vx: Math.sin(a) * sp, vz: Math.cos(a) * sp, vy: rnd(4, 8), roll: 0, lean: rnd(-0.2, 0.2), t: 14, life: 14, fl: ground(x, z, y), next: 0 });
  }
  const BLACK = [0.02, 0.019, 0.018], GLASS = [0.62, 0.75, 0.78];
  /** A car goes up at (x, y, z): paint = its colour (0..1 linear) or null for a blast with no car in it */
  function burst(x, y, z, k = 1, paint = null) {
    const few = POTATO ? 0.5 : LOW ? 0.7 : 1, n = (c) => Math.max(1, Math.round(c * few));
    // the fire rolls outwards and up, and turns to smoke as it goes; a column of black smoke follows it up
    for (let i = 0; i < n(11); i++) { const a = rnd(0, 6.28), d = rnd(2, 5.5) * k; puff(x + Math.cos(a) * 0.6, y + rnd(0.3, 1.6) * k, z + Math.sin(a) * 0.6, rnd(1.5, 2.5) * k, 1, rnd(1.6, 2.4), 1, [Math.cos(a) * d, rnd(1, 5) * k, Math.sin(a) * d]); }
    for (let i = 0; i < n(9); i++) puff(x + rnd(-1.2, 1.2) * k, y + rnd(1, 3) * k, z + rnd(-1.2, 1.2) * k, rnd(1.6, 3) * k, 1, rnd(3, 4.6), 0.35, [rnd(-0.8, 0.8), rnd(2, 4.5), rnd(-0.8, 0.8)]);
    for (let i = 0; i < n(30); i++) { const a = rnd(0, 6.28), sp = rnd(6, 18) * Math.sqrt(k); spark(x, y + 0.4, z, Math.cos(a) * sp, rnd(4, 14), Math.sin(a) * sp, rnd(0.6, 1.4)); }
    if (paint) {
      const c = paint.map((t) => t * 0.4 + 0.008), sp = () => rnd(3, 8.5);
      chunk(x, y + 0.8, z, 1.25, 0.05, 0.95, c, sp(), rnd(8, 12.5), 16); // the bonnet
      for (let i = 0; i < 2; i++) chunk(x, y + 0.7, z, 0.06, 0.62, 1.05, c, sp(), rnd(5, 10), 16); // two doors
      if (!POTATO) chunk(x, y + 0.8, z, 1.2, 0.05, 0.6, c, sp(), rnd(6, 10), 14); // the boot lid
      for (let i = 0; i < n(10); i++) chunk(x, y + 1, z, rnd(0.03, 0.09), 0.012, rnd(0.03, 0.09), GLASS, rnd(4, 10), rnd(3, 8), rnd(2.5, 5));
      for (let i = 0; i < (POTATO ? 1 : 2); i++) wheel(x, y, z);
    }
    for (let i = 0; i < n(8); i++) chunk(x, y + 0.5, z, rnd(0.1, 0.4), rnd(0.04, 0.14), rnd(0.12, 0.5), BLACK, rnd(4, 11), rnd(5, 12), rnd(6, 11));
    const r = rings[rn++ % rings.length]; r.position.set(x, ground(x, z, y) + 0.12, z); r.userData.t = 0.55; r.userData.big = 13 * k; r.visible = true;
    scorch(x, y, z, 4.2 * k);
  }
  function scorch(x, y, z, r, life = 80) {
    const m = scorches[sc++ % scorches.length], g = (a, b) => ground(x + a, z + b, y), h = g(0, 0), e = Math.min(1.5, r);
    let gx = (g(e, 0) - g(-e, 0)) / (2 * e), gz = (g(0, e) - g(0, -e)) / (2 * e); if (Math.abs(gx) > 0.4) gx = 0; if (Math.abs(gz) > 0.4) gz = 0;
    m.position.set(x, h + 0.035, z); m.quaternion.setFromUnitVectors(Y, v.set(-gx, 1, -gz).normalize()).multiply(q.setFromAxisAngle(Y, rnd(0, 6.28)));
    m.scale.setScalar(r); m.userData.t = life; m.visible = true;
  }

  const order = [];
  function drawSmoke(dt) {
    const cam = camera(); order.length = 0;
    for (const u of smoke.items) {
      if (u.t <= 0) continue;
      u.t -= dt; if (u.t <= 0) continue;
      const k = 1 - u.t / u.life, d = u.drag ? Math.exp(-u.drag * dt) : 1;
      if (u.drag) { u.vx = (u.vx - 0.6) * d + 0.6; u.vz *= d; u.vy = (u.vy - 1.6) * d + 1.6; }
      u.x += u.vx * dt; u.y += u.vy * (1 - 0.5 * k) * dt; u.z += u.vz * dt; u.a += u.w * dt;
      u.d = cam ? (u.x - cam.position.x) ** 2 + (u.y - cam.position.y) ** 2 + (u.z - cam.position.z) ** 2 : 0; u.k = k;
      order.push(u);
    }
    smoke.live = order.length;
    if (order.length > 1) order.sort((a, b) => b.d - a.d);
    if (cam) cam.getWorldQuaternion(qc);
    for (let i = 0; i < order.length; i++) {
      const u = order[i], k = u.k, big = (0.9 + (u.hot ? 2.1 * Math.sqrt(k) : 2.4 * k)) * u.big;
      m4.compose(p.set(u.x, u.y, u.z), q.copy(qc).multiply(q2.setFromAxisAngle(Z, u.a)), s.set(big, big, big)); smoke.mesh.setMatrixAt(i, m4);
      const f = u.hot * Math.max(0, 1 - k / 0.32), c = smoke.col.array, j = i * 4, sh = u.shade;
      c[j] = sh + f * (0.35 + 1.25 * f); c[j + 1] = sh + f * (0.13 + 0.62 * f); c[j + 2] = sh + f * (0.035 + 0.13 * f);
      c[j + 3] = Math.min(1, k * (u.hot === 1 ? 20 : 8)) * (1 - k) * (0.72 + 0.28 * u.hot);
    }
    show(smoke, order.length);
  }
  function show(P, n) {
    P.live = n; const m = P.mesh;
    if (!n && warm <= 0) { m.visible = false; return; }
    if (!n) m.setMatrixAt(0, zero);
    m.visible = true; m.count = Math.max(1, n); m.instanceMatrix.needsUpdate = true; P.col.needsUpdate = true;
  }
  function update(dt) {
    if (warm > 0) warm--;
    drawSmoke(dt);
    let n = 0;
    for (const u of sparks.items) {
      if (u.t <= 0 || (u.t -= dt) <= 0) continue;
      u.vy -= G * dt; u.x += u.vx * dt; u.y += u.vy * dt; u.z += u.vz * dt;
      if (u.y < u.fl) { u.y = u.fl; u.vy = Math.abs(u.vy) * 0.35; u.vx *= 0.6; u.vz *= 0.6; }
      const sp = Math.hypot(u.vx, u.vy, u.vz), k = u.t / u.life; v.set(u.vx, u.vy, u.vz).multiplyScalar(1 / (sp || 1));
      m4.compose(p.set(u.x, u.y, u.z), q.setFromUnitVectors(Z, v), s.set(0.045, 0.045, 0.1 + sp * 0.05)); sparks.mesh.setMatrixAt(n, m4);
      sparks.col.array.set([2.2, 0.5 + 1.1 * k, 0.1 + 0.5 * k * k, Math.min(1, k * 2)], n * 4); n++;
    }
    show(sparks, n); n = 0;
    for (const u of chunks.items) {
      if (u.t <= 0 || (u.t -= dt) <= 0) continue;
      if (!u.rest) {
        u.vy -= G * dt; u.x += u.vx * dt; u.y += u.vy * dt; u.z += u.vz * dt;
        if ((u.next -= dt) < 0) { u.next = 0.2; u.fl = ground(u.x, u.z, u.y); }
        u.q.premultiply(q2.setFromAxisAngle(u.ax, u.w * dt));
        // how far its lowest corner is under its middle, as it is turned now
        const low = lowest(u);
        if (u.y - low < u.fl) {
          u.y = u.fl + low;
          if (Math.abs(u.vy) < 1.6) { lie(u); } else { u.vy = Math.abs(u.vy) * 0.32; u.vx *= 0.6; u.vz *= 0.6; u.w *= 0.55; u.ax.set(rnd(-1, 1), rnd(-0.3, 0.3), rnd(-1, 1)).normalize(); }
        }
      }
      const k = Math.min(1, u.t / 0.8);
      m4.compose(p.set(u.x, u.y, u.z), u.q, s.set(u.sx * k, u.sy * k, u.sz * k)); chunks.mesh.setMatrixAt(n, m4);
      chunks.col.array.set([u.col[0], u.col[1], u.col[2], 1], n * 4); n++;
    }
    show(chunks, n); n = 0;
    for (const u of wheels.items) {
      if (u.t <= 0 || (u.t -= dt) <= 0) continue;
      const sp = Math.hypot(u.vx, u.vz);
      u.x += u.vx * dt; u.z += u.vz * dt;
      if ((u.next -= dt) < 0) { u.next = 0.15; u.fl = ground(u.x, u.z, u.y); }
      const r = 0.33 * Math.cos(u.lean) + 0.1 * Math.abs(Math.sin(u.lean));
      u.vy -= G * dt; u.y += u.vy * dt;
      if (u.y < u.fl + r) { u.y = u.fl + r; u.vy = u.vy < -1.5 ? -u.vy * 0.5 : 0; const d = Math.exp(-0.55 * dt); u.vx *= d; u.vz *= d; }
      u.roll += (sp / 0.33) * dt;
      if (sp < 2 || Math.abs(u.lean) > 0.35) { u.lean += Math.sign(u.lean || 1) * (0.5 + Math.abs(u.lean) * 5) * dt; const d = Math.exp(-2.5 * dt); u.vx *= d; u.vz *= d; } // (slows, wobbles and falls over)
      if (Math.abs(u.lean) >= Math.PI / 2) { u.lean = (Math.sign(u.lean) * Math.PI) / 2; u.vx = u.vz = 0; }
      const k = Math.min(1, u.t / 0.8);
      q.setFromAxisAngle(Y, u.a).multiply(q2.setFromAxisAngle(Z, u.lean)).multiply(q2.setFromAxisAngle(X, u.roll)).multiply(q2.setFromAxisAngle(Z, Math.PI / 2));
      m4.compose(p.set(u.x, u.y, u.z), q, s.set(k, k, k)); wheels.mesh.setMatrixAt(n++, m4);
    }
    show(wheels, n);
    for (const m of rings) if (m.visible) {
      const u = m.userData; if (warm > 0 && u.t <= 0) continue;
      u.t -= dt; if (u.t <= 0) { m.visible = false; continue; }
      const k = 1 - u.t / 0.55; m.scale.setScalar(1 + u.big * (1 - (1 - k) ** 2.2)); m.material.opacity = 0.75 * (1 - k) ** 1.4;
    }
    for (const m of scorches) if (m.visible) { const u = m.userData; u.t -= dt; m.material.opacity = Math.max(0, Math.min(0.9, u.t / 12)); if (u.t <= 0) m.visible = false; }
  }
  const lowest = (u) => { let r = 0; for (const [ax, h] of [[X, u.sx], [Y, u.sy], [Z, u.sz]]) r += Math.abs(v.copy(ax).applyQuaternion(u.q).y) * h * 0.5; return r; };
  function lie(u) { // down flat on its biggest face
    const thin = u.sx <= u.sy && u.sx <= u.sz ? X : u.sy <= u.sz ? Y : Z;
    v.copy(thin).applyQuaternion(u.q); u.q.premultiply(q2.setFromUnitVectors(v, p.set(0, v.y < 0 ? -1 : 1, 0))); u.y = u.fl + lowest(u) + 0.006; u.rest = true;
  }
  return { puff, burst, scrape, scorch, update, low: LOW, get smokeLive() { return smoke.live; }, get live() { return { smoke: smoke.live, sparks: sparks.live, chunks: chunks.live, wheels: wheels.live, scorches: scorches.filter((m) => m.visible).length }; } };
}
