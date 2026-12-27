// tools/melbourne/test-robbery.cjs: holding up the stores (js/holdup.js). Serve the repo root (python3 -m http.server 8765):
//   PORT=8765 node melbourne3d/tools/melbourne/test-robbery.cjs [folder for screenshots]
// Every store: the marker is clear of walls with a wall behind its shopfront, F starts it, the scene plays / skips, the bag
// is paid once, stars come, the cooldown holds. Also: grabbing early, the bat, a controller and touch, losing it when busted.
const { chromium } = require('playwright');
const DIR = process.argv[2] || null;
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await (await b.newContext({ viewport: { width: 720, height: 405 } })).newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
  const ok = (c, w) => { log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  await p.goto(`http://localhost:${process.env.PORT || 8765}/melbourne3d/index.html?old&webgl&quality=low&nogovern&nointro&nofilm`, { timeout: 200000 });
  await p.waitForFunction(() => window.__city && __city.shops && __city.wanted && __city.gameplay && __city.missions && document.elementFromPoint(360, 200)?.tagName === 'CANVAS', null, { timeout: 400000, polling: 1000 });
  await p.evaluate(() => { __city.selectMode('person'); __city.shops.update(0); });
  const ev = (f, a) => p.evaluate(f, a);
  const state = () => ev(() => __city.shops.holdup.state);
  const money = () => ev(() => __city.missions.money);
  const stars = () => ev(() => __city.wanted.stars);
  const step = (n, dt = 0.25) => ev(([n, dt]) => { for (let i = 0; i < n; i++) __city.shops.update(dt); }, [n, dt]); // (software rendering runs few frames: step by hand)
  const frames = (n = 3) => ev((n) => new Promise((res) => { let i = 0; const f = () => (++i >= n ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
  const shot = async (name) => { if (DIR) { await frames(3); await p.screenshot({ path: `${DIR}/${name}.png` }); } };
  const go = (id) => ev((id) => { const c = __city, cm = c.controllerManager, s = c.shops.shop(id); c.wanted.reset(); c.gameplay.leaveCarNow(); cm.placePerson(s.x, cm.getGroundHeight(s.x, s.z, 'person'), s.z, s.h + Math.PI); c.cameraSystem.resetForTeleport(); c.shops.update(0.02); }, id);
  const stores = await ev(() => __city.shops.list.filter((s) => s.kind === 'store').map((s) => s.id));
  ok(stores.length === 6, `6 stores ${stores}`);
  const enter = () => p.waitForFunction(() => { __city.shops.update(0.2); return __city.shops.holdup.state?.phase === 'scene'; }, null, { timeout: 90000, polling: 300 });

  let n = 0;
  for (const id of stores) {
    await go(id);
    const geo = await ev(async (id) => {
      const { polygonContains } = await import('./js/building-collision.js');
      const cm = __city.controllerManager, s = __city.shops.shop(id);
      const hit = (x, z) => (cm.nearColliders(x, z, 4) || []).some((c) => (c.minY ?? 0) - (c.groundY ?? 0) < 2 && x > c.minX && x < c.maxX && z > c.minZ && z < c.maxZ && (!c.polygon || polygonContains(c.polygon, x, z)));
      return { clear: !hit(s.x, s.z), wall: hit(s.door.x - Math.sin(s.h) * 0.35, s.door.z - Math.cos(s.h) * 0.35) };
    }, id);
    ok(geo.clear && geo.wall, `${id}: marker on open ground, shopfront against a building ${JSON.stringify(geo)}`);
    await frames(2);
    ok(await ev(() => [...document.querySelectorAll('.in-prompt')].some((e) => !e.hidden && /Hold up/.test(e.textContent))), `${id}: a prompt to hold it up`);
    await shot(`front-${id}`);
    const m0 = await money();
    await p.keyboard.press('KeyF');
    ok(!!(await state()), `${id}: F starts it`);
    await enter();
    ok(await ev(() => __city.shops.inside && __city.controllerManager.entities.person.position.y > 1500), `${id}: in the shop`);
    if (n === 0) {
      // the whole scene, played through, with a picture of each shot
      const seen = [];
      for (let k = 0; k < 5; k++) {
        await step(k === 0 ? 3 : 4);
        seen.push((await state()).beat); await shot(`scene${k}`);
        await ev((k) => { let i = 0; while (__city.shops.holdup.state?.phase === 'scene' && __city.shops.holdup.state.beat === k && i++ < 60) __city.shops.update(0.1); }, k);
      }
      ok((await state()).phase === 'till' && seen.join() === '0,1,2,3,4', `${id}: the scene plays through to the till (${seen})`);
    } else {
      await p.keyboard.press('Escape');
      ok((await state()).phase === 'till', `${id}: Esc skips the scene`);
    }
    await ev(() => { __city.shops.holdup.events = []; __city.shops.holdup.forceHold = true; });
    if (n === 0) { await step(16); await shot('till'); }
    await ev(() => { let i = 0; while (__city.shops.holdup.state?.phase === 'till' && i++ < 400) __city.shops.update(0.25); });
    const st = await state();
    ok(st?.phase === 'out' && st.loot === st.full, `${id}: the bag fills ($${st?.loot})`);
    await step(12);
    const gain = (await money()) - m0;
    ok(!(await state()) && gain === st.full, `${id}: paid $${gain} on the way out`);
    ok((await stars()) >= 2, `${id}: the police are called (${await stars()} stars)`);
    ok(await ev((id) => { const s = __city.shops.shop(id), c = __city.controllerManager.entities.person.position; return !__city.shops.inside && !document.body.classList.contains('cinematic') && !document.body.classList.contains('in-room') && Math.hypot(c.x - s.x, c.z - s.z) < 1 && c.y < 200; }, id), `${id}: back out on the footpath`);
    await ev(() => { __city.wanted.reset(); __city.shops.update(5); });
    await p.keyboard.press('KeyF'); await step(20);
    ok(!(await state()) && (await money()) === m0 + gain, `${id}: cooldown holds, paid once`);
    n++;
  }
  ok((await ev(() => __city.shops.holdup.tally.length)) === 6, 'tally: 6 of 6');
  ok(await ev(() => [...__city.map.blipSources].flatMap((f) => f() || []).filter((q) => /just robbed/.test(q.label || '')).length === 6), 'blips show recently robbed');

  const open = async (id) => { await ev((id) => { __city.shops.shop(id).cool = 0; }, id); await go(id); await p.keyboard.press('KeyF'); await enter(); await ev(() => { __city.shops.holdup.skip(); __city.shops.holdup.events = []; }); };
  // the bat, then grabbing early
  await open('servo_swan');
  await ev(() => { __city.shops.holdup.events = [{ at: 0.3, kind: 'bat' }]; __city.shops.holdup.forceHold = true; });
  await ev(() => { let i = 0; while (!__city.shops.holdup.state.bat && i++ < 100) __city.shops.update(0.25); });
  ok((await state()).bat, 'they pull a bat');
  await shot('bat');
  await p.keyboard.press('KeyE');
  ok(!(await state()).bat, 'shouting (E) makes them drop it');
  await step(4);
  let m0 = await money(); const part = await state();
  await p.keyboard.press('KeyF'); await step(12);
  const got = (await money()) - m0;
  ok(got >= part.loot && got > 0 && got <= part.loot + part.full * 0.2 && got < part.full, // (frames run between the reading and the key: the bag fills a little more)
     `grab and go early pays less ($${got} of $${part.full})`);
  // busted while it is hot
  const before = await money();
  await ev(() => __city.wanted.bust()); await step(1);
  ok((await money()) <= before - got && (await ev(() => __city.shops.holdup.hot)) === 0, 'busted: the takings are taken back (and the fine)');
  await p.keyboard.press('Escape');
  await p.waitForFunction(() => !document.body.classList.contains('cinematic'), null, { timeout: 90000, polling: 500 });
  // a controller and the touch buttons
  await ev(() => { window.__pad = { buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })), axes: [0, 0, 0, 0], connected: true, mapping: 'standard', index: 0, id: 't' }; navigator.getGamepads = () => [window.__pad]; });
  const press = (i, v) => ev(([i, v]) => { window.__pad.buttons[i] = { pressed: v, value: v ? 1 : 0 }; __city.shops.update(0.05); }, [i, v]);
  await ev(() => { __city.shops.shop('owl_errol').cool = 0; }); await go('owl_errol'); await step(1);
  await press(15, true); await press(15, false);
  ok(!!(await state()), 'controller: D-pad right starts it');
  await enter();
  await press(0, false); await press(0, true); await press(0, false);
  ok((await state()).phase === 'till', 'controller: A skips');
  await ev(() => { __city.shops.holdup.events = []; });
  await press(6, true); await step(10);
  ok((await state()).frac > 0.1, 'controller: LT holds the gun on them');
  await press(6, false);
  const f0 = (await state()).frac;
  await p.locator('[data-b="hold"]').dispatchEvent('pointerdown'); await step(6);
  ok((await state()).frac > f0, 'touch: the hold button fills the bag');
  await p.locator('[data-b="hold"]').dispatchEvent('pointerup');
  await shot('till-nohold');
  await p.locator('[data-b="grab"]').click(); await step(12);
  ok(!(await state()), 'touch: grab and go');
  ok(errs.length === 0, 'no page errors ' + JSON.stringify(errs.slice(0, 4)));
  await b.close();
})();
