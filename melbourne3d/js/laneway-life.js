// Laneway life: a few scruffy adults hanging about in real Melbourne lanes, one dealer a lane, and a $20 "buy weed" joke
// with a mild 40 s haze (no gameplay bonus). Owner's request. Made within 120 m of a lane, removed beyond it.
// The figures are the street crowd's own (js/pedestrians.js); props are one merged mesh a lane.
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PersonCrowd, PersonRig } from './pedestrians.js';
import { polygonContains } from './building-collision.js';
import { fromLonLat } from './melbourne-config.js';

const CFG = { near: 120, far: 135, lanes: 2, price: 20, high: 40, fade: 8, talk: 3.2, shotR: 70, copR: 40, away: 60, slow: 0.85 };
const at = (name, lon, lat) => { const p = fromLonLat(lon, lat); return { name, x: p.x, z0: p.z - 35, z1: p.z + 35 }; };
export const LANES = [
  { name: 'Hosier Lane', oneWall: true, x: 75.5, z0: 140, z1: 210 },
  { name: 'AC/DC Lane', x: 97.8, z0: 140, z1: 210 },
  { name: 'Centre Place', x: -72.3, z0: 35, z1: 100 },
  { name: 'Degraves Street', x: -75, z0: 140, z1: 210 },
  at('Duckboard Place', 144.9721, -37.8160),
  at('Union Lane', 144.9646, -37.8141),
  at('Croft Alley', 144.9689, -37.8117)
];
const BUY = 'Here. Don\'t tell your mum. She\'s my best customer.';
const COPS = 'Jacks about. I was never here, and neither were you.';
const BROKE = 'Twenty bucks, champ. This is a lane, not a charity.';
const LINES = [
  'I\'m not loitering. I\'m heritage listed.',
  'Been waiting on a tram since Tuesday.',
  'This milk crate\'s the best seat in Melbourne. Don\'t tell Fed Square.',
  'Four seasons in a day, and I dressed for none of them.',
  'You after directions? Left at the bin, right at your dignity.',
  'My mate reckons pigeons are council. I\'m starting to agree.',
  'Had a job once. Lovely. Wouldn\'t do it again.',
  'Tourists keep photographing me. I\'ve asked for royalties.',
  'Best coffee in the world, this city. Never had it. Heard great things.',
  'The trolley\'s not stolen. It followed me home.'
];
const HAZE = ['The bricks are doing their best. Respect.', 'Who decided trams get bells? Visionary.', 'You could really go a potato cake.', 'Is that bin looking at you? No. Probably not.'];
const COATS = [0x3b4a5c, 0x5a2f33, 0x39503a, 0x6b5a2e, 0x46324f, 0x2b2b30];
const hash = (i) => { const s = Math.sin(i * 127.1 + 31.7) * 43758.5453; return s - Math.floor(s); };

export function createLanewayLife({ scene, cm, cameraSystem, trafficSystem, missions, gameplay, wanted }) {
  const active = new Map(), say = (s, secs = 4) => missions?.sub?.(s, secs);
  const ground = (x, z) => cm.getGroundHeight(x, z, 'person');
  const solid = (x, z, r = 0.35) => (cm.nearColliders?.(x, z, r + 1) || []).some((b) => x > b.minX - r && x < b.maxX + r && z > b.minZ - r && z < b.maxZ + r &&
    !(b.minY > ground(x, z) + 2) && !(b.maxY < ground(x, z) + 0.4) && (!b.polygon || [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].some(([a, c]) => polygonContains(b.polygon, x + a, z + c))));
  const mat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.85 });
  const paint = (g, hex) => { const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) c.toArray(a, i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g.index ? g.toNonIndexed() : g; };
  const box = (w, h, d, hex, x, y, z, ry = 0) => paint(new THREE.BoxGeometry(w, h, d), hex).rotateY(ry).translate(x, y, z);

  // a stretch of the lane with a wall beside it and room to stand: null if the lane has none
  function fit(L) {
    const mid = (L.z0 + L.z1) / 2, half = (L.z1 - L.z0) / 2;
    for (let k = 0; k <= half; k += 3) for (const z of [mid + k, mid - k]) for (const dx of [0, 2, -2, 4, -4, 7, -7]) {
      const x = L.x + dx;
      if (![-5, -2.5, 0, 2.5, 5].every((e) => !solid(x, z + e, 0.45))) continue;
      const wall = (side) => { let d = 0.5; while (d < 7 && !solid(x + side * d, z, 0.05)) d += 0.15; return d; };
      if (!L.oneWall && (wall(-1) >= 7 || wall(1) >= 7)) continue; // (a lane has a wall each side: not a plaza or a footpath)
      for (const side of [-1, 1]) {
        const d = wall(side);
        if (d < 7) { const wx = x + side * (d - 0.4); if (!solid(wx, z, 0.3)) return { x, z, side, wx }; }
      }
    }
    return null;
  }

  function build(L, li) {
    const s = L.spot || (L.spot = fit(L));
    if (!s) return null;
    const group = new THREE.Group(); group.name = 'Laneway-' + L.name; scene.add(group);
    const crowd = new PersonCrowd(4, { farDistance: 18, castShadow: false });
    crowd.meshes.forEach((m) => group.add(m));
    const n = 3 + (li % 2), props = [], actors = [];
    // toward the wall from the lane's middle by `f` (0..1), if there's room
    const place = (f, dz) => { for (let k = f; k >= 0; k -= 0.2) { const x = s.x + (s.wx - s.x) * k; if (!solid(x, s.z + dz, 0.35)) return { x, z: s.z + dz }; } return { x: s.x, z: s.z + dz }; };
    const roles = ['dealer', 'sit', 'chat', 'chat'];
    const where = [{ x: s.wx, z: s.z }, place(0.85, 2.6), place(0.25, -2.2), place(0.25, -3.3)];
    if (n === 3) { roles[2] = 'pace'; where[2] = place(0.1, -2.6); }
    for (let i = 0; i < n; i++) {
      const id = li * 7 + i, female = hash(id) < 0.3, p = where[i];
      const rig = new PersonRig({ seed: id * 9.37 + 2.1, female, scale: (female ? 0.93 : 0.98) + hash(id + 1) * 0.08, girth: 0.9 + hash(id + 2) * 0.22, hair: hash(id + 3) * 0.4, style: roles[i] === 'pace' ? 'pockets' : 'neutral' });
      const heading = roles[i] === 'chat' ? (i === 2 ? Math.PI : 0) : -s.side * Math.PI / 2;
      actors.push({ role: roles[i], rig, x: p.x, z: p.z, hx: p.x, hz: p.z, heading, h0: heading, st: 'stay', t: 4 + hash(id + 4) * 10, i });
    }
    // crates, a trolley, rubbish
    const seat = where[1], y = (x, z) => ground(x, z);
    const crate = (x, z, hex) => { const g = y(x, z); for (const h of [0.04, 0.2, 0.36]) props.push(box(0.36, 0.06, 0.36, hex, x, g + h, z)); for (const a of [-1, 1]) for (const b of [-1, 1]) props.push(box(0.04, 0.38, 0.04, hex, x + a * 0.16, g + 0.2, z + b * 0.16)); };
    crate(seat.x, seat.z, 0x2d5fa8); crate(s.wx, s.z + 1.3, 0xa83a2d);
    const tr = place(0.8, 4.3), ty = y(tr.x, tr.z);
    for (const a of [-1, 1]) { props.push(box(0.03, 0.4, 0.8, 0x9aa0a6, tr.x + a * 0.27, ty + 0.7, tr.z)); props.push(box(0.55, 0.4, 0.03, 0x9aa0a6, tr.x, ty + 0.7, tr.z + a * 0.4)); for (const b of [-1, 1]) { props.push(box(0.03, 0.45, 0.03, 0x777d84, tr.x + a * 0.22, ty + 0.3, tr.z + b * 0.3)); props.push(box(0.06, 0.1, 0.1, 0x111111, tr.x + a * 0.22, ty + 0.05, tr.z + b * 0.3)); } }
    props.push(box(0.55, 0.04, 0.8, 0x9aa0a6, tr.x, ty + 0.5, tr.z), box(0.62, 0.05, 0.05, 0xc03030, tr.x, ty + 0.98, tr.z - 0.45), box(0.4, 0.3, 0.5, 0x1d1f22, tr.x, ty + 0.68, tr.z));
    for (let k = 0; k < 14; k++) { const q = place(0.5 + hash(li * 31 + k) * 0.5, -5 + hash(li * 17 + k) * 10); props.push(box(0.08 + hash(k) * 0.14, 0.015 + hash(k + 2) * 0.05, 0.07 + hash(k + 5) * 0.1, [0xd8d2c4, 0xc9a23a, 0x3f7a4a, 0x8a8f96][k % 4], q.x, y(q.x, q.z) + 0.02, q.z, k)); }
    const pm = new THREE.Mesh(mergeGeometries(props), mat); pm.name = 'LanewayProps'; group.add(pm);
    // beanies (and hoods) and coats: the dealer's is a puffer, quilted in rings
    const beanies = new THREE.InstancedMesh(new THREE.SphereGeometry(0.13, 10, 5, 0, Math.PI * 2, 0, Math.PI * 0.5), new THREE.MeshStandardNodeMaterial({ roughness: 0.9 }), n);
    beanies.frustumCulled = false;
    actors.forEach((a, i) => beanies.setColorAt(i, new THREE.Color(COATS[(li + i + 2) % COATS.length])));
    group.add(beanies);
    const rings = [0.09, 0.19, 0.29, 0.39].map((h, i) => paint(new THREE.CylinderGeometry(0.2 - (i === 3 ? 0.03 : 0), 0.19, 0.11, 10, 1, true), li % 2 ? 0x141518 : 0x7a1f1f).scale(1, 1, 0.74).translate(0, h, 0));
    const puffer = new THREE.Mesh(mergeGeometries(rings), mat); puffer.name = 'LanewayPuffer'; group.add(puffer);
    return { L, s, group, crowd, actors, beanies, puffer, clock: 6 + hash(li) * 6, fled: 0, line: li * 3 };
  }
  function drop(k) {
    const l = active.get(k); if (!l) return;
    scene.remove(l.group);
    l.group.traverse((o) => { o.geometry?.dispose(); if (o.material && o.material !== mat) o.material.dispose(); });
    active.delete(k);
  }

  // ---- behaviour -----------------------------------------------------------------------------------------------------
  const go = (a, x, z, v, then) => { a.st = 'walk'; a.to = { x, z, v, then }; };
  function step(l, a, dt) {
    a.t -= dt;
    if (a.st === 'walk') {
      const q = a.to, dx = q.x - a.x, dz = q.z - a.z, d = Math.hypot(dx, dz), m = q.v * dt;
      const nx = a.x + dx / d * m, nz = a.z + dz / d * m;
      if (d <= m + 0.05 || solid(nx, nz, 0.25)) { a.st = 'stay'; q.then?.(); return; }
      a.x = nx; a.z = nz; a.heading = Math.atan2(dx, dz);
    } else if (a.st === 'shake') {
      if (a.t <= 0) { a.st = 'stay'; const up = l.s.z + (hash(l.clock + a.i) < 0.5 ? -1 : 1) * 4.5; go(a, l.s.x, up, 1.0, () => { a.t = 6; a.after = () => go(a, a.hx, a.hz, 0.9, () => { a.heading = a.h0; a.t = 12; }); }); }
    } else if (a.after && a.t <= 0) { const f = a.after; a.after = null; f(); }
    else if (a.role === 'pace' && a.t <= 0) { a.dir = -(a.dir || 1); a.t = 9; go(a, a.hx, a.hz + a.dir * 1.6, 0.6); }
  }
  function flee(l, x, z) {
    l.fled = 25;
    for (const a of l.actors) { const dir = a.z >= z ? 1 : -1; a.after = null; a.away = false; go(a, l.s.x, l.s.z + dir * 30, 4.2, () => { a.gone = true; }); }
  }

  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), ONE = new THREE.Vector3(1, 1, 1);
  function draw(l, dt, cam) {
    l.crowd.begin();
    let puff = false;
    l.actors.forEach((a, i) => {
      const r = a.rig, sit = a.role === 'sit' && a.st === 'stay' && !a.after && Math.hypot(a.x - a.hx, a.z - a.hz) < 0.2, still = a.st !== 'walk';
      r.wantLean = still && a.role === 'dealer' ? 1 : 0;
      r.wantTalk = still && (a.role === 'chat' || a.chatting > 0) ? 1 : 0;
      r.reach = a.st === 'shake' ? 1 : 0;
      if (a.chatting > 0) a.chatting -= dt;
      // a slow sway from foot to foot
      const sway = still && !sit ? Math.sin(performance.now() * 0.0007 + a.i * 2) * 0.035 : 0;
      r.update(dt, a.x, a.z, a.heading, (o, x, z) => ground(x, z), null, 0, true, -1);
      if (sit) {
        const fx = Math.sin(r.yaw), fz = Math.cos(r.yaw), g = ground(a.x, a.z);
        r.pelvisY = g + 0.52 * r.s;
        for (const f of r.feet) { f.ax = a.x + fx * 0.42 + fz * f.side * 0.14; f.az = a.z + fz * 0.42 - fx * f.side * 0.14; f.ay = g + 0.09 * r.s; f.yaw = r.yaw + f.side * 0.15; f.pitch = f.toe = 0; f.swing = false; }
        r.solve(); r.placed = true;
      } else if (sway) { r.sway = sway; r.solve(); }
      if (!a.gone) l.crowd.add(r, cam ? Math.hypot(a.x - cam.x, a.z - cam.z) : 0);
      const h = r.headAt(V);
      M.compose(V.set(h.x, h.y + 0.125 * r.s, h.z), Q.setFromAxisAngle(UP, r.yaw), ONE);
      if (a.gone) M.makeScale(0, 0, 0);
      l.beanies.setMatrixAt(i, M);
      if (a.role === 'dealer') { puff = !a.gone; l.puffer.position.set(a.x + Math.cos(r.yaw) * r.sway, r.pelvisY, a.z - Math.sin(r.yaw) * r.sway); l.puffer.rotation.y = r.yaw; l.puffer.scale.setScalar(r.s * (0.95 + (r.girth - 0.9) * 0.6)); }
    });
    l.puffer.visible = puff;
    l.beanies.instanceMatrix.needsUpdate = true;
    l.crowd.end();
  }

  // ---- the player ------------------------------------------------------------------------------------------------------
  function near() {
    if (cm.activeMode !== 'person') return null;
    const p = cm.entities.person.position;
    let best = null, bd = CFG.talk;
    for (const l of active.values()) for (const a of l.actors) {
      if (a.gone || l.fled > 0 || a.away) continue;
      const d = Math.hypot(a.x - p.x, a.z - p.z) - (a.role === 'dealer' ? 0.6 : 0);
      if (d < bd) { bd = d; best = { l, a }; }
    }
    return best;
  }
  function policeClose(x, z) {
    const close = (v, r) => v && Math.hypot(v.x - x, v.z - z) < r;
    return (wanted?.stars || 0) > 0 || (wanted?.units || []).some((u) => close(u.p, 60)) || trafficSystem.cars.some((v) => v.isPolice && (v.edge || v.parked) && close(v, CFG.copR)) || trafficSystem.peds.some((q) => q.role === 'police' && q.placed && !q.dead && close(q, 30));
  }
  let high = 0, hazeT = 0, hazeI = 0, clock = 0;
  const offer = () => { const n = near(); return !n ? '' : n.a.role === 'dealer' && high <= 0 ? `Buy weed ($${CFG.price})` : 'Have a yarn'; };
  function interact() {
    const n = near(); if (!n) return false;
    const { l, a } = n, p = cm.entities.person;
    p.heading = Math.atan2(a.x - p.position.x, a.z - p.position.z);
    a.heading = Math.atan2(p.position.x - a.x, p.position.z - a.z);
    if (a.role !== 'dealer' || high > 0) { a.chatting = 4; say(LINES[l.line++ % LINES.length], 4.5); return true; }
    if (policeClose(a.x, a.z)) {
      say(COPS, 4); a.away = true;
      go(a, l.s.x, l.s.z + (p.position.z > a.z ? -9 : 9), 1.5, () => { a.gone = true; a.t = CFG.away; });
    } else if ((missions?.money ?? 0) < CFG.price) say(BROKE);
    else {
      missions.addMoney(-CFG.price); say(BUY, 4.5);
      a.st = 'shake'; a.t = 1.4; a.after = null; a.role = 'dealer';
      const h = a.h0; a.hand = 1.4; a.back = () => { a.st = 'stay'; a.heading = h; };
      high = CFG.high; hazeT = 6; hazeI = 0;
    }
    return true;
  }

  // ---- the haze --------------------------------------------------------------------------------------------------------
  const veil = document.createElement('div'), off = document.createElement('button');
  veil.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:5;display:none;background:radial-gradient(ellipse at center,rgba(255,160,40,.6) 30%,rgba(150,50,120,.95) 100%);mix-blend-mode:soft-light';
  off.textContent = 'Shake it off'; off.type = 'button';
  off.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);top:64px;z-index:32;display:none;min-height:40px;padding:6px 14px;border-radius:999px;border:1px solid rgba(255,255,255,.4);background:rgba(10,12,16,.7);color:#fff;font:600 13px Inter,system-ui,sans-serif';
  off.addEventListener('click', () => { high = Math.min(high, 1.5); off.blur(); });
  document.body.append(veil, off);
  const strength = () => Math.min(1, high / CFG.fade, (CFG.high - high) / 3);
  const prev = new THREE.Vector3(); let prevOn = false;
  function preUpdate() { prevOn = high > 0 && cm.activeMode === 'person'; if (prevOn) prev.copy(cm.entities.person.position); }
  function postUpdate() {
    if (!prevOn) return;
    const p = cm.entities.person.position, k = 1 - (1 - CFG.slow) * strength();
    if (Math.hypot(p.x - prev.x, p.z - prev.z) < 1) { p.x = prev.x + (p.x - prev.x) * k; p.z = prev.z + (p.z - prev.z) * k; }
  }
  function applyCamera() {
    if (high <= 0) return;
    const k = strength(), c = cameraSystem.camera;
    c.rotateZ(Math.sin(clock * 0.9) * 0.022 * k); c.rotateY(Math.sin(clock * 0.55) * 0.012 * k);
  }

  let seenShot = null, sweep = 0;
  function update(dt, cam) {
    clock += dt;
    const P = cm.getActiveEntity().position;
    if ((sweep -= dt) <= 0) {
      sweep = 0.5;
      const want = LANES.map((L, i) => ({ i, d: Math.hypot((L.spot?.x ?? L.x) - P.x, (L.spot?.z ?? (L.z0 + L.z1) / 2) - P.z) })).filter((o) => o.d < (active.has(o.i) ? CFG.far : CFG.near)).sort((a, b) => a.d - b.d).slice(0, CFG.lanes);
      for (const k of [...active.keys()]) if (!want.some((o) => o.i === k)) drop(k);
      for (const o of want) if (!active.has(o.i)) { const l = build(LANES[o.i], o.i); if (l) active.set(o.i, l); }
    }
    const shot = gameplay?.state?.lastShot;
    if (shot && shot !== seenShot) { seenShot = shot; if (shot.weapon !== 'fists') for (const l of active.values()) if (Math.hypot(l.s.x - shot.from[0], l.s.z - shot.from[2]) < CFG.shotR) flee(l, shot.from[0], shot.from[2]); }
    for (const [k, l] of active) {
      if (l.fled > 0 && (l.fled -= dt) <= 0) { drop(k); continue; }
      // now and then one shuffles over to the dealer
      const d = l.actors[0];
      if (d.hand > 0 && (d.hand -= dt) <= 0) d.back();
      if (d.away && d.gone && (d.t -= dt) <= 0) { d.away = d.gone = false; d.x = d.hx; d.z = d.hz; d.heading = d.h0; d.st = 'stay'; }
      if (l.fled <= 0 && !d.away && (l.clock -= dt) <= 0) {
        l.clock = 18 + hash(clock) * 15;
        const c = l.actors.find((a) => (a.role === 'chat' || a.role === 'pace') && a.st === 'stay' && !a.after);
        if (c) go(c, d.x - l.s.side * 0.75, d.z, 0.8, () => { c.st = d.st = 'shake'; c.t = 1.4; d.hand = 1.4; const h = d.h0; d.back = () => { d.st = 'stay'; d.heading = h; }; c.heading = l.s.side * Math.PI / 2; d.heading = -l.s.side * Math.PI / 2; });
      }
      for (const a of l.actors) if (!a.gone && !(a.role === 'dealer' && a.st === 'shake')) step(l, a, dt);
      draw(l, dt, cam);
    }
    if (high > 0) {
      high -= dt;
      if ((hazeT -= dt) <= 0 && high > 6) { hazeT = 11; say(HAZE[hazeI++ % HAZE.length], 4); }
      if (cm.activeMode === 'person' && missions?.busy) high = 0;
      if (high <= 0) say('Right. Back to it.', 2.5);
    }
    veil.style.display = off.style.display = high > 0 ? 'block' : 'none';
    veil.style.opacity = high > 0 ? strength().toFixed(2) : 0;
  }
  return { update, preUpdate, postUpdate, applyCamera, offer, interact, near, lanes: LANES, active, solid, fit, get high() { return Math.max(0, high); } };
}
