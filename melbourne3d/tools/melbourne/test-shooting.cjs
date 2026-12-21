// tools/melbourne/test-shooting.cjs: the shooting (js/gun-aim.js, js/gameplay.js, js/viewmodel.js) with a real mouse:
// a click takes the mouse, the view turns 1:1 and nothing else turns it, shots go where the crosshair is the moment the button
// goes down, recoil settles, the scope, first person, the bloom, a headshot, and the gun held steady on the move. Screenshots in OUT.
// Serve the repo root on port 8765, then: OUT=/some/dir node melbourne3d/tools/melbourne/test-shooting.cjs
const { chromium } = require('playwright');
const fs = require('fs');
const OUT = process.env.OUT || '/tmp/shooting'; fs.mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await (await b.newContext({ viewport: { width: 720, height: 420 } })).newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message.slice(0, 300)));
  p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load|net::/.test(m.text())) errs.push('console: ' + m.text().slice(0, 300)); });
  await p.goto('http://localhost:' + (process.env.PORT || 8765) + '/melbourne3d/index.html?webgl&quality=low&nointro&nofilm&story', { timeout: 120000 });
  await p.waitForFunction(() => window.__city && __city.gameplay && __city.cast && __city.cast.ready, null, { timeout: 480000 });
  await p.evaluate(async () => { __city.controllerManager.setMode('person'); for (let i = 0; i < 90 && !__city.cast.actor('player'); i++) await new Promise((r) => setTimeout(r, 1000)); });
  const ok = (c, w) => { log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  const frames = (n) => p.evaluate((n) => new Promise((r) => { const f = () => (--n <= 0 ? r() : requestAnimationFrame(f)); f(); }), n);
  const st = () => p.evaluate(() => { const s = __city.gameplay.state, e = __city.controllerManager.entities.person; return { yaw: s.aimYaw, pitch: s.aimPitch, mouse: s.mouse, ammo: s.ammo, spread: s.spread, scoped: s.scoped, first: s.firstPerson, ads: s.aimHeld, h: e.heading, fov: __city.cameraSystem.camera.fov, w: s.weapon, shot: s.lastShot, sens: __city.gameplay.aimSens }; });
  const shot = (n) => p.screenshot({ path: `${OUT}/${n}.png`, timeout: 120000 });
  const near = (a, b, e) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))) < e;
  await p.evaluate(() => __city.teleportTo(-242, -221, 0));
  await p.waitForFunction(() => document.elementFromPoint(360, 210)?.tagName === 'CANVAS', null, { timeout: 120000 });
  await frames(5);
  let x = 360, y = 210;
  // (Playwright's own mouse, once captured, reports every move as a jump there and back: the moves are sent as events instead)
  const move = (dx, dy) => p.evaluate(([dx, dy]) => { window.dispatchEvent(new MouseEvent('mousemove', { movementX: dx, movementY: dy })); }, [dx, dy]);
  await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.up(); await frames(8); await move(2, 0); await move(2, 0); await frames(3);
  const step = (n, fn = '') => p.evaluate(([n, fn]) => { const g = __city.gameplay, cs = __city.cameraSystem, f = fn && eval(fn), out = []; for (let i = 0; i < n; i++) { g.preUpdate(1 / 60); __city.controllerManager.update(1 / 60, 0, cs.currentPos); __city.cast.posePlayer(1 / 60); g.update(1 / 60); cs.update(1 / 60, 0); g.postCamera(1 / 60); if (f) out.push(f(i)); } return out; }, [n, fn]);
  let a = await st(), c;
  const PART = process.env.PART || '123'; // (1: the mouse, the shot, held fire, aiming on the move; 2: the scope, 3: first person)
  if (PART.includes('1')) {
  ok(a.mouse, 'a click takes the mouse'); ok(a.ammo === 12, 'and is not a shot'); ok(a.yaw !== null, 'the view is the mouse\'s');
  await shot('1-third');
  await move(100, -20); await frames(2); c = await st();
  ok(near(c.yaw, a.yaw - 100 * a.sens, 0.003) && Math.abs(c.pitch - a.pitch - 20 * a.sens) < 0.003, `100 px right, 20 up turn the view exactly that far (${(a.yaw - c.yaw).toFixed(4)}, ${(100 * a.sens).toFixed(4)})`);
  await move(-300, 0); await frames(2); a = await st();
  ok(near(a.yaw, c.yaw + 300 * c.sens, 0.003), 'a fast flick isn\'t cut short');
  await frames(12); c = await st(); ok(near(a.yaw, c.yaw, 1e-6) && a.pitch === c.pitch, 'with the mouse still, nothing turns it');
  const pre = await st(); await p.mouse.down(); c = await st(); await p.mouse.up();
  ok(c.ammo === 11, 'the shot goes the moment the button goes down');
  { const s = c.shot, o = s.cross.o, d = s.cross.d, v = [s.x - o[0], s.y - o[1], s.z - o[2]], L = Math.hypot(...v), off = Math.acos(Math.min(1, (v[0] * d[0] + v[1] * d[1] + v[2] * d[2]) / L)); log('shot', s.kind, 'off by', off.toFixed(4), 'spread', s.spread.toFixed(4)); ok(off <= s.spread * 1.1 + 0.02, 'it lands under the crosshair'); }
  await frames(30); a = await st(); ok(near(a.yaw, pre.yaw, 0.002) && Math.abs(a.pitch - pre.pitch) < 0.003, 'the recoil settles back');
  // held fire, stepped by hand at 60 a second (this machine draws too few frames)
  await p.evaluate(() => __city.gameplay.selectSlot(3)); await step(40);
  a = await st();
  const spray = await step(60, '(i) => { if (i === 0) __city.gameplay.trigger(true); return [__city.gameplay.state.aimPitch, __city.gameplay.state.aimYaw, __city.gameplay.state.ammo, __city.gameplay.state.spread]; }');
  await p.evaluate(() => __city.gameplay.trigger(false));
  const top = Math.max(...spray.map((v) => v[0])) - a.pitch;
  log('spray climb', top.toFixed(3), 'shots', 30 - spray.at(-1)[2], 'spread', a.spread.toFixed(4), spray.at(-1)[3].toFixed(4));
  ok(top > 0.04 && top < 0.2, 'held M4 fire climbs'); ok(30 - spray.at(-1)[2] >= 9, 'at its own rate'); ok(spray.at(-1)[3] > a.spread + 0.01, 'and the cone widens');
  { let worst = 0; for (let i = 2; i < spray.length; i++) worst = Math.max(worst, Math.abs(spray[i][0] - spray[i - 1][0])); ok(worst < 0.009, `the view climbs smoothly (at most ${(worst * 57.3).toFixed(2)} degrees a frame)`); }
  await shot('2-m4-third'); await step(70); c = await st(); ok(Math.abs(c.pitch - a.pitch) < 0.004 && c.spread < a.spread + 0.001, 'and settles');
  // aimed, on the move: the gun against the view
  await p.mouse.down({ button: 'right' }); await step(30); a = await st(); ok(a.ads && a.fov < 32, 'the right button aims: the view closes in (' + a.fov.toFixed(0) + ')');
  await shot('3-m4-ads');
  const wob = async (key) => { await p.keyboard.down(key); await step(40); const o = await step(60, '() => { const e = __city.controllerManager.entities.person.position, m = __city.cast.muzzle(), y = __city.gameplay.state.aimYaw; const dx = m.x - e.x, dz = m.z - e.z; return [dx * Math.cos(y) - dz * Math.sin(y), m.y - e.y]; }'); await p.keyboard.up(key); await step(15); const r = (i) => Math.max(...o.map((v) => v[i])) - Math.min(...o.map((v) => v[i])); return [r(0), r(1)]; };
  for (const k of ['KeyW', 'KeyD', 'KeyS']) { const w = await wob(k); ok(w[0] < 0.05 && w[1] < 0.05, `${k}: the aimed muzzle stays put (${(w[0] * 100).toFixed(1)} cm across, ${(w[1] * 100).toFixed(1)} cm up and down)`); }
  await p.keyboard.down('KeyD'); await step(20); await shot('4-m4-strafe'); await p.keyboard.up('KeyD');
    await p.mouse.up({ button: 'right' });
  }
  if (PART.includes('2')) {
    await p.mouse.down({ button: 'right' });
  // the sniper rifle: scope, zoom, slower mouse, dead on
  await p.evaluate(() => __city.gameplay.selectSlot(4)); await step(40); a = await st();
  ok(a.scoped && a.fov < 16, 'the sniper rifle\'s right button is its scope'); ok(a.spread < 1e-6, 'dead on'); ok(a.sens < 0.001, 'the mouse slows with the zoom');
  await shot('5-scope'); await p.mouse.wheel(0, -120); await step(3); c = await st(); ok(c.fov < 7, 'the wheel zooms further'); await shot('6-scope-far');
  await p.mouse.up({ button: 'right' }); await step(20); c = await st(); ok(!c.scoped && c.fov > 50, 'letting go puts it down');
  }
  if (PART.includes('3')) {
  await p.keyboard.press('KeyV'); await step(30); a = await st(); ok(a.first, 'V: first person');
  for (let i = 0; i < 6; i++) { await p.evaluate((i) => __city.gameplay.selectSlot(i), i); await step(40); await shot(`7-fp-${i}`); if (i !== 4) { await p.mouse.down({ button: 'right' }); await step(20); await shot(`8-fp-ads-${i}`); await p.mouse.up({ button: 'right' }); await step(12); } }
  await p.evaluate(() => __city.gameplay.selectSlot(3)); await step(40); await p.evaluate(() => __city.gameplay.reload()); 
  await p.evaluate(() => __city.gameplay.fire()); await step(3); await shot('9-fp-fire');
  await p.evaluate(() => __city.gameplay.reload()); await step(45); await shot('9-fp-reload'); await step(100);
  await p.keyboard.press('KeyV'); await step(20); ok(!(await st()).first, 'V again: over the shoulder');
  }
  ok(!errs.length, 'no page errors ' + JSON.stringify(errs.slice(0, 5)));
  await b.close();
})().catch((e) => { console.error('ERR', e.message.slice(0, 600)); process.exit(1); });
