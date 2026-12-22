// tools/melbourne/test-scratch-aim.cjs: the left button shoots, and held brings the sights up; the player scratches when standing about.
// Serve the repo root on 8765. PART=aim|scratch. OUT=/dir: screenshots.
const { chromium } = require('playwright'); const OUT = process.env.OUT || '/tmp', PART = process.env.PART || '';
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 720, height: 405 } }); const errs = []; p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
  const ok = (c, w) => { console.log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  await p.goto(`http://localhost:${process.env.PORT || 8765}/melbourne3d/index.html?webgl&quality=low&nogovern&nointro&nofilm&nopolice`);
  await p.waitForFunction(() => window.__city && __city.gameplay && __city.cast?.ready && document.elementFromPoint(360, 200)?.tagName === 'CANVAS', null, { timeout: 240000 });
  await p.evaluate(() => { __city.selectMode('person'); __city.teleportTo(-520, 6, 0); }); await p.waitForTimeout(3000);
  const st = () => p.evaluate(() => { const g = __city.gameplay.state; return { ads: !!g.aimHeld, mouse: g.mouse, yaw: g.aimYaw, shots: g.shots ?? null, ammo: JSON.stringify(g.ammo ?? g.mag ?? null), scoped: g.scoped, fov: +__city.cameraSystem.camera.fov.toFixed(0) }; });
  if (!PART || PART === 'aim') {
    await p.evaluate(() => __city.gameplay.selectSlot(1)); await p.waitForTimeout(800);
    await p.mouse.move(360, 230); const s0 = await st();
    await p.mouse.down(); await p.waitForTimeout(1500); const s1 = await st(); console.log(JSON.stringify([s0, s1]));
    ok(s1.ads, 'the first click, held, aims'); ok(s1.ammo === s0.ammo, 'and does not shoot');
    for (let k = 1; k < 5; k++) { await p.evaluate(() => window.dispatchEvent(new MouseEvent('mousemove', { movementX: 25, movementY: 0 }))); await p.waitForTimeout(400); } const s2 = await st(); ok(Math.abs(s2.yaw - s1.yaw) > 0.01, 'the mouse turns the aim with the button down ' + JSON.stringify([s1.yaw, s2])); await p.screenshot({ path: OUT + '/left-aim.jpg', type: 'jpeg', timeout: 60000 });
    await p.mouse.up(); await p.waitForTimeout(1000); ok(!(await st()).ads, 'let go: the sights go down');
    await p.mouse.down(); await p.waitForTimeout(1500); const s3 = await st(); ok(s3.ads && s3.ammo !== s0.ammo, 'the next one shoots and, held, aims ' + JSON.stringify(s3)); await p.mouse.up();
    await p.evaluate(() => __city.gameplay.selectSlot(4)); await p.waitForTimeout(1500); await p.mouse.down(); await p.waitForFunction(() => __city.gameplay.state.scoped, null, { timeout: 20000 }).catch(() => {}); const s4 = await st(); ok(s4.ads && s4.scoped, 'the sniper rifle looks through its scope ' + JSON.stringify(s4)); await p.mouse.up();
  }
  if (!PART || PART === 'scratch') {
    await p.evaluate(() => { const c = __city; window.__cast = c.cast; });
    ok(await p.waitForFunction(() => __city.cast.itch(), null, { timeout: 60000, polling: 50 }).then(() => true, () => false), 'standing about, a scratch comes by itself');
    for (let i = 0; i < 3; i++) {
      await p.evaluate((i) => { const c = __city, P = c.controllerManager.entities.person, cam = c.cameraSystem.camera; window.__hold = c.cast.itchHold(1.4, i); const h = P.heading + [Math.PI * 0.8, Math.PI * 0.75, 0.35][i]; window.__cam = [P.position.x + Math.sin(h) * 2.4, P.position.y + 1.3, P.position.z + Math.cos(h) * 2.4]; window.__at = [P.position.x, P.position.y + 1.1, P.position.z]; const u = c.cameraSystem.update; if (!window.__u) { window.__u = u; c.cameraSystem.update = function (...a) { const r = u.apply(this, a); if (window.__cam) { cam.position.set(...window.__cam); cam.lookAt(...window.__at); cam.updateMatrixWorld(); } return r; }; } }, i);
      await p.waitForTimeout(2500); ok(await p.evaluate((i) => __city.cast.itch()?.spot === i, i), 'scratching: ' + ['the backside', 'the head', 'the belly'][i]); await p.screenshot({ path: `${OUT}/itch-${i}.jpg`, type: 'jpeg', timeout: 60000 }); await p.evaluate(() => __city.cast.itchHold(null));
    }
  }
  ok(!errs.length, 'no page errors ' + JSON.stringify(errs.slice(0, 2))); await b.close();
})().catch((e) => { console.error('ERR', e.message.slice(0, 400)); process.exit(1); });
