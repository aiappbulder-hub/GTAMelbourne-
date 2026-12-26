// Street furniture the player's car knocks down: light poles snap at the base and topple the way they were hit (and go
// dark); bins, cones, crates and scooters fly and tumble, bins spilling rubbish. Trees, tram poles, signal masts and
// buildings are not listed here, so they stay as they were. Only the player's car is tested. A hit instance is hidden in
// its InstancedMesh and stood in for by loose meshes; it is put back once the player is far away. With nothing hit the
// cost is a few hash lookups round the car.
import * as THREE from 'three';

export const KNOCK = {
  moving: 12,          // most things falling or flying at once
  down: 40,            // most things lying about (the oldest is stood up again)
  restore: 130,        // m from the player at which a knocked thing goes back
  poleBreak: 9,        // world m/s (x2 = the speedo's km/h) a car needs to snap a light pole; slower just bumps
  poleKeeps: 0.82,     // share of its speed the car keeps through a pole ...
  fwyKeeps: 0.93,      // ... through a freeway's light pole (they are made to give way) and a small sign ...
  signKeeps: 0.97,
  deck: 2.5,           // m of height within which a car can hit something that stands on a freeway
  bitKeeps: 0.96,      // ... and through a bin
  halfW: 0.95, halfL: 2.2,
  litter: 90
};
const PROPS = /^(Furniture_(bin|wheelie|recycle|meter)|Clutter_(cone|crates|drums|pallet|scooter|barrier|arrowBoard))/;
const BINS = /bin|wheelie|recycle|drums|crates/;
const CELL = 8, key = (x, z) => Math.floor(x / CELL) * 100000 + Math.floor(z / CELL);

export function createKnockdown({ scene, lamps = [], posts = [], cm, ground }) {
  const hash = new Map(), seen = new WeakSet(), moving = [], down = [];
  const high = new Map(); // the freeways' posts, apart: they are up on their decks, not in the way of the street under them
  const put = (p, into = hash) => { const k = key(p.x, p.z); (into.get(k) || into.set(k, []).get(k)).push(p); };
  for (const p of posts) put({ x: p.x, z: p.z, r: p.r, post: p }, high);
  for (const l of lamps) put({ x: l.x, z: l.z, r: 0.18, lamp: l });
  const m4 = new THREE.Matrix4(), zero = new THREE.Matrix4().makeScale(0, 0, 0), v = new THREE.Vector3();
  const dark = new THREE.MeshStandardNodeMaterial({ color: 0x2a2c2e, roughness: 0.5 });
  let instanced = null, scanIn = 2, restoreIn = 1, lastX = 0, lastZ = 0;

  // the small props, by where they stand (some load late, so the scene is looked over more than once)
  function scan() {
    instanced = [];
    scene.traverse((o) => {
      if (!o.isInstancedMesh) return;
      instanced.push(o);
      if (!PROPS.test(o.name) || seen.has(o)) return;
      seen.add(o);
      for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, m4); put({ x: m4.elements[12], z: m4.elements[14], r: 0.35, mesh: o, i }); }
    });
  }
  // the instances that make up a lamp post: matched by shared vertex data (js/scene-culling.js splits the meshes into cells)
  function lampPieces(lamp) {
    const out = [];
    for (const part of lamp.parts) {
      const pos = part.mesh.geometry.attributes.position, mat = part.mesh.material;
      let found = false;
      for (const o of instanced) {
        if (found) break;
        if (o.material !== mat || o.geometry.attributes.position !== pos) continue;
        const s = o.boundingSphere;
        if (s && Math.hypot(s.center.x - part.x, s.center.z - part.z) > s.radius + 1) continue;
        for (let i = 0; i < o.count; i++) {
          o.getMatrixAt(i, m4);
          const e = m4.elements;
          if (Math.abs(e[12] - part.x) > 0.15 || Math.abs(e[14] - part.z) > 0.15 || Math.hypot(e[0], e[1], e[2]) < 1e-3) continue;
          out.push({ mesh: o, i, glow: !!part.glow }); found = true; break;
        }
      }
    }
    return out;
  }

  // lift instances out of their meshes into a group pivoted at (x, y, z)
  function lift(pieces, x, y, z, unlit) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    const back = pieces.map(({ mesh, i, glow }) => {
      const matrix = new THREE.Matrix4();
      mesh.getMatrixAt(i, matrix);
      const m = new THREE.Mesh(mesh.geometry, unlit && glow ? dark : mesh.material);
      m.matrixAutoUpdate = false;
      m.matrix.copy(matrix).premultiply(m4.makeTranslation(-x, -y, -z));
      m.castShadow = mesh.castShadow; m.receiveShadow = true; m.frustumCulled = false;
      g.add(m);
      mesh.setMatrixAt(i, zero); mesh.instanceMatrix.needsUpdate = true;
      return { mesh, i, matrix };
    });
    scene.add(g);
    return { g, back };
  }
  // a sign's board is part of the one mesh of every freeway sign: copied out, and flattened to nothing where it was
  function liftBoard(d, board) {
    const geo = board.mesh.geometry, [from, n] = board.range, copy = new THREE.BufferGeometry(), o = d.g.position;
    for (const [name, a] of Object.entries(geo.attributes)) copy.setAttribute(name, new THREE.BufferAttribute(a.array.slice(from * a.itemSize, (from + n) * a.itemSize), a.itemSize));
    const P = geo.attributes.position, was = P.array.slice(from * 3, (from + n) * 3);
    copy.translate(-o.x, -o.y, -o.z);
    const m = new THREE.Mesh(copy, board.mesh.material); m.frustumCulled = false;
    d.g.add(m);
    for (let i = from; i < from + n; i++) P.array.set(was.subarray(0, 3), i * 3);
    P.needsUpdate = true;
    d.board = { P, from, was, copy };
  }
  function standUp(d) {
    if (d.board) { d.board.P.array.set(d.board.was, d.board.from * 3); d.board.P.needsUpdate = true; d.board.copy.dispose(); }
    for (const b of d.back) { b.mesh.setMatrixAt(b.i, b.matrix); b.mesh.instanceMatrix.needsUpdate = true; }
    if (d.light) Object.assign(d.light.site, d.light.was);
    scene.remove(d.g);
    d.prop.gone = false;
    if (d.prop.lamp) d.prop.lamp.down = false;
    const m = moving.indexOf(d);
    if (m >= 0) moving.splice(m, 1);
    down.splice(down.indexOf(d), 1);
  }

  // ---------------- rubbish out of a bin ----------------
  const litterGeo = new THREE.BoxGeometry(0.22, 0.05, 0.16);
  const litterMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.9 });
  const litter = new THREE.InstancedMesh(litterGeo, litterMat, KNOCK.litter);
  const bits = Array.from({ length: KNOCK.litter }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), a: 0, w: 0, y: 0, live: false }));
  const COLOURS = [0xe8e4da, 0xc9342c, 0x2f6fb5, 0xd9b23a, 0x6e5436, 0x3f8a4c].map((c) => new THREE.Color(c));
  for (let i = 0; i < KNOCK.litter; i++) { litter.setMatrixAt(i, zero); litter.setColorAt(i, COLOURS[i % COLOURS.length]); }
  litter.name = 'KnockdownLitter'; litter.frustumCulled = false; litter.visible = false;
  scene.add(litter);
  const q = new THREE.Quaternion(), up = new THREE.Vector3(0.3, 1, 0.2).normalize(), one = new THREE.Vector3(1, 1, 1);
  let nextBit = 0;
  function spill(x, y, z, vx, vz) {
    for (let n = 0; n < 14; n++) {
      const b = bits[nextBit++ % KNOCK.litter];
      b.p.set(x, y + 0.7, z);
      b.v.set(vx * (0.2 + Math.random() * 0.5) + (Math.random() - 0.5) * 5, 1.5 + Math.random() * 3.5, vz * (0.2 + Math.random() * 0.5) + (Math.random() - 0.5) * 5);
      b.a = Math.random() * 6; b.w = (Math.random() - 0.5) * 14; b.y = y + 0.03; b.live = true;
    }
    litter.visible = true;
  }
  function stepLitter(dt) {
    let any = false;
    for (let i = 0; i < KNOCK.litter; i++) {
      const b = bits[i];
      if (!b.live) continue;
      b.v.y -= 9.8 * dt; b.v.multiplyScalar(1 - 0.8 * dt); b.p.addScaledVector(b.v, dt); b.a += b.w * dt;
      if (b.p.y <= b.y) { b.p.y = b.y; b.live = false; b.a = 0; }
      litter.setMatrixAt(i, m4.compose(b.p, q.setFromAxisAngle(up, b.a), one));
      any = true;
    }
    if (any) litter.instanceMatrix.needsUpdate = true;
  }

  // ---------------- hits ----------------
  function knock(prop, car, vx, vz) {
    const speed = Math.hypot(vx, vz), dx = vx / speed, dz = vz / speed;
    if (!instanced) scan();
    let d;
    if (prop.post) {
      const p = prop.post;
      d = lift(p.pieces, p.x, p.base, p.z, true);
      if (p.board) liftBoard(d, p.board);
      d.pole = { axis: new THREE.Vector3(dz, 0, -dx), angle: 0, rate: Math.min(3, 0.8 + speed * 0.06), slide: Math.min(7, speed * 0.16), dx, dz, floor: p.y };
    } else if (prop.lamp) {
      const pieces = lampPieces(prop.lamp);
      if (!pieces.length) return false; // (taken away from a traffic lane)
      pieces[0].mesh.getMatrixAt(pieces[0].i, m4);
      const y = ground(prop.x, prop.z);
      d = lift(pieces, prop.x, y, prop.z, true);
      prop.lamp.down = true;
      const site = prop.lamp.site;
      d.light = { site, was: { y: site.y, intensity: site.intensity } };
      site.y = -1000; site.intensity = 0;
      d.pole = { axis: new THREE.Vector3(dz, 0, -dx), angle: 0, rate: Math.min(2.5, 0.5 + speed * 0.05), slide: Math.min(5, speed * 0.12), dx, dz };
    } else {
      prop.mesh.getMatrixAt(prop.i, m4);
      if (Math.hypot(m4.elements[0], m4.elements[1], m4.elements[2]) < 1e-3) return false;
      const y = m4.elements[13];
      d = lift([{ mesh: prop.mesh, i: prop.i }], prop.x, y + 0.45, prop.z);
      const side = (Math.random() - 0.5) * speed * 0.25;
      d.fly = { v: new THREE.Vector3(vx * 0.75 - dz * side, 2.5 + Math.min(5, speed * 0.16), vz * 0.75 + dx * side),
        axis: new THREE.Vector3(dz, Math.random() - 0.5, -dx).normalize(), w: 5 + speed * 0.2, floor: y };
      if (BINS.test(prop.mesh.name)) spill(prop.x, y, prop.z, vx, vz);
    }
    d.prop = prop; prop.gone = true;
    moving.push(d); down.push(d);
    while (moving.length > KNOCK.moving) rest(moving[0]);
    while (down.length > KNOCK.down) standUp(down[0]);
    return true;
  }
  // bring a mover to where it ends up
  function rest(d) { for (let i = 0; i < 200 && moving.includes(d); i++) step(d, 0.05); }
  function step(d, dt) {
    const o = d.g;
    let done = false;
    if (d.pole) {
      const p = d.pole, end = Math.PI / 2 - 0.02;
      p.rate += 4.5 * Math.sin(p.angle + 0.12) * dt;
      p.angle += p.rate * dt;
      if (p.angle >= end) {
        p.angle = end;
        if (p.rate > 0.9) p.rate *= -0.22; else done = true; // (one bounce off the road)
      }
      o.quaternion.setFromAxisAngle(p.axis, p.angle);
      // the broken foot kicks on along the way it was hit
      o.position.x += p.dx * p.slide * dt; o.position.z += p.dz * p.slide * dt;
      p.slide *= Math.max(0, 1 - 2.5 * dt);
      const floor = p.floor ?? ground(d.prop.x, d.prop.z);
      if (p.floor !== undefined) o.position.y += (floor + 0.1 - o.position.y) * Math.min(1, 3 * dt * Math.sin(p.angle)); // (off its barrier, down to the deck)
      else o.position.y = floor + 0.1 * Math.sin(p.angle);
    } else {
      const f = d.fly;
      f.v.y -= 14 * dt;
      o.position.addScaledVector(f.v, dt);
      o.quaternion.premultiply(q.setFromAxisAngle(f.axis, f.w * dt));
      if (o.position.y < f.floor + 0.35) {
        o.position.y = f.floor + 0.35;
        f.v.y = Math.abs(f.v.y) * 0.3; f.v.x *= 0.65; f.v.z *= 0.65; f.w *= 0.55;
        if (Math.hypot(f.v.x, f.v.z) < 0.7 && f.v.y < 1.2) {
          // lie on a side: the prop's own up axis goes flat
          v.set(0, 1, 0).applyQuaternion(o.quaternion);
          const flat = new THREE.Vector3(v.x, 0, v.z);
          if (flat.lengthSq() < 0.01) flat.set(1, 0, 0);
          o.quaternion.premultiply(q.setFromUnitVectors(v, flat.normalize()));
          o.position.y = f.floor + 0.32;
          done = true;
        }
      }
    }
    if (done) moving.splice(moving.indexOf(d), 1);
  }

  function carHits(car) {
    const s = Math.sin(car.heading), c = Math.cos(car.heading);
    const x = car.position.x, z = car.position.z;
    let vx = s * car.speed + (car.vx || 0), vz = c * car.speed + (car.vz || 0);
    // swept from where it was last frame, so a fast car cannot step over a post
    let px = x - lastX, pz = z - lastZ, len = Math.hypot(px, pz);
    if (len > 8) len = 0; // (a teleport)
    const n = Math.max(1, Math.ceil(len / 0.8));
    for (let k = n - 1; k >= 0; k--) {
      const cx = x - (len ? px * k / n : 0), cz = z - (len ? pz * k / n : 0);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const map of [hash, high]) {
        const cell = map.get(key(cx + i * CELL, cz + j * CELL));
        if (!cell) continue;
        for (const p of cell) {
          if (p.gone || (p.post && Math.abs(car.position.y - p.post.y) > KNOCK.deck)) continue;
          const dx = p.x - cx, dz = p.z - cz;
          const along = dx * s + dz * c, across = dx * c - dz * s;
          const ex = Math.abs(across) - KNOCK.halfW, ez = Math.abs(along) - KNOCK.halfL;
          if (ex > p.r || ez > p.r) continue;
          const speed = Math.hypot(vx, vz);
          if (p.post) {
            if (speed < 3 || !knock(p, car, vx, vz)) continue;
            const lamp = p.post.kind === 'lamp', keeps = lamp ? KNOCK.fwyKeeps : KNOCK.signKeeps;
            cm.reportCollision?.(car, p, 'building', p.x, car.position.y + 0.6, p.z, -vx / speed, 0, -vz / speed, Math.min(speed * (lamp ? 0.5 : 0.25), lamp ? 12 : 5));
            car.speed *= keeps; car.vx = (car.vx || 0) * keeps; car.vz = (car.vz || 0) * keeps;
          } else if (p.lamp) {
            const into = (vx * dx + vz * dz) / (Math.hypot(dx, dz) || 1);
            if (speed < KNOCK.poleBreak) { // a bump: stopped against it
              if (!instanced) scan();
              if (into <= 0 || !lampPieces(p.lamp).length) continue;
              const out = ex > ez ? { x: -Math.sign(across) * c, z: Math.sign(across) * s, d: p.r - ex } : { x: -Math.sign(along) * s, z: -Math.sign(along) * c, d: p.r - ez };
              car.position.x += out.x * out.d; car.position.z += out.z * out.d;
              if (into > 1.5) cm.reportCollision?.(car, p, 'building', p.x, car.position.y + 0.6, p.z, out.x, 0, out.z, into);
              car.speed *= -0.15; car.vx = car.vz = 0; vx = vz = 0;
              continue;
            }
            if (!knock(p, car, vx, vz)) continue;
            cm.reportCollision?.(car, p, 'building', p.x, car.position.y + 0.6, p.z, -vx / speed, 0, -vz / speed, Math.min(speed, 16));
            car.speed *= KNOCK.poleKeeps; car.vx = (car.vx || 0) * KNOCK.poleKeeps; car.vz = (car.vz || 0) * KNOCK.poleKeeps;
          } else if (speed > 1.5 && knock(p, car, vx, vz)) {
            cm.reportCollision?.(car, p, 'building', p.x, car.position.y + 0.6, p.z, -vx / speed, 0, -vz / speed, Math.min(speed * 0.3, 6));
            car.speed *= KNOCK.bitKeeps;
          }
        }
      }
    }
  }

  function update(dt) {
    if (scanIn > 0 && (scanIn -= dt) <= 0) scan();
    const car = cm.entities.car;
    const player = cm.entities[cm.activeMode]?.position || car.position;
    if (cm.activeMode === 'car') carHits(car);
    lastX = car.position.x; lastZ = car.position.z;
    for (let i = moving.length - 1; i >= 0; i--) step(moving[i], Math.min(dt, 0.05));
    if (litter.visible) stepLitter(Math.min(dt, 0.05));
    if (down.length && (restoreIn -= dt) <= 0) {
      restoreIn = 1;
      for (let i = down.length - 1; i >= 0; i--) if (Math.hypot(down[i].prop.x - player.x, down[i].prop.z - player.z) > KNOCK.restore) standUp(down[i]);
      if (!down.length) { litter.visible = false; for (let i = 0; i < KNOCK.litter; i++) { bits[i].live = false; litter.setMatrixAt(i, zero); } litter.instanceMatrix.needsUpdate = true; }
    }
  }
  /** Something other than the car hits whatever stands within r of (x, z): js/kangaroo-player.js */
  function kick(x, z, r, vx, vz) {
    let n = 0;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const p of hash.get(key(x + i * CELL, z + j * CELL)) || []) {
      if (!p.gone && Math.hypot(p.x - x, p.z - z) < r && knock(p, null, vx, vz)) n++;
    }
    return n;
  }
  /** What stands within r of (x, z) and is still up */
  function near(x, z, r) {
    const out = [];
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const p of hash.get(key(x + i * CELL, z + j * CELL)) || []) if (!p.gone && Math.hypot(p.x - x, p.z - z) < r) out.push(p);
    return out;
  }
  /** The first thing still standing within r of (x, z), or null (no allocation: asked every frame by js/people-solid.js) */
  function standing(x, z, r) {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const list = hash.get(key(x + i * CELL, z + j * CELL)); if (list) for (const p of list) if (!p.gone && Math.hypot(p.x - x, p.z - z) < r) return p; }
    return null;
  }
  return { update, moving, down, hash, high, scan, kick, near, standing };
}
