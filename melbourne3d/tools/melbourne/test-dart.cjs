// tools/melbourne/test-dart.cjs: the zoo job's tranquilliser rifle. Kirra hands it over, a pistol does nothing to Big Kev, a real shot
// from the rifle does, the dart flies and stays in him; a dart on the street is quiet. PORT=, OUT=/dir for pictures.
const { chromium } = require('playwright');
const OUT = process.env.OUT || '/tmp', t0 = Date.now(), log = (...a) => console.log(((Date.now() - t0) / 1000) | 0, ...a);
(async () => {
  const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 800, height: 450 } }), errs = [];
  p.on('pageerror', (e) => errs.push(e.message.slice(0, 250)));
  const ok = (c, w) => { log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  await p.goto(`http://localhost:${process.env.PORT || 8765}/melbourne3d/index.html?webgl&quality=low&nogovern&nointro&nofilm&nopolice`, { timeout: 100000 });
  await p.waitForFunction(() => window.__city?.missions && __city.gameplay && __city.cast?.ready && document.elementFromPoint(400, 200)?.tagName === 'CANVAS', null, { timeout: 280000, polling: 400 }); log('loaded');
  const until = (f, a, ms = 40000) => p.waitForFunction(f, a, { timeout: ms, polling: 150 }).then(() => true, () => false);
  const shot = (n) => p.screenshot({ path: `${OUT}/${n}.jpg`, type: 'jpeg', quality: 90, timeout: 60000 }).catch(() => log('no picture', n));
  await p.evaluate(() => { const m = __city.missions; m.start(m.missions.findIndex((x) => x.id === 'Z1')); });
  ok(await until(() => __city.missions.inCut), 'the talk at the gate');
  for (let i = 0; i < 40; i++) { await p.waitForTimeout(i === 0 ? 3500 : 1200); if (i < 3) await shot('dart-keeper-' + i); if (!(await p.evaluate(() => { __city.missions.nextCutLine(); return __city.missions.inCut; }))) break; }
  ok(await until(() => [...document.querySelectorAll('.gp-slot')].findIndex((e) => e.classList.contains('on')) === 7), 'the rifle is in the player\'s hands');
  await p.evaluate(() => { __city.selectMode('person'); __city.missions.debugGotoStep(5); }); ok(await until(() => __city.missions.roo?.active), 'Kev is loose');
  const aim = (id, k) => p.evaluate(([id, k]) => { const c = __city, r = c.missions.roo, q = r.position, me = c.controllerManager.getActiveEntity(), g = c.gameplay; r.pause?.(); const h = 0.6, d = k; me.position.set(q.x - Math.sin(h) * d, q.y, q.z - Math.cos(h) * d); me.heading = h; if (id) g.equip(id); return g.weapon; }, [id, k]);
  await aim('dart', 7); await p.waitForTimeout(2500); await shot('dart-rifle');
  const hit = async (id) => p.evaluate((id) => { const c = __city, r = c.missions.roo, m = c.missions; const h0 = m.rooState.hits; const got = m.beast.hit(id); return { got, dh: m.rooState.hits - h0 }; }, id);
  const none = await hit('pistol'); ok(!none.got && none.dh === 0, 'a pistol does nothing to him'); await p.waitForTimeout(300); await shot('dart-wrong-gun');
  await p.waitForTimeout(1500);
  // a real shot: camera put behind the player, looking at his chest
  let n = 0, r = null;
  for (; n < 14; n++) {
    r = await p.evaluate(() => { const c = __city, k = c.missions.roo, q = k.position, me = c.controllerManager.getActiveEntity(), d = 6, h = me.heading; me.position.set(q.x - Math.sin(h) * d, q.y, q.z - Math.cos(h) * d);
      const cam = c.cameraSystem.camera; cam.position.set(me.position.x - Math.sin(h) * 1.5, q.y + 1.7, me.position.z - Math.cos(h) * 1.5); cam.lookAt(q.x, q.y + 0.95, q.z); cam.updateMatrixWorld(true);
      c.gameplay.fire(); return { hits: c.missions.rooState.hits, step: c.missions.debug().step, stuck: !!k.kangaroo.group.getObjectByName('Dart') }; });
    if (r.hits > 0 || r.step > 5) break; await p.waitForTimeout(500);
  }
  ok(r && (r.hits > 0 || r.step > 5), `a real dart lands (${n + 1} shots) ${JSON.stringify(r)}`);
  ok(await until(() => { let f = false; __city.missions.roo?.kangaroo.group.traverse((o) => { if (o.name === 'Dart') f = true; }); return f; }, null, 15000), 'and it sticks in him'); await shot('dart-in-kev');
  for (const [t, x, z, h] of [['midnight', -236, -190, Math.PI], ['midday', -236, -190, Math.PI]]) { await p.evaluate(([t, x, z, h]) => { __city.missions.quit?.(); document.querySelector(`[data-time="${t}"]`).click(); __city.selectMode('car'); __city.teleportTo(x, z, h); }, [t, x, z, h]); await p.waitForTimeout(6000); await shot('look-' + t); }
  ok(!errs.length, 'no page errors ' + JSON.stringify(errs.slice(0, 4))); await b.close();
})().catch((e) => { console.log('FAIL', e.message.slice(0, 400)); process.exit(1); });
