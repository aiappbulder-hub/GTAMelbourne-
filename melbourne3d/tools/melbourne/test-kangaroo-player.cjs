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
  await at(14.8, 264.2, Math.PI); await until(() => !document.body.textContent.includes('MISSION PASSED'), null, 60000); await until(() => __city.rooPlayer.offer()); await frames(20); await shot('1-roll');
  const before = await book();
  await p.keyboard.press('KeyF');
  ok(await until(() => __city.rooPlayer.active), 'F eats it: a kangaroo'); await frames(5); await shot('2-change');
  ok(await p.evaluate(() => __city.phone.ring({ from: 'Test', keep: true }) && __city.phone.state === 'idle'), 'no phone rings on a kangaroo');
  await frames(5); ok(await p.evaluate(() => __city.phone.state === 'idle' && !document.querySelector('.ph.on')), 'no call card');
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
  await p.evaluate(() => { const r = __city.rooPlayer, me = __city.controllerManager.entities.person, cam = __city.cameraSystem.camera; window.__apply = r.applyCamera; const h = me.heading, x = me.position.x, z = me.position.z, y = me.position.y; const s = r.blocked(x + Math.cos(h) * 14, z - Math.sin(h) * 14) ? -1 : 1; r.applyCamera = () => { cam.position.set(x + Math.sin(h) * 3 + Math.cos(h) * 14 * s, y + 4.5, z + Math.cos(h) * 3 - Math.sin(h) * 14 * s); cam.lookAt(x + Math.sin(h) * 4, y + 2, z + Math.cos(h) * 4); }; }); await until(() => { if ((window.__car.air || 0) > 2) { window.__fixedDt = 0.001; return true; } return false; }, null, 60000); ok(await p.evaluate(() => __car.air > 2 && Math.abs(__car.tumble) > 0.5), 'the car is in the air, tumbling'); await frames(2); await shot('5-kick'); await p.evaluate(() => { __city.rooPlayer.applyCamera = window.__apply; window.__fixedDt = 0.05; }); await frames(20);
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
  ok(await until(() => __city.rooPlayer.rangers.some((r) => r.out && r.muzzle), null, 400000), 'a ranger gets out with the rifle');
  // from the side: the ranger on the left, the roo on the right, a dart between
  ok(await until(() => { const r = __city.rooPlayer, g = r.rangers.find((q) => q.out && q.muzzle), q = __city.controllerManager.entities.person.position; if (!g) return false; const L = Math.hypot(q.x - g.at.x, q.z - g.at.z); const d = r.flying.find((f) => { const k = Math.hypot(f.m.position.x - g.at.x, f.m.position.z - g.at.z); return k > L * 0.3 && k < L * 0.75; }); if (!d) return false; window.__fixedDt = 0.001; const cam = __city.cameraSystem.camera; window.__apply = r.applyCamera; const mx = (g.at.x + q.x) / 2, mz = (g.at.z + q.z) / 2, nx = -(q.z - g.at.z) / L, nz = (q.x - g.at.x) / L; let side = 1; if (r.blocked(mx + nx * L * 0.8, mz + nz * L * 0.8)) side = -1; r.applyCamera = () => { cam.position.set(mx + nx * side * Math.max(9, L * 0.8), q.y + 4, mz + nz * side * Math.max(9, L * 0.8)); cam.lookAt(mx, q.y + 1.8, mz); }; return true; }, null, 300000), 'a dart in the air');
  await frames(3); await shot('6-darts'); await p.evaluate(() => { __city.rooPlayer.applyCamera = window.__apply; window.__fixedDt = 0.05; });
  ok(await until(() => __city.rooPlayer.darts >= 1, null, 400000), 'a dart lands');
  ok(await p.evaluate(() => __city.rooPlayer.stuck === __city.rooPlayer.darts), 'and stays stuck in him');
  ok((await R()).active && (await book()).stars === before.stars, 'still no stars');
  await p.click('.roo-back');
  ok(await until(() => !__city.rooPlayer.active && __city.controllerManager.entities.person.mesh.visible && !__city.controllerManager.beast), 'Change back');
  ok(await until(() => __city.phone.state === 'ringing', null, 60000), 'the held call rings once you are a person');
  await p.evaluate(() => __city.phone.end());
  // a second go
  await frames(30); await at(13, 264.5, Math.PI);
  ok(await until(() => __city.rooPlayer.offer()), 'the roll is back');
  await p.keyboard.press('KeyF'); ok(await until(() => __city.rooPlayer.active), 'a second go');
  ok((await R()).darts === 0, 'darts start again at 0');
  ok(await until(() => __city.rooPlayer.rangers.some((r) => r.out), null, 600000), 'a ranger reaches the roll spot and gets out');
  await frames(20);
  for (const [w, h, n] of [[844, 390, '8-touch-wide'], [390, 844, '8-touch-tall']]) {
    await p.setViewportSize({ width: w, height: h }); await frames(8); await shot(n);
    const hits = await p.evaluate(() => { const els = [...document.querySelectorAll('.roo-btn,.roo-darts,.touch-action,#touch-stick')].filter((e) => e.offsetParent !== null || getComputedStyle(e).position === 'fixed').filter((e) => e.getBoundingClientRect().width); const bad = []; for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++) { const a = els[i].getBoundingClientRect(), b = els[j].getBoundingClientRect(); if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) bad.push(`${els[i].className || els[i].id} x ${els[j].className || els[j].id}`); } return bad; });
    ok(!hits.length, `${w}x${h}: buttons clear of each other ${hits.join(', ')}`);
    const over = await p.evaluate(() => { return ['.roo-darts', '.roo-back'].flatMap((own) => { const me = document.querySelector(own), d = me.getBoundingClientRect(); const hit = (e) => { const a = e.getBoundingClientRect(); return a.width && a.height && a.left < d.right && d.left < a.right && a.top < d.bottom && d.top < a.bottom; }; return [...document.querySelectorAll('button, #minimap-card, .roo-back')].filter((e) => e !== me && hit(e) && getComputedStyle(e).visibility !== 'hidden').map((e) => e.id || e.className || `${own} x ${e.id || e.className || e.textContent.trim().slice(0, 20)}`); }); });
    ok(!over.length, `${w}x${h}: darts counter and Change back are clear ${over.join(', ')}`);
  }
  await p.setViewportSize({ width: 640, height: 360 });
  await p.evaluate(() => { for (let i = 0; i < 5; i++) __city.rooPlayer.dartHit(); });
  ok(await until(() => __city.rooPlayer.phase === 'asleep'), 'five darts: asleep'); await frames(30); await shot('7-asleep');
  ok(await until(() => !__city.rooPlayer.active && __city.rooPlayer.phase === 'off', null, 240000), 'wakes');
  ok(await p.evaluate(() => [...document.querySelectorAll('.roo-btn,.roo-darts')].every((e) => !e.getClientRects().length)), 'its buttons are gone');
  await frames(20); await shot('9-wake');
  const end = await R(), after = await book();
  ok(Math.hypot(end.x - 120, end.z - 424) < 8 && await p.evaluate(() => { const q = __city.controllerManager.entities.person; return q.mesh.visible && !__city.rooPlayer.blocked(q.position.x, q.position.z); }), `on the grass as yourself (${end.x.toFixed(0)}, ${end.z.toFixed(0)})`);
  ok(after.money === before.money && after.progress === before.progress && after.stars === before.stars, `money, progress, stars as before ${JSON.stringify([before, after])}`);
  // a pole or a bin, and a person, go down to a kick; touch and mouse; and it ends cleanly when the game moves on
  const change = async (x = 13, z = 264.5) => { await at(x, z, Math.PI); await until(() => __city.rooPlayer.offer()); await p.keyboard.press('KeyF'); await until(() => __city.rooPlayer.active); await frames(25); };
  await change();
  const cdp = await ctx.newCDPSession(p);
  const touch = async (sel, cond) => { const r = await p.locator(sel).boundingBox(); await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: r.x + r.width / 2, y: r.y + r.height / 2 }] }); const done = await until(cond, null, 30000); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); return done; };
  ok(await touch('[data-touch-action="up"]', () => __city.rooPlayer.air > 0.5), 'the touch Jump button jumps');
  await until(() => __city.rooPlayer.air === 0);
  let k0 = await p.evaluate(() => (window.__k = __city.rooPlayer.kicks)); await frames(16);
  ok(await touch('.roo-kick', () => __city.rooPlayer.kicks > window.__k), 'tapping KICK kicks');
  await frames(20); await p.evaluate(() => { window.__k = __city.rooPlayer.kicks; });
  await p.mouse.click(400, 190); ok(await until(() => __city.rooPlayer.kicks > window.__k, null, 30000), 'left click kicks');
  await frames(20);
  // stand him a step short of (x, z) facing it, without it counting as a teleport
  const face = (x, z) => p.evaluate(async ([x, z]) => { const cm = __city.controllerManager, me = cm.entities.person; for (let i = 0; i < 60; i++) { const dx = x - me.position.x, dz = z - me.position.z, d = Math.hypot(dx, dz); me.heading = Math.atan2(dx, dz); if (d <= 3) break; const s = Math.min(8, d - 3); me.position.x += dx / d * s; me.position.z += dz / d * s; await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); } }, [x, z]);
  const prop = await p.evaluate(() => { const me = __city.controllerManager.entities.person.position, k = __city.knockdown; window.__prop = [...k.hash.values()].flat().filter((q) => !q.gone && Array.from({ length: 21 }, (_, i) => i / 20).every((u) => !__city.rooPlayer.blocked(me.x + (q.x - me.x) * u, me.z + (q.z - me.z) * u))).sort((a, b) => Math.hypot(a.x - me.x, a.z - me.z) - Math.hypot(b.x - me.x, b.z - me.z))[0]; return window.__prop && { x: __prop.x, z: __prop.z }; });
  ok(!!prop, 'a pole or bin nearby');
  if (prop) { await face(prop.x, prop.z); await frames(16); await p.evaluate(() => __city.rooPlayer.kick()); ok(await until(() => window.__prop.gone, null, 30000), 'the kick knocks it over'); }
  await frames(20);
  ok(await until(() => { const me = __city.controllerManager.entities.person, q = __city.trafficSystem.peds.find((o) => o.placed && !o.dead && !o.actor && Math.hypot(o.x - me.position.x, o.z - me.position.z) < 60); if (!q) return false; window.__ped = q; q.x = me.position.x + Math.sin(me.heading) * 3; q.z = me.position.z + Math.cos(me.heading) * 3; return __city.rooPlayer.kick() !== false; }, null, 90000), 'a person in the way of a kick');
  ok(await p.evaluate(() => window.__ped.dead), 'goes flat');
  const clean = () => p.evaluate(() => { const c = __city, r = c.rooPlayer, me = c.controllerManager.entities.person; return !r.active && !c.controllerManager.beast && me.mesh.visible && !me.ghost && !r.rangers.length && !r.flying.length && !r.kangaroo.group.visible && [...document.querySelectorAll('.roo-btn,.roo-darts')].every((e) => !e.getClientRects().length); });
  const sendOne = () => until(() => __city.rooPlayer.rangers.length > 0);
  await sendOne(); await at(60, 300, 0);
  ok(await until(() => !__city.rooPlayer.active, null, 30000) && await clean(), 'teleport: ends cleanly, no rangers left');
  const s2 = await R(); await p.keyboard.down('KeyW'); await frames(30); const s3 = await R(); await p.keyboard.up('KeyW');
  const walked = Math.hypot(s3.x - s2.x, s3.z - s2.z); ok(walked > 1 && walked < 16, `controls are a person's again (${walked.toFixed(1)} m in 30 frames)`);
  await change(); await p.evaluate(() => __city.selectMode('car'));
  ok(await until(() => !__city.rooPlayer.active, null, 30000) && await clean(), 'mode change: ends cleanly');
  await p.evaluate(() => __city.selectMode('person')); await change(); await p.evaluate(() => __city.missions.start(0));
  ok(await until(() => !__city.rooPlayer.active, null, 60000) && await clean(), 'a job starts: ends cleanly');
  ok(!errs.length, `no errors ${errs.slice(0, 4).join(' | ')}`);
  await b.close();
})().catch((e) => { console.log(e.stack); process.exit(1); });
