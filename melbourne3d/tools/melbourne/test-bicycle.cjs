// tools/melbourne/test-bicycle.cjs: the bicycle (js/bicycle.js). Get on a standing one with F, ride, top speed, brake, a wall,
// get off, then a car and the motorbike still work. Riding figures are stepped at a fixed 60 Hz, so a slow machine agrees.
// Serve the repo root (python3 -m http.server 8765), then: [PORT=8765] [OUT=/dir: screenshots] node melbourne3d/tools/melbourne/test-bicycle.cjs
const { chromium } = require('playwright'); const OUT = process.env.OUT || '';
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 640, height: 400 } }); const errs = []; p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
  const ok = (c, w) => { console.log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  const shot = async (n) => { if (OUT) await p.screenshot({ path: `${OUT}/${n}.jpg`, type: 'jpeg', quality: 85, timeout: 60000 }); };
  await p.goto(`http://localhost:${process.env.PORT || 8765}/melbourne3d/index.html?webgl&quality=low&nogovern&nointro&nofilm&nopolice`, { timeout: 200000 });
  await p.waitForFunction(() => window.__city && __city.gameplay && __city.bicycles && __city.cast?.ready && document.elementFromPoint(320, 200)?.tagName === 'CANVAS', null, { timeout: 300000 });
  const st = () => p.evaluate(() => { const cm = __city.controllerManager, B = cm.entities.cyclist; return { mode: cm.activeMode, v: +B.speed.toFixed(2), x: +B.position.x.toFixed(1), z: +B.position.z.toFixed(1), shown: B.mesh.visible, label: cm.getActiveEntity().label, prompt: document.querySelector('.gp-prompt').textContent }; });
  const mode = (m, t = 60000) => p.waitForFunction((m) => __city.controllerManager.activeMode === m, m, { timeout: t }).catch(() => {});

  // a standing bike at the start: walk up, F
  await p.evaluate(() => { __city.selectMode('person'); const s = __city.bicycles.spots[0]; __city.bicycles.settle(s); __city.teleportTo(s.x + 1.5, s.z, -Math.PI / 2); });
  await p.waitForFunction(() => /bicycle/.test(document.querySelector('.gp-prompt').textContent), null, { timeout: 60000 }).catch(() => {});
  let s = await st();
  ok(/Get on the bicycle/.test(s.prompt) && !s.shown, 'by a standing bike the prompt says so ' + JSON.stringify(s));
  console.log('spot', JSON.stringify(await p.evaluate(() => { const c = __city, q = c.bicycles.spots[0]; return { x: q.x, z: q.z, raised: c.controllerManager.getGroundHeight(q.x, q.z, 'person') - c.controllerManager.getGroundHeight(q.x, q.z, 'car') }; })));
  await shot('t1-prompt');
  await p.keyboard.press('KeyF'); await mode('cyclist'); await p.waitForTimeout(2500);
  ok((await st()).mode === 'cyclist', 'F gets on'); await shot('t2-on');

  // held W rides it (the real keyboard)
  const a = await st(); await p.keyboard.down('KeyW'); await p.waitForTimeout(5000); const mid = await st(); await shot('t3-riding'); await p.keyboard.up('KeyW');
  ok(mid.v > 0.3 && Math.hypot(mid.x - a.x, mid.z - a.z) > 0.05, 'W pedals away ' + JSON.stringify([a, mid]));
  await p.keyboard.press('KeyV'); await p.waitForTimeout(3000); await shot('t4-pov');
  ok(await p.evaluate(() => __city.cameraSystem.activePresetId === 'pov'), 'V: over the handlebars');
  await p.keyboard.press('KeyV'); await p.waitForTimeout(1500);
  ok(await p.evaluate(() => __city.cameraSystem.activePresetId === 'chase'), 'V again: behind');

  // the figures, on open flat ground (walls and hills left out)
  const r = await p.evaluate(() => {
    const cm = __city.controllerManager, B = cm.entities.cyclist, K = cm.keys;
    const col = cm.resolveHorizontalCollision, gh = cm.getGroundHeight, y = B.position.y;
    cm.resolveHorizontalCollision = () => {}; cm.getGroundHeight = () => y;
    const run = (sec, set) => { for (let i = 0; i < sec * 60; i++) { Object.assign(K, { forward: 0, backward: 0, left: 0, right: 0, sprint: false }, set); cm.updateCyclist(1 / 60); } };
    const out = {}; const x0 = B.position.x, z0 = B.position.z, h0 = B.heading;
    run(12, { forward: 1 }); out.top = B.speed * 3.6;
    run(6, { forward: 1, sprint: true }); out.sprint = B.speed * 3.6;
    run(1, { forward: 1, left: 1 }); out.lean = B.leanAngle; out.turn = B.heading - h0;
    run(2, {}); out.coast = B.speed * 3.6;
    let d = [B.position.x, B.position.z]; run(1.7, { backward: 1 }); out.braked = B.speed; out.stop = Math.hypot(B.position.x - d[0], B.position.z - d[1]);
    run(1.5, {}); out.foot = B.footDown;
    run(2.5, { backward: 1 }); out.back = B.speed; run(2, {});
    cm.resolveHorizontalCollision = col; cm.getGroundHeight = gh;
    B.position.x = x0; B.position.z = z0; B.heading = h0; B.speed = 0;
    return out;
  });
  console.log(JSON.stringify(r));
  ok(r.top > 28 && r.top < 31, `top speed ${r.top.toFixed(1)} km/h`); ok(r.sprint > r.top && r.sprint < 34, `sprint ${r.sprint.toFixed(1)} km/h`);
  ok(r.lean < -0.15 && r.turn > 0.3, 'left: turns and leans into it'); ok(r.coast > 15 && r.coast < r.sprint - 2, `coasts (${r.coast.toFixed(1)} km/h after 2 s)`);
  ok(Math.abs(r.braked) < 0.05 && r.stop < 8, `brakes to a stop in ${r.stop.toFixed(1)} m`); ok(r.foot > 0.9, 'a foot down when stopped'); ok(r.back < -0.5 && r.back >= -1.25, 'and can be walked back');

  // a wall, square on and fast: stops there, over it goes, and up again
  const w = await p.evaluate(() => {
    const cm = __city.controllerManager, B = cm.entities.cyclist, K = cm.keys, probe = B.position.clone();
    const clear = (x, z) => { probe.set(x, cm.getGroundHeight(x, z, 'person'), z); cm.resolveHorizontalCollision(probe, 0.65); return Math.hypot(probe.x - x, probe.z - z) < 0.01; };
    let c = null;
    for (const q of [...cm.colliders].sort((m, n) => Math.hypot(m.minX - B.position.x, m.minZ - B.position.z) - Math.hypot(n.minX - B.position.x, n.minZ - B.position.z))) {
      const z = (q.minZ + q.maxZ) / 2;
      if (q.maxZ - q.minZ < 6 || q.maxX - q.minX < 6) continue;
      if ([2, 3, 5, 7, 9].every((d) => clear(q.minX - d, z)) && !clear(q.minX + 0.5, z)) { c = q; break; }
    }
    if (!c) return null;
    B.position.set(c.minX - 8, cm.getGroundHeight(c.minX - 8, (c.minZ + c.maxZ) / 2, 'person'), (c.minZ + c.maxZ) / 2);
    B.heading = Math.PI / 2; B.speed = B._lastV = 8;
    let crashed = false, far = 0, lean = 0;
    for (let i = 0; i < 260; i++) { Object.assign(K, { forward: i < 90 ? 1 : 0, backward: 0, left: 0, right: 0, sprint: false }); cm.updateCyclist(1 / 60); if (B.crash) crashed = true; far = Math.max(far, B.position.x - c.minX); lean = Math.max(lean, Math.abs(B.leanAngle)); }
    return { crashed, far, lean, up: !B.crash && Math.abs(B.leanAngle) < 0.2, v: B.speed };
  });
  ok(w && w.crashed && w.far < 0.6 && w.lean > 0.9 && w.up, 'a wall stops it; hit hard, it goes over and is picked up ' + JSON.stringify(w));

  // off with F (it stays standing there), back on, and off by tapping the prompt
  await p.evaluate(() => { const B = __city.controllerManager.entities.cyclist, s = __city.bicycles.spots[0]; __city.teleportTo(s.x, s.z, 0); B.speed = 0; });
  await p.waitForTimeout(1500);
  await p.keyboard.press('KeyF'); await mode('person'); await p.waitForTimeout(2000);
  ok((await st()).mode === 'person' && await p.evaluate(() => { const own = __city.bicycles.spots.at(-1); return !own.taken && own.mesh.visible; }), 'F gets off and the bike stays standing ' + JSON.stringify(await st()));
  await shot('t5-off');
  await p.keyboard.press('KeyF'); await mode('cyclist'); ok((await st()).mode === 'cyclist', 'F gets back on');
  await p.waitForFunction(() => /Get off/.test(document.querySelector('.gp-prompt').textContent), null, { timeout: 60000 }).catch(() => {});
  await p.click('.gp-prompt'); await mode('person'); ok((await st()).mode === 'person', 'the prompt (touch) gets off');

  // from the bike straight into the vehicles
  await p.evaluate(() => __city.selectMode('cyclist')); await p.waitForTimeout(1500);
  await p.evaluate(() => __city.gameplay.leaveCarNow()); ok((await st()).mode === 'person', 'a job taking over puts them on foot');
  await p.evaluate(() => __city.gameplay.pickCar('comodo')); await mode('car', 90000); await p.waitForTimeout(2000);
  s = await st(); ok(s.mode === 'car' && /Comodo/.test(s.label) && !s.shown, 'a car: ' + s.label);
  await p.evaluate(() => __city.gameplay.leaveCarNow());
  await p.evaluate(() => __city.gameplay.pickCar('motorbike')); await mode('car', 90000); await p.waitForTimeout(2000);
  s = await st(); ok(s.mode === 'car' && /Motorbike/.test(s.label), 'the motorbike: ' + s.label);
  await p.keyboard.down('KeyW'); await p.waitForTimeout(3000); const mv = await p.evaluate(() => __city.controllerManager.entities.car.speed); await p.keyboard.up('KeyW');
  ok(mv > 1, 'and it drives ' + mv.toFixed(1));
  ok(!errs.length, 'no page errors ' + JSON.stringify(errs.slice(0, 3))); await b.close();
})().catch((e) => { console.error('ERR', e.message.slice(0, 600)); process.exit(1); });
