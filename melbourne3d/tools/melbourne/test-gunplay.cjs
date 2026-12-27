// tools/melbourne/test-gunplay.cjs: the three gunplay mechanics ported from tranek/GASShooter (MIT): spread bloom grows with
// held fire and fades, a headshot does 1.5x, the shield soaks damage before health and regenerates after ~4 s. Serve the
// repository root (python3 -m http.server 8765; PORT= for another), then: node melbourne3d/tools/melbourne/test-gunplay.cjs
// (SHOT=path saves a screenshot of the HUD). The game's own update is stepped by hand in 0.05 s steps (software rendering).
const { chromium } = require('playwright');
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await (await b.newContext({ viewport: { width: 640, height: 400 }, deviceScaleFactor: 1 })).newPage();
  p.on('pageerror', (e) => { log('PAGEERROR', e.message.slice(0, 200)); process.exitCode = 1; });
  await p.goto('http://localhost:' + (process.env.PORT || 8765) + (process.env.PAGE || '/melbourne3d/index.html') + '?old&webgl&quality=low&nointro&nofilm&story', { timeout: 120000 });
  await p.waitForFunction(() => window.__city && __city.gameplay && __city.trafficSystem && __city.cast && __city.cast.ready, null, { timeout: 480000 }); await p.waitForTimeout(3000);
  const ok = (c, w) => { log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  const sim = (secs) => p.evaluate((secs) => { for (let t = 0; t < secs; t += 0.05) { __city.gameplay.update(0.05); __city.cast.posePlayer(0.05); } }, secs);
  const SPOT = { x: -240.68, z: -221 };
  await p.evaluate((SPOT) => {
    __city.gameplay.leaveCarNow();
    __city.teleportTo(SPOT.x, SPOT.z, 0);
    const e = __city.controllerManager.entities.person;
    e.position.x = SPOT.x; e.position.z = SPOT.z; e.heading = 0; e.speed = 0;
    __city.gameplay.health = 100;
  }, SPOT);
  await sim(2);

  // ---- (a) bloom: grows with held fire, fades when it stops, resets on a weapon switch -------------------------------
  await p.evaluate(() => { const gp = __city.gameplay; gp.combat.clear(); gp.selectSlot(3); });
  await sim(1);
  const s0 = await p.evaluate(() => __city.gameplay.state);
  ok(s0.weapon === 'm4' && s0.bloom === 0 && Math.abs(s0.spread - 0.007) < 1e-9, 'M4 at rest: base spread only (' + s0.spread + ')');
  const seen = await p.evaluate(() => {
    const gp = __city.gameplay, out = [];
    for (let i = 0; i < 40; i++) { gp.fire(); for (let t = 0; t < 0.11; t += 0.05) { gp.update(0.05); } out.push(gp.state.bloom); }
    return out;
  });
  const peak = Math.max(...seen);
  log('bloom while firing', seen.slice(0, 12).map((x) => x.toFixed(3)).join(' '), '... peak', peak);
  ok(seen[3] > seen[0] && peak > 0.012, 'bloom grows with held fire');
  ok(peak <= 0.02 + 1e-9, 'and is capped at the weapon max (0.02)');
  await sim(0.2);
  const mid = (await p.evaluate(() => __city.gameplay.state)).bloom;
  await sim(0.5);
  const after = (await p.evaluate(() => __city.gameplay.state)).bloom;
  ok(mid < peak && after === 0, 'bloom fades back to 0 after the trigger is released (' + peak.toFixed(3) + ' -> ' + mid.toFixed(3) + ' -> ' + after + ')');
  await p.evaluate(() => { const gp = __city.gameplay; for (let i = 0; i < 5; i++) { gp.fire(); gp.update(0.12); } });
  ok((await p.evaluate(() => __city.gameplay.state.bloom)) > 0, 'bloom built again');
  await p.evaluate(() => __city.gameplay.selectSlot(0));
  ok((await p.evaluate(() => __city.gameplay.state.bloom)) === 0, 'switching weapon resets the bloom');

  // ---- (b) headshot: x1.5 on the head, 1x on the body ----------------------------------------------------------------
  const shoot = (h) => p.evaluate(async ({ SPOT, h }) => {
    const gp = __city.gameplay, gm = gp.combat, e = __city.controllerManager.entities.person;
    gm.clear();
    e.position.x = SPOT.x; e.position.z = SPOT.z; e.heading = 0; e.speed = 0;
    const g = gm.spawn({ x: SPOT.x, z: SPOT.z + 8, weapon: 'pistol', hp: 5000, sight: 0.1 });
    gp.selectSlot(0);
    for (let t = 0; t < 1; t += 0.05) { gp.update(0.05); __city.cast.posePlayer(0.05); }
    // a shot from the hip goes straight ahead at 1.45 m or so: `h` moves the hostile's feet to put his chest or head there
    const hs0 = gp.state.headshots, hp0 = g.hp;
    const rnd = Math.random; Math.random = () => 0.5;
    g.y -= h;
    gp.gun.rest(); e.heading = 0;
    gp.fire();
    for (let t = 0; t < 0.3; t += 0.05) gp.update(0.05);
    Math.random = rnd;
    const r = { dmg: hp0 - g.hp, heads: gp.state.headshots - hs0, part: gp.state.lastShot && gp.state.lastShot.part };
    gm.clear();
    return r;
  }, { SPOT, h });
  const body = await shoot(-0.3), head = await shoot(0.17);
  log('body', JSON.stringify(body), 'head', JSON.stringify(head));
  ok(body.dmg === 34 && body.heads === 0, 'a body shot does the normal 34');
  ok(head.part === 'head' && head.dmg >= 5000 && head.heads === 1, 'a head shot kills outright (hp 5000 gone)');

  // ---- (c) shield: soaks damage first, regenerates ~4 s after the last hit ---------------------------------------
  await p.evaluate(() => { const gp = __city.gameplay; gp.combat.clear(); gp.health = 100; gp.shield = 50; });
  await sim(1);
  await p.evaluate(() => __city.gameplay.hurtPlayer(30, 0, 0));
  let st = await p.evaluate(() => __city.gameplay.state);
  ok((await p.evaluate(() => __city.gameplay.shield)) < 21 && st.hp === 100, 'a 30 hit is taken by the shield, health untouched (hp ' + st.hp + ')');
  await p.evaluate(() => __city.gameplay.hurtPlayer(40, 0, 0));
  st = await p.evaluate(() => ({ hp: __city.gameplay.state.hp, sh: __city.gameplay.shield }));
  ok(st.sh === 0 && st.hp === 80, 'a 40 hit empties the remaining 20 shield and 20 spills to health (hp ' + st.hp + ', shield ' + st.sh + ')');
  await sim(3);
  ok((await p.evaluate(() => __city.gameplay.shield)) === 0, 'no regeneration in the first 4 s');
  await sim(2);
  const regen1 = await p.evaluate(() => __city.gameplay.shield);
  ok(regen1 > 3 && regen1 < 20, 'then it regenerates (~10/s): ' + regen1.toFixed(1) + ' after 1 s of regen');
  await sim(6);
  ok((await p.evaluate(() => __city.gameplay.shield)) === 50, 'back to full (50)');
  await p.evaluate(() => { __city.gameplay.shield = 10; __city.gameplay.hurtPlayer(500, 0, 0); });
  await sim(6);
  const back = await p.evaluate(() => ({ dying: __city.gameplay.state.dying, hp: __city.gameplay.state.hp, sh: __city.gameplay.shield }));
  ok(!back.dying && back.hp === 100 && back.sh === 50, 'respawn refills the shield with health');

  if (process.env.SHOT) {
    await p.evaluate(() => { __city.gameplay.health = 70; __city.gameplay.shield = 50; __city.gameplay.hurtPlayer(15, 0, 0); });
    await sim(0.3);
    await p.screenshot({ path: process.env.SHOT });
  }
  await b.close();
})();
