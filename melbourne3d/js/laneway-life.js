// Laneway life: a few scruffy adults hanging about in real Melbourne lanes, one dealer a lane, and a $20 "buy weed" joke
// with a mild 40 s haze (no gameplay bonus). Owner's request. Made within 120 m of a lane, removed beyond it.
// The figures are the street crowd's own (js/pedestrians.js); props are one merged mesh a lane.
import { peopleSources } from './shootables.js';
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { attribute, mix, smoothstep, abs, fract, positionLocal, normalLocal, texture, vec3, float } from 'three/tsl';
import { polygonContains } from './building-collision.js';
import { fromLonLat } from './melbourne-config.js';

const CFG = { near: 120, far: 135, lanes: 1, range: 75, price: 20, high: 40, fade: 8, talk: 3.2, shotR: 70, copR: 40, away: 60, slow: 0.85 };
const at = (name, lon, lat) => { const p = fromLonLat(lon, lat); return { name, x: p.x, z0: p.z - 35, z1: p.z + 35 }; };
export const LANES = [
  { name: 'Hosier Lane', oneWall: true, x: 75.5, z0: 140, z1: 210 },
  { name: 'AC/DC Lane', x: 97.8, z0: 140, z1: 210 },
  { name: 'Centre Place', x: -72.3, z0: 35, z1: 100 },
  { name: 'Degraves Street', x: -75, z0: 140, z1: 210 },
  at('Howey Place', 144.9665, -37.8142)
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
// Who they are: a Rocketbox body (the story cast's kind: a face, and matching arms), its clothes re-coloured
const DEALER = { id: 'Male_Adult_17', coat: 0x1d2b45, pants: 0x17181b, hat: 'beanie', hatC: 0x14151a, quilt: true };
const LOOKS = [
  { id: 'Male_Adult_18', coat: 0x8a2d24, pants: 0x202226, hat: 'hood', stripe: true },
  { id: 'Male_Adult_12', coat: 0x55603a, pants: 0x3a4250, hat: 'cap', hatC: 0xc8a02c, long: true },
  { id: 'Female_Adult_09', coat: 0x5b3d73, pants: 0x1c2233, hat: 'beanie', hatC: 0x6e2438, stripe: true },
  { id: 'Male_Adult_14', coat: 0x2f5d62, pants: 0x23272e, hat: 'hood', stripe: true },
  { id: 'Male_Adult_12', coat: 0xb4651f, pants: 0x2b2b2e, hat: 'beanie', hatC: 0x2f6b55 }
];
const hash = (i) => { const s = Math.sin(i * 127.1 + 31.7) * 43758.5453; return s - Math.floor(s); };

export function createLanewayLife({ scene, cm, cameraSystem, trafficSystem, missions, gameplay, wanted, cast, clutter, night }) {
  const active = new Map(), say = (s, secs = 4) => missions?.sub?.(s, secs);
  const ground = (x, z) => cm.getGroundHeight(x, z, 'person');
  const solid = (x, z, r = 0.35) => (cm.nearColliders?.(x, z, r + 1) || []).some((b) => x > b.minX - r && x < b.maxX + r && z > b.minZ - r && z < b.maxZ + r &&
    !(b.minY > ground(x, z) + 2) && !(b.maxY < ground(x, z) + 0.4) && (!b.polygon || [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].some(([a, c]) => polygonContains(b.polygon, x + a, z + c))));
  const mat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.85 });
  const paint = (g, hex) => { const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) c.toArray(a, i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g.index ? g.toNonIndexed() : g; };
  const box = (w, h, d, hex, x, y, z, ry = 0) => paint(new THREE.BoxGeometry(w, h, d), hex).rotateY(ry).translate(x, y, z);

  const junk = Object.values(clutter?.list || {}).flat();
  const bare = (x, z, r) => !junk.some((q) => Math.hypot(q[0] - x, q[1] - z) < r);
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
        if (d < 7) { const wx = x + side * (d - 0.4); if (!solid(wx, z, 0.3) && bare(wx, z, 2.6) && bare(wx - side * 1.3, z, 2.6)) return { x, z, side, wx }; }
      }
    }
    return null;
  }

  // ---- dressing ------------------------------------------------------------------------------------------------------
  // per vertex, from the skin weights: jacket (torso and both arms: matching sleeves), trousers, quilt and side stripe
  function zones(mesh) {
    const g = mesh.geometry;
    if (g.attributes.lwZone) return;
    const P = g.attributes.position, N = g.attributes.normal, J = g.attributes.skinIndex, W = g.attributes.skinWeight, bones = mesh.skeleton.bones;
    g.computeBoundingBox();
    const bb = g.boundingBox, size = bb.getSize(new THREE.Vector3()), up = size.z > size.y ? 'getZ' : 'getY', H = Math.max(size.y, size.z);
    const joint = bones.map((b, i) => new THREE.Vector3().setFromMatrixPosition(mesh.skeleton.boneInverses[i].clone().invert()).applyMatrix4(mesh.bindMatrixInverse));
    const Z = new Float32Array(P.count * 4), p = new THREE.Vector3();
    for (let v = 0; v < P.count; v++) {
      let coat = 0, legs = 0, best = 0, arm = -1;
      for (let k = 0; k < 4; k++) {
        const w = W.getComponent(v, k), j = J.getComponent(v, k), n = bones[j]?.name || '';
        if (/Spine|Clavicle|UpperArm|Forearm/i.test(n)) coat += w; else if (/Pelvis|Thigh|Calf/i.test(n)) legs += w;
        if (w > best) { best = w; arm = /UpperArm|Forearm/i.test(n) ? bones.findIndex((b) => /UpperArm/i.test(b.name) && b.name.includes(/L_| L /.test(n) ? 'L' : 'R') && /L_| L /.test(b.name) === /L_| L /.test(n)) : -1; }
      }
      p.fromBufferAttribute(P, v);
      Z.set([coat, legs, (arm >= 0 ? p.distanceTo(joint[arm]) : P[up](v)) / (H / 15), Math.abs(N.getX(v)) > 0.93 ? 1 : 0], v * 4);
    }
    g.setAttribute('lwZone', new THREE.BufferAttribute(Z, 4));
  }
  function cloth(map, look, puff) {
    const m = new THREE.MeshStandardNodeMaterial({ roughness: look.quilt ? 0.6 : 0.92 });
    const Z = attribute('lwZone', 'vec4'), tex = texture(map).rgb, lum = tex.dot(vec3(0.3, 0.59, 0.11));
    const c = (hex) => { const k = new THREE.Color(hex); return vec3(k.r, k.g, k.b); };
    let coat = c(look.coat).mul(lum.mul(0.9).add(0.7));
    // quilted: dark seams round the body and down the arms, the puffs lighter in the middle
    const q = fract(Z.z);
    if (look.quilt) coat = c(look.coat).mul(abs(q.sub(0.5)).mul(-1.6).add(1.6)).mul(mix(float(0.25), float(1), smoothstep(0.0, 0.16, q).mul(smoothstep(0.0, 0.16, q.oneMinus()))));
    let legs = c(look.pants).mul(lum.mul(0.9).add(0.7));
    if (look.stripe) legs = mix(legs, vec3(0.8, 0.8, 0.8), smoothstep(0.6, 0.9, Z.w));
    const col = mix(mix(tex, coat, smoothstep(0.35, 0.65, Z.x)), legs, smoothstep(0.35, 0.65, Z.y));
    m.colorNode = col;
    if (night) m.emissiveNode = col.mul(vec3(0.85, 0.92, 1.1)).mul(night.mul(0.2));
    if (puff) m.positionNode = positionLocal.add(normalLocal.mul(Z.x.mul(puff)));
    return m;
  }
  function hat(look) {
    const hex = look.hat === 'hood' ? look.coat : look.hatC, parts = [];
    const add = (geo, y, z = 0) => parts.push(geo.translate(0, y, z));
    if (look.hat === 'hood') add(new THREE.SphereGeometry(0.126, 16, 10, Math.PI * 0.86, Math.PI * 1.28, 0, Math.PI * 0.8).scale(1, 1.1, 1.12), 0.07, -0.01);
    else {
      add(new THREE.SphereGeometry(0.108, 14, 6, 0, Math.PI * 2, 0, Math.PI * 0.5).scale(1, look.hat === 'cap' ? 0.8 : 1.15, 1.12), 0.1, 0.005);
      if (look.hat === 'cap') add(new THREE.BoxGeometry(0.11, 0.012, 0.11), 0.105, 0.155);
    }
    return new THREE.Mesh(mergeGeometries(parts), new THREE.MeshStandardMaterial({ color: hex, roughness: 0.9, side: THREE.DoubleSide }));
  }
  // the export splits a body into many parts by bone: one mesh a material instead (a draw each)
  const joined = new Map(); // model id | material -> geometry
  function join(actor, id) {
    const by = new Map();
    actor.root.traverse((o) => { if (o.isSkinnedMesh) (by.get(o.material.name) || by.set(o.material.name, []).get(o.material.name)).push(o); });
    for (const [name, parts] of by) {
      if (parts.length < 2) continue;
      const key = id + '|' + name;
      if (!joined.has(key)) joined.set(key, mergeGeometries(parts.map((o) => o.geometry)));
      const geo = joined.get(key); if (!geo) continue;
      parts[0].geometry = geo;
      for (const o of parts.slice(1)) o.removeFromParent();
    }
  }
  function dress(actor, look) {
    join(actor, look.id);
    actor.lw = true;
    actor.root.updateMatrixWorld(true);
    actor.root.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = false;
      if (o.isSkinnedMesh && /body/i.test(o.material.name) && o.material.map) {
        zones(o);
        const h = o.geometry.boundingBox.getSize(new THREE.Vector3());
        o.material = cloth(o.material.map, look, look.quilt ? Math.max(h.x, h.y, h.z) * 0.017 : 0);
      }
    });
    // hats and coats go on the bones, placed in the world while the body is at rest
    const g = actor.group, was = { p: g.position.clone(), r: g.rotation.clone() };
    const on = (name, obj, dy, dz = 0) => {
      const bone = actor.root.getObjectByName(name); if (!bone) return;
      g.updateMatrixWorld(true);
      const w = bone.getWorldPosition(new THREE.Vector3());
      obj.position.set(w.x, w.y + dy, w.z + dz); scene.add(obj); obj.updateMatrixWorld(true); bone.attach(obj);
    };
    g.position.set(0, 0, 0); g.rotation.set(0, 0, 0);
    on('Bip01_Head', hat(look), 0);
    if (look.long) on('Bip01_Pelvis', new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.25, 0.55, 14, 1, true).scale(1, 1, 0.8), new THREE.MeshStandardMaterial({ color: look.coat, roughness: 0.95, side: THREE.DoubleSide })), -0.2);
    g.position.copy(was.p); g.rotation.copy(was.r);
  }

  function build(L, li) {
    const s = L.spot || (L.spot = fit(L));
    if (!s) return null;
    const group = new THREE.Group(); group.name = 'Laneway-' + L.name; scene.add(group);
    const props = [], actors = [];
    // toward the wall from the lane's middle by `f` (0..1), if there's room
    const place = (f, dz) => { for (let k = f; k >= 0; k -= 0.2) { const x = s.x + (s.wx - s.x) * k; if (!solid(x, s.z + dz, 0.35)) return { x, z: s.z + dz }; } return { x: s.x, z: s.z + dz }; };
    // the dealer against the wall, and two more: a sitter or a pacer, and one who chats (a pair with the other)
    const roles = li % 2 ? ['dealer', 'chat', 'chat'] : ['dealer', 'sit', 'pace'];
    const where = li % 2 ? [{ x: s.wx, z: s.z }, place(0.35, -2.4), place(0.35, -3.5)] : [{ x: s.wx, z: s.z }, place(0.8, 2.8), place(0.15, -2.8)];
    for (let i = 0; i < 3; i++) {
      const p = where[i], look = i ? LOOKS[(li * 2 + i - 1) % LOOKS.length] : DEALER;
      const heading = roles[i] === 'chat' ? (i === 1 ? Math.PI : 0) : -s.side * Math.PI / 2;
      actors.push({ role: roles[i], look, key: `lane_${li}_${i}`, x: p.x, z: p.z, hx: p.x, hz: p.z, heading, h0: heading, st: 'stay', t: 4 + hash(li * 7 + i) * 10, i, v: 0 });
    }
    // crates, a trolley, rubbish: all well away from the dealer and from where you stand to buy
    const y = (x, z) => ground(x, z);
    const crate = (x, z, hex) => { const g = y(x, z); for (const h of [0.04, 0.2, 0.36]) props.push(box(0.36, 0.06, 0.36, hex, x, g + h, z)); for (const a of [-1, 1]) for (const b of [-1, 1]) props.push(box(0.04, 0.38, 0.04, hex, x + a * 0.16, g + 0.2, z + b * 0.16)); };
    const seat = place(0.8, 2.8); crate(seat.x, seat.z, 0x2d5fa8); crate(s.wx, s.z + 3.5, 0xa83a2d);
    const tr = place(0.8, 4.6), ty = y(tr.x, tr.z);
    for (const a of [-1, 1]) { props.push(box(0.03, 0.4, 0.8, 0x9aa0a6, tr.x + a * 0.27, ty + 0.7, tr.z)); props.push(box(0.55, 0.4, 0.03, 0x9aa0a6, tr.x, ty + 0.7, tr.z + a * 0.4)); for (const b of [-1, 1]) { props.push(box(0.03, 0.45, 0.03, 0x777d84, tr.x + a * 0.22, ty + 0.3, tr.z + b * 0.3)); props.push(box(0.06, 0.1, 0.1, 0x111111, tr.x + a * 0.22, ty + 0.05, tr.z + b * 0.3)); } }
    props.push(box(0.55, 0.04, 0.8, 0x9aa0a6, tr.x, ty + 0.5, tr.z), box(0.62, 0.05, 0.05, 0xc03030, tr.x, ty + 0.98, tr.z - 0.45), box(0.4, 0.3, 0.5, 0x1d1f22, tr.x, ty + 0.68, tr.z));
    for (let k = 0; k < 14; k++) { const dz = 2.2 + hash(li * 17 + k) * 4, q = place(0.5 + hash(li * 31 + k) * 0.5, k % 2 ? dz : -dz); props.push(box(0.08 + hash(k) * 0.14, 0.015 + hash(k + 2) * 0.05, 0.07 + hash(k + 5) * 0.1, [0xd8d2c4, 0xc9a23a, 0x3f7a4a, 0x8a8f96][k % 4], q.x, y(q.x, q.z) + 0.02, q.z, k)); }
    const pm = new THREE.Mesh(mergeGeometries(props), mat); pm.name = 'LanewayProps'; group.add(pm);
    cast?.preload(actors.map((a) => a.look.id));
    return { L, s, group, actors, clock: 6 + hash(li) * 6, fled: 0, line: li * 3 };
  }
  function drop(k) {
    const l = active.get(k); if (!l) return;
    for (const a of l.actors) cast?.setActor(a.key, a.look.id, null);
    scene.remove(l.group);
    l.group.traverse((o) => o.geometry?.dispose());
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
    for (const a of l.actors) { if (a.dead) continue; const dir = a.z >= z ? 1 : -1; a.after = null; a.away = false; go(a, l.s.x, l.s.z + dir * 30, 4.2, () => { a.gone = true; }); }
  }

  // the cast (js/people.js) draws and animates them: idle, walk, run, talk, sit
  function draw(l, dt, cam) {
    const d = l.actors[0];
    for (const a of l.actors) {
      const seen = !a.gone && (!cam || Math.hypot(a.x - cam.x, a.z - cam.z) < CFG.range);
      if (a.chatting > 0) a.chatting -= dt;
      if (a.dead) { // shot: they go down where they stood and lie there
        cast?.setActor(a.key, a.look.id, seen ? { x: a.x, y: ground(a.x, a.z), z: a.z, heading: a.heading, fall: Math.min(1, (a.dead += dt) / 0.55) } : null, 'die');
        continue;
      }
      const sit = a.role === 'sit' && a.st === 'stay' && !a.after && Math.hypot(a.x - a.hx, a.z - a.hz) < 0.2;
      const walking = a.st === 'walk', g = ground(a.x, a.z);
      const anim = sit ? (a.chatting > 0 ? 'sit_talk' : 'sit') : a.role === 'chat' || a.chatting > 0 ? (a.role === 'chat' && (Math.floor(clock / 5) + a.i) % 2 ? 'listen' : 'talk') : 'idle';
      const pose = { x: a.x, y: sit ? g + 0.5 : g, z: a.z, heading: a.heading, ease: 5 };
      if (sit) pose.hips = true;
      if (walking) pose.speed = a.to.v;
      if (a.st === 'shake') { const o = a === d ? l.partner : d; if (o) pose.reach = [{ x: (a.x + o.x) / 2, y: g + 1.05 + Math.sin(clock * 11) * 0.03, z: (a.z + o.z) / 2, w: 1, left: false }]; }
      cast?.setActor(a.key, a.look.id, seen ? pose : null, walking ? 'idle' : anim);
      const actor = seen && cast?.actor(a.key);
      if (actor && !actor.lw) dress(actor, a.look);
    }
  }

  // ---- the player ------------------------------------------------------------------------------------------------------
  function near() {
    if (cm.activeMode !== 'person') return null;
    const p = cm.entities.person.position;
    let best = null, bd = CFG.talk;
    for (const l of active.values()) for (const a of l.actors) {
      if (a.gone || a.dead || l.fled > 0 || a.away) continue;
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
      a.st = 'shake'; a.t = 2.2; a.after = null; l.partner = p.position;
      const h = a.h0; a.hand = 2.2; a.back = () => { a.st = 'stay'; a.heading = h; };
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

  peopleSources.add({ // they can be shot (js/shootables.js)
    each(cb) { for (const l of active.values()) for (const a of l.actors) if (!a.gone && !a.dead) cb(a, a.x, ground(a.x, a.z), a.z, a.role === 'sit' && a.st === 'stay' ? 0.4 : 0); },
    hit(a, fromX, fromZ) {
      a.dead = 1e-3; a.after = null; a.st = 'stay'; a.heading = Math.atan2(fromX - a.x, fromZ - a.z); // (facing the shot: over backwards, away from it)
      for (const l of active.values()) if (l.actors.includes(a)) { flee(l, fromX, fromZ); return; }
    }
  });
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
      if (l.fled <= 0 && !d.away && !d.dead && (l.clock -= dt) <= 0) {
        l.clock = 18 + hash(clock) * 15;
        const c = l.actors.find((a) => (a.role === 'chat' || a.role === 'pace') && a.st === 'stay' && !a.after);
        if (c) go(c, d.x - l.s.side * 0.85, d.z, 0.8, () => { c.st = d.st = 'shake'; c.t = 2.2; d.hand = 2.2; l.partner = c; const h = d.h0; d.back = () => { d.st = 'stay'; d.heading = h; }; c.heading = l.s.side * Math.PI / 2; d.heading = -l.s.side * Math.PI / 2; });
      }
      for (const a of l.actors) if (!a.gone && !a.dead && !(a.role === 'dealer' && a.st === 'shake')) step(l, a, dt);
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
  // what the lanes add to a frame (tools/melbourne/test-laneways.cjs)
  function cost() {
    let tris = 0, draws = 0;
    for (const l of active.values()) for (const root of [l.group, ...l.actors.map((a) => cast?.actor(a.key)?.group)]) if (root?.visible) root.traverse((o) => { if (o.isMesh && o.visible) { tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; draws++; } });
    return { tris: Math.round(tris), draws };
  }
  return { cost, update, preUpdate, postUpdate, applyCamera, offer, interact, near, lanes: LANES, active, solid, fit, get high() { return Math.max(0, high); } };
}
