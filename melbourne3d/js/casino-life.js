// js/casino-life.js: the people on the casino's floor and its sound (js/casino.js). Nobody stands idle: gamblers tap the
// pokies and push chips out, dealers deal, the bartender pours, shakes and wipes, a waiter does the rounds with a tray,
// the cashiers count notes and security watches, a finger to the earpiece. Now and then a machine pays the jackpot. In
// the alarm they duck or run for the doors.
//
// They are cheap: every person is a few rounded parts posed in code, all drawn by five instanced meshes (no skeletons,
// no textures), so forty of them cost five draw calls and about 14 thousand triangles.
import * as THREE from 'three/webgpu';
import { sharedAudioContext } from './audio-context.js';
import { EXTRA } from './casino-look.js';

const SKIN = [0xf1c7a5, 0xd9a47c, 0xa9714c, 0x7a4a30, 0xe8b894];
const HAIR = [0x1a1210, 0x4a2c16, 0x8a5a2a, 0xc8a060, 0x9a9a9a, 0x0c0c0e];
const TOPS = [0x2a5a8a, 0x8a2a3a, 0x2a6a4a, 0xd8d0c0, 0x6a3a7a, 0xc8702a, 0x24242a, 0x3a8a9a, 0xb03a6a, 0xd0b040];
const LEGS = [0x20242c, 0x2a3450, 0x4a4038, 0x151518, 0x5a5a60];
const hash = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
const UP = new THREE.Vector3(0, 1, 0);

// a part shaded once, darker underneath, so it has some shape without lights
function shaded(g) {
  const n = g.attributes.normal, col = new Float32Array(n.count * 3);
  for (let i = 0; i < n.count; i++) col.fill(0.62 + 0.3 * Math.max(0, n.getY(i)) + 0.16 * Math.abs(n.getZ(i)) + 0.05 * n.getX(i), i * 3, i * 3 + 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.deleteAttribute('uv');
  return g;
}
function parts() {
  const torso = new THREE.LatheGeometry([[0.001, -0.04], [0.15, 0], [0.135, 0.18], [0.19, 0.4], [0.17, 0.5], [0.001, 0.55]].map(([x, y]) => new THREE.Vector2(x, y)), 8);
  torso.scale(1.08, 1, 0.68);
  const head = new THREE.SphereGeometry(0.115, 8, 6); head.scale(0.95, 1.12, 1);
  const hair = new THREE.SphereGeometry(0.126, 8, 3, 0, Math.PI * 2, 0, Math.PI * 0.52); hair.rotateX(-0.45); hair.scale(0.98, 1.14, 1.04);
  const limb = new THREE.CylinderGeometry(0.78, 1, 1, 5, 1, true); limb.translate(0, 0.5, 0);
  const ball = new THREE.SphereGeometry(1, 5, 3);
  return { torso: shaded(torso), head: shaded(head), hair: shaded(hair), limb: shaded(limb), ball: shaded(ball) };
}

// ---- who is where ----------------------------------------------------------------------------------------------------
function cast(plan, level) {
  const { tables, pokies, doorX, room } = plan;
  const Y = room.y, out = [];
  const add = (role, x, z, yaw, o = {}) => { out.push({ role, x, z, yaw, y: Y, seat: 0, i: out.length, ...o }); return out[out.length - 1]; };
  // the pokies: every so many machines has someone at it (never the ones by the player's way in)
  const want = [18, 28, 40][level];
  const free = pokies.map((p, i) => i).filter((i) => !(pokies[i].x < -999 && pokies[i].z > 573 && pokies[i].z < 577));
  for (let k = 0; k < want; k++) {
    const i = free[Math.floor((k + 0.35) / want * free.length)], p = pokies[i];
    add('pokie', p.x + p.face * 0.93, p.z, -p.face * Math.PI / 2, { seat: 0.74, pokie: i });
  }
  tables.forEach((t, ti) => {
    add('dealer', t.x + (t.kind === 'roulette' ? 0.2 : 0), t.z + (t.kind === 'blackjack' ? 0.78 : t.kind === 'roulette' ? 1.22 : 1.3), Math.PI, { kind: t.kind, top: 'vest' });
    if (level === 0 && ti % 3 === 1) return;
    if (t.kind === 'blackjack') {
      for (const i of level > 1 ? [0, 1, 4] : [ti % 2 ? 0 : 4]) {
        const a = Math.PI * (0.18 + i * 0.16), x = t.x - Math.cos(a) * 1.7, z = t.z + 0.3 - Math.sin(a) * 1.7;
        add('punter', x, z, Math.atan2(t.x - x, t.z + 0.4 - z), { seat: 0.76, reach: 0.95 });
      }
    } else if (t.kind === 'roulette') {
      add('watcher', t.x - 1.35, t.z - 1.2, 0.35);
      if (level > 0) add('punter', t.x + 1.3, t.z - 1.18, -0.3);
    } else {
      add('punter', t.x - 1.4, t.z - 1.5, 0, { seat: 0.58 });
      if (level > 0) add('punter', t.x + 1.4, t.z - 1.5, 0, { seat: 0.58 });
    }
  });
  const B = EXTRA.bar, V = EXTRA.vip;
  add('barman', -952, B.z - 1.25, 0, { top: 'vest' });
  for (const [k, x] of [[0, -955.1], [1, -951.7], [2, -948.3]].slice(0, level ? 3 : 2)) add('drinker', x, B.z + 0.85, Math.PI + (k - 1) * 0.35, { seat: 0.8 });
  add('waiter', -960, 566.6, 0, { top: 'vest', path: [[-960, 566.6], [-960, 590], [-985, 590], [-985, 566.6]], at: 0 });
  for (const x of [-977.5, -972, -966.5].slice(level ? 0 : 1)) add('cashier', x, 593.55, Math.PI, { top: 'vest' });
  add('guard', doorX - 3.3, 561.3, 0.25, { top: 'suit' });
  add('guard', -960.6, 591.3, Math.PI * 0.85, { top: 'suit' });
  add('guard', -987, 564.5, Math.PI / 2, { top: 'suit' });
  if (level) add('patrol', -984.6, 568, 0, { top: 'suit', path: [[-984.6, 567], [-984.6, 589]], at: 0 });
  const [tx, tz] = V.table;
  for (const [dx, dz, yaw] of [[-1.5, 0, Math.PI / 2], [1.5, 0.1, -Math.PI / 2], [0.1, -1.05, 0]].slice(0, level ? 3 : 2)) add('roller', tx + dx, tz + dz, yaw, { seat: 0.6, y: Y + V.h, top: 'suit' });
  add('dealer', tx, tz + 1.05, Math.PI, { kind: 'blackjack', y: Y + V.h, top: 'vest' });
  return out;
}

export function buildLife(plan, { level = 0 } = {}) {
  const people = cast(plan, level);
  const N = people.length, Y = plan.room.y, doorX = plan.doorX;
  const group = new THREE.Group(); group.name = 'CasinoPeople';
  const geo = parts();
  const mat = new THREE.MeshBasicNodeMaterial({ vertexColors: true, fog: false });
  const mesh = (name, count) => { const m = new THREE.InstancedMesh(geo[name], mat, count); m.name = 'people-' + name; m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); group.add(m); return m; };
  const EXTRA_BALLS = 14; // coins of the jackpot
  const M = { torso: mesh('torso', N), head: mesh('head', N), hair: mesh('hair', N), limb: mesh('limb', N * 11), ball: mesh('ball', N * 6 + EXTRA_BALLS) };
  const count = { torso: 0, head: 0, hair: 0, limb: 0, ball: 0 };
  const _c = new THREE.Color(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _qy = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _d = new THREE.Vector3();
  const put = (name, matrix, color) => { const i = count[name]++; M[name].setMatrixAt(i, matrix); M[name].setColorAt(i, _c.setHex(color)); };

  // the figure being posed: local +z is forward, +x its left
  let F = null, cs = 1, sn = 0;
  const W = (l, out) => out.set(F.x + l[0] * cs + l[2] * sn, F.y + l[1], F.z - l[0] * sn + l[2] * cs);
  const _a = new THREE.Vector3(), _b = new THREE.Vector3();
  const limb = (a, b, r, color) => {
    W(a, _a); W(b, _b); _d.subVectors(_b, _a);
    const len = _d.length() || 0.001;
    put('limb', _m.compose(_a, _q.setFromUnitVectors(UP, _d.divideScalar(len)), _s.set(r, len, r)), color);
  };
  const ball = (a, sx, sy, sz, color) => put('ball', _m.compose(W(a, _p), _qy, _s.set(sx, sy, sz)), color);

  // one person from a few numbers: hip height, how far the chest leans, where the hands and the head are
  function figure(f, o) {
    F = f; cs = Math.cos(f.yaw); sn = Math.sin(f.yaw);
    _qy.setFromAxisAngle(UP, f.yaw);
    const i = f.i, skin = SKIN[(i * 3) % SKIN.length], hairC = HAIR[(i * 5 + 1) % HAIR.length];
    const top = f.top === 'vest' ? 0x7a1020 : f.top === 'suit' ? 0x111116 : TOPS[(i * 7 + 2) % TOPS.length];
    const sleeve = f.top === 'vest' ? 0xf0ece4 : top, legs = f.top ? 0x14141a : LEGS[(i * 3 + 1) % LEGS.length];
    const hip = o.hip, lean = o.lean || 0, sit = o.sit, size = 0.95 + hash(i, 4) * 0.1;
    const sh = hip + 0.47 * size, neck = [0, hip + 0.53 * size, lean * 1.1];
    // legs
    for (const s of [-1, 1]) {
      const h = [s * 0.09, hip, 0];
      const step = o.walk != null ? Math.sin(o.walk + (s > 0 ? 0 : Math.PI)) : 0;
      const knee = sit ? [s * 0.11, hip + 0.02, 0.4] : [s * 0.1, hip * 0.52, step * 0.18 + 0.02 + (o.crouch || 0)];
      const foot = sit ? [s * 0.11, Math.max(0.09, hip - 0.55), 0.43] : [s * 0.1, 0.07 + Math.max(0, step) * 0.1, step * 0.32];
      limb(h, knee, 0.082, legs); limb(knee, foot, 0.064, legs);
      ball([foot[0], foot[1] - 0.03, foot[2] + 0.06], 0.06, 0.045, 0.12, 0x0c0a0a);
    }
    // body
    const tilt = Math.atan2(lean, 0.5);
    put('torso', _m.compose(W([0, hip, 0], _p), _q.setFromAxisAngle(UP, f.yaw).multiply(_qT.setFromAxisAngle(XAXIS, tilt)), _s.set(size, size / Math.cos(tilt), size)), top);
    limb(neck, [0, neck[1] + 0.1, neck[2] + 0.01], 0.05, skin);
    const hd = [0, neck[1] + 0.17 + (o.nod || 0), neck[2] + 0.02];
    _q.setFromAxisAngle(UP, f.yaw + (o.look || 0)).multiply(_qT.setFromAxisAngle(XAXIS, o.pitch || 0));
    put('head', _m.compose(W(hd, _p), _q, _s.set(1, 1, 1)), skin);
    put('hair', _m.compose(_p, _q, _s.set(1, hash(i, 9) > 0.5 ? 1.18 : 1, hash(i, 9) > 0.5 ? 1.14 : 1)), hairC);
    if (f.top === 'vest') ball([0, sh - 0.02, lean + 0.125], 0.05, 0.022, 0.012, 0x0c0a0a); // a bow tie
    if (f.top === 'suit') { ball([0, sh - 0.12, lean * 0.8 + 0.12], 0.035, 0.11, 0.01, 0xf0ece4); ball([0.12, hd[1] - 0.01, hd[2]], 0.018, 0.025, 0.025, 0xffffff); } // shirt front, earpiece
    // arms: shoulder, an elbow dropped out to the side, hand
    for (const s of [-1, 1]) {
      const sho = [s * 0.2 * size, sh - 0.03, lean];
      const hand = s > 0 ? o.left : o.right;
      const el = [(sho[0] + hand[0]) / 2 + s * 0.09, (sho[1] + hand[1]) / 2 - 0.1, (sho[2] + hand[2]) / 2 - 0.05];
      limb(sho, el, 0.058, sleeve); limb(el, hand, 0.045, f.top ? sleeve : skin);
      ball(hand, 0.043, 0.035, 0.055, skin);
    }
    return hd;
  }
  const _qT = new THREE.Quaternion(), XAXIS = new THREE.Vector3(1, 0, 0);

  // ---- what each is doing -------------------------------------------------------------------------------------------
  let jackpot = null, jackIn = 14, alarm = false, alarmT = 0, clock = 0;
  const rest = (f) => ({ hip: f.seat || 0.93, sit: !!f.seat, left: [0.24, (f.seat || 0.93) - 0.05, 0.06], right: [-0.24, (f.seat || 0.93) - 0.05, 0.06] });

  function walkAlong(f, dt, speed) {
    const [tx, tz] = f.path[(f.at + 1) % f.path.length], dx = tx - f.x, dz = tz - f.z, d = Math.hypot(dx, dz);
    if (d < speed * dt + 0.05) { f.at = (f.at + 1) % f.path.length; return; }
    f.x += dx / d * speed * dt; f.z += dz / d * speed * dt;
    const want = Math.atan2(dx, dz);
    f.yaw += Math.atan2(Math.sin(want - f.yaw), Math.cos(want - f.yaw)) * Math.min(1, dt * 6);
  }

  function act(f, t, dt) {
    const o = rest(f), seat = o.hip;
    const beat = t * (0.8 + hash(f.i, 2) * 0.5) + f.i * 1.7;
    switch (f.role) {
      case 'pokie': {
        // one hand rests on the deck, the other slaps the button; the eyes on the reels
        const tap = Math.max(0, Math.sin(beat * 3.2)) ** 4;
        o.lean = 0.08; o.pitch = 0.05; o.left = [0.17, 0.95, 0.44]; o.right = [-0.14, 1.0 - tap * 0.04 + (1 - tap) * 0.09, 0.52];
        o.look = Math.sin(beat * 0.37) > 0.9 ? 0.8 : 0;
        if (jackpot && jackpot.f === f) { // up off the stool, arms in the air
          o.sit = false; o.hip = 0.93 + Math.abs(Math.sin(t * 9)) * 0.08; o.lean = -0.03; o.pitch = -0.25; o.look = Math.sin(t * 3) * 0.6;
          o.left = [0.34, o.hip + 0.85 + Math.sin(t * 11) * 0.1, 0.1]; o.right = [-0.34, o.hip + 0.85 + Math.sin(t * 11 + 2) * 0.1, 0.1];
        }
        break;
      }
      case 'dealer': {
        // cards off the shoe and round the table, a card in the dealing hand; the roulette dealer sweeps the chips in
        const cycle = (beat * 0.75) % 6, k = (cycle % 1), to = Math.floor(cycle) - 2.5;
        const go = Math.sin(Math.min(1, k / 0.75) * Math.PI);
        o.lean = 0.1 + go * 0.1; o.pitch = 0.3; o.look = -to * 0.14 * go;
        o.left = [0.3, 1.0, 0.3];
        o.right = f.kind === 'roulette' ? [-0.05 - to * 0.2 * go, 0.96, 0.3 + go * 0.38] : [0.24 - go * (0.4 + to * 0.13), 0.99 + go * 0.04, 0.3 + go * 0.34];
        o.card = f.kind !== 'roulette' && k < 0.6;
        break;
      }
      case 'punter': case 'roller': {
        // forearms on the felt, a stack pushed out, a sip now and then
        const push = Math.max(0, Math.sin(beat * 0.9)) ** 3, sip = Math.max(0, Math.sin(beat * 0.31 + 2)) ** 8;
        const h = f.seat ? Math.max(seat + 0.2, 0.93) : 0.96, reach = f.seat ? 0.45 : 0.36;
        o.lean = f.seat ? 0.12 : 0.1; o.left = [0.18, h, reach]; o.right = [-0.18, h + 0.01, reach + push * 0.22];
        o.look = Math.sin(beat * 0.45) * 0.45; o.pitch = 0.18 - sip * 0.4;
        if (sip > 0.05) o.right = [-0.18 + sip * 0.14, h + sip * (seat + 0.55 - h), reach - sip * 0.26];
        if (f.role === 'roller') { o.lean = 0.02 - Math.max(0, Math.sin(beat * 0.6)) ** 6 * 0.18; o.drink = true; }
        break;
      }
      case 'watcher': {
        // leaning in to follow the ball, then a fist pump or both hands to the head
        const big = Math.max(0, Math.sin(beat * 0.55)) ** 6, win = Math.floor(beat * 0.55 / (Math.PI * 2)) % 2;
        o.lean = 0.14 * (1 - big); o.pitch = 0.3 * (1 - big); o.left = [0.2, 1.0 + (win ? 0 : big * 0.65), 0.34 - (win ? 0 : big * 0.25)];
        o.right = [-0.2, 1.0 + big * 0.7, 0.34 - big * 0.25];
        break;
      }
      case 'barman': {
        // up and down the bar: pour, shake, wipe
        const c = (t * 0.16) % 3, k = c % 1, job = f.job ?? Math.floor(c), want = f.stay ?? [-954, -950.6, -948.6][job]; // (stay, job: a film holds him where its camera is)
        const dx = want - f.x;
        if (Math.abs(dx) > 0.06) {
          f.x += Math.sign(dx) * Math.min(Math.abs(dx), dt * 1.4); f.yaw = Math.sign(dx) * Math.PI / 2; o.walk = t * 7;
          o.left = [0.25, 1.0, 0.2]; o.right = [-0.25, 1.0, 0.2];
          break;
        }
        f.yaw = 0; o.pitch = 0.3; o.lean = 0.08;
        if (job === 0) { o.left = [0.14, 1.18, 0.5]; o.right = [-0.1, 1.42, 0.42]; o.pour = k > 0.12 && k < 0.85; }
        else if (job === 1) { const s = Math.sin(t * 22) * 0.09; o.left = [0.13, 1.38 + s, 0.32]; o.right = [-0.13, 1.38 + s, 0.32]; o.shaker = true; o.pitch = 0; o.look = Math.sin(t) * 0.3; }
        else { o.lean = 0.2; o.left = [0.3, 1.15, 0.35]; o.right = [-0.1 + Math.sin(t * 5) * 0.28, 1.15, 0.6 + Math.cos(t * 5) * 0.08]; o.cloth = true; }
        break;
      }
      case 'drinker': {
        const sip = Math.max(0, Math.sin(beat * 0.5)) ** 8;
        o.lean = 0.08; o.look = Math.sin(beat * 0.4) * 0.7; o.nod = Math.sin(beat * 2.4) * 0.008;
        o.left = [0.2, 1.17, 0.42]; o.right = sip > 0.02 ? [-0.18 + sip * 0.15, 1.17 + sip * 0.25, 0.42 - sip * 0.24] : [-0.2 - Math.max(0, Math.sin(beat)) * 0.14, 1.17 + Math.max(0, Math.sin(beat)) * 0.16, 0.38];
        o.drink = true;
        break;
      }
      case 'waiter': {
        walkAlong(f, dt, 1.05); o.walk = t * 6.2; o.left = [0.3, 1.34, 0.26]; o.right = [-0.25, 0.92, Math.sin(o.walk) * 0.18]; o.tray = true; o.look = Math.sin(t * 0.7) * 0.5;
        break;
      }
      case 'patrol': {
        walkAlong(f, dt, 0.8); o.walk = t * 5; o.left = [0.26, 0.92, -Math.sin(o.walk) * 0.15]; o.right = [-0.26, 0.92, Math.sin(o.walk) * 0.15]; o.look = Math.sin(t * 0.9) * 0.9;
        break;
      }
      case 'guard': {
        // eyes across the floor, a finger to the earpiece, a word into the cuff
        const c = (t * 0.2 + f.i * 0.37) % 3;
        o.look = Math.sin(t * 0.8 + f.i) * 0.9; o.left = [0.14, 1.02, 0.2]; o.right = [-0.14, 1.04, 0.2];
        if (c > 2.2) { o.right = [-0.15, 1.56, 0.06]; o.look *= 0.2; o.pitch = 0.2; }
        else if (c > 1.6) { o.left = [0.06, 1.45, 0.2]; o.pitch = 0.25; o.look = 0; }
        break;
      }
      case 'cashier': {
        // counting notes from one hand to the other
        const flick = (t * 3.4 + f.i) % 1;
        o.lean = 0.06; o.pitch = 0.4; o.left = [0.1, 1.24, 0.34]; o.right = [-0.08 + Math.sin(flick * Math.PI) * 0.14, 1.27 + Math.sin(flick * Math.PI) * 0.06, 0.34]; o.notes = true;
        if (Math.sin(t * 0.33 + f.i) > 0.8) { o.pitch = 0; o.look = 0.3; }
        break;
      }
    }
    return o;
  }

  // the alarm: half bolt for the doors by the aisles, the rest hit the floor; security runs to the cage
  function panic(f, t, dt) {
    const runs = f.role === 'pokie' || f.role === 'watcher' || f.role === 'drinker' || f.role === 'waiter' ? f.i % 3 !== 0 : f.role === 'punter' && f.i % 3 === 0;
    const guard = f.role === 'guard' || f.role === 'patrol';
    if ((runs || guard) && alarmT > (f.i % 5) * 0.12) {
      if (!f.route) {
        const aisle = [-996, -984.8, -959.5, -948].reduce((a, b) => (Math.abs(b - f.x) < Math.abs(a - f.x) ? b : a));
        f.route = guard ? [[-958.5, Math.min(f.z, 590)], [-959.5 - (f.i % 3) * 0.5, 591.5]] : f.z < 567 ? [[doorX + (f.i % 3 - 1) * 0.8, 561]] : [[aisle, f.z], [aisle, 566], [doorX + (f.i % 3 - 1) * 0.9, 560.8]];
      }
      const to = f.route[0];
      if (!to) {
        if (!guard) { f.gone = true; return null; }
        return { hip: 0.93, lean: 0.06, look: Math.sin(t * 4) * 0.8, left: [0.14, 1.56, 0.1], right: [-0.2, 1.4, 0.55] };
      }
      const dx = to[0] - f.x, dz = to[1] - f.z, d = Math.hypot(dx, dz);
      if (d < 4 * dt + 0.1) f.route.shift();
      else { f.x += dx / d * 4 * dt; f.z += dz / d * 4 * dt; f.yaw = Math.atan2(dx, dz); }
      const w = t * 13;
      return { hip: 0.92, lean: 0.2, walk: w, left: [0.3, 1.1 + Math.sin(w) * 0.2, 0.2 - Math.sin(w) * 0.25], right: [-0.3, 1.1 - Math.sin(w) * 0.2, 0.2 + Math.sin(w) * 0.25] };
    }
    // down, hands over the head
    const k = Math.min(1, alarmT * 3), shake = Math.sin(t * 17 + f.i) * 0.012, hip = (f.seat || 0.93) + (0.45 - (f.seat || 0.93)) * k;
    const top = hip + 0.55;
    return { hip, crouch: 0.3 * k, sit: !!f.seat && k < 0.5, lean: 0.3 * k + shake, pitch: 0.5 * k, left: [0.16, top + 0.14 * k, 0.34], right: [-0.16, top + 0.14 * k, 0.34] };
  }

  let acc = 1;
  const step = level > 1 ? 0 : level ? 1 / 30 : 1 / 20;
  function update(dt) {
    clock += dt; acc += dt;
    if (alarm) { alarmT += dt; const r = 0.5 + 0.5 * Math.sin(clock * 8); mat.color.setRGB(0.5 + r * 0.7, 0.3, 0.3); }
    else if ((jackIn -= dt) <= 0) {
      const at = people.filter((f) => f.role === 'pokie');
      jackpot = { f: at[Math.floor(Math.random() * at.length)], t: 0 };
      jackIn = 28 + Math.random() * 30;
      sound.jackpot();
    }
    if (jackpot && ((jackpot.t += dt) > 5.5 || alarm)) jackpot = null;
    if (acc < step) return;
    const d = Math.min(acc, 0.2); acc = 0;
    for (const k in count) count[k] = 0;
    const gone = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const f of people) {
      if (f.gone) continue;
      const o = alarm ? panic(f, clock, d) : act(f, clock, d);
      if (!o) continue;
      figure(f, o);
      // what's in their hands
      if (o.card) ball([o.right[0], o.right[1] + 0.02, o.right[2] + 0.04], 0.035, 0.004, 0.052, 0xfaf6ea);
      if (o.drink) limb([o.right[0], o.right[1] + 0.01, o.right[2] + 0.02], [o.right[0], o.right[1] + 0.12, o.right[2] + 0.02], 0.033, 0xffb030);
      if (o.tray) { const [x, y, z] = o.left; ball([x, y + 0.05, z], 0.22, 0.012, 0.22, 0xd8dce0); for (const [a, b, c] of [[0.08, 0.02, 0xffc040], [-0.08, 0.06, 0xe04060], [0, -0.1, 0x80e0f0]]) limb([x + a, y + 0.06, z + b], [x + a, y + 0.19, z + b], 0.028, c); }
      if (o.notes) ball([o.left[0], o.left[1] + 0.03, o.left[2]], 0.075, 0.018, 0.04, 0x3a9a5a);
      if (o.shaker) limb([0, o.left[1] - 0.09, o.left[2] + 0.02], [0, o.left[1] + 0.13, o.left[2] - 0.02], 0.05, 0xd8dce4);
      if (o.cloth) ball([o.right[0], o.right[1] - 0.02, o.right[2]], 0.1, 0.015, 0.08, 0xf4f4f0);
      if (f.role === 'barman' && !alarm && !o.walk && !o.shaker && !o.cloth) {
        // the bottle tipped over the glass, a thin stream and the drink rising
        const [rx, ry, rz] = o.right, tip = o.pour ? 1 : 0.2, mouth = [rx + 0.16 * tip + 0.03, ry - 0.08 * tip + 0.16 * (1 - tip), rz + 0.05];
        limb([rx - 0.08 * tip, ry + 0.06 * tip - 0.06, rz], [rx + 0.09 * tip, ry - 0.03 * tip + 0.1, rz + 0.03], 0.045, 0x1f6a34);
        limb([rx + 0.09 * tip, ry - 0.03 * tip + 0.1, rz + 0.03], mouth, 0.016, 0x1f6a34);
        limb([mouth[0], 1.14, mouth[2]], [mouth[0], 1.27, mouth[2]], 0.04, 0xb8d8e8);
        if (o.pour) limb(mouth, [mouth[0], 1.15, mouth[2]], 0.007, 0xffb830);
      }
    }
    // coins off the winning machine
    if (jackpot) {
      const f = jackpot.f;
      F = f; cs = Math.cos(f.yaw); sn = Math.sin(f.yaw);
      for (let i = 0; i < EXTRA_BALLS; i++) {
        const k = (jackpot.t * 1.3 + i / EXTRA_BALLS) % 1;
        ball([(hash(i, 1) - 0.5) * 1.1 * k, 1.5 + k * 1.4 - k * k * 2.6, 0.55 - k * 0.5 + (hash(i, 2) - 0.5) * 0.5], 0.035, 0.035 * Math.abs(Math.sin(clock * 9 + i)) + 0.004, 0.035, 0xffd030);
      }
    }
    for (const [name, m] of Object.entries(M)) {
      for (let i = count[name]; i < m.instanceMatrix.count; i++) m.setMatrixAt(i, gone);
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }

  const home = people.map((f) => ({ x: f.x, z: f.z, yaw: f.yaw, at: f.at }));
  function setAlarm(on) {
    if (alarm === !!on) return;
    alarm = !!on; alarmT = 0; acc = 1;
    if (!alarm) mat.color.setScalar(1);
    if (!alarm) people.forEach((f, i) => Object.assign(f, home[i], { gone: false, route: null }));
  }
  const sound = casinoSound();
  update(0.001);
  return {
    group,
    update,
    setAlarm,
    sound,
    people,
    /** the machine paying out now (the look flashes it), or -1 */
    get jackpot() { return jackpot?.f.pokie ?? -1; },
    hitJackpot() { jackIn = 0; },
    dispose() { sound.stop(); for (const m of Object.values(M)) m.dispose(); for (const g of Object.values(geo)) g.dispose(); mat.dispose(); group.removeFromParent(); }
  };
}

// ---- the sound: a murmur of voices, the pokies' chimes, a jackpot's run, the alarm's two tones -------------------------
export function casinoSound() {
  let ctx = null, out = null, noise = null, next = 0, alarmNext = 0, on = false;
  const muted = () => document.hidden || window.__city?.audio?.enabled === false;
  function start() {
    if (on) return true;
    ctx = sharedAudioContext();
    if (!ctx) return false;
    out = ctx.createGain(); out.gain.value = 0.0001; out.connect(ctx.destination);
    out.gain.setTargetAtTime(1, ctx.currentTime, 0.4);
    // the murmur: two seconds of noise round and round through a low band, swelling a little
    const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = buf.getChannelData(0);
    let v = 0;
    for (let i = 0; i < d.length; i++) { v = v * 0.96 + (Math.random() - 0.5) * 0.28; const t = i / ctx.sampleRate; d[i] = v * (0.65 + 0.35 * Math.sin(t * Math.PI * 3) * Math.sin(t * Math.PI * 7)); }
    noise = ctx.createBufferSource(); noise.buffer = buf; noise.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 420; f.Q.value = 0.7;
    const g = ctx.createGain(); g.gain.value = 0.11;
    noise.connect(f).connect(g).connect(out); noise.start();
    on = true; next = ctx.currentTime + 0.3;
    return true;
  }
  function note(freq, at, len, gain, type = 'triangle') {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(gain, at + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, at + len);
    o.connect(g).connect(out); o.start(at); o.stop(at + len + 0.02);
  }
  const SCALE = [523, 587, 659, 784, 880, 1047, 1175, 1319];
  function stop() {
    if (!on) return;
    on = false;
    const o = out, n = noise;
    o.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.08);
    setTimeout(() => { try { n.stop(); o.disconnect(); } catch { /* already gone */ } }, 400);
  }
  return {
    stop,
    /** each frame while the player is inside */
    tick(alarm) {
      if (muted()) return stop();
      if (!start() || ctx.state !== 'running') return;
      const now = ctx.currentTime;
      if (alarm) {
        if (now >= alarmNext) { alarmNext = now + 0.7; note(880, now, 0.33, 0.07, 'square'); note(622, now + 0.35, 0.33, 0.07, 'square'); }
      } else if (now >= next) {
        next = now + 0.35 + Math.random() * 0.9;
        const k = Math.floor(Math.random() * 5);
        for (let i = 0; i < 2 + (k & 1); i++) note(SCALE[k + i], now + i * 0.085, 0.22, 0.014);
      }
    },
    jackpot() { if (!on || muted()) return; const now = ctx.currentTime; for (let i = 0; i < 18; i++) note(SCALE[i % 8] * (i > 7 ? 2 : 1), now + i * 0.09, 0.2, 0.05); },
    get playing() { return on; }
  };
}
