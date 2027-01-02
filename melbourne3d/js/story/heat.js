// js/story/heat.js: R4's getaway (js/story/rat4.js): out of the casino with the duffels into a police gunfight on the
// promenade, a fighting withdrawal to the Territorial. A short film, then a played step: cruisers across the way, officers
// firing from behind them in waves, the crew moving in bounds beside you. No lines: it is nearly wordless.
//
// Everything is laid out in "film" metres from the casino doors: x west along the promenade (the way out), z towards the
// river. (Open paving from z 0 to about 25, checked in game: room for cars; the Territorial waits 52 m west.)
import * as THREE from 'three/webgpu';
import { CASINO_PLACES } from '../casino.js';
import { STORY_CAST } from '../people.js';
import { buildPoliceCruiser } from '../rcc-police.js';
import { createPursuer } from '../pursuit.js';
import { makeProp, giveProp } from './props.js';
import { polygonContains } from '../building-collision.js';

const DOOR = CASINO_PLACES.CZ_DOOR;
const TURN = -166.5, T = (TURN * Math.PI) / 180, C = Math.cos(T), S = Math.sin(T);
const world = (x, z) => ({ x: DOOR.x + x * C + z * S, z: DOOR.z - x * S + z * C });
const film = (p) => ({ x: (p.x - DOOR.x) * C - (p.z - DOOR.z) * S, z: (p.x - DOOR.x) * S + (p.z - DOOR.z) * C });
const dirOf = (dx, dz) => Math.atan2(dx * C + dz * S, -dx * S + dz * C); // (a film-frame direction as a world heading)
const WEST = dirOf(1, 0), ACROSS = dirOf(0, 1);
const CAR = { x: 52, z: 9 };
export const GETAWAY = { ...world(CAR.x, CAR.z), heading: WEST };

const W = () => window.__city;
const ground = (x, z) => W().controllerManager.getGroundHeight(x, z, 'person');
const CREW = [['Davo', 6.5, 7.5], ['Little G', 7.5, 11], ['Brayden', 5, 4]]; // name, where the film leaves them
let G = null; // everything out in the world, or null

// ---- the cruisers: parked (or rolling in), light bars on (js/police.js), solid, and they take bullets (js/gameplay.js) --------
function cruiser(from, to, turn, secs, delay = 0) {
  const { root, wheels } = buildPoliceCruiser();
  root.rotation.order = 'YXZ';
  const c = { root, wheels, a: world(...from), b: world(...to), head: ACROSS + turn, secs, t: -delay, done: false, active: true, parked: true, people: null, cover: true, speed: 0,
    get position() { return root.position; }, get heading() { return root.rotation.y; },
    blowTyre: () => false, driverShot() {}, disable() {}, park() {}, stop() { root.removeFromParent(); c.active = false; },
    box: () => (c.active && root.parent ? { key: c, kind: 'police', x: root.position.x, y: root.position.y, z: root.position.z, yaw: root.rotation.y, halfL: 2.35, halfW: 0.95, speed: 0, mass: 1800, still: true } : null) };
  W().scene.add(root);
  roll(c, 0);
  W().police?.dress(c);
  G.cars.push(c);
  return c;
}
function roll(c, dt) {
  c.t += dt;
  const k = Math.max(0, Math.min(1, c.t / c.secs)), e = 1 - (1 - k) * (1 - k);
  const x = c.a.x + (c.b.x - c.a.x) * e, z = c.a.z + (c.b.z - c.a.z) * e;
  // (driving in, it points where it goes, and swings side on as it stops)
  const way = Math.atan2(c.b.x - c.a.x, c.b.z - c.a.z), s = Math.max(0, Math.min(1, (k - 0.6) / 0.4));
  const moved = Math.hypot(x - c.root.position.x, z - c.root.position.z);
  c.root.position.set(x, ground(x, z), z);
  c.root.rotation.y = way + Math.atan2(Math.sin(c.head - way), Math.cos(c.head - way)) * s;
  if (k > 0 && k < 1) for (const w of c.wheels) w.rotation.x += moved / 0.33;
  c.done = k >= 1;
}
// officers behind a car, on the side away from `from` (film x of whoever they are after)
function officers(c, n, from) {
  const at = film(c.b), far = at.x >= from ? 1 : -1;
  for (let i = 0; i < n; i++) {
    const p = world(at.x + far * 1.75, at.z + [1.3, -1.3, 0][i % 3]);
    const g = W().gameplay.combat.spawn({ x: p.x, z: p.z, weapon: 'pistol', model: 'ara:sgt', hp: 60, heading: dirOf(-far, 0), sight: 60 });
    g.cop = { fire: true, move: 0, face: g.heading };
    g.hold = true; // (js/combat.js: keeps to his car)
    g.dmgScale = 0.2; // (there are a lot of them, and you are in the open)
    G.cops.push(g);
  }
}

// ---- a duffel on a back ---------------------------------------------------------------------------------------------------
function bag(key, x, y, z, h, shift = 0) {
  let o = G.bags.get(key);
  if (!o) { G.bags.set(key, (o = makeProp('duffel'))); W().scene.add(o); }
  o.visible = true;
  o.position.set(x - Math.sin(h) * 0.24, y + 1.6 + shift, z - Math.cos(h) * 0.24);
  o.rotation.set(0, h, 0.35);
}

// ---- set up and put away ----------------------------------------------------------------------------------------------------
function setup() {
  tidy();
  G = { cars: [], cops: [], bags: new Map(), crew: [], chase: [], trail: [], ct: 0, block: false, blockT: 0, t: 0, wave: 1, turn: 0, turnT: 0, scare: 0, over: false };
  G.job = { cars: () => (G ? [...G.cars, ...G.chase, ...(G.tail ? [G.tail] : [])] : []), siren: 0 };
  W().police?.setJob?.(G.job);
}
export function tidy() {
  if (!G) return;
  const w = W();
  quiet(false);
  for (const c of G.cars) c.stop();
  for (const o of G.bags.values()) o.removeFromParent();
  for (const q of G.crew) w.cast?.setGunman(q.key, q.id, null);
  w.cast?.setGunman('heat_me', w.cast.playerModel, null);
  for (const g of G.cops) w.gameplay?.combat.remove(g);
  w.police?.setJob?.(null);
  w.gameplay?.setCrew?.(null);
  chaseOver();
  G = null;
}
export const boxes = () => (G ? [...G.cars, ...G.chase].map((c) => c.box()).filter(Boolean) : []);
export const cars = () => (G ? [...G.cars, ...G.chase, ...(G.tail ? [G.tail] : [])].filter((c) => c.active && c.root?.parent) : []);
function quiet(on) { // no score or radio under the gunfire, and the shots slap back off the buildings
  if (W().music) W().music.hush = on;
  W().gameplay?.setEcho?.(on);
}

// ---- beat 1: the film -----------------------------------------------------------------------------------------------------
const carry = (who) => (t, api) => {
  const a = api.person(who); if (!a) return null;
  return { x: a.x - Math.cos(a.h) * 0.34, y: a.y + 0.91, z: a.z + Math.sin(a.h) * 0.34, w: 1, left: false };
};
const walker = (who, at, path, speed = 1.5) => ({ who, at, path, speed, hold: 'duffel', reach: carry(who) });
const parkIt = () => { const g = W().gameplay; g.leaveCarNow?.(); g.placeCar?.('territorial', GETAWAY.x, GETAWAY.z, GETAWAY.heading); };
const step = (t, api, dt) => { if (G) for (const c of G.cars) if (!c.done) roll(c, dt); };
const OUT = () => [walker('You', [0, -0.6], [[0.3, 2.6], [5.5, 4.6]]), walker('Davo', [-0.7, -1.4], [[-0.4, 2.2], [4.5, 7.5]]),
  walker('Little G', [0.7, -1.7], [[0.9, 2.6], [5, 10.5]], 1.45), walker('Brayden', [0, -2.2], [[0.2, 1.8], [3, 3.4]], 1.4)];
export const FILM = {
  at: { place: 'CZ_DOOR' }, turn: TURN,
  end: () => { W().cast?.setGunman('heat_me', W().cast.playerModel, null); if (G) { for (const c of G.cars) { c.t = c.secs; roll(c, 0); } const o = G.bags.get('me'); if (o) o.visible = false; } },
  shots: [
    // out of the doors, calm, the car waiting down the promenade
    { seconds: 3.2, cam: { free: true, from: [-8.5, 2.8, 1.5], look: [14, 0.8, 2], to: [-7.6, 2.65, 1.8], fov: 55 }, people: OUT(), enter: () => { setup(); parkIt(); }, update: step },
    { seconds: 2.2, cam: { free: true, from: [7.6, 1.55, 6.2], look: [2, 1.25, 3.5], to: [8.4, 1.55, 6.5], fov: 42 }, people: [walker('You', [2.2, 3.8], [[7, 5.4]], 1.35), walker('Davo', [0.6, 4.4], [[5.5, 7.5]], 1.35), walker('Little G', [1.2, 6.2], [[6, 9.5]], 1.35), walker('Brayden', [0.4, 2.2], [[5, 2.9]], 1.35)], update: step },
    // across the way a cruiser pulls up, and an officer gets out behind its door
    { seconds: 3, cam: { free: true, from: [9, 1.75, 6.4], look: [23, 0.9, 12], to: [10, 1.72, 6.8], fov: 28 },
      people: [{ who: 'Officer', id: 'ara:sgt', at: [23.8, 13.8], y: -9, face: [6, 5], do: [[1, { y: 0, path: [[23.8, 11.8]], speed: 1.5 }]] }],
      enter: () => { if (G?.cars.length !== 0) return; cruiser([34, 19], [22, 13], 0.35, 1.9); cruiser([37, 1], [25.5, 3.8], -0.4, 2.1, 0.3); }, update: step },
    // he sees it: the bag shifts, the rifle comes up
    { seconds: 1.9, cam: { free: true, from: [8.2, 1.62, 5.6], look: [5.5, 1.38, 4.6], to: [7.7, 1.6, 5.4], fov: 40 }, people: [],
      enter: () => { for (const k of ['player', 'cut_Davo', 'cut_Little G', 'cut_Brayden']) giveProp(k, null); }, // (their bags go with them)
      update: (t, api, dt) => {
        step(t, api, dt);
        const p = world(5.5, 4.6), y = ground(p.x, p.z), h = dirOf(1, 0.45), cast = api.cast;
        const up = t > 0.6;
        cast.setGunman('heat_me', cast.playerModel, { x: p.x, y, z: p.z, heading: h, speed: 0, weapon: 'm4', armed: up, aiming: up, yaw: h, pitch: 0, dt });
        if (G) bag('me', p.x, y, p.z, h, t > 0.5 && t < 0.9 ? Math.sin((t - 0.5) * Math.PI * 5) * 0.05 : 0);
      } }
  ]
};

// ---- beat 2: the gunfight ---------------------------------------------------------------------------------------------------
export function fightStart() {
  if (!G || !G.cars.length) { // (a retry: no film first)
    setup(); parkIt();
    cruiser([22, 13], [22, 13], 0.35, 0.01); cruiser([25.5, 3.8], [25.5, 3.8], -0.4, 0.01);
    for (const c of G.cars) { c.t = 1; roll(c, 0); }
  }
  const w = W(), p = world(5.5, 5.5);
  w.controllerManager.placePerson(p.x, ground(p.x, p.z), p.z, WEST);
  w.cameraSystem?.resetForTeleport?.();
  G.crew = CREW.map(([name, x, z], i) => ({ name, i, key: `heat_${i}`, id: STORY_CAST[name], x, z, lane: z, goal: null, h: WEST, cool: 0.8 + i * 0.5, shots: 0 }));
  officers(G.cars[0], 2, 5); officers(G.cars[1], 1, 5);
  quiet(true);
}
// (not combat.free: it takes a collider's bounding box, and the casino's slanted footprint has one over the whole promenade)
const free = (x, z) => {
  const p = world(x, z);
  return W().controllerManager.nearColliders(p.x, p.z, 0.5).every((c) => !(p.x > c.minX - 0.4 && p.x < c.maxX + 0.4 && p.z > c.minZ - 0.4 && p.z < c.maxZ + 0.4
    && (c.minY ?? 0) - (c.groundY ?? 0) < 2 && (c.maxY === undefined || c.maxY > 0.3) && (!c.polygon || polygonContains(c.polygon, p.x, p.z))));
};
// where one of the crew may stop: back from any police car (2 m clear of it) and well short of any officer
function cover(x, z) {
  const bad = (x) => { const p = world(x, z); return G.cops.some((g) => !g.dead && Math.hypot(g.x - p.x, g.z - p.z) < 7) || boxes().some((b) => Math.hypot(b.x - p.x, b.z - p.z) < 4.5); };
  for (let i = 0; i < 8 && x > 5 && bad(x); i++) x -= 2;
  return { x, z };
}
// one of the crew: runs to where he has been sent, otherwise stands and shoots
function crewMan(q, dt, me) {
  const w = W(), combat = w.gameplay.combat;
  let speed = 0;
  if (q.goal) {
    const dx = q.goal.x - q.x, dz = q.goal.z - q.z, d = Math.hypot(dx, dz);
    if (d < 0.4) q.goal = null;
    else {
      speed = 4.3;
      const k = Math.min(1, (speed * dt) / d), nx = q.x + dx * k, nz = q.z + dz * k;
      if (free(nx, nz)) { q.x = nx; q.z = nz; } else q.z += (8.5 > q.z ? 1 : -1) * speed * dt; // (round it, by the middle)
      q.h = dirOf(dx, dz);
    }
  }
  // out of the cars (a box turned with each)
  let p = world(q.x, q.z);
  for (const b of [...boxes(), ...(w.gameplay.sportsBoxes?.() || [])]) {
    const fx = Math.sin(b.yaw), fz = Math.cos(b.yaw), dx = p.x - b.x, dz = p.z - b.z, a = dx * fx + dz * fz, s = dx * fz - dz * fx;
    const pa = b.halfL + 0.45 - Math.abs(a), ps = b.halfW + 0.45 - Math.abs(s);
    if (pa <= 0 || ps <= 0) continue;
    if (ps < pa) { const k = Math.sign(s || 1) * ps; p = { x: p.x + fz * k, z: p.z - fx * k }; } else { const k = Math.sign(a || 1) * pa; p = { x: p.x + fx * k, z: p.z + fz * k }; }
    ({ x: q.x, z: q.z } = film(p));
  }
  const gap = (g) => Math.hypot(g.x - p.x, g.z - p.z);
  const foe = G.cops.filter((g) => !g.dead && gap(g) < 55).sort((a, b) => gap(a) - gap(b))[0];
  if (!speed && foe) q.h = Math.atan2(foe.x - p.x, foe.z - p.z);
  q.cool -= dt;
  let fire = false;
  if (!speed && foe && q.cool <= 0) {
    fire = true;
    if (!q.shots) q.shots = 3 + (q.i % 2);
    q.shots--;
    q.cool = q.shots ? 0.12 : 0.9 + Math.random() * 1.1;
  }
  const y = ground(p.x, p.z);
  const r = w.cast.setGunman(q.key, q.id, { x: p.x, y, z: p.z, heading: q.h, speed, weapon: 'm4', armed: true, aiming: !speed && !!foe, fire, yaw: q.h, pitch: 0, dt });
  bag(q.key, p.x, y, p.z, q.h);
  if (fire && r?.muzzle) {
    const j = () => (Math.random() - 0.5) * 1.6;
    const hit = w.gameplay.npcShot(r.muzzle, { x: foe.x + j(), y: foe.y + 1.15 + j() * 0.4, z: foe.z + j() }, 'm4', Math.hypot(me.x - p.x, me.z - p.z));
    if (hit && Math.random() < 0.3) combat.hurt(foe, 14, p.x, p.z);
  }
}
export function fightTick(dt) {
  if (!G) return;
  const w = W(), me = w.controllerManager.getActiveEntity().position, at = film(me);
  G.t += dt;
  // stood still, you are picked off: their aim settles on a man who doesn't move (about 20 s to live), a moving one they mostly miss
  const m = (G.mark ||= { x: me.x, z: me.z, still: 0 });
  if (Math.hypot(me.x - m.x, me.z - m.z) > 3) Object.assign(m, { x: me.x, z: me.z, still: 0 }); else m.still += dt;
  for (const g of G.cops) g.dmgScale = m.still > 4 ? 0.9 : 0.2;
  for (const c of G.cars) if (!c.done) { roll(c, dt); if (c.done && c.crew) officers(c, c.crew, film(me).x); }
  // more of them as you push on (or if you don't)
  const alive = G.cops.filter((g) => !g.dead).length;
  const drive = (from, to, turn, n) => { cruiser(from, to, turn, 2.6).crew = n; };
  if (G.wave === 1 && (at.x > 11 || G.t > 18 || alive < 2)) { G.wave = 2; drive([78, 22], [39, 15], -0.3, 2); }
  else if (G.wave === 2 && (at.x > 25 || G.t > 38)) { G.wave = 3; drive([-36, 5], [-7, 10], 0.3, 3); }
  else if (G.wave === 3 && G.t > 62 && alive < 3) { G.wave = 4; drive([-40, 18], [-1, 17], -0.35, 2); }
  // the crew, in turns: one runs on while the others shoot; anyone left well behind runs too
  const head = Math.min(CAR.x - 3, Math.max(5, at.x));
  G.turnT -= dt;
  if (G.turnT <= 0) {
    G.turnT = 2.1;
    const q = G.crew[G.turn++ % G.crew.length], x = at.x > 38 ? CAR.x - 2.5 + q.i * 2 : head + [6, 8, 3][q.i];
    const z = at.x > 38 ? CAR.z + [2.1, -2.1, 2.3][q.i] : q.lane + (Math.random() - 0.5) * 2;
    if (Math.abs(x - q.x) > 1.5) q.goal = at.x > 38 ? { x, z } : cover(x, z);
  }
  for (const q of G.crew) { if (!q.goal && head - q.x > 9) q.goal = cover(head - 2, q.lane); crewMan(q, dt, me); }
  bag('me', me.x, ground(me.x, me.z), me.z, w.controllerManager.entities.person.heading || 0);
  if (w.controllerManager.activeMode !== 'person') G.bags.get('me').visible = false;
  G.scare -= dt;
  if (G.scare <= 0) { G.scare = 1.5; w.trafficSystem?.scarePeds?.(me.x, me.z, 70, 10); }
}
// ---- beat 3: the chase ----------------------------------------------------------------------------------------------------
// Three cars as js/wanted.js boxes you in: the mission's own pursuer tails, one draws level, one gets ahead and brake-checks,
// with the helicopter over you and one roadblock across the road. It is winnable by design: as it goes on they wreck a
// tyre one at a time (front, side, then the tail), limp and stop.
const DROP = { front: 45, side: 75, tail: 110 }; // s into the chase
// who sits where in the Territorial (metres in the car's own frame: +x its left, +z its nose; hips)
const SEATS = [['You', -0.4, 0.8, 0.25], ['Davo', 0.4, 0.8, 0.25], ['Little G', -0.4, 0.86, -0.75], ['Brayden', 0.4, 0.86, -0.75]];
export function chaseStart() {
  if (!G) setup(); // (a retry: straight to the car)
  const w = W();
  quiet(false);
  G.over = true;
  for (const q of G.crew) w.cast?.setGunman(q.key, q.id, null);
  for (const o of G.bags.values()) o.removeFromParent();
  G.crew = []; G.bags.clear();
  w.gameplay?.setCrew?.(SEATS.map(([n, x, y, z]) => ({ id: n === 'You' ? w.cast.playerModel : STORY_CAST[n], seat: { x, y, z } })), 'territorial');
  G.ct = 0; G.job.siren = 1;
  if (w.policeHeli) w.policeHeli.job = true;
}
function unit(role, side) {
  const w = W(), car = w.controllerManager.entities.car;
  const p = createPursuer({ scene: w.scene, controllerManager: w.controllerManager, traffic: () => w.trafficSystem, overtake: true, solidCars: true });
  // on the road you took, 30 m back (or just behind you, if you have hardly moved)
  let k = G.trail.length - 1;
  while (k > 0 && Math.hypot(G.trail[k].x - car.position.x, G.trail[k].z - car.position.z) < 30) k--;
  let from = G.trail[k];
  if (!from || Math.hypot(from.x - car.position.x, from.z - car.position.z) < 28) { // (still by the promenade: from back along it, clear of what is parked there)
    const at = film(car.position), free = (q) => [...G.cars, ...G.chase, G.tail].every((c) => !c?.active || Math.hypot(c.position.x - q.x, c.position.z - q.z) > 6);
    const spots = [32, 38, 44, 50].flatMap((back) => [side * 3, -side * 3, side * 7].map((out) => world(at.x - back, at.z + out))).filter((q) => Math.hypot(q.x - car.position.x, q.z - car.position.z) > 28);
    from = spots.find(free) || spots[0]; k = -1;
  }
  p.start({ x: from.x, z: from.z, heading: Math.atan2(car.position.x - from.x, car.position.z - from.z), file: 'police', color: 0xf4f6f8, speed: 29, stopGap: role === 'side' ? 12 : 16, seed: G.trail.slice(k + 1) });
  p.setRole(role, side, 0.4);
  p.unit = role;
  G.chase.push(p);
}
export function chaseTick(dt, t, tail) {
  if (!G) return;
  const w = W(), car = w.controllerManager.entities.car, at = car.position;
  G.ct += dt; G.tail = tail;
  const last = G.trail[G.trail.length - 1];
  if (!last || Math.hypot(at.x - last.x, at.z - last.z) >= 3) { G.trail.push({ x: at.x, y: at.y, z: at.z }); if (G.trail.length > 60) G.trail.shift(); }
  if (G.ct > 2.5 && !G.chase.length) unit('side', -1);
  if (G.ct > 5 && G.chase.length === 1) unit('front', 1);
  for (const p of G.chase) { p.update(dt); w.police?.dress(p); }
  w.police?.dress(tail);
  for (const p of [tail, ...G.chase]) if (!p.out && G.ct > DROP[p.unit || 'tail'] && p.active) { p.out = true; p.blowTyre(0); }
  // one roadblock, once you are out on a road and moving (js/roadblock.js picks the spot ahead)
  G.blockT -= dt;
  if (!G.block && G.ct > 6 && G.blockT <= 0 && Math.abs(car.speed || 0) > 6) { G.blockT = 1.5; G.block = !!w.roadblocks?.force(true); }
  aftermath();
}
export const chaseDist = (tail) => Math.min(tail.distance(), ...(G?.chase.length ? G.chase.map((p) => p.distance()) : []));
export function chaseOver() {
  if (!G) return;
  const w = W();
  for (const p of G.chase) p.stop();
  G.chase = []; G.tail = null; G.job.siren = 0;
  if (w.policeHeli) w.policeHeli.job = false;
  w.roadblocks?.reset();
}
export function aftermath() { // (what was left on the promenade goes once it is well behind you)
  if (!G?.over || !G.cars.length) return;
  const me = W().controllerManager.getActiveEntity().position;
  if (Math.hypot(me.x - DOOR.x, me.z - DOOR.z) < 150) return;
  for (const c of G.cars) c.stop();
  for (const g of G.cops) W().gameplay.combat.remove(g);
  G.cars = []; G.cops = [];
}
/** (scripted checks) */
export const debug = () => G && { t: G.t, ct: G.ct, tail: G.tail && Math.round(G.tail.distance()), block: G.block, units: G.chase.map((p) => ({ role: p.unit, d: Math.round(p.distance()), flat: p.flat })), wave: G.wave, cars: G.cars.length, cops: G.cops.length, alive: G.cops.filter((g) => !g.dead).length, crew: G.crew.map((q) => ({ name: q.name, x: +q.x.toFixed(1), z: +q.z.toFixed(1) })) };
export const toWorld = world;
