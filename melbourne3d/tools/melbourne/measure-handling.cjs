// Prints each player car's 0-100 (speedo km/h), top speed, 100-0 braking distance and steady-circle lateral g.
// PORT=8777 node melbourne3d/tools/melbourne/measure-handling.cjs   (drives controllers.updateCar with a fixed dt)
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await (await b.newContext({ viewport: { width: 480, height: 270 } })).newPage();
  p.on('pageerror', (e) => console.log('PAGEERROR', e.message.slice(0, 200)));
  await p.goto(`http://localhost:${process.env.PORT || 8777}/melbourne3d/index.html?old&webgl&quality=low&nointro&nofilm`, { timeout: 120000 });
  await p.waitForFunction(() => window.__city && __city.gameplay && __city.gameplay.carDrives, null, { timeout: 600000 });
  await p.waitForTimeout(2000);
  const rows = await p.evaluate(() => globalThis.__measure = null || (async () => {
    const cm = __city.controllerManager, c = cm.entities.car, drives = __city.gameplay.carDrives();
    const KMH = 1.8 / 3.6; // speedo km/h -> physics m/s
    cm.resolveHorizontalCollision = () => {};
    const out = {};
    const reset = (d) => { c.drive = d; c.speed = 0; c.vx = c.vz = c.angularVel = c.steerAngle = 0; c.heading = 0; c.grassMix = 0; c.position.set(0, 0, 0); };
    for (const [id, d] of Object.entries(drives)) {
      const o = {};
      let dist = 0; const run = (keys, dt, until, max) => { Object.assign(cm.keys, { forward: false, backward: false, left: false, right: false, up: false }, keys); let t = 0; dist = 0; while (t < max && !until(t)) { cm.updateCar(dt); t += dt; dist += c.position.z; c.position.set(0, 0, 0); } return t; };
      reset(d); o.t100 = run({ forward: 1 }, 1 / 60, () => c.speed >= 100 * KMH, 60);
      reset(d); o.top = (run({ forward: 1 }, 1 / 30, () => false, 60), c.speed / KMH);
      reset(d); c.speed = 100 * KMH; run({ backward: 1 }, 1 / 120, () => c.speed <= 0.05, 30); o.brake = dist;
      reset(d); c.speed = 50 * KMH; let g = 0, n = 0;
      run({ forward: 1, left: 1 }, 1 / 60, (t) => { if (c.speed > 50 * KMH) cm.keys.forward = 0; else cm.keys.forward = 1; if (t > 3) { g += c.speed * c.angularVel; n++; } return false; }, 6);
      o.latg = Math.abs(g / n) / 9.81; o.roll = c.chassisPivot.rotation.z; reset(d); run({ forward: 1 }, 1 / 60, (t) => t > 1.5, 2); o.squat = c.chassisPivot.rotation.x; c.speed = 50; run({ backward: 1 }, 1 / 60, (t) => t > 0.8, 1); o.dive = c.chassisPivot.rotation.x;
      out[id] = o;
    }
    return out;
  })());
  console.log(JSON.stringify(rows, null, 1));
  await b.close();
})();
