// tools/melbourne/test-skyline-handling.cjs: the Mustang (spec handling: 'skyline') drives on Skyline Run's model
// (js/skyline-handling.js): it accelerates, tops out near 300 km/h, a handbrake + steer throws a sustained slide (slip
// angle > 15 degrees) that countersteer holds and releasing the handbrake ends, it reverses, it cannot tunnel through a
// wall at speed, the Skyline chase camera runs, and the page has no errors. Physics stepped by hand (fixed dt).
// (Highvale's model is the default now: this test turns on the Classic handling setting, which puts the Mustang back on
// Skyline's; tools/melbourne/test-highvale-handling.cjs covers the default.)
// Serve the repo root, then: PORT=8777 SHOT=/path/out.png node melbourne3d/tools/melbourne/test-skyline-handling.cjs
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await (await b.newContext({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 1 })).newPage();
  await p.addInitScript(() => { try { localStorage.setItem('gta-melbourne3d-opt-classicHandling', '1'); } catch (e) { /* */ } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
  p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
  await p.goto(`http://localhost:${process.env.PORT || 8777}/melbourne3d/index.html?old&webgl&quality=low&nointro&nofilm`, { timeout: 120000 });
  await p.waitForFunction(() => window.__city && __city.gameplay && __city.spawnMustang && __city.gameplay.carDrives, null, { timeout: 600000 });
  await p.waitForFunction(() => !!__city.scene.getObjectByName('SkylineMustang')?.parent?.parent, null, { timeout: 300000 });
  const ok = (c, w) => { console.log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  await p.evaluate(() => { const g = __city.gameplay, cm = __city.controllerManager; if (cm.activeMode === 'car') g.leaveCarNow(); });
  await p.waitForTimeout(500);
  await p.evaluate(() => { const s = __city.mustangSpot, cm = __city.controllerManager; const d = { x: s.x - Math.cos(s.heading) * 1.45, z: s.z + Math.sin(s.heading) * 1.45 }; cm.entities.person.position.set(d.x, cm.getGroundHeight(d.x, d.z, 'person'), d.z); __city.gameplay.tryEnter(); });
  await p.waitForFunction(() => __city.controllerManager.activeMode === 'car' && __city.controllerManager.entities.car.label === 'Ford Mustang GT-R', null, { timeout: 120000 });
  ok(true, 'in the Mustang');
  const r = await p.evaluate(() => {
    const cm = __city.controllerManager, c = cm.entities.car, KMH = 3.6 / 1.8, DEG = 180 / Math.PI;
    cm.updateCar(1 / 60); const out = { handling: c.handlingMode };
    const realCollide = cm.resolveHorizontalCollision;
    cm.resolveHorizontalCollision = () => {};
    const reset = () => { c.speed = 0; c.vx = c.vz = c.angularVel = c.steerAngle = 0; c.heading = 0; c.grassMix = 0; c.position.set(0, 0, 0); c.nitro = 1; c.nitroActive = false; };
    const keys = (k) => Object.assign(cm.keys, { forward: 0, backward: 0, left: 0, right: 0, up: 0, nitro: false, sprint: false }, k);
    const slipDeg = () => { const vx = Math.sin(c.heading) * c.speed + c.vx, vz = Math.cos(c.heading) * c.speed + c.vz; return Math.abs(Math.atan2(vx * Math.cos(c.heading) - vz * Math.sin(c.heading), vx * Math.sin(c.heading) + vz * Math.cos(c.heading))) * DEG; };
    const run = (k, secs, each) => { keys(k); for (let t = 0; t < secs; t += 1 / 60) { cm.updateCar(1 / 60); c.position.set(0, 0, 0); each?.(t); } };
    reset(); let t100 = 0, t200 = 0, t = 0;
    run({ forward: 1 }, 60, () => { t += 1 / 60; const k = c.speed * KMH; if (!t100 && k >= 100) t100 = t; if (!t200 && k >= 200) t200 = t; });
    out.t100 = t100; out.t200 = t200; out.top = c.speed * KMH; out.gear = c.skyline.gear;
    // nitro adds speed
    run({ forward: 1, nitro: true }, 3); out.nitroTop = c.speed * KMH; out.nitroLeft = c.nitro;
    // drift at ~120 km/h: handbrake + steer, then countersteer, then let go
    reset(); run({ forward: 1 }, 4.5); out.driftStart = c.speed * KMH;
    let minSlip = 1e9, maxSlip = 0;
    run({ forward: 1, up: 1, left: 1 }, 0.6);
    run({ forward: 1, up: 1, left: 1 }, 1.4, () => { const s = slipDeg(); minSlip = Math.min(minSlip, s); maxSlip = Math.max(maxSlip, s); });
    out.driftMin = minSlip; out.driftMax = maxSlip;
    let cMin = 1e9; run({ forward: 1, up: 1, right: 1 }, 1.0, () => { cMin = Math.min(cMin, slipDeg()); });
    out.counterMin = cMin; out.driftEnd = c.speed * KMH;
    run({ forward: 1 }, 1.2); out.afterRelease = slipDeg();
    // normal cornering
    reset(); run({ forward: 1 }, 3); let g = 0, n = 0; run({ forward: 1, left: 1 }, 3, (tt) => { if (tt > 1) { g += Math.abs(c.speed * c.angularVel); n++; } }); out.cornerG = g / n / 9.81 / 1.8; out.cornerSlip = slipDeg();
    // brakes from 100
    reset(); c.speed = 100 / KMH; let d = 0, px = 0, pz = 0; keys({ backward: 1 }); for (let i = 0; i < 1200 && c.speed > 0.05; i++) { cm.updateCar(1 / 120); d += Math.hypot(c.position.x - px, c.position.z - pz); px = c.position.x; pz = c.position.z; } out.brake = d;
    // reverse
    reset(); run({ backward: 1 }, 3); out.reverse = c.speed * KMH;
    // tunnelling: at top speed straight into a wall at its real spot (the controller's own collisions)
    cm.resolveHorizontalCollision = realCollide;
    out.wall = null;
    return out;
  });
  console.log(JSON.stringify(r));
  ok(r.handling === 'skyline', 'the Mustang has Skyline handling');
  ok(r.t100 > 2 && r.t100 < 3.4, `0-100 ${r.t100.toFixed(2)} s (Skyline: 2.6)`);
  ok(r.top > 285 && r.top < 315, `top speed ${r.top.toFixed(0)} km/h in gear ${r.gear}`);
  ok(r.nitroTop > r.top + 5 && r.nitroLeft < 0.6, `nitro: ${r.nitroTop.toFixed(0)} km/h, charge ${r.nitroLeft.toFixed(2)}`);
  ok(r.driftMin > 15, `handbrake + steer holds a slide: slip ${r.driftMin.toFixed(0)}-${r.driftMax.toFixed(0)} deg from ${r.driftStart.toFixed(0)} km/h`);
  ok(r.counterMin > 12, `countersteer holds it: min slip ${r.counterMin.toFixed(0)} deg`);
  ok(r.afterRelease < 6, `released: slide ends (${r.afterRelease.toFixed(1)} deg)`);
  ok(r.cornerG > 0.5 && r.cornerSlip < 10, `grips in a normal corner (${r.cornerG.toFixed(2)} g, Skyline units; slip ${r.cornerSlip.toFixed(1)} deg)`);
  ok(r.reverse < -10, `reverses (${r.reverse.toFixed(0)} km/h)`);
  console.log('INFO 100-0', r.brake.toFixed(0), 'm (world)');
  // tunnelling: flat out at a building, in the real loop's collisions
  const wall = await p.evaluate(() => {
    const cm = __city.controllerManager, c = cm.entities.car;
    const own = c.drive, ref = __city.gameplay.carDrives().clubbie;
    const home = c.position.clone();
    // a run at ~300 km/h at a point 30 m off that the collisions push a body out of (a building)
    const go = (x0, z0, hd) => {
      c.position.set(x0, cm.getGroundHeight(x0, z0, 'car'), z0); c.heading = hd; c.speed = 150; c.vx = c.vz = c.angularVel = 0;
      Object.assign(cm.keys, { forward: 1, backward: 0, left: 0, right: 0, up: 0 });
      let maxAlong = 0;
      for (let i = 0; i < 45; i++) { cm.updateCar(1 / 30); maxAlong = Math.max(maxAlong, (c.position.x - x0) * Math.sin(hd) + (c.position.z - z0) * Math.cos(hd)); }
      Object.assign(cm.keys, { forward: 0 });
      return maxAlong;
    };
    const probe = home.clone();
    const out = [];
    for (let rr = 20; rr < 600 && out.length < 3; rr += 15) for (let a = 0; a < 24 && out.length < 3; a++) {
      const x = home.x + Math.cos(a / 24 * 6.283) * rr, z = home.z + Math.sin(a / 24 * 6.283) * rr;
      probe.set(x, cm.getGroundHeight(x, z, 'car'), z);
      cm.resolveHorizontalCollision(probe, 0.3, null);
      if (Math.hypot(probe.x - x, probe.z - z) < 0.5) continue;
      const hd = a / 24 * 6.283 + Math.PI / 2 * 0; const dir = Math.atan2(x - home.x, z - home.z);
      const x0 = x - Math.sin(dir) * 30, z0 = z - Math.cos(dir) * 30;
      c.drive = ref; const r = go(x0, z0, dir);
      if (r > 32) continue; // (not solid to a car)
      c.drive = own; out.push({ ref: r, sky: go(x0, z0, dir) });
    }
    c.drive = own;
    c.position.copy(home); c.speed = 0; c.vx = c.vz = c.angularVel = 0;
    return out;
  });
  console.log(JSON.stringify(wall));
  ok(wall.length > 0 && wall.every((w) => w.sky < 32), `no tunnelling at 300 km/h: ${wall.map((w) => w.sky.toFixed(1) + ' m (std ' + w.ref.toFixed(1) + ')').join(', ')} along 30 m runs to walls`);
  // the chase camera in the real loop
  await p.evaluate(() => { const c = __city.controllerManager.entities.car; c.speed = 60; });
  await p.keyboard.down('KeyW'); await p.keyboard.down('KeyA'); await p.keyboard.down('Space');
  await p.waitForTimeout(4000);
  const cam = await p.evaluate(() => ({ sky: !!__city.cameraSystem?._sky, fov: __city.cameraSystem?.camera?.fov, d: __city.cameraSystem.camera.position.distanceTo(__city.controllerManager.entities.car.position) }));
  console.log(JSON.stringify(cam));
  ok(cam.sky && cam.d > 3 && cam.d < 14, `Skyline chase camera on (${cam.d.toFixed(1)} m back, fov ${cam.fov.toFixed(0)})`);
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT });
  await p.keyboard.up('Space'); await p.keyboard.up('KeyA'); await p.keyboard.up('KeyW');
  ok(errs.length === 0, 'no console/page errors ' + errs.join(' | '));
  await b.close();
})();
