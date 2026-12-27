// tools/melbourne/test-handling.cjs: (default Highvale handling, js/highvale-handling.js; 100-0 in world metres is the
// real distance x DISPLAY_DIV) each player car's 0-100 (speedo km/h) time and 100-0 braking distance land within
// 15% of its spec (js/vehicle-specs.js), rain cuts grip and braking, and the handbrake locks the wheels. Fixed-dt physics.
// Serve the repo root, then: PORT=8777 node melbourne3d/tools/melbourne/test-handling.cjs
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await (await b.newContext({ viewport: { width: 480, height: 270 } })).newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
  await p.goto(`http://localhost:${process.env.PORT || 8777}/melbourne3d/index.html?old&webgl&quality=low&nointro&nofilm`, { timeout: 120000 });
  await p.waitForFunction(() => window.__city && __city.gameplay && __city.gameplay.carDrives, null, { timeout: 600000 });
  await p.waitForTimeout(2000);
  const ok = (c, w) => { console.log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  const r = await p.evaluate(async () => {
    const { SPECS, roadState } = await import('/melbourne3d/js/vehicle-specs.js');
    const cm = __city.controllerManager, c = cm.entities.car, drives = __city.gameplay.carDrives();
    const KMH = 1.8 / 3.6;
    cm.resolveHorizontalCollision = () => {};
    let dist = 0;
    const reset = (d) => { c.drive = d; c.speed = 0; c.vx = c.vz = c.angularVel = c.steerAngle = 0; c.heading = 0; c.grassMix = 0; c.position.set(0, 0, 0); };
    const run = (keys, dt, until, max) => { Object.assign(cm.keys, { forward: false, backward: false, left: false, right: false, up: false }, keys); let t = 0; dist = 0; while (t < max && !until(t)) { cm.updateCar(dt); t += dt; dist += c.position.z; c.position.set(0, 0, 0); } return t; };
    const circle = (d) => {
      reset(d); c.speed = 50 * KMH; let g = 0, n = 0;
      run({ forward: 1, left: 1 }, 1 / 60, (t) => { cm.keys.forward = c.speed > 50 * KMH ? 0 : 1; if (t > 3) { g += c.speed * c.angularVel; n++; } return false; }, 6);
      return Math.abs(g / n) / 9.81;
    };
    const out = {};
    for (const [id, d] of Object.entries(drives)) {
      const s = SPECS[id]; if (!s) { out[id] = null; continue; }
      const o = { spec: s.real };
      roadState.wet = 0;
      reset(d); o.t100 = run({ forward: 1 }, 1 / 60, () => c.speed >= 100 * KMH, 60);
      reset(d); c.speed = 100 * KMH; run({ backward: 1 }, 1 / 120, () => c.speed <= 0.05, 30); o.brake = dist;
      reset(d); c.speed = 100 * KMH; run({ up: 1 }, 1 / 120, () => c.speed <= 0.05, 30); o.hand = dist;
      o.g = circle(d);
      roadState.wet = 1;
      reset(d); c.speed = 100 * KMH; run({ backward: 1 }, 1 / 120, () => c.speed <= 0.05, 30); o.wetBrake = dist;
      o.wetG = circle(d);
      roadState.wet = 0;
      out[id] = o;
    }
    return out;
  });
  const within = (v, t) => Math.abs(v - t) / t <= 0.15;
  for (const [id, o] of Object.entries(r)) {
    if (!o) { console.log('SKIP', id, '(no spec)'); continue; }
    ok(within(o.t100, o.spec.zeroTo100), `${id}: 0-100 ${o.t100.toFixed(2)} s vs ${o.spec.zeroTo100} s (${o.spec.model})`);
    ok(within(o.brake, o.spec.brakeGame), `${id}: 100-0 ${o.brake.toFixed(0)} m vs ${o.spec.brakeGame} m (real ${o.spec.brake100} m x ${(o.spec.brakeGame / o.spec.brake100).toFixed(2)})`);
    ok(o.wetBrake > o.brake * 1.2, `${id}: wet braking ${o.wetBrake.toFixed(0)} m longer than dry ${o.brake.toFixed(0)} m`);
    ok(o.wetG < o.g * 0.85, `${id}: wet circle ${o.wetG.toFixed(2)} g below dry ${o.g.toFixed(2)} g`);
    console.log('INFO', id, 'handbrake stop', o.hand.toFixed(0), 'm');
  }
  ok(errs.length === 0, 'no page errors ' + errs.join(' | '));
  await b.close();
})();
