// tools/melbourne/test-shops.cjs: shops and money (js/shops.js). Serve the repo root (python3 -m http.server 8765), then:
//   node melbourne3d/tools/melbourne/test-shops.cjs [screenshot.png]
// Teleports to each shop and exercises rob / buy / chop / respray through window.__city.shops, checking cash and stars.
const { chromium } = require('playwright');
const SHOT = process.argv[2] || null;
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: 960, height: 600 }, deviceScaleFactor: 1 });
  await ctx.addInitScript(() => {
    if (!sessionStorage.getItem('s')) { sessionStorage.setItem('s', '1'); localStorage.clear(); localStorage.setItem('gta-melbourne3d-save-v2', JSON.stringify({ version: 2, story: 2, money: 1000, progress: 3, flags: {} })); }
  });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
  const ok = (c, w) => { log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  await p.goto(`http://localhost:${process.env.PORT || 8765}/melbourne3d/index.html?webgl&quality=low&nointro&nofilm&story&police=1`, { timeout: 120000 });
  await p.waitForFunction(() => window.__city && __city.shops && __city.wanted && __city.gameplay && __city.missions, null, { timeout: 480000 });
  await p.waitForTimeout(3000);
  const money = () => p.evaluate(() => __city.missions.money);
  const stars = () => p.evaluate(() => __city.wanted.stars);
  const foot = (x, z, h = 0) => p.evaluate(([x, z, h]) => { const cm = __city.controllerManager; __city.gameplay.leaveCarNow(); cm.placePerson(x, cm.getGroundHeight(x, z, 'person'), z, h); __city.cameraSystem.resetForTeleport(); }, [x, z, h]);
  const shop = (id) => p.evaluate((id) => { const s = __city.shops.shop(id); return { x: s.x, z: s.z, cx: s.cx, cz: s.cz, r: s.r }; }, id);
  await p.evaluate(() => document.querySelector('[data-mode="person"]')?.click());
  ok(await p.evaluate(() => __city.shops.list.length >= 6 && __city.shops.list.filter((s) => s.kind === 'store').length >= 4), 'shop table has 4+ stores and the other three shops');
  ok(await p.evaluate(() => __city.map.blipSources && [...__city.map.blipSources].some((f) => f().some((b) => b.label && /Night Owl/.test(b.label)))), 'the shops are blips on the map');

  // --- a store: aim a gun at the clerk, the bag fills, cash drops, the alarm raises stars, then a cooldown ---
  const st = await shop('owl_lygon');
  await foot(st.cx - 1.5, st.cz, 0);
  await p.waitForTimeout(2500);
  await p.evaluate(() => { __city.wanted.reset(); });
  let m0 = await money();
  ok((await stars()) === 0, 'no stars before the robbery');
  await p.evaluate(() => { __city.shops.forceAim = true; });
  const step = (n, dt) => p.evaluate(([n, dt]) => { for (let i = 0; i < n; i++) __city.shops.update(dt); }, [n, dt]); // (software rendering runs few frames: step the shop logic by hand too)
  await p.waitForFunction(() => __city.shops.shop('owl_lygon').prog > 0.05, null, { timeout: 60000, polling: 200 });
  await step(2, 0.5);
  ok((await stars()) >= 2, `the silent alarm raised the stars (${await stars()})`);
  if (SHOT) { await p.waitForTimeout(500); await p.screenshot({ path: SHOT }); }
  await step(12, 0.5);
  ok(await p.evaluate(() => __city.shops.shop('owl_lygon').cool > 0), 'the bag filled');
  const gain = (await money()) - m0;
  ok(gain >= 300 && gain <= 1200, `the till paid $${gain}`);
  const m1 = await money();
  await p.waitForTimeout(1500);
  ok((await money()) === m1, 'no second payout during the cooldown');
  await p.evaluate(() => { __city.shops.forceAim = false; });
  // not aiming: nothing
  const other = await shop('servo_swan');
  await foot(other.cx - 1.5, other.cz, 0); await p.waitForTimeout(2000);
  ok((await p.evaluate(() => __city.shops.shop('servo_swan').prog)) === 0, 'standing in a store without aiming a gun robs nothing');

  // --- gun shop ---
  const g = await shop('gunshop');
  await foot(g.x + 1, g.z, 0); await p.waitForTimeout(2000);
  await p.keyboard.press('KeyF');
  ok((await p.evaluate(() => __city.shops.debug().panel)) === 'gunshop', 'F in the gun shop marker opens the panel');
  await p.evaluate(() => __city.gameplay.fire && 0);
  const gm = await money();
  await p.keyboard.press('Digit2'); // the uzi
  await p.waitForTimeout(500);
  const price = await p.evaluate(() => __city.shops.stock[1].price);
  ok((await money()) === gm - price, `buying the ${await p.evaluate(() => __city.shops.stock[1].w.name)} cost $${price}`);
  await p.evaluate(() => __city.missions.addMoney(-(__city.missions.money)));
  await p.keyboard.press('Digit5');
  ok((await money()) === 0, 'cannot buy without the cash (money unchanged)');
  await p.keyboard.press('Escape');
  ok((await p.evaluate(() => __city.shops.debug().panel)) === null, 'Esc closes the panel');
  ok(await p.evaluate(() => __city.shops.stock.every((i) => !!__city.gameplay.state && ['pistol', 'uzi', 'shotgun', 'm4', 'rocket'].includes(i.id))), 'only existing weapons are stocked');

  // --- chop shop: a real car driven in ---
  await p.evaluate(() => __city.missions.addMoney(2000));
  const ch = await shop('chop');
  await foot(ch.x + 6, ch.z, 0);
  await p.waitForTimeout(1500);
  await p.evaluate(() => __city.gameplay.summon('clubbie'));
  await p.waitForTimeout(2500);
  await p.evaluate(() => __city.gameplay.tryEnter());
  await p.waitForFunction(() => __city.controllerManager.activeMode === 'car', null, { timeout: 40000, polling: 300 });
  await p.evaluate(([x, z]) => { __city.controllerManager.teleportActiveTo(x, z, 0); }, [ch.x, ch.z]);
  m0 = await money();
  const expect = await p.evaluate(() => __city.shops.chopPay(__city.gameplay.carInfo()));
  await step(6, 0.5);
  await p.waitForFunction(() => __city.controllerManager.activeMode === 'person', null, { timeout: 30000, polling: 300 });
  const got = (await money()) - m0;
  ok(got === expect && got >= 150, `the chop shop took the car and paid $${got} (value-scaled)`);
  const pay = await p.evaluate(() => ({ taxi: __city.shops.chopPay({ id: 'taxi' }), suv: __city.shops.chopPay({ id: 'skyline-centenario' }), hatch: __city.shops.chopPay({ id: 'skyline-zhiguli' }) }));
  ok(pay.suv > pay.taxi && pay.taxi > pay.hatch, `pay scales with value ${JSON.stringify(pay)}`);
  await p.evaluate(() => __city.wanted.reset());
  m0 = await money();
  const police = await p.evaluate(() => __city.shops.chop({ isPolice: true, bodyType: 'sedan' }, false));
  ok(police === 150 && (await money()) === m0 + 150 && (await stars()) >= 2, `a police car is scrap ($${police}) and raises stars (${await stars()})`);

  // --- respray: drive in with stars ---
  await p.evaluate(() => { __city.wanted.reset(); });
  const sp = await shop('spray');
  await foot(sp.x + 6, sp.z, 0);
  await p.waitForTimeout(1500);
  await p.evaluate(() => __city.gameplay.summon('clubbie'));
  await p.waitForTimeout(2500);
  await p.evaluate(() => __city.gameplay.tryEnter());
  await p.waitForFunction(() => __city.controllerManager.activeMode === 'car', null, { timeout: 40000, polling: 300 });
  await p.evaluate(([x, z]) => { __city.controllerManager.teleportActiveTo(x, z, 0); __city.wanted.alarm(3); __city.wanted.units.length = 0; }, [sp.x, sp.z]);
  ok((await stars()) >= 3, 'three stars before the respray');
  m0 = await money();
  const sprice = await p.evaluate(() => __city.shops.sprayPrice());
  ok(sprice >= 100 && sprice <= 500, `respray price $${sprice}`);
  await step(1, 0.1); await step(10, 0.5);
  await p.waitForFunction(() => __city.wanted.stars === 0, null, { timeout: 30000, polling: 300 });
  ok((await money()) === m0 - sprice, 'respray charged the price and cleared the stars');
  ok(await p.evaluate(() => __city.gameplay.carInfo() !== null), 'still in the car after the respray');
  ok(errs.length === 0, 'no page errors ' + JSON.stringify(errs.slice(0, 3)));
  await b.close();
})();
