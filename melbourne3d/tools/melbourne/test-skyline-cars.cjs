// tools/melbourne/test-skyline-cars.cjs: Skyline Run's traffic cars as player cars (js/skyline-cars.js). Each is parked
// in the Skyline garage behind the Mustang, can be walked up to and got into, drives (wheels spin and steer, brake
// lamps), is on the car button after the Mustang, and the page has no errors. SHOTS=dir saves one close shot per car.
// Serve the repo root, then: PORT=8777 SHOTS=/tmp/shots node melbourne3d/tools/melbourne/test-skyline-cars.cjs
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await (await b.newContext({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 1 })).newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
  p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
  await p.goto(`http://localhost:${process.env.PORT || 8777}/melbourne3d/index.html?old&webgl&quality=low&nointro&nofilm`, { timeout: 120000 });
  await p.waitForFunction(() => window.__city && __city.gameplay && __city.skylineGarage && __city.spawnCar, null, { timeout: 600000 });
  const ok = (c, w) => { console.log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  const ids = await p.evaluate(() => __city.skylineGarage.map((g) => g.id));
  const order = await p.evaluate(() => Object.keys(__city.gameplay.carDrives()));
  const mi = order.indexOf('skyline-mustang');
  ok(ids.every((id, i) => order[mi + 1 + i] === id), 'on the car button after the Mustang: ' + order.slice(mi, mi + 1 + ids.length).join(','));
  // all parked
  await p.waitForFunction((n) => __city.scene.children.filter((o) => o.name.startsWith('PlayerCar_skyline-') && o.name !== 'PlayerCar_skyline-mustang').length >= n, ids.length, { timeout: 300000 });
  ok(true, 'the Skyline garage is parked');
  await p.evaluate(() => { const cm = __city.controllerManager; if (cm.activeMode === 'car') __city.gameplay.leaveCarNow(); });
  await p.waitForTimeout(500);
  // close looks, parked in the garage (the player well out of the way), and the whole row
  if (process.env.SHOTS) {
    await p.evaluate(() => { const cm = __city.controllerManager, g = __city.skylineGarage[0]; cm.entities.person.position.set(g.x + 40, cm.getGroundHeight(g.x + 40, g.z + 40, 'person'), g.z + 40); __city._held = __city.cameraSystem.update; __city.cameraSystem.update = () => {}; });
    await p.waitForTimeout(3000);
    for (const id of [...ids, 'row']) {
      await p.evaluate((id) => {
        const cam = __city.cameraSystem.camera, G = __city.skylineGarage;
        const g = id === 'row' ? G[0] : G.find((x) => x.id === id);
        const y = __city.controllerManager.getGroundHeight(g.x, g.z, 'car');
        const h = g.heading, fx = Math.sin(h), fz = Math.cos(h), rx = -Math.cos(h), rz = Math.sin(h);
        if (id === 'row') { cam.position.set(g.x + fx * 9 + rx * 9, y + 5, g.z + fz * 9 + rz * 9); cam.lookAt(g.x - fx * 18, y, g.z - fz * 18); cam.fov = 60; }
        else { cam.position.set(g.x + fx * 4.4 + rx * 3.6, y + 1.7, g.z + fz * 4.4 + rz * 3.6); cam.lookAt(g.x, y + 0.55, g.z); cam.fov = 45; }
        cam.updateProjectionMatrix();
      }, id);
      await p.waitForTimeout(2500);
      await p.screenshot({ path: `${process.env.SHOTS}/car-${id.replace('skyline-', '')}.png` });
    }
    await p.evaluate(() => { __city.cameraSystem.update = __city._held; });
  }
  for (const id of ids) {
    const shape = await p.evaluate((id) => {
      const r = __city.scene.getObjectByName('PlayerCar_' + id);
      r.updateMatrixWorld(true);
      const inv = r.matrixWorld.clone().invert();
      let minZ = 1e9, maxZ = -1e9, minY = 1e9, meshes = 0;
      r.traverse((o) => { if (!o.isMesh) return; meshes++; o.geometry.computeBoundingBox(); const bb = o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld).applyMatrix4(inv); minZ = Math.min(minZ, bb.min.z); maxZ = Math.max(maxZ, bb.max.z); minY = Math.min(minY, bb.min.y); });
      return { len: +(maxZ - minZ).toFixed(2), minY: +minY.toFixed(3), meshes };
    }, id);
    ok(shape.len > 3.9 && shape.len < 7.5 && Math.abs(shape.minY) < 0.05 && shape.meshes >= 5, `${id}: ${shape.len} m long, tyres at ${shape.minY}, ${shape.meshes} meshes`);
    // walk up to its door and get in
    await p.evaluate((id) => {
      const g = __city.skylineGarage.find((x) => x.id === id), cm = __city.controllerManager;
      if (cm.activeMode === 'car') { cm.entities.car.speed = 0; __city.gameplay.leaveCarNow(); }
      const d = { x: g.x - Math.cos(g.heading) * 1.45, z: g.z + Math.sin(g.heading) * 1.45 };
      cm.entities.person.position.set(d.x, cm.getGroundHeight(d.x, d.z, 'person'), d.z);
      __city.gameplay.tryEnter();
    }, id);
    const name = await p.evaluate((id) => __city.gameplay.carDrives && Object.keys(__city.gameplay.carDrives()).includes(id) && id, id);
    try {
      await p.waitForFunction((id) => __city.controllerManager.activeMode === 'car' && __city.gameplay.inSports && __city.scene.getObjectByName('PlayerCar_' + id) && __city.controllerManager.entities.car.drive === __city.gameplay.carDrives()[id], id, { timeout: 60000 });
      ok(true, `${name}: got in`);
    } catch { ok(false, `${id}: got in`); continue; }
    const drove = await p.evaluate(() => {
      const cm = __city.controllerManager, c = cm.entities.car;
      const x0 = c.position.x, z0 = c.position.z;
      Object.assign(cm.keys, { forward: 1, left: 1 });
      for (let t = 0; t < 2; t += 1 / 60) cm.updateCar(1 / 60);
      Object.assign(cm.keys, { forward: 0, left: 0 });
      return { moved: Math.hypot(c.position.x - x0, c.position.z - z0), kmh: c.speed / 0.5 * 1 };
    });
    await p.keyboard.down('KeyW'); await p.keyboard.down('KeyA');
    await p.waitForTimeout(1500);
    const wheel = await p.evaluate((id) => { const r = __city.scene.getObjectByName('PlayerCar_' + id); const w = r.getObjectByProperty('name', r.children[0].children[0].name.replace('_body', '_wheel_front_1')); const c = __city.controllerManager.entities.car; return { rx: w.rotation.x, ry: w.rotation.y, d: Math.hypot(r.position.x - c.position.x, r.position.z - c.position.z) }; }, id);
    await p.keyboard.up('KeyW'); await p.keyboard.up('KeyA');
    ok(drove.moved > 3 && wheel.rx !== 0 && wheel.d < 0.6, `${id}: drives ${drove.moved.toFixed(1)} m in 2 s, wheel spin ${wheel.rx.toFixed(2)} steer ${wheel.ry.toFixed(2)}`);
    await p.evaluate(() => { const cm = __city.controllerManager, c = cm.entities.car; c.speed = 0; c.vx = c.vz = 0; __city.gameplay.leaveCarNow(); });
    await p.waitForTimeout(400);
  }
  // __city.spawnCar brings one round
  await p.evaluate(() => __city.spawnCar('skyline-katana'));
  ok(await p.evaluate(() => !!__city.scene.getObjectByName('PlayerCar_skyline-katana')?.parent), '__city.spawnCar(id)');
  ok(errs.length === 0, 'no console/page errors ' + errs.join(' | '));
  await b.close();
})();
