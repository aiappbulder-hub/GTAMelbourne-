// tools/melbourne/test-pub.cjs: walk into Young & Jackson through the corner doors with the keys, buy a drink, look round, walk out; the
// walls are solid everywhere else; the room is thrown away when you leave. Serve the repo root; PORT=, Q=low|potato, OUT=/dir, TOUCH=1.
const { chromium } = require('playwright');
const OUT = process.env.OUT, T0 = Date.now(), log = (...a) => console.log(((Date.now() - T0) / 1000).toFixed(0) + 's', ...a);
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
  const touch = !!process.env.TOUCH, ctx = await b.newContext({ viewport: touch ? { width: 740, height: 360 } : { width: 480, height: 270 }, hasTouch: touch, isMobile: touch, serviceWorkers: 'block' }), p = await ctx.newPage(), errs = [];
  p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
  const ok = (c, w) => { log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  const until = (f, a, ms = 90000) => p.waitForFunction(f, a, { timeout: ms, polling: 100 }).then(() => true, () => false);
  const shot = (n) => (OUT ? p.screenshot({ path: `${OUT}/${n}.jpg`, type: 'jpeg', quality: 88, timeout: 60000 }).catch(() => {}) : null);
  const key = (code, down) => p.evaluate(([c, d]) => window.dispatchEvent(new KeyboardEvent(d ? 'keydown' : 'keyup', { code: c, key: c, bubbles: true })), [code, down]);
  await p.goto(`http://localhost:${process.env.PORT || 8765}/melbourne3d/index.html?old&webgl&quality=${process.env.Q || 'potato'}&nogovern&nointro`, { timeout: 200000 });
  ok(await until(() => window.__city?.pub && __city.missions && __city.gameplay, null, 200000), 'the game is up');
  await p.evaluate(() => { window.__fixedDt = 0.05; const c = __city; c.selectMode('person'); c.teleportTo(-17.4, 220, -Math.PI * 0.75); });
  ok(await until(() => __city.pub.ready), 'the room is built when you are near'); await p.waitForTimeout(500); await shot('t0-door');
  // straight in with the forward key
  await key('KeyW', true); ok(await until(() => __city.pub.inside && __city.pub.layout.st(__city.controllerManager.entities.person.position.x, __city.controllerManager.entities.person.position.z)[0] > 1), 'forward walks in through the corner doors'); await shot('t1-steps');
  const top = await until(() => { const P = __city.controllerManager.entities.person.position; return P.y > __city.pub.plan.Y + 0.7 && __city.pub.layout.st(P.x, P.z)[0] > 3.2; }); await key('KeyW', false); ok(top, 'and up the steps to the floor'); await shot('t2-in');
  ok(await p.evaluate(() => { const c = __city, cp = c.cameraSystem.camera.position, L = c.pub.layout; return L.inside(cp.x, cp.z) || L.st(cp.x, cp.z)[0] < 0.2; }), 'the camera is in the room or out in the street, not in a wall');
  // the bar
  await p.evaluate(() => { const c = __city, L = c.pub.layout; c.controllerManager.placePerson(-31.8, c.pub.plan.Y + 0.72, L.bar.edge + 0.55, Math.PI); c.gameplay.health = 60; });
  ok(await until(() => /pot|Lemon/.test(__city.pub.prompt)), 'a prompt at the bar'); const cash = await p.evaluate(() => __city.missions.money);
  if (touch) await p.tap('.in-prompt[data-pub]'); else { await key('KeyF', true); await key('KeyF', false); }
  await p.waitForTimeout(400); ok(await p.evaluate((m) => __city.missions.money === m - 7 && __city.gameplay.health >= 70 && __city.pub.drinks === 1, cash), 'a pot: $7 gone, a bit of health back'); await shot('t3-bar');
  // every wall, from outside and in: pushed at from 90 places, nobody gets through but at the door
  const leaks = await p.evaluate(() => { const c = __city, cm = c.controllerManager, L = c.pub.layout, pl = c.pub.plan, bad = []; cm.placePerson(-31, pl.Y + 0.72, 214.5, 0);
    const walk = (x, z, dx, dz, y) => { const q = { x, y, z }; for (let i = 0; i < 40; i++) { q.x += dx * 0.12; q.z += dz * 0.12; cm.resolveHorizontalCollision(q, 0.42); } return q; };
    for (let x = pl.x0 + 1; x < pl.x1 - 2.6; x += 0.7) { let q = walk(x, pl.z1 + 0.8, 0, -1, pl.Y); if (L.inside(q.x, q.z)) bad.push(['S', x]); q = walk(x, pl.z0 - 0.8, 0, 1, pl.Y + 1.3); if (L.inside(q.x, q.z)) bad.push(['N', x]); }
    for (let z = pl.z0 + 0.8; z < pl.z1 - 2.6; z += 0.7) { let q = walk(pl.x1 + 0.8, z, -1, 0, pl.Y + 0.6); if (L.inside(q.x, q.z)) bad.push(['E', z]); }
    for (let x = L.XL + 0.7; x < -23; x += 0.7) { const q = walk(x, 215.2, 0, 1, pl.Y + 0.72); if (!L.inside(q.x, q.z)) bad.push(['out', x]); } for (let z = 203; z < 214; z += 0.7) { const q = walk(-21, z, 1, 0, pl.Y + 1.2); if (!L.inside(q.x, q.z)) bad.push(['outE', z]); }
    return bad; });
  ok(!leaks.length, `solid everywhere else ${JSON.stringify(leaks.slice(0, 6))}`);
  // out again on foot
  await p.evaluate(() => { const c = __city; c.controllerManager.placePerson(-22.3, c.pub.plan.Y + 0.72, 215.1, Math.PI / 4); c.cameraSystem.resetForTeleport?.(); }); await p.waitForTimeout(700);
  await key('KeyW', true); ok(await until(() => { const P = __city.controllerManager.entities.person.position; return !__city.pub.inside && __city.pub.layout.st(P.x, P.z)[0] < -0.6; }), 'and out through the same doors'); await key('KeyW', false); await shot('t4-out');
  await p.evaluate(() => __city.teleportTo(200, 60, 0)); ok(await until(() => !__city.pub.ready), 'far off, the room is gone');
  ok(!errs.length, `no page errors ${errs.join(' | ')}`);
  await b.close();
})().catch((e) => { log('FAIL', e.message.slice(0, 300)); process.exit(1); });
