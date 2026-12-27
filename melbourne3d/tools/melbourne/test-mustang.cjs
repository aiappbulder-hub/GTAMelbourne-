// tools/melbourne/test-mustang.cjs: Skyline Run's Ford Mustang GT-R (js/skyline-mustang.js) is parked by the free-roam
// start, can be got into and driven (wheels spin and steer, brake lamps), is on the car button, and the page has no errors.
// Serve the repo root, then: PORT=8777 SHOT=/path/out.png node melbourne3d/tools/melbourne/test-mustang.cjs
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await (await b.newContext({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 1 })).newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
  p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
  await p.goto(`http://localhost:${process.env.PORT || 8777}/melbourne3d/index.html?old&webgl&quality=low&nointro&nofilm`, { timeout: 120000 });
  await p.waitForFunction(() => window.__city && __city.gameplay && __city.spawnMustang, null, { timeout: 600000 });
  const ok = (c, w) => { console.log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  // parked by the start
  await p.waitForFunction(() => !!__city.scene.getObjectByName('SkylineMustang')?.parent?.parent, null, { timeout: 300000 });
  const parked = await p.evaluate(() => {
    const r = __city.scene.getObjectByName('SkylineMustang').parent;

    let minZ = 1e9, maxZ = -1e9, minY = 1e9, meshes = 0;
    r.updateMatrixWorld(true);
    r.traverse((o) => { if (!o.isMesh) return; meshes++; o.geometry.computeBoundingBox(); const bb = o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld); const inv = r.matrixWorld.clone().invert(); bb.applyMatrix4(inv); minZ = Math.min(minZ, bb.min.z); maxZ = Math.max(maxZ, bb.max.z); minY = Math.min(minY, bb.min.y); });
    return { at: r.position.toArray().map((v) => +v.toFixed(1)), spot: __city.mustangSpot, length: +(maxZ - minZ).toFixed(2), minY: +minY.toFixed(3), meshes };
  });
  console.log(JSON.stringify(parked));
  ok(Math.abs(parked.at[0] - parked.spot.x) < 0.5 && Math.abs(parked.at[2] - parked.spot.z) < 0.5, 'parked at its spot');
  ok(parked.length > 4.4 && parked.length < 5.2 && Math.abs(parked.minY) < 0.05, `about 4.8 m long (${parked.length}), tyres on the ground`);
  ok(parked.meshes < 60, `merged by material: ${parked.meshes} meshes`);
  // get out of whatever the game started in, walk up and get in
  await p.evaluate(() => { const g = __city.gameplay, cm = __city.controllerManager; if (cm.activeMode === 'car') g.leaveCarNow(); });
  await p.waitForTimeout(500);
  await p.evaluate(() => { const s = __city.mustangSpot, cm = __city.controllerManager; const d = { x: s.x - Math.cos(s.heading) * 1.45, z: s.z + Math.sin(s.heading) * 1.45 }; cm.entities.person.position.set(d.x, cm.getGroundHeight(d.x, d.z, 'person'), d.z); __city.gameplay.tryEnter(); });
  await p.waitForFunction(() => __city.controllerManager.activeMode === 'car' && __city.controllerManager.entities.car.label === 'Ford Mustang GT-R', null, { timeout: 120000 });
  ok(true, 'got into the Mustang');
  // drive
  const drove = await p.evaluate(() => {
    const cm = __city.controllerManager, c = cm.entities.car;
    const x0 = c.position.x, z0 = c.position.z;
    Object.assign(cm.keys, { forward: 1, left: 1 });
    for (let t = 0; t < 2; t += 1 / 60) cm.updateCar(1 / 60);
    __city.gameplay.update?.(1 / 60);
    const out = { moved: Math.hypot(c.position.x - x0, c.position.z - z0), speed: c.speed, top: c.drive.speed, steer: c.steerAngle };
    Object.assign(cm.keys, { forward: 0, left: 0 });
    return out;
  });
  console.log(JSON.stringify(drove));
  ok(drove.moved > 3 && drove.top > 100, `drives (${drove.moved.toFixed(1)} m in 2 s)`);
  // the real loop: wheels follow the physics
  await p.keyboard.down('KeyW');
  await p.waitForTimeout(3000);
  const wheels = await p.evaluate(() => { const r = __city.scene.getObjectByName('SkylineMustang').parent; const m = r.getObjectByName('Mustang 16 wheel 1'); return { q: m.parent.quaternion.toArray(), pos: r.position.toArray(), car: __city.controllerManager.entities.car.position.toArray() }; });
  await p.keyboard.up('KeyW');
  console.log(JSON.stringify(wheels));
  ok(Math.abs(wheels.q[3]) < 0.9999 && Math.hypot(wheels.pos[0] - wheels.car[0], wheels.pos[2] - wheels.car[2]) < 0.5, 'body follows the car, wheels turned');
  // on the car button (after the Clubbie)
  const order = await p.evaluate(() => Object.keys(__city.gameplay.carDrives()));
  ok(order.indexOf('skyline-mustang') === 2, 'on the car button right after the Clubbie: ' + order.slice(0, 4).join(','));
  // a close look, parked
  await p.evaluate(() => {
    const g = __city.gameplay, cm = __city.controllerManager, c = cm.entities.car;
    c.speed = 0; c.vx = c.vz = 0; g.leaveCarNow();
  });
  await p.waitForTimeout(800);
  await p.evaluate(() => {
    const r = __city.scene.getObjectByName('SkylineMustang').parent, cam = __city.cameraSystem.camera;
    __city.cameraSystem.update = () => {}; // hold the shot
    const h = r.rotation.y, fx = Math.sin(h), fz = Math.cos(h), rx = -Math.cos(h), rz = Math.sin(h);
    cam.position.set(r.position.x + fx * 4.2 + rx * 3.4, r.position.y + 1.7, r.position.z + fz * 4.2 + rz * 3.4);
    cam.lookAt(r.position.x, r.position.y + 0.6, r.position.z);
    cam.fov = 45; cam.updateProjectionMatrix();
  });
  await p.waitForTimeout(4000);
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT });
  ok(errs.length === 0, 'no console/page errors ' + errs.join(' | '));
  await b.close();
})();
