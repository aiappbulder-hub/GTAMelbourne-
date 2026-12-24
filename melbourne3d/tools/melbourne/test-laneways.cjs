// tools/melbourne/test-laneways.cjs: laneway life (js/laneway-life.js). Serve the repository root, then
// PORT=8765 node tools/melbourne/test-laneways.cjs. PICS=dir also saves pictures. Exits 1 on a FAIL.
const { chromium } = require('playwright');
const URL_ = `http://localhost:${process.env.PORT || 8765}/melbourne3d/index.html?webgl&quality=low&nogovern&nointro&nofilm&freeroam`;
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const PICS = process.env.PICS;
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await (await b.newContext({ viewport: { width: 640, height: 360 }, hasTouch: true })).newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  const ok = (cond, what) => { log(cond ? 'PASS' : 'FAIL', what); if (!cond) process.exitCode = 1; };
  await p.goto(URL_, { timeout: 200000 });
  await p.waitForFunction(() => window.__city?.laneway && __city.gameplay && __city.missions, null, { timeout: 480000, polling: 500 });
  await p.evaluate(() => { window.__fixedDt = 0.05; __city.selectMode('person'); });
  const wait = async (fn, arg, ms = 200000) => p.waitForFunction(fn, arg, { timeout: ms, polling: 250 }).then(() => true, () => false);
  const shot = async (n) => { if (PICS) await p.screenshot({ path: `${PICS}/${n}.jpg`, type: 'jpeg', quality: 85, timeout: 120000 }).catch(() => log('no shot', n)); };
  const tp = (x, z, yaw = 0) => p.evaluate(([x, z, yaw]) => __city.teleportTo(x, z, yaw), [x, z, yaw]);
  const names = await p.evaluate(() => __city.laneway.lanes.map((L) => L.name));
  const found = [];
  let walls = [];
  for (let i = 0; i < names.length; i++) {
    const s = await p.evaluate((i) => { const L = __city.laneway.lanes[i], s = L.spot || (L.spot = __city.laneway.fit(L)); return s && { x: s.x, z: s.z, wx: s.wx, side: s.side }; }, i);
    await tp(s ? s.x : await p.evaluate((i) => __city.laneway.lanes[i].x, i), s ? s.z - 6 : await p.evaluate((i) => (__city.laneway.lanes[i].z0 + __city.laneway.lanes[i].z1) / 2, i), 0);
    const here = await wait((i) => __city.laneway.active.has(i), i, 60000);
    if (!here) { log('no spot in', names[i]); continue; }
    const t0 = await p.evaluate(() => __city.clock?.() ?? 0);
    await p.waitForTimeout(3000);
    found.push({ i, name: names[i] });
    const bad = await p.evaluate((i) => __city.laneway.active.get(i).actors.filter((a) => !a.gone && __city.laneway.solid(a.x, a.z, 0.1)).map((a) => a.role), i);
    if (bad.length) walls.push(names[i] + ':' + bad);
    await shot(`lane-${i}`);
  }
  log('lanes', found.map((f) => f.name).join(', '));
  ok(found.length >= 5, `people in ${found.length} lanes`);
  ok(!walls.length, `nobody inside a wall ${walls.join(' ')}`);
  await tp(1500, 1500);
  ok(await wait(() => __city.laneway.active.size === 0), 'they are removed far away');
  const L = found[0].i;
  const toDealer = async () => {
    const s = await p.evaluate((i) => __city.laneway.lanes[i].spot, L);
    await tp(s.x, s.z - 5, 0);
    await wait((i) => __city.laneway.active.has(i), L);
    await p.evaluate((i) => { const l = __city.laneway.active.get(i), d = l.actors[0]; l.clock = 999; __city.teleportTo(d.x - l.s.side * 1.3, d.z + 0.1, l.s.side * Math.PI / 2); }, L);
    await p.waitForTimeout(3000);
  };
  await toDealer();
  ok(await wait((i) => __city.laneway.active.has(i), L), 'they appear again near');
  await p.evaluate(() => { __city.wanted?.clear?.(); for (const v of __city.trafficSystem.cars) if (v.isPolice) v.isPolice = false; for (const q of __city.trafficSystem.peds) if (q.role === 'police') q.role = 'local'; __city.missions.addMoney(100); });
  const prompt = () => p.evaluate(() => document.querySelector('.gp-prompt')?.textContent || '');
  ok(await wait(() => /Buy weed \(\$20\)/.test(document.querySelector('.gp-prompt')?.textContent || ''), null, 60000), `prompt: ${await prompt()}`);
  await p.evaluate((i) => { const lw = __city.laneway, c = () => __city.renderer && lw, d = lw.active.get(i).actors[0], l = lw.active.get(i), o = lw.applyCamera; window.__close = () => { lw.applyCamera = () => { const cam = __city.cameraSystem.camera; cam.position.set(d.x - l.s.side * 1.6, __city.controllerManager.getGroundHeight(d.x, d.z, 'person') + 1.5, d.z + 1.9); cam.lookAt(d.x, cam.position.y - 0.45, d.z); }; }; window.__open = () => { lw.applyCamera = o; }; window.__close(); }, L);
  await p.waitForTimeout(3000);
  await shot('dealer');
  await p.evaluate(() => window.__open());
  for (const [w, h] of [[844, 390], [390, 844]]) { await p.setViewportSize({ width: w, height: h }); await p.evaluate(() => document.body.classList.add('touch-enabled')); await p.waitForTimeout(3000); await shot(`prompt-${w}x${h}`); }
  await p.setViewportSize({ width: 640, height: 360 });
  const m0 = await p.evaluate(() => __city.missions.money);
  await p.keyboard.press('KeyT');
  await p.waitForTimeout(1200);
  const after = await p.evaluate(() => ({ money: __city.missions.money, high: __city.laneway.high }));
  await p.evaluate(() => window.__close()); await p.waitForTimeout(400);
  await shot('handover');
  await p.evaluate(() => window.__open());
  ok(after.money === m0 - 20 && after.high > 25, `bought: $${m0} -> $${after.money}, effect ${after.high.toFixed(1)} s`);
  await p.waitForTimeout(8000);
  await shot('effect');
  await p.evaluate(() => { window.__fixedDt = 0.1; const r = __city.renderer; window.__r = [r.render, r.renderAsync]; r.render = () => {}; r.renderAsync = async () => {}; });
  ok(await wait(() => __city.laneway.high === 0), 'the effect ends');
  await p.evaluate(() => { window.__fixedDt = 0.05; const r = __city.renderer; [r.render, r.renderAsync] = window.__r; });
  // police close by
  await toDealer();
  const m1 = await p.evaluate((i) => { const d = __city.laneway.active.get(i).actors[0], v = __city.trafficSystem.cars.find((c) => c.edge || c.parked); Object.assign(v, { isPolice: true, x: d.x, z: d.z + 20 }); window.__m1 = __city.missions.money; __city.laneway.interact(); return { money: __city.missions.money - window.__m1, away: !!d.away, high: __city.laneway.high }; }, L);
  ok(m1.money === 0 && m1.away && m1.high === 0, `police close by blocks it ${JSON.stringify(m1)}`);
  // gunfire
  await tp(1500, 1500); await wait(() => __city.laneway.active.size === 0);
  await toDealer();
  const before = await p.evaluate((i) => __city.laneway.active.get(i).actors.map((a) => [a.x, a.z]), L);
  await p.evaluate(() => { const g = __city.gameplay, st = g.state, P = __city.controllerManager.entities.person.position, s = { weapon: 'pistol', from: [P.x, P.y, P.z] }; Object.defineProperty(g, 'state', { get: () => ({ ...st, lastShot: s }), configurable: true }); });
  await p.waitForTimeout(6000);
  await shot('flee');
  await p.evaluate(() => { __city.weather?.set?.('midnight'); });
  await p.waitForTimeout(6000);
  await toDealer();
  await shot('night');
  const moved = await p.evaluate(([i, was]) => { const l = __city.laneway.active.get(i); return l ? l.actors.map((a, k) => (a.gone ? 99 : Math.hypot(a.x - was[k][0], a.z - was[k][1]))) : [99]; }, [L, before]);
  ok(moved.every((m) => m > 2), `they run from gunfire (${moved.map((m) => m.toFixed(0))} m)`);
  // cost near a lane
  const cost = await p.evaluate(() => { let tris = 0, draws = 0; for (const l of __city.laneway.active.values()) l.group.traverse((o) => { if (o.isMesh && o.visible && o.count !== 0) { const n = (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; tris += n * (o.count ?? 1); draws++; } }); return { tris, draws }; });
  log('cost', JSON.stringify(cost));
  ok(cost.tris <= 40000 && cost.draws <= 12, 'within the Low budget');
  ok(!errs.length, `no page errors ${errs.slice(0, 3).join(' | ')}`);
  await b.close();
})().catch((e) => { log('FAIL', e.message.slice(0, 300)); process.exit(1); });
