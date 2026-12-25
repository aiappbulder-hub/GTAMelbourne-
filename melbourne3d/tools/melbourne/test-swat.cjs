// tools/melbourne/test-swat.cjs: the police helicopter on a phone and the SWAT team (js/swat.js), plus freeway cars being
// shot. PART=1..4: 1 the helicopter at 3 stars on an emulated phone on Low, 2 four officers rope down, shoot back and are
// cleaned up, 3 freeway cars, 4 the team is gone when you die or turn kangaroo. Serve the repo root; PORT=8765, OUT=/dir for screenshots.
const { chromium, devices } = require('playwright');
const base = `http://localhost:${process.env.PORT || 8765}/melbourne3d/`, OUT = process.env.OUT, PART = +(process.env.PART || 1);
const t0 = Date.now(), log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s]`, ...a);
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const phone = { ...devices['Pixel 5'], viewport: { width: 780, height: 360 }, deviceScaleFactor: 1 };
  const ctx = await b.newContext(phone), p = await ctx.newPage(), errs = [];
  p.on('pageerror', (e) => errs.push((e.stack || e.message).slice(0, 500)));
  const ok = (c, w) => { log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  const until = (f, a, ms = 90000) => p.waitForFunction(f, a, { timeout: ms, polling: 100 }).then(() => true, () => false);
  const shot = (n) => (OUT ? p.screenshot({ path: `${OUT}/${n}.jpg`, type: 'jpeg', quality: 85, timeout: 60000 }).catch(() => {}) : null);
  const ev = (f, a) => p.evaluate(f, a);
  await p.goto(base + 'index.html?webgl&quality=low&nogovern&nointro&nofilm&police=1', { timeout: 200000 });
  ok(await until(() => window.__city?.gameplay && __city.wanted && __city.policeHeli && __city.swat, null, 300000), 'the game is up');
  await ev(async () => { window.__fixedDt = 0.05; __city.selectMode('person'); window.__q = await import('./js/quality.js'); });
  // on foot in open parkland-like ground, not to be hurt while we look
  const stand = () => ev(() => __city.teleportTo(-700, 4960, 0));
  // turn the camera to look at a point
  const lookAt = (which) => ev((which) => {
    const cm = __city.controllerManager, P = cm.entities.person.position, S = __city.swat.team.filter((g) => !g.dead);
    const t = which === 'team' && S.length ? S[0] : which === 'drop' && __city.swat.debug().drop ? __city.swat.debug().drop : __city.policeHeli.position;
    const yaw = Math.atan2(t.x - P.x, t.z - P.z);
    cm.entities.person.heading = yaw; cm.cameraYaw = yaw; __city.cameraSystem.initialized = false;
    return Math.hypot(t.x - P.x, t.z - P.z);
  }, which);
  const parts = {};
  // the team is gone when you die and as the kangaroo; a dead officer stays down
  parts[4] = async () => {
    await stand();
    await ev(() => { window.__keep = setInterval(() => { if (__city.wanted.stars < 5) __city.wanted.setStars(5); __city.gameplay.health = 100; }, 50); });
    const landed = () => until(() => __city.swat.team.length === 4 && __city.swat.team.every((g) => !g.rope), null, 240000);
    ok(await landed(), 'a team is down');
    await ev(() => { const g = window.__g = __city.swat.team[0]; __city.gameplay.combat.hurt(g, 500, g.x + 3, g.z); });
    ok(await ev(() => __g.dead), 'an officer can be killed');
    await ev(() => { clearInterval(__keep); const P = __city.controllerManager.entities.person.position; __city.gameplay.hurtPlayer(1e4, P.x + 2, P.z); });
    ok(await until(() => __city.gameplay.dead && !__city.swat.team.length && !__city.swat.debug().ropes, null, 30000), 'you die: the team is gone');
    ok(await until(() => !__city.gameplay.dead, null, 120000), 'you are back');
    await stand();
    await ev(() => { window.__keep = setInterval(() => { if (__city.wanted.stars < 5) __city.wanted.setStars(5); __city.gameplay.health = 100; }, 50); });
    ok(await landed(), 'wanted again: another team');
    await ev(() => __city.rooPlayer.begin());
    ok(await until(() => __city.gameplay.beast.active && !__city.swat.team.length && !__city.swat.dropping, null, 90000), 'as the kangaroo: no team');
    await p.waitForTimeout(8000);
    ok(await ev(() => !__city.swat.team.length && !__city.swat.dropping), 'and none comes');
    await ev(() => clearInterval(__keep));
  };
  parts[1] = async () => {
    const q = await ev(() => ({ q: __q.QUALITY, m: __q.IS_MOBILE }));
    ok(q.q === 'low' && q.m, 'an emulated phone on Low ' + JSON.stringify(q));
    await stand();
    await ev(() => { __city.wanted.alarm(3); window.__keep = setInterval(() => { if (__city.wanted.stars < 3) __city.wanted.alarm(3); }, 50); });
    ok(await until(() => __city.policeHeli.present), '3 stars: the helicopter comes');
    ok(await until(() => __city.policeHeli.debug().dist < 85, null, 120000), 'it circles over the player ' + JSON.stringify(await ev(() => __city.policeHeli.debug())));
    const n = await ev(() => { let n = 0; __city.policeHeli.root.traverse((o) => { if (o.isMesh) n++; }); return n; });
    ok(n <= 11, `few draw calls (${n} meshes)`);
    await until(() => __city.policeHeli.debug().alt < 30 && __city.policeHeli.debug().dist < 85, null, 30000);
    await lookAt('heli'); await p.waitForTimeout(1500); await lookAt('heli'); await p.waitForTimeout(700); await shot('heli-phone-low');
    const s = await ev(() => { const H = __city.policeHeli, h = H.position, was = H.hp; __city.gameplay.testShot([h.x + 14, h.y - 12, h.z], [h.x, h.y, h.z], 'm4'); return { was, now: H.hp }; });
    ok(s.now < s.was, 'it can be shot ' + JSON.stringify(s));
    await ev(() => clearInterval(__keep));
    await ev(() => __city.wanted.reset());
    ok(await until(() => !__city.policeHeli.present, null, 120000), 'stars gone: it leaves');
  };
  parts[2] = async () => {
    await stand();
    await ev(() => { window.__keep = setInterval(() => { if (__city.wanted.stars < 5) __city.wanted.setStars(5); }, 200); window.__dmg = 0; });
    ok(await until(() => __city.swat.debug().drop?.on, null, 240000), 'the helicopter comes down to hover ' + JSON.stringify(await ev(() => __city.swat.debug().drop)));
    ok(await until(() => __city.swat.team.length >= 2, null, 60000), 'officers on the ropes');
    await ev(() => { window.__fixedDt = 0.0125; });
    await lookAt('drop'); await p.waitForTimeout(600); await shot('swat-ropes');
    await ev(() => { window.__fixedDt = 0.05; });
    ok(await until(() => __city.swat.team.length === 4 && __city.swat.team.every((g) => !g.rope), null, 120000), 'four of them down');
    const d = await ev(() => __city.swat.debug());
    ok(d.team.every((g) => Math.abs(g.y - g.floor) < 0.2), 'on the ground ' + JSON.stringify(d.team.map((g) => [g.x, g.y, g.floor])));
    ok(await until(() => __city.swat.team.reduce((n, g) => n + g.shotsFired, 0) > 0, null, 120000), 'they shoot back');
    // up close
    await p.addStyleTag({ content: '.gp-hurt { display: none !important }' });
    await ev(() => document.querySelector('[data-time="midday"]')?.click());
    await ev(() => {
      const cm = __city.controllerManager, g = __city.swat.team.find((g) => !g.dead);
      const x = g.x + Math.sin(g.heading) * 3.2, z = g.z + Math.cos(g.heading) * 3.2;
      cm.placePerson(x, cm.getGroundHeight(x, z, 'person'), z, g.heading + Math.PI);
    });
    await lookAt('team'); await p.waitForTimeout(1200); await lookAt('team'); await p.waitForTimeout(500); await shot('swat-close');
    if (OUT) { // the same view, magnified on the nearest officer, for the kit
      await ev(() => {
        window.__zoom = setInterval(() => {
          const c = __city.cameraSystem.camera, P = __city.controllerManager.entities.person.position, W = innerWidth, H = innerHeight;
          const g = __city.swat.team.filter((g) => !g.dead).sort((a, b) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(b.x - P.x, b.z - P.z))[0];
          if (!g) return;
          c.clearViewOffset();
          const v = c.position.clone().set(g.x, g.y + 1.15, g.z).project(c);
          c.setViewOffset(W, H, ((v.x + 1) / 2) * W - W / 8, ((1 - v.y) / 2) * H - H / 8, W / 4, H / 4);
        }, 5);
      });
      await p.waitForTimeout(1500); await shot('swat-zoom');
      await ev(() => { clearInterval(__zoom); __city.cameraSystem.camera.clearViewOffset(); });
    }
    await ev(() => { clearInterval(__keep); __city.wanted.reset(); });
    await p.waitForTimeout(3000);
    const c = await ev(() => ({ team: __city.swat.team.length, inFight: __city.gameplay.combat.list.filter((g) => g.swat).length, ropes: __city.swat.debug().ropes, hover: !!__city.policeHeli.hover }));
    ok(!c.team && !c.inFight && !c.ropes && !c.hover, 'stars cleared: all gone ' + JSON.stringify(c));
  };
  parts[3] = async () => {
    await ev(() => {
      __city.controllerManager.entities.person.ghost = true;
      const l = __city.freeways.lanes.reduce((m, l) => (l.len > m.len ? l : m)), q = l.pts[l.pts.length >> 1];
      __city.teleportTo(q.x, q.z, 0);
    });
    ok(await until(() => __city.highwayTraffic.cars.filter((c) => c.placed && c.v > 5).length > 2, null, 120000), 'freeway traffic about');
    const R = await ev(async () => {
      const hw = __city.highwayTraffic, frame = () => new Promise((r) => requestAnimationFrame(r));
      for (let i = 0; i < 3; i++) await frame();
      const list = hw.cars.filter((c) => c.placed && c.v > 5 && !c.wreck && c.y > -0.5);
      const shoot = (v, x, y, z) => { const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw), at = [v.x + fz * x + fx * z, v.y + y, v.z - fx * x + fz * z]; return __city.gameplay.testShot([at[0] + fz * 3, at[1] + 0.15, at[2] - fx * 3], at, 'pistol'); };
      const [a, b] = list;
      if (!b) return { n: list.length, all: hw.cars.length, placed: hw.cars.filter((c) => c.placed).length };
      const tyre = shoot(a, 0.9, 0.35, 1.35), body = shoot(b, 0.9, 0.8, -0.8);
      return { n: list.length, tyre: tyre.kind, flat: !!a.flat, spun: !!a.wreck, body: body.kind, dmg: b.shotDmg };
    });
    ok(R.tyre === 'hwy' && R.flat && R.spun, 'a freeway car\'s tyre bursts and it spins out ' + JSON.stringify(R));
    ok(R.body === 'hwy' && R.dmg > 0, 'its body takes damage');
  };
  await parts[PART]();
  ok(!errs.length, 'no page errors ' + errs.slice(0, 3).join(' | '));
  await b.close();
})().catch((e) => { console.error('ERR', e.stack.slice(0, 800)); process.exit(1); });
