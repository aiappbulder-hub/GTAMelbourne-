// tools/melbourne/test-staging.cjs: the story's people keep out of cars, and its camera shows them (js/staging.js), played on the last
// steps of "Little G". PART=walk|scene|crowd. Serve the repo root on 8765. OUT=/dir: screenshots.
const { chromium } = require('playwright'); const OUT = process.env.OUT || '/tmp', PART = process.env.PART || '';
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 720, height: 405 } });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message.slice(0, 220) + (e.stack || '').split('\n')[1]));
  const ok = (c, w) => { console.log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  const until = (f, a, ms = 60000) => p.waitForFunction(f, a, { timeout: ms, polling: 100 }).then(() => true, () => false);
  await p.goto('http://localhost:8765/melbourne3d/index.html?old&choices&webgl&quality=low&nogovern&nointro&nofilm&story');
  await p.waitForFunction(() => window.__city && __city.gameplay && __city.cast?.ready && document.elementFromPoint(360, 200)?.tagName === 'CANVAS', null, { timeout: 200000 });
  await p.evaluate(() => { window.__in = (b, x, z, m = 0) => { const f = Math.sin(b.yaw), c = Math.cos(b.yaw), dx = x - b.x, dz = z - b.z; return Math.abs(dx * f + dz * c) < b.halfL + m && Math.abs(dx * c - dz * f) < b.halfW + m; }; });
  if (!PART || PART === 'walk') {
    await p.evaluate(() => { __city.selectMode('person'); __city.teleportTo(-520, 6, 0); }); await p.waitForTimeout(3000);
    const r = await p.evaluate(async () => {
      const c = __city, S = c.missions.staging, P = c.controllerManager.entities.person.position, real = S.boxes(P.x, P.z, 1), out = [];
      const v = c.trafficSystem.cars.filter((q) => (q.edge || q.parked) && !q.driven).slice(0, 2), x = P.x + 8, z = P.z;
      v.forEach((q, i) => { c.trafficSystem.takeCar(q); c.trafficSystem.parkCar(q); q.x = x; q.z = z + i * 6; q.yaw = 0; q.tx = 0; q.tz = 1; });
      for (const [ax, az, bx, bz] of [[-4, 0, 4, 0.3], [4, 5, -4, 1], [0, -6, 0.2, 12], [1.4, 0, -3, 0], [-3, 3, 5, 3]]) {
        const w = { x: x + ax, z: z + az }; let inside = 0, t = 0, turn = 0, h = null;
        for (; t < 30 && Math.hypot(w.x - x - bx, w.z - z - bz) > 0.35; t += 1 / 60) { S.walker(w, x + bx, z + bz, 1.6, 1 / 60); c.gameplay.combat.nav?.update(1 / 60); if (S.boxes(w.x, w.z, 8).some((q) => __in(q, w.x, w.z, 0.1))) inside++; const k = Math.atan2(w.dir.x, w.dir.z); if (h !== null) turn = Math.max(turn, Math.abs(Math.atan2(Math.sin(k - h), Math.cos(k - h)))); h = k; }
        out.push({ t: +t.toFixed(1), inside, turn: +turn.toFixed(2) });
      }
      return { cars: S.boxes(x, z, 6).length, out };
    });
    console.log(JSON.stringify(r));
    ok(r.cars >= 2 && r.out.every((o) => o.t < 29 && !o.inside), 'five walks across a pair of parked cars: all get there, never through one');
  }
  if (!PART || PART === 'scene') {
    await p.evaluate(() => { __city.missions.startNow(18); });
    await until(() => __city.westgate.on, null, 60000); await p.keyboard.press('Escape');
    await until(() => !__city.missions.busy && __city.missions.debug().step === 0, null, 30000);
    await p.evaluate(() => { __city.missions.debugGotoStep(2); });
    await until(() => __city.missions.debug().goal, null, 20000);
    await p.evaluate(() => { __city.selectMode('person'); const g = __city.missions.debug().goal; window.__g = g; __city.teleportTo(g.x + 12, g.z, 0); });
    await p.waitForTimeout(3000);
    // cars parked round the door, one of them where the player would have been put
    await p.evaluate(() => { const c = __city, g = window.__g; c.trafficSystem.cars.filter((q) => (q.edge || q.parked) && !q.driven).slice(0, 3).forEach((q, i) => { c.trafficSystem.takeCar(q); c.trafficSystem.parkCar(q); q.x = g.x + [2.2, -0.5, 3][i]; q.z = g.z + [0, 3.4, -5][i]; q.yaw = i === 1 ? Math.PI / 2 : 0; q.tx = Math.sin(q.yaw); q.tz = Math.cos(q.yaw); }); c.controllerManager.entities.person.position.set(g.x + 1, g.y, g.z); });
    ok(await until(() => __city.missions.stage, null, 30000), 'the talk starts');
    for (let i = 0; i < 4; i++) {
      await p.waitForTimeout(300);
      const s = await p.evaluate(() => { const c = __city, m = c.missions, st = m.stage; if (!st || st.held) return null; const me = c.controllerManager.entities.person.position, cam = c.cameraSystem.camera, A = m.staging.around(me.x, me.z, 12), ppl = [st.giver, me, ...Object.values(st.spots)];
        const seen = ppl.map((q) => { const v = new cam.position.constructor(q.x, q.y + 1.6, q.z).project(cam); return Math.abs(v.x) < 0.95 && Math.abs(v.y) < 0.8 && v.z < 1; });
        const heads = []; c.scene.traverse((o) => { if (!o.isBone || !/head$/i.test(o.name)) return; let v = true; for (let q = o; q; q = q.parent) v &&= q.visible; if (!v) return; o.updateWorldMatrix(true, false); const e = o.matrixWorld.elements, q = ppl.find((q) => Math.hypot(q.x - e[12], q.z - e[14]) < 0.6); if (q) heads.push([ppl.indexOf(q), +(e[13] - q.y).toFixed(2)]); });
        const pe = c.controllerManager.entities.person; return { heads, me: { onBody: !!pe.onBody, floorY: pe.floorY, mesh: +pe.mesh.position.y.toFixed(2), air: pe.airborne, act: c.cast.playerState?.() }, y: [st.giver.y, me.y, c.controllerManager.getGroundHeight(me.x, me.z, 'person'), c.controllerManager.getGroundHeight(st.giver.x, st.giver.z, 'person')].map((v) => +v.toFixed(2)), line: m.debug().cutLine, shot: st.shot, people: ppl.every((q) => A.clear(q.x, q.z, 0.3)), cam: A.clear(cam.position.x, cam.position.z, 0.2), seen }; });
      if (!s) continue;
      ok(s.people && s.cam && s.seen.some(Boolean), 'line ' + JSON.stringify(s));
      await p.screenshot({ path: `${OUT}/sg-${i}.jpg`, type: 'jpeg', timeout: 60000 });
    }
    ok(await until(() => __city.missions.debug().choice, null, 30000), 'the choice');
    await p.waitForTimeout(2500);
    const h = await p.evaluate(() => { const c = __city, st = c.missions.stage, cam = c.cameraSystem.camera, v = new cam.position.constructor(st.giver.x, st.giver.y + 1.6, st.giver.z).project(cam), box = document.querySelector('.gm-choice').getBoundingClientRect(), top = box.top / innerHeight; return { headX: +((1 + v.x) / 2).toFixed(2), panelLeft: +(box.left / innerWidth).toFixed(2), held: st.held, headAt: +((1 - v.y) / 2).toFixed(2), panelTop: +top.toFixed(2), x: +v.x.toFixed(2) }; });
    ok(h.held && h.headAt > 0.12 && h.headAt < 0.85 && h.headX > 0.05 && (h.headX < h.panelLeft || h.headAt < h.panelTop), 'whoever asks is in the picture, clear of the panel ' + JSON.stringify(h));
    await p.screenshot({ path: OUT + '/sg-choice.jpg', type: 'jpeg', timeout: 60000 });
    await p.evaluate(() => __city.missions.choose(0));
    ok(await until(() => __city.missions.debug().mission === null && !__city.missions.stage, null, 60000), 'passed and everybody put away');
  }
  if (!PART || PART === 'crowd') {
    await p.evaluate(() => { __city.selectMode('person'); __city.teleportTo(-300, 6, 0); }); await p.waitForTimeout(6000);
    const r = await p.evaluate(() => { const c = __city; let n = 0, bad = 0, t = performance.now() / 1000; const who = {}; for (let i = 0; i < 1200; i++) { t += 0.05; c.trafficSystem.update(0.05, t, c.cameraSystem.currentPos, c.controllerManager.getActiveEntity(), 'person', c.cameraSystem.camera); if (i % 5) continue; for (const q of c.trafficSystem.peds) { if (!q.placed || q.dead) continue; n++; const k = c.missions.staging.boxes(q.x, q.z, 5).find((b) => __in(b, q.x, q.z, 0)); if (k) { bad++; const m = q.node ? 'crossing' : 'path'; who[m] = (who[m] || 0) + 1; } } } return { n, bad, pct: +(100 * bad / n).toFixed(2), who }; });
    console.log(JSON.stringify(r)); ok(r.pct < 0.4, 'the crowd keeps out of the cars');
  }
  ok(!errs.length, 'no page errors ' + JSON.stringify(errs.slice(0, 3)));
  await b.close();
})().catch((e) => { console.error('ERR', e.message.slice(0, 400)); process.exit(1); });
