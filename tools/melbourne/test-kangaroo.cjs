// Checks for the escaped kangaroo (melbourne3d/js/kangaroo.js, kangaroo-rampage.js). PASS/FAIL lines.
//   node tools/melbourne/test-kangaroo.cjs                      the model, the gait and the rampage logic, in node
//   node tools/melbourne/test-kangaroo.cjs http://localhost:8000  ...and in the game (real buildings; needs playwright)
// Node needs a copy of three 0.187: THREE_DIR=/path/to/node_modules/three (or `npm i three@0.187.0` somewhere above).
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const ROOT = path.resolve(__dirname, '../..');
const JS = path.join(ROOT, 'melbourne3d/js');
let failed = 0;
const check = (ok, name, extra = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? '  (' + extra + ')' : ''}`); };

function threeDir() {
  if (process.env.THREE_DIR) return process.env.THREE_DIR;
  try { return path.resolve(path.dirname(require.resolve('three')), '..'); } catch { throw new Error('set THREE_DIR to a node_modules/three (0.187.0)'); }
}

async function node() {
  const T = threeDir();
  const url = (p) => pathToFileURL(path.join(T, p)).href;
  const hook = `export async function resolve(s, c, next) {
    if (s === 'three' || s === 'three/webgpu') return { url: ${JSON.stringify(url('build/three.webgpu.js'))}, shortCircuit: true };
    if (s.startsWith('three/addons/')) return { url: ${JSON.stringify(url('examples/jsm/'))} + s.slice(13), shortCircuit: true };
    return next(s, c);
  }
  export async function load(u, c, next) { return next(u, u.includes('/melbourne3d/js/') ? { ...c, format: 'module' } : c); }`;
  require('module').register('data:text/javascript,' + encodeURIComponent(hook));
  globalThis.self ||= globalThis;
  const THREE = await import(url('build/three.webgpu.js'));
  const imp = (f) => import(pathToFileURL(path.join(JS, f)).href);
  const { createKangaroo, buildKangarooGeometry, KANGAROO_STATES } = await imp('kangaroo.js');
  const { createRampage, CONFIG } = await imp('kangaroo-rampage.js');
  const { ROUTES } = await imp('story/routes.js');
  const { terrainHeight } = await imp('terrain.js');

  // the model
  const t0 = Date.now();
  const geo = buildKangarooGeometry();
  const tris = geo.index.count / 3;
  check(tris > 3000 && tris < 14000, 'model builds, under 14k triangles', `${tris} triangles, ${Date.now() - t0} ms`);
  geo.computeBoundingBox();
  const bb = geo.boundingBox;
  check(bb.max.y > 1.8 && bb.max.y < 2.15 && bb.min.y > -0.03 && bb.min.z < -1.4, 'about 1.9 m tall, tail to the ground behind', `height ${bb.max.y.toFixed(2)}, tail to z ${bb.min.z.toFixed(2)}`);

  const scene = new THREE.Scene();
  const roo = createKangaroo({ scene });
  const bone = (n) => roo.bones[n].getWorldPosition(new THREE.Vector3());

  // planted feet do not slide
  for (const speed of [3, 6, 9, 12, 15]) {
    for (const [fps, label] of [[60, '60 fps'], [24, '24 fps']]) {
      roo.setState('idle', { instant: true });
      roo.pos.set(0, 0, 0); roo.heading = 0.7;
      roo.hop(speed, { move: true });
      let worst = 0, stance = 0, air = 0, prev = null, low = 9, top = 0;
      const startHops = roo.gait.hops;
      for (let i = 0; i < fps * 5; i++) {
        roo.update(1 / fps);
        roo.group.updateMatrixWorld(true);
        const now = { s: roo.gait.stance, n: roo.gait.hops, toes: [bone('toeL'), bone('toeR')] };
        if (i > fps * 0.8) {
          if (now.s) stance++; else air++;
          for (const q of now.toes) { low = Math.min(low, q.y); top = Math.max(top, q.y); }
          if (prev && prev.s && now.s && prev.n === now.n) now.toes.forEach((q, f) => { worst = Math.max(worst, Math.hypot(q.x - prev.toes[f].x, q.z - prev.toes[f].z) * fps); });
        }
        prev = now;
      }
      const hops = roo.gait.hops - startHops, len = (speed * 5) / hops;
      check(worst < 0.4 && low > -0.03, `hop at ${speed} m/s, ${label}: planted toes do not slide`, `worst ${worst.toFixed(3)} m/s, ${len.toFixed(1)} m a hop, ${(100 * air / (air + stance)).toFixed(0)}% airborne, toes ${low.toFixed(2)}..${top.toFixed(2)} m`);
    }
  }

  // no pops: every state into every other
  const names = Object.keys(roo.bones);
  const quats = () => names.map((n) => roo.bones[n].quaternion.clone());
  let worst = 0, where = '';
  const run = (from, to, secs) => {
    let prev = quats();
    for (let i = 0; i < secs * 60; i++) {
      roo.update(1 / 60);
      const now = quats();
      now.forEach((q, b) => { const a = (q.angleTo(prev[b]) * 180) / Math.PI; if (a > worst) { worst = a; where = `${from} > ${to}, ${names[b]}`; } });
      prev = now;
    }
  };
  for (const a of KANGAROO_STATES) for (const b of KANGAROO_STATES) {
    if (a === b) continue;
    roo.setState('idle', { instant: true });
    if (a === 'hop') roo.hop(9); else roo.setState(a, { instant: true });
    roo.update(0.43);
    if (b === 'hop') roo.hop(9); else roo.setState(b);
    run(a, b, 1.8);
  }
  check(worst < 25, 'no joint moves more than 25 degrees in 1/60 s, in or between states', `worst ${worst.toFixed(1)} deg, ${where}`);

  // nothing through the floor
  const under = [];
  for (const s of KANGAROO_STATES) {
    roo.pos.set(0, 0, 0); roo.setState('idle', { instant: true });
    if (s === 'hop') roo.hop(9); else roo.setState(s);
    let low = 9, who = '';
    for (let i = 0; i < 240; i++) {
      roo.update(1 / 60);
      if (i < 120 && s === 'sleep') continue;
      roo.group.updateMatrixWorld(true);
      for (const n of ['toeL', 'toeR', 'tail2', 'tail3', 'tail4', 'head', 'pawL', 'pawR']) { const y = bone(n).y; if (y < low) { low = y; who = n; } }
    }
    if (low < -0.02) under.push(`${s} ${who} ${low.toFixed(2)}`);
  }
  check(!under.length, 'no state puts feet, paws, head or tail under the ground', under.join(', '));
  let strikes = 0;
  roo.setState('idle', { instant: true });
  roo.setState('kick', { onStrike: () => strikes++ });
  for (let i = 0; i < 40; i++) roo.update(1 / 60);
  check(strikes === 1, 'a kick strikes exactly once', `${strikes}`);
  roo.dispose();

  // the rampage, in an empty world
  let person = new THREE.Vector3(1e5, 0, 1e5), mode = 'car';
  const cm = { get activeMode() { return mode; }, getActiveEntity: () => ({ position: person }), nearColliders: () => [] };
  const mk = () => ({ peds: [], cars: [], kills: [], scared: 0, shot: 0,
    killPed(p) { p.dead = true; this.kills.push(clock); }, scarePeds() { this.scared++; }, shootCar() { this.shot++; } });
  let clock = 0;
  const step = (r, secs, each) => { for (let i = 0; i < secs * 30; i++) { clock += 1 / 30; r.update(1 / 30); if (each && each() === false) return; } };

  const pts = ROUTES.MARKET_UTE;
  let traffic = mk();
  // people beside the route every 12 m, some far off it
  let L = 0;
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i], d = Math.hypot(bx - ax, bz - az);
    for (let s = 6; s < d; s += 12) {
      const x = ax + ((bx - ax) * s) / d, z = az + ((bz - az) * s) / d, nx = -(bz - az) / d, nz = (bx - ax) / d, off = (traffic.peds.length % 4 === 3 ? 13 : 4);
      traffic.peds.push({ x: x + nx * off, z: z + nz * off, placed: true, dead: false, off });
    }
    L += d;
  }
  const r = createRampage({ scene, controllerManager: cm, trafficSystem: traffic });
  let arrived = 0, farthest = 0;
  r.on('arrived', () => arrived++);
  r.start({ pts, speed: 11, ease: 1e6 });
  step(r, 600, () => {
    farthest = Math.max(farthest, r.offRoute());
    return !arrived;
  });
  check(arrived === 1, 'follows a long story route to its end', `${L.toFixed(0)} m in ${clock.toFixed(0)} s`);
  check(farthest <= CONFIG.corridor + 0.05, 'never further than 9 m from the route line, chasing or not', `worst ${farthest.toFixed(2)} m`);
  const gaps = traffic.kills.slice(1).map((t, i) => t - traffic.kills[i]);
  check(r.hits >= 5 && r.hits === traffic.kills.length, 'knocks pedestrians flying on the way', `${r.hits} hit, ${traffic.scared} scares`);
  check(Math.min(...gaps) >= CONFIG.victimEvery - 0.05, 'no more than one victim every 2.5 s', `closest ${Math.min(...gaps).toFixed(2)} s`);
  check(traffic.peds.every((p) => !p.dead || p.off < 9), 'people outside the corridor are left alone');
  r.dispose();

  // a car in the way
  const straight = [[0, 0], [0, 400]];
  traffic = mk();
  traffic.cars.push({ x: 0.4, z: 30, yaw: 1.2, half: 2.3, parked: true, edge: null, speed: 0 });
  const c = createRampage({ scene, controllerManager: cm, trafficSystem: traffic });
  let hitCar = 0, highest = 0;
  c.on('hitCar', () => hitCar++);
  c.start({ pts: straight, ease: 1e9 });
  step(c, 6, () => { highest = Math.max(highest, c.position.y - (Math.abs(c.position.z - 30) < 6 ? terrainHeight(c.position.x, c.position.z) : 1e9)); });
  check(hitCar === 1 && traffic.shot === 1 && highest > 0.9 && traffic.cars[0].rollVel, 'leaps over a car in the way and dents it', `${hitCar} hit, ${highest.toFixed(2)} m up`);
  c.dispose();

  // the player on foot: a tell, then a kick; stepping away dodges it
  for (const dodge of [false, true]) {
    traffic = mk(); mode = 'person';
    const q = createRampage({ scene, controllerManager: cm, trafficSystem: traffic });
    const log = [];
    q.on('hitPlayer', (e) => log.push({ t: clock, e }));
    let attackAt = 0, windAt = 0;
    q.on('attack', () => { attackAt ||= clock; });
    q.start({ pts: straight });
    person = new THREE.Vector3(1.5, q.position.y, 5);
    step(q, 4, () => {
      person.y = q.position.y;
      if (q.mode === 'windupP') { windAt ||= clock; if (dodge && clock - windAt > 0.3) person.x = 6; }
      return !attackAt || clock - attackAt < 0.8;
    });
    if (!dodge) check(log.length === 1 && log[0].e.damage === 22 && Math.abs(Math.hypot(log[0].e.dx, log[0].e.dz) - 1) < 1e-6 && attackAt - windAt >= 0.45,
      'kicks the player for 22 after a half-second wind-up', `${log.length} hit, tell ${(attackAt - windAt).toFixed(2)} s`);
    else check(attackAt > 0 && log.length === 0, 'stepping aside in the wind-up dodges the kick', `${log.length} hits`);
    q.dispose();
  }

  // darts
  traffic = mk(); mode = 'car'; person = new THREE.Vector3(1e5, 0, 1e5);
  const s = createRampage({ scene, controllerManager: cm, trafficSystem: traffic });
  const ev = [];
  s.on('hurt', (e) => ev.push('hurt' + e.health));
  s.on('asleep', () => ev.push('asleep'));
  s.start({ pts: straight, ease: 1e9 });
  step(s, 1);
  s.kangaroo.group.updateMatrixWorld(true);
  const chest = s.kangaroo.bones.spine2.getWorldPosition(new THREE.Vector3());
  const from = chest.clone().add(new THREE.Vector3(20, 0, 0));
  const hit = s.rayHit(from, new THREE.Vector3(-1, 0, 0), 60);
  check(!!hit && hit.t > 19 && hit.t < 20 && !s.rayHit(from, new THREE.Vector3(1, 0, 0), 60) && !s.rayHit(from.clone().add(new THREE.Vector3(0, 5, 0)), new THREE.Vector3(-1, 0, 0), 60), 'rayHit finds it, and misses over it', hit ? `t ${hit.t.toFixed(2)}` : 'no hit');
  const speeds = [];
  for (let d = 0; d < 3; d++) {
    speeds.push(s.speed);
    s.damage(1);
    step(s, 0.5);
    if (d < 2) { check(s.mode === 'stun' && s.kangaroo.state === 'stunned' && s.speed === 0, `dart ${d + 1} staggers it`); step(s, 3.2); }
  }
  step(s, 4);
  const at = s.position.clone();
  step(s, 3);
  check(s.asleep && s.kangaroo.state === 'sleep' && s.health === 0 && ev.join() === 'hurt2,hurt1,hurt0,asleep' && at.distanceTo(s.position) < 0.01, 'three darts put it to sleep, and it stays put', ev.join());
  check(speeds[2] < speeds[0] - 1, 'darts slow it down', `${speeds.map((x) => x.toFixed(1)).join(' > ')} m/s`);
  s.stop();
  check(!s.active && !s.kangaroo.group.visible, 'stop() takes it away');
}

async function game(base) {
  const { chromium } = require('playwright');
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 720, height: 405 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
  p.on('console', (m) => { if (/kangaroo/i.test(m.text()) && m.type() !== 'log') errs.push(m.text().slice(0, 200)); });
  await p.goto(`${base}/melbourne3d/index.html?webgl&quality=low&nogovern&nointro&nofilm&nopolice`);
  await p.waitForFunction(() => window.__city && __city.gameplay && document.elementFromPoint(360, 200)?.tagName === 'CANVAS', null, { timeout: 400000 });
  const out = await p.evaluate(async () => {
    const { createRampage, CONFIG } = await import('/melbourne3d/js/kangaroo-rampage.js');
    const { ROUTES } = await import('/melbourne3d/js/story/routes.js');
    const c = window.__city;
    const res = {};
    for (const name of ['LUNCH_CHASE', 'MARKET_UTE']) {
      // (the player rides along out of sight, so it never waits)
      const fake = { activeMode: 'car', getActiveEntity: () => ({ position: { x: 1e5, y: 0, z: 1e5 } }), nearColliders: (x, z, r) => c.controllerManager.nearColliders(x, z, r), extraGround: c.controllerManager.extraGround };
      const r = createRampage({ scene: c.scene, controllerManager: fake, trafficSystem: { peds: [], cars: [], scarePeds() {}, killPed() {} } });
      let inside = 0, far = 0, steps = 0, done = false;
      r.on('arrived', () => { done = true; });
      r.start({ pts: ROUTES[name], ease: 1e9 });
      while (!done && steps < 9000) {
        r.update(1 / 15); steps++;
        if (r.blocked(r.position.x, r.position.z)) inside++;
        far = Math.max(far, r.offRoute());
      }
      res[name] = { done, inside, far, steps, colliders: c.controllerManager.colliders.length };
      r.dispose();
    }
    return res;
  });
  for (const [n, r] of Object.entries(out)) check(r.done && r.inside === 0 && r.far <= 9.05, `in the game, ${n}: arrives, never inside a building`, `${r.steps} steps, ${r.inside} steps inside, ${r.far.toFixed(2)} m off line, ${r.colliders} colliders`);
  check(!errs.length, 'no page errors', errs.slice(0, 3).join(' | '));
  await b.close();
}

(async () => {
  await node();
  if (process.argv[2]) await game(process.argv[2].replace(/\/$/, ''));
  console.log(failed ? `${failed} FAILED` : 'all passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.log('FAIL', e.stack || e.message); process.exit(1); });
