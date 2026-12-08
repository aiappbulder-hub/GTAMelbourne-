// tools/melbourne/test-rival.cjs: the rival (js/rival.js). Serve the repo root on port 8765 (or preload
// tools/melbourne/disk-hook.cjs), then: node tools/melbourne/test-rival.cjs
//  1. driving east along Bourke St, spawnNow() brings Snake in behind on the route; he closes in while the player drives,
//     with a red blip on the minimap and his engine among the city's motors; an overtake never puts him off the road
//  2. a drive-by: he pulls level, warns (DRIVE-BY on the HUD), fires three low-damage shots, and drops back to tailing
//  3. the player stops: he pulls up and gets out of his right-hand door with a gun, in black (a gunman in js/combat.js);
//     the player drives off while he's by his car: he gets back in and the hunt goes on
//  4. he is shot down: the reward is paid and he is gone; his per-frame cost is measured
//  5. on foot on the footpath: he stays on the road, pulls up and comes on foot
// The game's own loop is kept off him (his update is stepped here at 20 Hz), so every step is deterministic.
const { chromium } = require('playwright');
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: 360, height: 230 } });
  await ctx.addInitScript(() => {
    if (!sessionStorage.getItem('s')) {
      sessionStorage.setItem('s', '1');
      localStorage.clear();
      localStorage.setItem('gta-melbourne3d-save-v2', JSON.stringify({ version: 2, story: 2, money: 5000, progress: 3, flags: {} }));
    }
  });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message.slice(0, 80) + ' @ ' + (e.stack || '').split('\n').slice(1, 4).join(' | ')));
  await p.goto('http://localhost:' + (process.env.PORT || 8765) + '/melbourne3d/index.html?webgl&quality=low&nointro&nofilm&story&police=0', { timeout: 120000 });
  await p.waitForFunction(() => window.__city && __city.rival && __city.gameplay, null, { timeout: 480000 }); await p.waitForTimeout(3000);
  const ok = (c, w) => { log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  await p.evaluate(() => { document.querySelector('[data-mode="car"]').click(); });
  await p.waitForTimeout(2000);
  await p.evaluate(() => __city.teleportTo(-700, -219, Math.PI / 2));
  await p.waitForTimeout(15000);
  await p.evaluate(() => { const R = __city.rival; R._u = R.update; R.update = () => {}; window.__z = -219; });
  // move the player east at `speed` m/s for `secs` seconds (20 Hz steps of the rival only), recording his distance;
  // `until` stops early; the checks along the way: any time he's swung out, is he on the road?
  const drive = (secs, speed, until = null) => p.evaluate(({ secs, speed, until }) => {
    const R = __city.rival, e = __city.controllerManager.getActiveEntity(), ds = [], net = __city.trafficSystem.network;
    let maxLat = 0, offRoad = 0, onPath = 0, hud = 0;
    const shots0 = R.debug().driveBys;
    for (let i = 0; i < secs * 20; i++) {
      e.position.x += speed * 0.05; e.position.z = window.__z; e.heading = Math.PI / 2; e.speed = speed;
      R._u(0.05);
      const d = R.debug();
      if (i % 20 === 19) ds.push(d.dist);
      if (d.drive?.lat > maxLat) maxLat = d.drive.lat;
      if (d.pos && d.drive?.lat > 0.3 && !d.parked && !net.isRoadClear(d.pos[0], d.pos[1], 0)) offRoad++;
      if (d.pos && net.onSidewalk(d.pos[0], d.pos[1])) onPath++;
      if (document.querySelector('.gm-rival.warn')) hud++;
      if (until === 'fight' && d.phase === 'fight') break;
      if (until === 'hunt' && d.phase === 'hunt') break;
      if (until === 'shots' && d.driveBys >= shots0 + 3 && !d.driveBy) break;
    }
    return { ds, d: R.debug(), maxLat, offRoad, onPath, hud };
  }, { secs, speed, until });
  const loaded = () => p.waitForFunction(() => { __city.rival._u(0.016); return !!__city.rival.debug().drive; }, null, { timeout: 120000, polling: 500 });

  await drive(12, 14); // a route to follow
  const spawned = await p.evaluate(() => __city.rival.spawnNow());
  ok(spawned, 'spawnNow brings Snake in on the route behind');
  await loaded(); // his car's model
  const r1 = await drive(25, 9);
  log('hunt', JSON.stringify(r1).slice(0, 700));
  const start = r1.ds.find((d) => d != null), least = Math.min(...r1.ds.filter((d) => d != null));
  ok(r1.d.phase === 'hunt' || r1.d.phase === 'fight', `he is after the player (${r1.d.phase})`);
  ok(least < start - 40 || least < 30, `he closes in: from ${start} m to ${least} m`);
  ok(r1.d.blip && Math.hypot(r1.d.blip[0] - r1.d.pos[0], r1.d.blip[1] - r1.d.pos[1]) < 1, 'a minimap blip on him ' + JSON.stringify(r1.d.blip));
  const icons = await p.evaluate(() => __city.map.extraIcons.filter((i) => i.kind === 'blip' && i.on).length);
  ok(icons === 1, 'the blip is in the map\'s icons');
  const motor = await p.evaluate(() => __city.audio.sources.extraMotors.some((m) => m.on));
  ok(motor && r1.d.motor, 'his engine is among the motors');
  ok(r1.offRoad === 0, `swung out ${r1.maxLat} m at most, never off the road (${r1.offRoad} off-road steps)`);

  // the drive-by
  if (r1.d.phase === 'hunt') {
    const hp0 = await p.evaluate(() => __city.gameplay.state.hp);
    await p.evaluate(() => __city.rival.driveByNow());
    const r2 = await drive(30, 12, 'shots');
    const hp1 = await p.evaluate(() => __city.gameplay.state.hp);
    log('drive-by', JSON.stringify({ d: r2.d, hud: r2.hud, offRoad: r2.offRoad, hp0, hp1 }).slice(0, 700));
    ok(r2.d.driveBys >= r1.d.driveBys + 3 && r2.hud > 10, `a drive-by: warned for ${r2.hud} steps, ${r2.d.driveBys} shots`);
    ok(hp0 - hp1 <= 15.01, `low damage: ${(hp0 - hp1).toFixed(1)} hp lost to it`);
    ok(r2.d.role === 'tail' && r2.d.phase === 'hunt', `back to tailing (${r2.d.role})`);
    const r2b = await drive(6, 12);
    ok(r2b.d.dist < 40 && r2b.ds.every((d) => d < 60), 'tailing again close after it (no turning back): ' + r2b.ds.join(','));
  } else ok(false, 'drive-by not tried: he is not hunting');

  // stop: he pulls up and gets out
  const r3 = await drive(12, 0, 'fight');
  log('stopped', JSON.stringify(r3.d));
  ok(r3.d.phase === 'fight' && r3.d.gunman && !r3.d.gunman.dead, 'stopped: he gets out with a gun');
  if (r3.d.gunman) {
    const side = await p.evaluate(() => { const R = __city.rival.debug(), g = R.gunman, car = R.pos, h = Math.PI / 2; return (g.x - car[0]) * -Math.cos(h) + (g.z - car[1]) * Math.sin(h); });
    ok(side > 1, `out of the right-hand (driver's) door: ${side.toFixed(2)} m to the right`);
    ok(r3.d.gunman.model === 'Business_Male_02', 'in his black suit: ' + r3.d.gunman.model);
  }
  // drive off while he's by his car: back in, the hunt goes on
  const r4 = await drive(8, 12, 'hunt');
  ok(r4.d.phase === 'hunt' && !r4.d.gunman, `drove off: he's back in his car (${r4.d.phase})`);
  const r5 = await drive(30, 0, 'fight');
  ok(r5.d.phase === 'fight', 'stopped again: out again');
  // his cost a frame (the game's frame time with him about, rendering included, for scale)
  const ft = await p.evaluate(() => new Promise((res) => { const t = []; let last = performance.now(); const f = () => { const n = performance.now(); t.push(n - last); last = n; if (t.length < 40) requestAnimationFrame(f); else res(t.slice(5).reduce((a, c) => a + c, 0) / 35); }; requestAnimationFrame(f); }));
  const cost = await p.evaluate(() => { const R = __city.rival, t0 = performance.now(); for (let i = 0; i < 400; i++) R._u(0.0005); return (performance.now() - t0) / 400; });
  log('frame ms (software renderer)', ft.toFixed(1), '| rival update ms (fight)', cost.toFixed(4));
  ok(cost < 0.1, `his update costs ${cost.toFixed(4)} ms a frame in the fight`);
  // shoot him down
  const r6 = await p.evaluate(() => {
    const R = __city.rival, C = __city.gameplay.combat, before = __city.missions?.money ?? null;
    const g = C.list.find((q) => !q.dead && q.model === 'Business_Male_02');
    if (g) C.hurt(g, 999, g.x + 5, g.z);
    for (let i = 0; i < 10; i++) R._u(0.05);
    return { phase: R.phase, before, after: __city.missions?.money ?? null, blip: R.debug().blip };
  });
  log('shot', JSON.stringify(r6));
  ok(r6.phase === 'after' && (r6.before == null || r6.after - r6.before === 400), 'shot down: $400 paid, he is done');
  ok(!r6.blip, 'his blip is off');

  // on foot: down the middle of the road for a route, then onto the footpath
  await p.evaluate(() => { document.querySelector('[data-mode="person"]').click(); });
  await p.waitForTimeout(3000);
  await p.evaluate(() => __city.teleportTo(-700, -219, Math.PI / 2));
  await p.waitForTimeout(5000);
  await drive(36, 5);
  const s2 = await p.evaluate(() => __city.rival.spawnNow());
  ok(s2, 'on foot: spawnNow brings him in on the road behind');
  await loaded();
  const path = await p.evaluate(() => { const n = __city.trafficSystem.network, e = __city.controllerManager.getActiveEntity(); for (let dz = 0; dz < 20; dz += 0.5) for (const s of [1, -1]) if (n.onSidewalk(e.position.x, e.position.z + s * dz)) return s * (dz + 1.5); return null; });
  await p.evaluate((o) => { window.__z += o; }, path);
  const hunt = await p.evaluate(() => { const t0 = performance.now(); for (let i = 0; i < 200; i++) __city.rival._u(0.0005); return (performance.now() - t0) / 200; });
  log('rival update ms (hunt)', hunt.toFixed(4));
  ok(hunt < 0.1, `his update costs ${hunt.toFixed(4)} ms a frame on the hunt`);
  const r7 = await drive(60, 1.4, 'fight');
  log('on foot', JSON.stringify({ path, d: r7.d, onPath: r7.onPath }).slice(0, 600));
  ok(r7.d.phase === 'fight', `on foot: he pulls up and gets out (${r7.d.phase})`);
  ok(r7.onPath === 0, `his car never on the footpath (${r7.onPath} steps)`);
  ok(errs.length === 0, 'no page errors ' + JSON.stringify(errs.slice(0, 3)));
  await b.close();
})().catch((e) => { console.error('ERR', e.message.slice(0, 400)); process.exit(1); });
