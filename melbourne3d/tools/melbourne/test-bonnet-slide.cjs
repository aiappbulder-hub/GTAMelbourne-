// tools/melbourne/test-bonnet-slide.cjs: getting into a car from the passenger's side (js/gameplay.js wayTo / stepSlide). Serve
// the repo root, then: [PORT=8765] [OUT=/dir] node melbourne3d/tools/melbourne/test-bonnet-slide.cjs
//  - beside the passenger's side of a sedan: the player slides over the bonnet to the driver's door and ends up driving
//  - beside a van: round the end of it, no slide; from the driver's side: straight to the door, no slide
//  - a movement key on the way calls it off. Time is stepped by hand.
const { chromium } = require('playwright');
const fs = require('fs');
const OUT = process.env.OUT; if (OUT) fs.mkdirSync(OUT, { recursive: true });
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await (await b.newContext({ viewport: { width: 800, height: 500 } })).newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
  const ok = (c, w) => { console.log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  await p.goto(`http://localhost:${process.env.PORT || 8765}/melbourne3d/index.html?old&webgl&quality=low&nointro&nofilm`, { timeout: 120000 });
  await p.waitForFunction(() => window.__city && __city.gameplay && __city.cast?.ready, null, { timeout: 480000 });
  await p.evaluate(() => document.querySelector('[data-time="midday"]').click());
  await p.waitForTimeout(3000);
  let spot = 0;
  async function run(name, types, side, key = false) {
    const X = -480 + 14 * spot++; // (a fresh spot each time)
    await p.evaluate((X) => { const g = __city.gameplay, R = __city.renderer; if (window.__loop) R.setAnimationLoop(window.__loop); g.leaveCarNow(); __city.selectMode('person'); __city.teleportTo(X + 4, 452, 0); }, X);
    await p.waitForTimeout(5000);
    await p.evaluate(({ types, side, X }) => {
      const T = __city.trafficSystem, cm = __city.controllerManager, g = __city.gameplay, R = __city.renderer;
      window.__loop = window.__loop || R.getAnimationLoop(); R.setAnimationLoop(null);
      const v = window.__v = T.cars.find((c) => types.includes(c.bodyType) && !c.spKind && !c.isPolice && !c.used);
      v.used = true; T.takeCar(v); T.parkCar(v); v.x = X; v.z = 452; v.yaw = 0; v.hasDriver = false; delete v.y;
      const x = v.x + side * 2.6, z = v.z - 0.8;
      cm.placePerson(x, cm.getGroundHeight(x, z, 'person'), z, 0);
      __city.cast.posePlayer(0.03);
      g.tryEnter();
    }, { types, side, X });
    const trace = [];
    let slid = 0, lift = 0, shots = 0, through = 0, driving = false;
    for (let i = 0; i < 240 && !driving; i++) {
      const r = await p.evaluate(({ key, i }) => {
        const cm = __city.controllerManager, pe = cm.entities.person;
        if (key && i === 5) cm.keys.forward = true;
        __city.gameplay.update(0.033); __city.cast.posePlayer(0.033);
        const s = __city.gameplay.state, bone = __city.cast.playerRoot?.getObjectByName?.('Hips');
        return { slide: s.approach?.slide ?? null, approach: !!s.approach, mode: cm.activeMode, x: pe.position.x - __v.x, z: pe.position.z - __v.z };
      }, { key, i });
      if (r.slide !== null) slid = Math.max(slid, r.slide);
      else if (Math.abs(r.x) < 0.85 && Math.abs(r.z) < 2) through++;
      if (i % 12 === 0) trace.push([+r.x.toFixed(1), +r.z.toFixed(1), r.approach ? 1 : 0]);
      driving = r.mode === 'car';
      if (key && i === 8) { await p.evaluate(() => { __city.controllerManager.keys.forward = false; }); return { cancelled: !r.approach }; }
      if (OUT && r.slide !== null && r.slide > 0.1 + shots * 0.18 && shots < 4) {
        const u = await p.evaluate(async () => { const R = __city.renderer, c = __city.cameraSystem.camera.clone(); const y = __city.controllerManager.getGroundHeight(__v.x, __v.z, 'person'); try { __city.trafficSystem.update(0.001, 0, __city.cameraSystem.camera); } catch { /* only for the picture */ } c.position.set(__v.x + 2.5, y + 1.9, __v.z + 6); c.lookAt(__v.x, y + 0.9, __v.z + 0.8); c.updateMatrixWorld(true); await R.renderAsync(__city.scene, c); return R.domElement.toDataURL('image/jpeg', 0.9); });
        fs.writeFileSync(`${OUT}/${name}-${shots++}.jpg`, Buffer.from(u.split(',')[1], 'base64'));
      }
    }
    if (!driving) console.log(name, JSON.stringify(trace));
    return { slid: +slid.toFixed(2), through, driving };
  }
  let r = await run('sedan', ['sedan'], 1);
  ok(r.slid > 0.6 && r.driving, `passenger's side of a sedan: over the bonnet and in (${JSON.stringify(r)})`);
  ok(r.through === 0, 'never walks through the car body');
  r = await run('suv', ['suv'], 1);
  ok(r.slid > 0.6 && r.driving, `passenger's side of an SUV: over the bonnet and in (${JSON.stringify(r)})`);
  r = await run('van', ['van', 'minivan'], 1);
  ok(r.slid === 0 && r.driving && r.through === 0, `a van: round the end of it (${JSON.stringify(r)})`);
  r = await run('driver', ['sedan'], -1);
  ok(r.slid === 0 && r.driving, `driver's side: straight in (${JSON.stringify(r)})`);
  r = await run('key', ['sedan'], 1, true);
  ok(r.cancelled, 'a movement key calls it off');
  ok(errs.length === 0, 'no page errors ' + errs.join(' | '));
  await b.close();
})().catch((e) => { console.log('ERR', e.message.slice(0, 400)); process.exit(1); });
