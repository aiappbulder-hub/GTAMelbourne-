// tools/melbourne/test-kangaroo-player.cjs: the kangaroo Easter egg (js/kangaroo-player.js): the roll, the change, moving, jumping,
// kicking, buildings, the rangers and their darts, and changing back. Serve the repo root; PORT=, OUT=/dir for screenshots.
const { chromium } = require('playwright');
const OUT = process.env.OUT || '/tmp', log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--js-flags=--max-old-space-size=3500', '--disable-dev-shm-usage'] });
  const ctx = await b.newContext({ viewport: { width: 640, height: 360 }, hasTouch: true });
  await ctx.addInitScript(() => Object.defineProperty(window, 'speechSynthesis', { value: undefined }));
  const p = await ctx.newPage(), errs = [];
  p.on('pageerror', (e) => errs.push(e.message.slice(0, 200))); p.on('console', (m) => { if (/kangaroo-player|could not load|\[kangaroo\]/.test(m.text())) errs.push(m.text().slice(0, 160)); });
  const ok = (c, w) => { log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  await p.goto(`http://localhost:${process.env.PORT || 8765}/melbourne3d/index.html?webgl&quality=low&nogovern&nointro&nofilm&freeroam`, { timeout: 300000 });
  await p.waitForFunction(() => window.__city?.rooPlayer && __city.knockdown && __city.cast?.ready, null, { timeout: 420000, polling: 500 });
  log('loaded');
  await p.evaluate(() => { window.__fixedDt = 0.05; });
  const until = (f, a, ms = 180000) => p.waitForFunction(f, a, { timeout: ms, polling: 200 }).then(() => true, () => false);
  const frames = (n) => p.evaluate((n) => new Promise((done) => { let i = 0; const go = () => (++i > n ? done() : requestAnimationFrame(go)); go(); }), n);
  const shot = (n) => p.screenshot({ path: `${OUT}/${n}.jpg`, type: 'jpeg', quality: 85, timeout: 120000 }).catch(() => log('no shot', n));
  const at = (x, z, h) => p.evaluate(([x, z, h]) => __city.teleportTo(x, z, h), [x, z, h]);
  const R = () => p.evaluate(() => { const r = __city.rooPlayer, q = __city.controllerManager.entities.person.position; return { active: r.active, phase: r.phase, darts: r.darts, speed: r.speed, air: r.air, x: q.x, y: q.y, z: q.z, rangers: r.rangers.length }; });
  const book = () => p.evaluate(() => ({ money: __city.missions.money, progress: __city.missions.progress, stars: __city.wanted?.stars || 0 }));
  await p.evaluate(() => { localStorage.removeItem('gm-roll-hint'); __city.selectMode('person'); });
  await at(13, 264, Math.PI); await frames(30);
  ok(await p.evaluate(() => !__city.rooPlayer.roll?.visible && !__city.rooPlayer.offer()), 'no roll before Big Kev');
  // finish Z1 the way the save does
  await p.evaluate(() => { const m = __city.missions, i = m.missions.findIndex((x) => x.id === 'Z1'); m.start(i); });
  await until(() => __city.missions.onJob);
  await p.evaluate(() => { const m = __city.missions; m.skipCut(); m.debugGotoStep(m.steps.length - 1); });
  await until(() => { const m = __city.missions; m.skipCut(); if (m.debug().choice) m.choose(0); else m.nextCutLine(); return !m.onJob; }, null, 240000);
  ok(await p.evaluate(() => __city.missions.openState(__city.missions.missions.findIndex((x) => x.id === 'Z1')) === 'done'), 'Big Kev done');
  await p.evaluate(() => __city.selectMode('person')); await at(13, 264.5, Math.PI);
  ok(await until(() => __city.rooPlayer.roll?.visible && document.querySelector('.gp-prompt')?.textContent.includes('bread roll')), 'the roll and its prompt');
  await at(14.6, 264, Math.PI); await until(() => !document.body.textContent.includes('MISSION PASSED'), null, 60000); await until(() => __city.rooPlayer.offer()); await frames(20); await shot('1-roll');
  const before = await book();
  await p.keyboard.press('KeyF');
  ok(await until(() => __city.rooPlayer.active), 'F eats it: a kangaroo'); await frames(5); await shot('2-change');
  await frames(25);
  // somewhere with a long straight street: Swanston St, northwards
  await p.evaluate(() => { const c = __city, r = c.rooPlayer, me = c.controllerManager.entities.person; window.__go = (x, z, h) => { r.end('teleport'); c.teleportTo(x, z, h); }; });
  const again = async (x, z, h) => { await p.evaluate(([x, z, h]) => { const r = __city.rooPlayer, cm = __city.controllerManager; const me = cm.entities.person; me.position.set(x, cm.getGroundHeight(x, z, 'person'), z); me.heading = h; }, [x, z, h]); };
  await again(13, 262, Math.PI); await frames(2);
  ok((await R()).active || (await p.evaluate(() => __city.rooPlayer.phase)) === 'off', 'state readable');
  if (!(await R()).active) { await at(13, 264, Math.PI); await until(() => __city.rooPlayer.offer()); await p.keyboard.press('KeyF'); await frames(20); }
  const s0 = await R();
  await p.keyboard.down('KeyW'); await frames(40);
  const s1 = await R(); await shot('3-run'); await p.keyboard.up('KeyW');
  ok(Math.hypot(s1.x - s0.x, s1.z - s0.z) > 10 && s1.speed > 14, `runs (${Math.hypot(s1.x - s0.x, s1.z - s0.z).toFixed(1)} m, ${s1.speed.toFixed(1)} m/s)`);
  await frames(30);
  // jump, over a car
  await p.evaluate(() => { const c = __city, me = c.controllerManager.entities.person, car = c.trafficSystem.cars.filter((v) => !v.driven && (v.edge || v.parked)).sort((a, b) => Math.hypot(a.x - me.position.x, a.z - me.position.z) - Math.hypot(b.x - me.position.x, b.z - me.position.z))[0]; window.__car = car; });
  const aim = (d) => p.evaluate((d) => { const c = __city, cm = c.controllerManager, me = cm.entities.person, v = window.__car; v.edge = null; v.parked = true; v.speed = 0; v.vx = v.vz = 0; const h = Math.atan2(v.tx, v.tz) + Math.PI / 2; let x = v.x - Math.sin(h) * d, z = v.z - Math.cos(h) * d, hh = h; if (c.rooPlayer.blocked(x, z)) { x = v.x + Math.sin(h) * d; z = v.z + Math.cos(h) * d; hh = h + Math.PI; } me.position.set(x, cm.getGroundHeight(x, z, 'person'), z); me.heading = hh; c.cameraSystem.initialized = false; }, d);
  // (a move of more than 15 m in one frame counts as a teleport and ends it: go there in steps)
  const walkTo = async () => { for (let i = 0; i < 40; i++) { const near = await p.evaluate(() => { const me = __city.controllerManager.entities.person.position, v = window.__car, dx = v.x - me.x, dz = v.z - me.z, d = Math.hypot(dx, dz); if (d < 12) return true; me.x += dx / d * 8; me.z += dz / d * 8; return false; }); await frames(2); if (near) break; } };
  await walkTo(); await aim(6); await frames(10);
  await p.keyboard.down('Space'); let peak = 0;
  ok(await until(() => __city.rooPlayer.air > 0.5), 'jumps'); await p.keyboard.up('Space');
  let shotJump = false;
  for (let i = 0; i < 60; i++) { const s = await R(); peak = Math.max(peak, s.air); if (!shotJump && s.air > 4) { shotJump = true; await shot('4-jump'); } if (peak > 1 && s.air === 0) break; await frames(1); }
  ok(peak > 6.5 && peak < 9.5, `jump ${peak.toFixed(1)} m`);
  // kick the car
  await aim(5); await frames(3);
  const c0 = await p.evaluate(() => ({ x: __car.x, z: __car.z, n: __city.rooPlayer.kick() }));
  await frames(4); await shot('5-kick'); await frames(20);
  const moved = await p.evaluate((c) => Math.hypot(__car.x - c.x, __car.z - c.z), c0);
  ok(c0.n > 0 && moved > 2, `the kick throws a car (${c0.n}, ${moved.toFixed(1)} m)`);
  // into a building: run at Flinders Street Station's front
  const wall = await p.evaluate(() => { const r = __city.rooPlayer, cm = __city.controllerManager, me = cm.entities.person.position; for (let d = 3; d < 60; d += 1) for (let a = 0; a < 16; a++) { const h = a * Math.PI / 8, x = me.x + Math.sin(h) * d, z = me.z + Math.cos(h) * d; if (!r.wet(x, z) && r.blocked(x, z)) return { x, z, h }; } return null; });
  ok(!!wall, 'a building nearby');
  if (wall) {
    await p.evaluate((w) => { const me = __city.controllerManager.entities.person; window.__wall = w; me.heading = w.h; __city.cameraSystem.initialized = false; }, wall);
    let inside = 0;
    for (let i = 0; i < 50; i++) { inside += await p.evaluate(() => { const cm = __city.controllerManager, me = cm.entities.person, w = window.__wall; me.heading = Math.atan2(w.x - me.position.x, w.z - me.position.z); cm.setTouchInput('forward', 1); cm.cameraYaw = me.heading; return __city.rooPlayer.blocked(me.position.x, me.position.z) ? 1 : 0; }); await frames(1); }
    await p.evaluate(() => __city.controllerManager.setTouchInput('forward', 0));
    ok(inside === 0, `never inside a building (${inside})`);
  }
  // the rangers, back out on the street
  await p.evaluate(() => { window.__car = { x: 9, z: 220, tx: 0, tz: 1 }; }); await walkTo();
  ok(await until(() => __city.rooPlayer.rangers.length > 0), 'a ranger sets out');
  ok(await until(() => __city.rooPlayer.flying.length > 0, null, 400000), 'darts in the air'); await until(() => { const r = __city.rooPlayer, q = __city.controllerManager.entities.person.position; if (r.flying.some((d) => Math.hypot(d.m.position.x - q.x, d.m.position.z - q.z) < 9)) { window.__fixedDt = 0.001; return true; } return false; }, null, 200000); await frames(2); await shot('6-darts'); await p.evaluate(() => { window.__fixedDt = 0.05; });
  ok(await until(() => __city.rooPlayer.darts >= 1, null, 400000), 'a dart lands');
  ok((await R()).active && (await book()).stars === before.stars, 'still no stars');
  await p.click('.roo-back');
  ok(await until(() => !__city.rooPlayer.active && __city.controllerManager.entities.person.mesh.visible && !__city.controllerManager.beast), 'Change back');
  // a second go
  await frames(30); await at(13, 264.5, Math.PI);
  ok(await until(() => __city.rooPlayer.offer()), 'the roll is back');
  await p.keyboard.press('KeyF'); ok(await until(() => __city.rooPlayer.active), 'a second go');
  ok((await R()).darts === 0, 'darts start again at 0');
  await frames(20);
  for (const [w, h, n] of [[844, 390, '8-touch-wide'], [390, 844, '8-touch-tall']]) {
    await p.setViewportSize({ width: w, height: h }); await frames(8); await shot(n);
    const hits = await p.evaluate(() => { const els = [...document.querySelectorAll('.roo-btn,.roo-darts,.touch-action,#touch-stick')].filter((e) => e.offsetParent !== null || getComputedStyle(e).position === 'fixed').filter((e) => e.getBoundingClientRect().width); const bad = []; for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++) { const a = els[i].getBoundingClientRect(), b = els[j].getBoundingClientRect(); if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) bad.push(`${els[i].className || els[i].id} x ${els[j].className || els[j].id}`); } return bad; });
    ok(!hits.length, `${w}x${h}: buttons clear of each other ${hits.join(', ')}`);
  }
  await p.setViewportSize({ width: 640, height: 360 });
  await p.evaluate(() => { for (let i = 0; i < 5; i++) __city.rooPlayer.dartHit(); });
  ok(await until(() => __city.rooPlayer.phase === 'asleep'), 'five darts: asleep'); await frames(30); await shot('7-asleep');
  ok(await until(() => !__city.rooPlayer.active && __city.rooPlayer.phase === 'off', null, 240000), 'wakes');
  ok(await p.evaluate(() => [...document.querySelectorAll('.roo-btn,.roo-darts')].every((e) => !e.getClientRects().length)), 'its buttons are gone');
  await frames(20); await shot('9-wake');
  const end = await R(), after = await book();
  ok(Math.hypot(end.x - 118, end.z - 268) < 8 && await p.evaluate(() => { const q = __city.controllerManager.entities.person; return q.mesh.visible && !__city.rooPlayer.blocked(q.position.x, q.position.z); }), `on the grass as yourself (${end.x.toFixed(0)}, ${end.z.toFixed(0)})`);
  ok(after.money === before.money && after.progress === before.progress && after.stars === before.stars, `money, progress, stars as before ${JSON.stringify([before, after])}`);
  ok(!errs.length, `no errors ${errs.slice(0, 4).join(' | ')}`);
  await b.close();
})().catch((e) => { console.log(e.stack); process.exit(1); });
