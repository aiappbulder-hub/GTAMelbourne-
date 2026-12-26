// tools/melbourne/test-zoo-mission.cjs: "Big Kev" (js/zoo-escape.js) played through: the talk at the gate, the ranger walking round to
// her ute and both getting in, the chase by road (never inside a building), losing him and the retry, the last darts, the choice and
// the pay. Also "Step on it" at three screen sizes and the helipad. Serve the repo root; PORT=, OUT=/dir for screenshots.
const { chromium } = require('playwright');
const OUT = process.env.OUT || '/tmp', log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
(async () => {
  const b = await chromium.launch({ args: ['--js-flags=--max-old-space-size=3500', '--disable-dev-shm-usage'] }), ctx = await b.newContext({ viewport: { width: 640, height: 360 }, hasTouch: true });
  await ctx.addInitScript(() => Object.defineProperty(window, 'speechSynthesis', { value: undefined }));
  const p = await ctx.newPage(), errs = [];
  p.on('pageerror', (e) => errs.push(e.message.slice(0, 200))); p.on('console', (m) => { if (/no such place|could not load|\[kangaroo\]/.test(m.text())) errs.push(m.text().slice(0, 160)); });
  const ok = (c, w) => { log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  await p.goto(`http://localhost:${process.env.PORT || 8765}/melbourne3d/index.html?choices&webgl&quality=low&nogovern&nointro&nofilm&nopolice`, { timeout: 200000 });
  await p.waitForFunction(() => window.__city?.missions && __city.gameplay && __city.cast?.ready && __city.helipad, null, { timeout: 420000, polling: 400 });
  log('loaded');
  const D = () => p.evaluate(() => ({ ...__city.missions.debug(), text: document.querySelector('.gm-objective, #gm-objective')?.textContent }));
  const until = (f, a, ms = 90000) => p.waitForFunction(f, a, { timeout: ms, polling: 150 }).then(() => true, () => false);
  const shot = (n) => p.screenshot({ path: `${OUT}/${n}.jpg`, type: 'jpeg', quality: 85, timeout: 90000 }).catch(() => log('no shot', n));
  const talkOut = async () => { for (let i = 0; i < 60; i++) { const s = await p.evaluate(() => { __city.missions.nextCutLine(); return __city.missions.debug(); }); if (!s.inCut && !s.blackout) return; await p.waitForTimeout(150); } };
  const run = (secs) => p.evaluate((n) => { for (let i = 0; i < n; i++) __city.missions.update(0.05, performance.now() / 1000); }, Math.round(secs * 20));
  const step = () => p.evaluate(() => __city.missions.debug().step);
  const Z = () => p.evaluate(() => __city.missions.missions.findIndex((m) => m.id === 'Z1'));
  const money0 = await p.evaluate(() => __city.missions.money);
  await p.evaluate((i) => __city.missions.start(i), await Z());
  ok(await until(() => __city.missions.inCut, null, 180000), 'the opening talk at the gate'); await p.waitForTimeout(4000); await shot('1-meet');
  await talkOut(); ok(await until(() => __city.missions.debug().step === 0), 'walk to the ute');
  // stand by the driver's door and watch her walk round
  await p.evaluate(() => { const cm = __city.controllerManager, u = { x: 34, z: -3487, h: 2.6 }; __city.selectMode('person'); __city.teleportTo(u.x - Math.cos(u.h) * 3, u.z + Math.sin(u.h) * 3, u.h + Math.PI / 2); });
  await p.waitForTimeout(2500); await shot('2-getting-in');
  await p.waitForTimeout(5000); await p.keyboard.press('KeyF');
  const inUte = await until(() => __city.gameplay.sportsId === 'strainger', null, 40000); ok(inUte, 'got in with the F key');
  if (!inUte) await p.evaluate(() => __city.gameplay.boardCar('strainger', 34, -3487, 2.6));
  ok(await until(() => __city.missions.debug().step === 1, null, 120000), 'both in: the chase');
  await p.waitForTimeout(2500); await shot('3-chase');
  await p.evaluate(() => __city.cameraSystem.setCameraPreset?.('chase', true));
  // the passenger, from just ahead of the windscreen
  const seatShot = async (n) => { await p.evaluate(() => { const c = __city.controllerManager.entities.car, cam = __city.cameraSystem; window.__hold = cam.update; cam.update = () => { const h = c.heading, o = cam.camera; o.position.set(c.position.x + Math.sin(h) * 3.6 + Math.cos(h) * 2.2, c.position.y + 2, c.position.z + Math.cos(h) * 3.6 - Math.sin(h) * 2.2); o.lookAt(c.position.x, c.position.y + 1.25, c.position.z); }; }); await p.waitForTimeout(1500); await shot(n); await p.evaluate(() => { __city.cameraSystem.update = window.__hold; }); };
  await seatShot('4-ranger-seat');
  for (const [n, f, s, y] of [['4c-seat-side', 0.3, 2.6, 1.6], ['4d-seat-front', 3.2, 0.5, 1.9]]) {
    await p.evaluate(([f, s, y]) => { const c = __city.controllerManager.entities.car, cam = __city.cameraSystem; window.__hold = cam.update; cam.update = () => { const h = c.heading; cam.camera.position.set(c.position.x + Math.sin(h) * f + Math.cos(h) * s, c.position.y + y, c.position.z + Math.cos(h) * f - Math.sin(h) * s); cam.camera.lookAt(c.position.x + Math.cos(h) * 0.2, c.position.y + 1.4, c.position.z - Math.sin(h) * 0.2); }; }, [f, s, y]);
    await p.waitForTimeout(2000); await shot(n); await p.evaluate(() => { __city.cameraSystem.update = window.__hold; });
  }
  // lose him: stay put a long way off
  await p.evaluate(() => __city.teleportTo(34, -3300, 0)); await p.evaluate(() => { const q = __city.missions.roo.position; __city.teleportTo(q.x + 400, q.z, 0); });
  let slip = false;
  for (let i = 0; i < 30 && !slip; i++) { await run(1); slip = await p.evaluate(() => document.body.textContent.includes('HE GAVE YOU THE SLIP')); }
  ok(slip, 'lost him: warned and retried'); await shot('4b-lost'); await run(3);
  ok(await until(() => __city.missions.debug().step === 1 && __city.missions.roo.active && __city.gameplay.sportsId === 'strainger' && !__city.missions.debug().blackout, null, 90000), 'the chase starts again, in the ute');
  // the whole way he goes, against the building footprints (a metre either side too)
  const lap = await p.evaluate(() => { const r = __city.missions.roo, bad = [], seen = new Set(); window.__hits = bad; return bad.length; });
  // follow him: the ute is set down 20 m behind whenever he gets further than 30 m
  const seen = { wall: 0, far: 0, n: 0 }; let last = 1, snaps = 0; const t0 = Date.now();
  while (Date.now() - t0 < 600000) {
    await run(4);
    const r = await p.evaluate(() => { const c = __city, r = c.missions.roo, s = c.missions.debug().step, q = r.position, car = c.controllerManager.entities.car; const d = Math.hypot(car.position.x - q.x, car.position.z - q.z); const chase = !!c.missions.step?.roo?.chase; const sh = Math.sin(r.kangaroo.heading), ch = Math.cos(r.kangaroo.heading); if (r.blocked(q.x + ch, q.z - sh) || r.blocked(q.x - ch, q.z + sh)) window.__hits.push([Math.round(q.x), Math.round(q.z)]); if (chase && d > 30) { const h = r.kangaroo.heading; c.teleportTo(q.x - Math.sin(h) * 20 + Math.cos(h) * 3.5, q.z - Math.cos(h) * 20 - Math.sin(h) * 3.5, h); } return { s, chase, wall: r.blocked(q.x, q.z), off: r.offRoute(), x: Math.round(q.x), z: Math.round(q.z) }; });
    seen.n++; if (r.wall) seen.wall++; seen.far = Math.max(seen.far, r.off);
    if (r.s !== last) { log('step', r.s, r.x, r.z); last = r.s; }
    if (!r.chase) break;
    if (++snaps % 30 === 12) { await p.waitForTimeout(2500); await shot(`5-chase-behind-${snaps}`);
      await p.evaluate(() => { const c = __city.controllerManager.entities.car, cam = __city.cameraSystem; window.__hold = cam.update; cam.update = () => { const h = c.heading; cam.camera.position.set(c.position.x - Math.sin(h) * 9, c.position.y + 6, c.position.z - Math.cos(h) * 9); cam.camera.lookAt(c.position.x + Math.sin(h) * 10, c.position.y + 0.5, c.position.z + Math.cos(h) * 10); }; });
      await p.waitForTimeout(2000); await shot(`5h-chase-high-${snaps}`); await p.evaluate(() => { __city.cameraSystem.update = window.__hold; }); }
  }
  ok((await step()) === 5, `followed to the station (step ${await step()})`); ok(seen.wall === 0, `never inside a building (${seen.wall} of ${seen.n})`); log('flank overlaps', JSON.stringify(await p.evaluate(() => window.__hits.slice(0, 30)))); ok(seen.far < 16.5, `stayed by the street (${seen.far.toFixed(1)} m)`);
  await p.evaluate(() => { __city.selectMode('person'); });
  for (let i = 0; i < 200 && (await step()) === 5; i++) {
    await p.evaluate(() => { const c = __city, r = c.missions.roo, q = r.position, cm = c.controllerManager, me = cm.entities.person; const d = Math.hypot(me.position.x - q.x, me.position.z - q.z); if (d > 12 || d < 5) { const h = r.kangaroo.heading; me.position.set(q.x + Math.sin(h) * 8, cm.getGroundHeight(q.x, q.z, 'person'), q.z + Math.cos(h) * 8); } c.gameplay.heal?.(); const be = c.missions.beast; if (!be) return; const dx = q.x - me.position.x, dz = q.z - me.position.z, L = Math.hypot(dx, dz), o = me.position; const h = be.rayHit({ x: o.x, y: o.y + 1.45, z: o.z }, { x: dx / L, y: (q.y + 0.95 - o.y - 1.45) / L, z: dz / L }, 90); if (h) be.hit(); });
    if (i === 3) await shot('6-last-stand');
    await run(0.5); await p.waitForTimeout(100);
  }
  ok(await until(() => __city.missions.debug().step > 5, null, 30000), 'asleep'); await p.waitForTimeout(3500); await shot('7-ending'); await talkOut();
  ok(await until(() => __city.missions.debug().choice), 'the choice');
  await p.evaluate(() => __city.missions.choose(0)); ok(await until(() => !__city.missions.onJob, null, 150000), 'the end'); await talkOut();
  ok(await until((m) => __city.missions.money >= m + 2400, money0, 40000), 'paid');
  // Step on it, on a later plain drive (the first job's), at three sizes
  await p.evaluate(() => { __city.missions.start(0); }); await p.waitForTimeout(3000); await talkOut();
  const found = await p.evaluate(async () => { const m = __city.missions, n = m.missions[0].steps.length; for (let i = 0; i < n; i++) { m.debugGotoStep(i); await new Promise((r) => setTimeout(r, 400)); if (m.plainDrive) return i; } return -1; });
  ok(found >= 0, `a plain drive (step ${found})`);
  await p.evaluate(() => { __city.selectMode('car'); __city.teleportTo(4, -600, 0); }); await p.waitForTimeout(2000);
  await talkOut(); await p.evaluate((i) => { if (__city.missions.debug().step !== i) __city.missions.debugGotoStep(i); }, found); await p.waitForTimeout(1500); // (moving the player can finish the step)
  const fast = p.locator('.ad-bar .ad-btn', { hasText: 'Step on it' });
  ok(await fast.isVisible(), 'the Step on it button');
  for (const [w, h] of [[1280, 720], [844, 390], [390, 844]]) {
    await p.setViewportSize({ width: w, height: h }); await p.evaluate(() => document.body.classList.add('touch-enabled')); await p.waitForTimeout(1500); await shot(`8-buttons-${w}x${h}`);
  }
  await p.setViewportSize({ width: 1280, height: 720 });
  await fast.click(); await p.waitForTimeout(6000);
  const v = await p.evaluate(() => Math.abs(__city.controllerManager.entities.car.speed)); log('speed 6 s after Step on it', v.toFixed(1), 'm/s');
  await p.keyboard.down('KeyS'); // (held until the button is back: a short press can fall between two frames here)
  await p.locator('.ad-bar .ad-btn', { hasText: 'Auto drive' }).waitFor({ state: 'visible', timeout: 20000 }).catch(() => {}); await p.keyboard.up('KeyS');
  ok(await p.locator('.ad-bar .ad-btn', { hasText: 'Auto drive' }).waitFor({ state: 'visible', timeout: 20000 }).then(() => true, () => false), 'braking takes the wheel back');
  // the helipad: from the air and from the quay
  await p.evaluate(() => { __city.missions.fail?.('test'); const cam = __city.cameraSystem, hp = __city.helipad; __city.selectMode('person'); __city.teleportTo(hp.pad?.x ?? -1112, (hp.pad?.z ?? 440) - 16, 0); });
  const view = async (n, e, a) => { await p.evaluate(([e, a]) => { const cam = __city.cameraSystem; window.__hold ||= cam.update; cam.update = () => { cam.camera.position.set(...e); cam.camera.lookAt(...a); }; }, [e, a]); await p.waitForTimeout(2500); await shot(n); };
  const z = await p.evaluate(() => __city.controllerManager.entities.helicopter.position.z);
  await view('9-heli-air', [-1090, 75, z + 80], [-1130, 0, z - 5]); await view('9-heli-ground', [-1090, 4, z - 22], [-1140, 3, z + 4]);
  const clash = await p.evaluate(() => { const cm = __city.controllerManager, e = cm.entities.helicopter.position; const hit = []; for (let dx = -8; dx <= 8; dx += 2) for (let dz = -8; dz <= 8; dz += 2) for (const b of cm.nearColliders(e.x + dx, e.z + dz, 1)) if (e.x + dx > b.minX && e.x + dx < b.maxX && e.z + dz > b.minZ && e.z + dz < b.maxZ && (b.maxY ?? 99) > 1) hit.push(b.maxY); return { x: e.x, z: e.z, n: hit.length }; });
  ok(clash.n === 0, `nothing solid over the pad ${JSON.stringify(clash)}`);
  ok(!errs.length, `no page errors ${JSON.stringify([...new Set(errs)].slice(0, 5))}`); await b.close();
})().catch((e) => { console.log('FAIL', e.message.slice(0, 400)); process.exit(1); });
