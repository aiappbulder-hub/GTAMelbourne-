// js/kangaroo-rampage.js: the escaped kangaroo loose in the city (the zoo mission). It hops along a street route (a
// pure polyline follower, like js/story/leader.js), breaks off to box and double-kick people, leaps over cars, goes for
// the player on foot (a visible wind-up, so it can be dodged), and takes three tranquilliser darts to put to sleep.
// It never leaves a corridor of CONFIG.corridor metres round its route, so it can't be led into a building.
// The mission calls it; it never reaches into gameplay: damage to the player is reported through on('hitPlayer').
//
//   const r = createRampage({ scene, controllerManager, trafficSystem, getAudio: () => window.__city.audio });
//   r.on('hitPlayer', ({ damage, dx, dz }) => ...); r.start({ pts: [[x, z], ...], speed: 11 }); r.update(dt);
import * as THREE from 'three/webgpu';
import { createKangaroo } from './kangaroo.js';
import { polygonContains } from './building-collision.js';
import { terrainHeight as cityTerrain } from './terrain.js';
import { groundIndexFor } from './ground-index.js';

export const CONFIG = {
  speed: 11, // m/s along the route
  scale: 1.5, bound: 3, // the star of the job: nearly 3 m tall, and hops high (times the natural arc)
  // followed by road: he holds near..far metres ahead of whoever is after him, `side` metres right of the route's line
  chase: { near: 17, far: 28, fade: 25, slowest: 0.4, quickest: 1.5, side: 3.5 },
  ease: 90, // further behind than half of this it slows; beyond 1.3x it stops and waits, raging
  corridor: 16, // never further from the route line than this
  health: 3, // darts
  victimRange: 22, victimEvery: 1.1, chaseSpeed: 12, chaseFor: 4, carRange: 26, carEvery: 4, reach: 2.4,
  playerRange: 7, playerDamage: 22, playerEvery: 3.2, windup: 0.5, playerReach: 2.7,
  stun: 1.5, sway: 2.2, scare: 22
};
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export function createRampage({ scene, controllerManager: cm, trafficSystem, getAudio = () => null, terrainHeight = cityTerrain, trace = null } = {}) {
  const kangaroo = createKangaroo({ scene, scale: CONFIG.scale, bound: CONFIG.bound });
  kangaroo.setVisible(false);
  const pos = kangaroo.pos;
  const listeners = new Map();
  const on = (ev, fn) => {
    if (!listeners.has(ev)) listeners.set(ev, new Set());
    listeners.get(ev).add(fn);
    return () => listeners.get(ev).delete(fn);
  };
  const emit = (ev, data = {}) => { for (const fn of listeners.get(ev) || []) { try { fn(data); } catch (e) { console.warn('[kangaroo]', ev, e); } } };

  let active = false, mode = 'off', modeT = 0, clock = 0;
  let route = [], k = 0, v = 0, base = CONFIG.speed, ease = CONFIG.ease, chase = false;
  let health = CONFIG.health, anger = 0.5, hits = 0, hurtAt = -99;
  let began = 0;
  let prey = null, preyAt = -99; // a car it has its eye on
  let victim = null, lastVictim = -99, lookT = 0, scareT = 0, playerAt = -99, soundT = 3, lift = 0, liftV = 0, arrivedSent = false, ragedFor = 0, lifted = 0;
  const passed = new Map(); // car -> when it was last landed on

  // --- the world ------------------------------------------------------------------------------------------------------
  let groundHit = null, groundTry = -1;
  function ground(x, z) {
    let h = terrainHeight(x, z);
    if (!groundHit && scene?.getObjectByName && clock > groundTry) { groundHit = groundIndexFor(scene); groundTry = clock + 3; }
    if (groundHit) { const g = groundHit(x, z, h, h + 0.8); if (g > h) h = g; }
    for (const f of cm?.extraGround || []) { const g = f(x, z, 'person', pos.y); if (g !== null && g !== undefined) return g; } // (bridges, decks)
    return h;
  }
  /** Inside something tall and solid (a building) */
  function blocked(x, z) {
    if (!cm?.nearColliders) return false;
    const h = terrainHeight(x, z);
    for (const c of cm.nearColliders(x, z, 1)) {
      if (x < c.minX || x > c.maxX || z < c.minZ || z > c.maxZ) continue;
      if (c.maxY < h + 1.6 || (c.minY ?? 0) > h + 2.4) continue;
      if (c.polygon) { if (polygonContains(c.polygon, x, z)) return true; continue; }
      if (c.obb) {
        const o = c.obb, dx = x - o.cx, dz = z - o.cz;
        if (Math.abs(dx * o.cs - dz * o.sn) > o.hx || Math.abs(dx * o.sn + dz * o.cs) > o.hz) continue;
      }
      return true;
    }
    return false;
  }
  const clearLine = (ax, az, bx, bz) => {
    const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.8);
    for (let i = 1; i <= n; i++) if (blocked(ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n)) return false;
    return true;
  };
  /** The nearest point of the route: { d, x, z, k (the next route point from there) } */
  function onRoute(x, z) {
    let best = { d: Infinity, x, z, k: route.length };
    for (let i = 1; i < route.length; i++) {
      const a = route[i - 1], b = route[i], ux = b.x - a.x, uz = b.z - a.z;
      const t = clamp(((x - a.x) * ux + (z - a.z) * uz) / (ux * ux + uz * uz || 1), 0, 1);
      const px = a.x + ux * t, pz = a.z + uz * t, d = Math.hypot(x - px, z - pz);
      if (d < best.d) best = { d, x: px, z: pz, k: i };
    }
    return best;
  }
  const player = () => cm.getActiveEntity().position;
  const distance = () => { const p = player(); return Math.hypot(p.x - pos.x, p.z - pos.z); };
  const onFoot = () => cm.activeMode === 'person';

  // --- sound: low grunts, clucks and a hiss, heavy feet; soft attacks, quiet with distance ----------------------------
  let noiseBuf = null, lastSound = 0;
  const soundLog = {};
  function sound(kind, vol = 1) {
    const au = getAudio(), ctx = au?.context;
    if (!ctx || ctx.state !== 'running' || !au.mix) return;
    const d = distance(), now = ctx.currentTime;
    if (d > 80 || (kind !== 'thump' && now - lastSound < 0.35)) return;
    if (kind !== 'thump') lastSound = now;
    soundLog[kind] = (soundLog[kind] || 0) + 1;
    const out = ctx.createGain();
    out.gain.value = (0.4 * vol) / (1 + d / 9);
    out.connect(au.mix);
    const t0 = now + 0.02;
    const env = (node, at, dur, g) => {
      const gn = ctx.createGain();
      gn.gain.setValueAtTime(0.0001, t0 + at);
      gn.gain.exponentialRampToValueAtTime(g, t0 + at + Math.min(0.03, dur / 3));
      gn.gain.exponentialRampToValueAtTime(0.0001, t0 + at + dur);
      node.connect(gn); gn.connect(out);
    };
    const osc = (type, f0, f1, at, dur, g, lowpass = 0) => {
      const o = ctx.createOscillator();
      o.type = type; o.frequency.setValueAtTime(f0, t0 + at); o.frequency.exponentialRampToValueAtTime(f1, t0 + at + dur);
      let tail = o;
      if (lowpass) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lowpass; o.connect(f); tail = f; }
      env(tail, at, dur, g);
      o.start(t0 + at); o.stop(t0 + at + dur + 0.05);
    };
    const noise = (at, dur, g, type, hz, q = 0.7) => {
      if (!noiseBuf) { noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate); const d2 = noiseBuf.getChannelData(0); for (let i = 0; i < d2.length; i++) d2[i] = Math.random() * 2 - 1; }
      const s = ctx.createBufferSource(), f = ctx.createBiquadFilter();
      s.buffer = noiseBuf; s.loop = true; f.type = type; f.frequency.value = hz; f.Q.value = q;
      s.connect(f); env(f, at, dur, g);
      s.start(t0 + at, Math.random()); s.stop(t0 + at + dur + 0.05);
    };
    if (kind === 'grunt') { osc('sawtooth', 135, 82, 0, 0.22, 0.5, 520); osc('sawtooth', 120, 70, 0.26, 0.3, 0.4, 430); }
    else if (kind === 'cluck') { for (let i = 0; i < 3; i++) { osc('triangle', 430, 240, i * 0.13, 0.07, 0.3, 1100); noise(i * 0.13, 0.04, 0.12, 'bandpass', 900, 2); } }
    else if (kind === 'hiss') { noise(0, 0.6, 0.16, 'bandpass', 1900); osc('sawtooth', 100, 78, 0, 0.5, 0.16, 330); }
    else if (kind === 'thump') { osc('sine', 95, 44, 0, 0.18, 0.8); noise(0, 0.1, 0.25, 'lowpass', 220); }
    else if (kind === 'alarm') { for (let i = 0; i < 8; i++) osc('sine', i % 2 ? 620 : 820, i % 2 ? 600 : 800, i * 0.28, 0.2, 0.16); }
  }

  // --- dust where it lands --------------------------------------------------------------------------------------------
  const dustGeo = new THREE.CircleGeometry(0.5, 12).rotateX(-Math.PI / 2);
  const dust = Array.from({ length: 6 }, () => {
    const m = new THREE.Mesh(dustGeo, new THREE.MeshBasicNodeMaterial({ color: 0xb8ab97, transparent: true, opacity: 0, depthWrite: false }));
    m.visible = false; m.userData.t = 0; scene?.add(m);
    return m;
  });
  let dustNext = 0;
  function thud(strength = 1) {
    const m = dust[dustNext++ % dust.length];
    m.position.set(pos.x - Math.sin(kangaroo.heading) * 0.2, pos.y + 0.05, pos.z - Math.cos(kangaroo.heading) * 0.2);
    m.visible = true; m.userData.t = 0.5;
    sound('thump', strength);
  }
  kangaroo.hooks.onLand = () => thud(0.8);
  kangaroo.hooks.onStrike = ({ kind }) => strike(kind);

  // --- cars in the way: over the top of them ---------------------------------------------------------------------------
  /** How high the cars here lift it, and dent / alarm the one it comes down on */
  function carLift() {
    let h = 0;
    const cars = trafficSystem?.cars || [];
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i];
      const dx = pos.x - c.x, dz = pos.z - c.z;
      if (dx > 9 || dx < -9 || dz > 9 || dz < -9 || c.driven || !(c.edge || c.parked)) continue;
      const yaw = c.yaw + (c.yawOffset || 0), fx = Math.sin(yaw), fz = Math.cos(yaw);
      const along = dx * fx + dz * fz, side = dx * fz - dz * fx, halfL = c.half || 2.3, halfW = 1;
      const outL = Math.max(0, Math.abs(along) - halfL), outW = Math.max(0, Math.abs(side) - halfW);
      const out = Math.hypot(outL, outW);
      if (out > 2.2) continue;
      const top = Math.abs(along) < halfL * 0.42 ? 1.5 : 1.05; // the roof, or the bonnet and boot
      h = Math.max(h, top * (1 - (out / 2.2) ** 2));
      if (out === 0 && lift > 0.5 && clock - (passed.get(c) ?? -99) > 3) {
        passed.set(c, clock);
        const s = side >= 0 ? 1 : -1;
        c.pitchVel = (c.pitchVel || 0) + (along > 0 ? 1.1 : -1.1); // the suspension slams
        c.rollVel = (c.rollVel || 0) + s * 0.9;
        if (c.parked && (c.speed || 0) < 0.5) { c.vx = (c.vx || 0) - fz * s * 0.9; c.vz = (c.vz || 0) + fx * s * 0.9; } // (a parked one is shoved)
        trafficSystem.shootCar?.(c); // (its driver floors it; a few of these and it stalls)
        sound('alarm'); thud(1);
        emit('hitCar', { car: c, x: c.x, y: pos.y, z: c.z });
      }
    }
    return h;
  }

  // --- moving -----------------------------------------------------------------------------------------------------------
  const turnTo = (x, z, dt, rate = 10) => {
    if (Math.hypot(x - pos.x, z - pos.z) < 0.05) return;
    kangaroo.heading += wrap(Math.atan2(x - pos.x, z - pos.z) - kangaroo.heading) * Math.min(1, dt * rate);
  };
  /** A straight step towards (x, z), refused if it would leave the corridor or enter a building */
  function stepTo(x, z, speed, dt) {
    const d = Math.hypot(x - pos.x, z - pos.z), m = Math.min(d, speed * dt);
    if (d < 1e-4) return true;
    const nx = pos.x + ((x - pos.x) / d) * m, nz = pos.z + ((z - pos.z) / d) * m;
    if (onRoute(nx, nz).d > CONFIG.corridor || blocked(nx, nz)) return false;
    turnTo(x, z, dt);
    pos.x = nx; pos.z = nz;
    return true;
  }
  const hopAt = (speed) => { kangaroo.hop(speed / CONFIG.scale); v = speed; }; // (the gait is in his own metres: planted feet don't slide)
  const stand = (state, o) => { v = 0; if (kangaroo.state !== state) kangaroo.setState(state, o); };
  function to(m) {
    if (m === mode) return;
    trace?.(`kangaroo ${mode} > ${m} at ${pos.x.toFixed(1)}, ${pos.z.toFixed(1)}`);
    mode = m; modeT = 0;
  }
  /** Along the route: straight back to it first, then point to point */
  function follow(speed, dt) {
    let move = speed * dt;
    const near = onRoute(pos.x, pos.z);
    if (near.d > 0.3 && near.k < route.length) { // came off it chasing someone: back on, angling forwards
      const b = route[near.k], L = Math.hypot(b.x - near.x, b.z - near.z) || 1, a = Math.min(L, near.d);
      k = Math.max(k, near.k);
      if (!stepTo(near.x + ((b.x - near.x) / L) * a, near.z + ((b.z - near.z) / L) * a, speed, dt)) { stepTo(near.x, near.z, speed, dt); }
      return;
    }
    while (move > 0 && k < route.length) {
      const b = route[k], d = Math.hypot(b.x - pos.x, b.z - pos.z);
      if (d <= move) { pos.x = b.x; pos.z = b.z; k++; move -= d; continue; }
      turnTo(b.x, b.z, dt, 9);
      pos.x += ((b.x - pos.x) / d) * move; pos.z += ((b.z - pos.z) / d) * move;
      move = 0;
    }
  }

  // --- people -----------------------------------------------------------------------------------------------------------
  function findVictim() {
    let best = null, bd = CONFIG.victimRange, crowd = 0;
    for (const p of trafficSystem?.peds || []) {
      if (!p.placed || p.dead || p.actor) continue;
      const d = Math.hypot(p.x - pos.x, p.z - pos.z);
      if (d < 6) crowd++;
      if (d >= bd || onRoute(p.x, p.z).d > CONFIG.corridor - 0.5 || !clearLine(pos.x, pos.z, p.x, p.z)) continue;
      best = p; bd = d;
    }
    anger = Math.min(1, anger + crowd * 0.01);
    return best;
  }
  /** A car to jump on: the nearest that has not just been jumped on */
  function findCar() {
    let best = null, bd = CONFIG.carRange;
    for (const c of trafficSystem?.cars || []) {
      if (c.driven || !(c.edge || c.parked) || clock - (passed.get(c) ?? -99) < 9) continue;
      const d = Math.hypot(c.x - pos.x, c.z - pos.z);
      if (d < bd && (c.speed || 0) < 9 && onRoute(c.x, c.z).d < CONFIG.corridor && clearLine(pos.x, pos.z, c.x, c.z)) { best = c; bd = d; }
    }
    return best;
  }
  function strike(kind) {
    if (mode === 'strikeP') {
      if (!onFoot()) return;
      const p = player(), dx = p.x - pos.x, dz = p.z - pos.z, d = Math.hypot(dx, dz);
      const facing = Math.abs(wrap(Math.atan2(dx, dz) - kangaroo.heading));
      thud(1);
      if (d > CONFIG.playerReach || (d > 0.8 && facing > 1.0) || Math.abs(p.y - pos.y) > 2) return; // dodged
      emit('hitPlayer', { damage: CONFIG.playerDamage, dx: d > 1e-3 ? dx / d : Math.sin(kangaroo.heading), dz: d > 1e-3 ? dz / d : Math.cos(kangaroo.heading) });
      return;
    }
    if (mode !== 'strike' || !victim) return;
    const p = victim;
    if (p.dead || !p.placed || Math.hypot(p.x - pos.x, p.z - pos.z) > CONFIG.reach + 0.4 || clock - lastVictim < CONFIG.victimEvery) return;
    lastVictim = clock;
    flatten(p, kind);
    // and whoever stands beside or behind them, in front of it
    for (const q of trafficSystem.peds) {
      const dx = q.x - pos.x, dz = q.z - pos.z;
      if (q !== p && Math.hypot(dx, dz) < CONFIG.reach + 0.9 && Math.abs(wrap(Math.atan2(dx, dz) - kangaroo.heading)) < 1.3) flatten(q, kind);
    }
    thud(1); sound('grunt');
    victim = null;
  }
  function flatten(p, kind) {
    if (!p.placed || p.dead || p.actor) return;
    trafficSystem.killPed(p, pos.x, pos.z); // (thrown away from it)
    trafficSystem.scarePeds?.(p.x, p.z, CONFIG.scare);
    hits++;
    emit('hitPed', { ped: p, x: p.x, z: p.z, kind });
  }
  /** On the move: whoever is right under its feet goes down */
  function bowlOver() {
    if (v < 6 || lift > 0.6) return;
    for (const p of trafficSystem?.peds || []) if (Math.abs(p.x - pos.x) < 1 && Math.abs(p.z - pos.z) < 1 && p.placed && !p.dead) { flatten(p, 'bowl'); sound('grunt'); }
  }
  function attack(kind) {
    kangaroo.setState(kind, { restart: true });
    v = 0;
    emit('attack', { kind, x: pos.x, z: pos.z, player: mode === 'strikeP' });
    sound(Math.random() < 0.5 ? 'cluck' : 'grunt');
  }

  // --- the brain ----------------------------------------------------------------------------------------------------------
  const pace = () => 1 - 0.14 * (CONFIG.health - health);
  const busy = () => mode === 'windupP' || mode === 'strikeP' || mode === 'strike' || mode === 'stun' || mode === 'sway' || mode === 'asleep';
  function wantPlayer() {
    if (!onFoot() || clock - playerAt < CONFIG.playerEvery || busy() || mode === 'stalk' || mode === 'paused') return false;
    const p = player();
    return Math.hypot(p.x - pos.x, p.z - pos.z) < CONFIG.playerRange && Math.abs(p.y - pos.y) < 2.5 && onRoute(p.x, p.z).d < CONFIG.corridor && clearLine(pos.x, pos.z, p.x, p.z);
  }
  const backToRun = () => { victim = null; to(k < route.length ? 'run' : 'arrived'); };

  function think(dt) {
    modeT += dt;
    if (wantPlayer()) { victim = null; to('stalk'); sound('hiss'); }
    // people about: break off for the nearest
    if ((mode === 'run' || mode === 'wait' || mode === 'arrived') && (lookT -= dt) <= 0) {
      lookT = 0.25;
      if (clock - preyAt > CONFIG.carEvery && (prey = findCar())) { preyAt = clock; to('smash'); sound('grunt'); return; }
      if (clock - lastVictim > CONFIG.victimEvery - 0.8) {
        victim = findVictim();
        if (victim) { to('chase'); sound('cluck'); }
      }
    }
    if (mode === 'run') {
      const d = distance();
      let want = base * pace();
      if (chase) {
        const c = CONFIG.chase;
        want *= d < c.near ? c.quickest : clamp(1 - (d - c.far) / c.fade, c.slowest, 1);
      } else {
        if (d > ease * 0.5) want *= clamp(1 - (d - ease * 0.5) / ease, 0.5, 1);
        if (d > ease * 1.3) { to('wait'); return; }
      }
      v += clamp(want - v, -14 * dt, 9 * dt);
      hopAt(Math.max(3, v));
      follow(v, dt);
      if (k >= route.length) to('arrived');
    } else if (mode === 'wait' || mode === 'arrived') {
      // nobody to hit: stamps, roars and looks about, facing whoever follows
      if (mode === 'arrived' && !arrivedSent) { arrivedSent = true; emit('arrived', { x: pos.x, z: pos.z }); }
      const p = player();
      turnTo(p.x, p.z, dt, 3);
      const c = (modeT + ragedFor) % 7;
      stand(c < 1.6 ? 'stomp' : c < 3 ? 'alert' : c < 4.6 ? 'roar' : 'idle');
      if (c >= 3 && c < 3.1) sound('hiss');
      if (mode === 'wait' && distance() < ease) to('run');
    } else if (mode === 'smash') { // up on to a car, and off the other side
      const c = prey, d = c ? Math.hypot(c.x - pos.x, c.z - pos.z) : 0;
      if (!c || modeT > 5 || (passed.get(c) ?? -99) > preyAt || c.driven) { prey = null; backToRun(); return; }
      hopAt(Math.max(6, Math.min(16 * pace(), (c.speed || 0) + d * 3))); // (faster than the car it is after)
      if (d < 4.5) { // the leap: once he is this close he comes down on it, whatever it does
        const go = Math.min(d, ((c.speed || 0) + 9) * dt);
        if (d > 0.05) { turnTo(c.x, c.z, dt, 14); pos.x += (c.x - pos.x) / d * go; pos.z += (c.z - pos.z) / d * go; }
        if (d < 2.6) lift = Math.max(lift, 0.95);
      } else if (!stepTo(c.x + Math.sin(c.yaw) * (c.speed || 0) * 0.15, c.z + Math.cos(c.yaw) * (c.speed || 0) * 0.15, v, dt)) { prey = null; backToRun(); }
    } else if (mode === 'chase') {
      const p = victim;
      if (!p || p.dead || !p.placed || modeT > CONFIG.chaseFor) { backToRun(); return; }
      const d = Math.hypot(p.x - pos.x, p.z - pos.z);
      if (d > CONFIG.reach - 0.8) {
        const sp = CONFIG.chaseSpeed * pace();
        hopAt(Math.min(sp, Math.max(3, d * 3)));
        if (!stepTo(p.x, p.z, v, dt)) backToRun();
      } else if (clock - lastVictim >= CONFIG.victimEvery) {
        to('strike');
        turnTo(p.x, p.z, 1, 100);
        attack(Math.random() < 0.5 ? 'kick' : 'box');
      } else { turnTo(p.x, p.z, dt); stand('box'); }
    } else if (mode === 'strike') {
      if (victim) turnTo(victim.x, victim.z, dt, 8);
      if (modeT > (kangaroo.state === 'kick' ? 0.65 : 0.8)) {
        if (Math.random() < 0.3 + anger * 0.2) { to('rage'); kangaroo.setState('roar', { restart: true }); sound('hiss'); }
        else backToRun();
      }
    } else if (mode === 'rage') {
      v = 0;
      if (modeT > 0.9) backToRun();
    } else if (mode === 'stalk') {
      const p = player(), d = Math.hypot(p.x - pos.x, p.z - pos.z);
      if (!onFoot() || d > CONFIG.playerRange + 3 || modeT > 2.5) { playerAt = clock - CONFIG.playerEvery + 1; backToRun(); return; }
      if (d > 2) {
        hopAt(Math.min(7 * pace(), Math.max(3, d * 2.5)));
        if (!stepTo(p.x, p.z, v, dt)) { playerAt = clock; backToRun(); }
      } else { to('windupP'); v = 0; turnTo(p.x, p.z, 1, 100); kangaroo.setState('windup', { restart: true }); sound('hiss'); }
    } else if (mode === 'windupP') {
      // tracks you for the first half of the tell, then commits: step aside now and it misses
      if (modeT < CONFIG.windup * 0.5) { const p = player(); turnTo(p.x, p.z, dt, 12); }
      if (modeT >= CONFIG.windup) { to('strikeP'); attack('kick'); }
    } else if (mode === 'strikeP') {
      if (modeT > 0.08 && modeT < 0.24) { // the drive carries it forward
        const nx = pos.x + Math.sin(kangaroo.heading) * 3.5 * dt, nz = pos.z + Math.cos(kangaroo.heading) * 3.5 * dt;
        const p = player();
        if (!blocked(nx, nz) && Math.hypot(p.x - nx, p.z - nz) > 1.2) { pos.x = nx; pos.z = nz; }
      }
      if (modeT > 0.75) { playerAt = clock; backToRun(); }
    } else if (mode === 'stun') {
      stand('stunned');
      if (modeT > CONFIG.stun) { playerAt = Math.max(playerAt, clock - CONFIG.playerEvery + 0.8); kangaroo.setState('roar'); sound('grunt'); to('rage'); }
    } else if (mode === 'sway') {
      stand('stunned');
      if (modeT > CONFIG.sway) { to('asleep'); kangaroo.setState('sleep'); thud(1); emit('asleep', { x: pos.x, z: pos.z }); }
    } else if (mode === 'halt') stand(anger > 0.6 ? 'alert' : 'idle');
    else if (mode === 'paused') stand('alert');
  }

  function update(dt) {
    if (!active || !(dt > 0)) return;
    dt = Math.min(dt, 0.25);
    const n = Math.ceil(dt / (1 / 30)), h = dt / n;
    for (let i = 0; i < n; i++) {
      clock += h;
      ragedFor += mode === 'run' ? h : 0;
      think(h);
      // up and over cars; kerbs and hills underfoot
      const over = mode === 'run' || mode === 'chase' || mode === 'smash' || mode === 'stalk';
      const want = over ? carLift() : 0;
      if (over) bowlOver();
      if (want > lift) { liftV = 0; lift = Math.min(want, lift + 9 * h); } else { liftV += 14 * h; lift = Math.max(want, lift - liftV * h); }
      const g = ground(pos.x, pos.z), under = pos.y - lifted;
      const gy = Math.abs(g - under) > 1 || !Number.isFinite(under) ? g : under + clamp(g - under, -4 * h, 4 * h);
      pos.y = gy + lift;
      lifted = lift;
      // angry noises on the move
      if ((soundT -= h) <= 0 && mode !== 'asleep' && mode !== 'sway') { soundT = 3 + Math.random() * 4 - anger * 1.5; sound(Math.random() < 0.6 ? 'grunt' : 'cluck', 0.8); }
      // everyone near runs for it
      if ((scareT -= h) <= 0) { scareT = 1; if (mode !== 'asleep' && mode !== 'halt') trafficSystem?.scarePeds?.(pos.x, pos.z, 13, 6); }
      anger = Math.max(0.3, anger - h * 0.01);
      kangaroo.update(h);
    }
    for (const m of dust) if (m.visible) {
      m.userData.t -= dt;
      const u = 1 - m.userData.t / 0.5;
      m.scale.setScalar(0.6 + u * 1.6); m.material.opacity = Math.max(0, 0.3 * (1 - u));
      if (m.userData.t <= 0) m.visible = false;
    }
  }

  // --- the mission's handles ------------------------------------------------------------------------------------------------
  const toRoute = (pts) => pts.map((p) => (Array.isArray(p) ? { x: p[0], z: p[1] } : { x: p.x, z: p.z }));
  /** The route moved over to his side of the road (not where that would be inside a building; the first point is where he is) */
  function aside(pts, m) {
    return pts.map((p, i) => {
      if (!i) return p;
      const a = pts[i - 1], b = pts[i + 1] || p, dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz) || 1;
      const x = p.x - (dz / L) * m, z = p.z + (dx / L) * m;
      return blocked(x, z) || !clearLine(p.x, p.z, x, z) ? p : { x, z };
    });
  }
  function start({ pts, speed = CONFIG.speed, ease: e = CONFIG.ease, chase: c = false } = {}) {
    chase = c;
    route = chase ? aside(toRoute(pts), CONFIG.chase.side) : toRoute(pts);
    if (route.length === 1) route.push({ ...route[0] });
    k = 1; base = speed; ease = e;
    health = CONFIG.health; anger = 0.5; hits = 0; v = 0; lift = 0; liftV = 0; arrivedSent = false; ragedFor = 0;
    victim = null; lastVictim = -99; playerAt = -99; hurtAt = -99; passed.clear();
    began = clock; prey = null; preyAt = clock - CONFIG.carEvery + 1.5;
    active = true; mode = 'off'; to('run');
    pos.set(route[0].x, 0, route[0].z);
    pos.y = ground(pos.x, pos.z); lifted = 0;
    kangaroo.heading = Math.atan2(route[1].x - route[0].x, route[1].z - route[0].z);
    kangaroo.setState('idle', { instant: true });
    kangaroo.setVisible(true);
  }
  /** A new way to go, from where it is now */
  function goTo(pts, { speed } = {}) {
    if (!active || mode === 'asleep' || mode === 'sway') return;
    route = [{ x: pos.x, z: pos.z }, ...toRoute(pts)];
    k = 1; arrivedSent = false; victim = null; chase = false;
    if (speed) base = speed;
    to('run');
  }
  function pause() { if (active && mode !== 'asleep' && mode !== 'sway') { victim = null; to('paused'); } }
  function resume() { if (active && (mode === 'paused' || mode === 'halt')) backToRun(); }
  function halt() { if (active && mode !== 'asleep' && mode !== 'sway') { victim = null; k = route.length; arrivedSent = true; to('halt'); } }
  function stop() {
    active = false; mode = 'off'; victim = null; v = 0;
    kangaroo.setVisible(false);
    for (const m of dust) m.visible = false;
  }
  function damage(n = 1, now = false) {
    if (!active || mode === 'asleep' || mode === 'sway' || n <= 0 || (!now && clock - hurtAt < 0.25)) return false;
    hurtAt = clock;
    health = Math.max(0, health - n);
    anger = Math.min(1, anger + 0.2);
    victim = null;
    emit('hurt', { health });
    sound('grunt');
    to(health <= 0 ? 'sway' : 'stun');
    modeT = 0; v = 0;
    kangaroo.setState('stunned', { restart: true });
    return true;
  }
  // a dart or bullet against a few capsules hung on the skeleton
  const CAPSULES = [['pelvis', 'spine2', 0.3], ['spine2', 'head', 0.19], ['head', 'head', 0.17], ['pelvis', 'tail2', 0.2], ['tail2', 'tail4', 0.12], ['thighL', 'footL', 0.14], ['thighR', 'footR', 0.14]];
  const _o = new THREE.Vector3(), _d = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _on = new THREE.Vector3(), _seg = new THREE.Vector3();
  function rayHit(origin, dir, maxDist = 200) {
    if (!active) return null;
    _o.copy(origin); _d.copy(dir).normalize();
    kangaroo.group.updateMatrixWorld(true);
    const ray = new THREE.Ray(_o, _d);
    let best = null;
    for (const [from, to2, r] of CAPSULES) {
      kangaroo.bones[from].getWorldPosition(_a); kangaroo.bones[to2].getWorldPosition(_b);
      if (from === 'head') { _b.y += 0.04; _a.y -= 0.02; }
      const d2 = ray.distanceSqToSegment(_a, _b, _on, _seg);
      if (d2 > (r * CONFIG.scale) ** 2) continue;
      const t = _on.distanceTo(_o) - Math.sqrt((r * CONFIG.scale) ** 2 - d2);
      if (t <= maxDist && t >= 0 && (!best || t < best.t)) best = { t, point: _o.clone().addScaledVector(_d, t) };
    }
    return best;
  }
  function dispose() {
    stop();
    kangaroo.dispose();
    for (const m of dust) { scene?.remove(m); m.material.dispose(); }
    dustGeo.dispose();
    listeners.clear();
  }

  return {
    kangaroo, on, start, goTo, pause, resume, halt, stop, update, distance, damage, rayHit, dispose,
    blocked, offRoute: (x = pos.x, z = pos.z) => onRoute(x, z).d,
    get active() { return active; },
    get position() { return pos; },
    get hits() { return hits; },
    /** Seconds since it was let loose */
    get clock() { return clock - began; },
    get health() { return health; },
    get anger() { return anger; },
    get mode() { return mode; },
    get speed() { return v; },
    get asleep() { return mode === 'asleep'; },
    get arrived() { return mode === 'arrived' || mode === 'halt'; },
    get mood() { return mode === 'asleep' ? 'asleep' : mode === 'sway' || mode === 'stun' ? 'groggy' : anger > 0.75 ? 'furious' : 'angry'; },
    sounds: soundLog
  };
}
