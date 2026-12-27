// tools/melbourne/test-wildlife.cjs: js/wildlife.js. Serve the repo root (python3 -m http.server 8783), then
// PORT=8783 node melbourne3d/tools/melbourne/test-wildlife.cjs. Checks animals spawn by the river and in Federation Square,
// pigeons flee when the player runs at them, possums only appear at night, no page errors; screenshots into SHOTDIR (800x450).
const { chromium } = require('playwright');
const fs = require('fs');
const PORT = process.env.PORT || 8765;
const URL_ = `http://localhost:${PORT}/melbourne3d/index.html?old&webgl&quality=low&nointro&nofilm`;
const DIR = process.env.SHOTDIR || '/tmp/claude-0/s/730792368869/scratchpad/wildlife';
fs.mkdirSync(DIR, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: 800, height: 450 }, deviceScaleFactor: 1 });
  await ctx.addInitScript(() => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.clear(); } });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  const ok = (c, w) => { log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  await p.goto(URL_, { timeout: 120000 });
  await p.waitForFunction(() => window.__city && __city.wildlife && __city.gameplay, null, { timeout: 480000 });
  await p.waitForFunction(() => document.getElementById('loading-overlay')?.classList.contains('hidden'), null, { timeout: 900000, polling: 1000 });
  await p.waitForTimeout(3000);
  const setTime = (id) => p.evaluate((i) => { document.querySelector(`[data-time="${i}"]`)?.click(); }, id);
  const dbg = () => p.evaluate(() => __city.wildlife.debug());
  const shot = async (n) => p.screenshot({ path: `${DIR}/${n}.png`, timeout: 500000 }).catch((e) => ok(false, `screenshot ${n}: ${e.message.split('\n')[0]}`));
  const at = (x, z, h = 0) => p.evaluate(([x, z, h]) => { __city.gameplay.leaveCarNow?.(); __city.selectMode('person'); __city.teleportTo(x, z, h); }, [x, z, h]);
  // a fixed camera at (cx,cy,cz) looking at (lx,ly,lz): the game's camera update is replaced
  const cam = (c, l) => p.evaluate(([c, l]) => {
    const cs = __city.cameraSystem; cs.update = () => {}; cs.camera.position.set(...c); cs.currentPos.set(...c); cs.camera.lookAt(...l); cs.camera.updateMatrixWorld(true);
  }, [c, l]);
  const freeze = () => p.evaluate(() => { window.__wu = __city.wildlife.update; __city.wildlife.update = () => {}; });
  const thaw = () => p.evaluate(() => { if (window.__wu) __city.wildlife.update = window.__wu; });
  log('debug', JSON.stringify(await dbg()).slice(0, 400));
  await setTime('midday');

  // --- Federation Square: pigeons
  const fed = await p.evaluate(() => __city.wildlife.debug().plazas[0]);
  await at(fed.x, fed.z, 0);
  await p.waitForTimeout(15000);
  let d = await dbg();
  log('fed', JSON.stringify(d.by.pigeon), 'total', d.total);
  ok(d.by.pigeon.n >= 3, `pigeons in Federation Square (${d.by.pigeon.n})`);
  const pg = await p.evaluate(() => __city.wildlife.animals('pigeon').filter((a) => a.st === 'ground'));
  if (pg.length) {
    const a = pg[0], gy = a.y;
    await freeze();
    const q = (await p.evaluate(() => __city.wildlife.animals('pigeon').filter((u) => u.st === 'ground')))[0] || a;
    await cam([q.x + 1.3, q.y + 0.4, q.z + 1.3], [q.x, q.y + 0.1, q.z]);
    await p.waitForTimeout(3000);
    await shot('1-pigeons-fedsquare');
    await thaw();
    // the player runs at them: the debug harness moves the player 6 m/s toward the flock
    await p.evaluate(() => { delete __city.cameraSystem.update; });
    const b0 = (await dbg()).bursts;
    await p.evaluate(([x, z]) => { __city.teleportTo(x + 12, z, 0); }, [a.x, a.z]);
    await p.waitForTimeout(800);
    await p.evaluate(([x, z]) => { window.__go = true; const f = () => { if (!window.__go) return; const e = __city.controllerManager.entities.person.position; const gp = __city.wildlife.animals('pigeon').filter((q) => q.st === 'ground').sort((m, n) => Math.hypot(m.x - e.x, m.z - e.z) - Math.hypot(n.x - e.x, n.z - e.z))[0]; if (gp) { x = gp.x; z = gp.z; } const dx = x - e.x, dz = z - e.z, l = Math.hypot(dx, dz) || 1; __city.controllerManager.placePerson(e.x + dx / l * 0.5, e.y, e.z + dz / l * 0.5, 0); requestAnimationFrame(f); }; requestAnimationFrame(f); }, [a.x, a.z]);
    for (let k = 0; k < 30 && (await dbg()).bursts <= b0; k++) await p.waitForTimeout(2000);
    await p.evaluate(() => window.__go = false);
    d = await dbg();
    ok(d.bursts > b0, `pigeons burst when the player runs at them (bursts ${b0} -> ${d.bursts}, player speed ${d.pspeed.toFixed(1)})`);
    log('pigeon states', JSON.stringify(d.by.pigeon.states));
  } else ok(false, 'a grounded pigeon to run at');

  // --- the Yarra: gulls, ducks
  await at(-250, 300, 0); // Southbank side of the Yarra near Princes Bridge / Flinders Walk
  await p.evaluate(() => __city.wildlife.clear());
  await p.waitForTimeout(15000);
  d = await dbg();
  log('river', JSON.stringify({ gull: d.by.gull, pelican: d.by.pelican, duck: d.by.duck, total: d.total }));
  ok(d.by.gull.n + d.by.duck.n + d.by.pelican.n >= 2, 'water birds spawn near the Yarra');
  const gl = await p.evaluate(() => __city.wildlife.animals('gull').filter((a) => a.st !== 'stand'));
  if (gl.length) {
    const g = gl[0];
    await freeze();
    const g2 = (await p.evaluate(() => __city.wildlife.animals('gull').filter((a) => a.st !== 'stand')))[0] || g;
    await cam([g2.x + 2.8, g2.y + 0.4, g2.z + 2.8], [g2.x - 1, g2.y, g2.z - 1]);
    await p.waitForTimeout(2000);
    log('gull', JSON.stringify(g2), JSON.stringify(await p.evaluate(() => { const c = __city.cameraSystem.camera, a = __city.wildlife.animals('gull')[0]; const v = new c.position.constructor(a.x, a.y, a.z).project(c); return { cam: c.position.toArray().map((q) => +q.toFixed(1)), ndc: [v.x, v.y, v.z] }; })));
    await shot('2-gulls-yarra');
    await thaw();
  }

  // --- a lawn: magpies / lapwings (Treasury Gardens / Fitzroy Gardens)
  await p.evaluate(() => { const c = __city.cameraSystem; delete c.update; });
  await at(740, 40, 0);
  await p.waitForTimeout(15000);
  d = await dbg();
  log('lawn', JSON.stringify({ magpie: d.by.magpie, lapwing: d.by.lapwing, lorikeet: d.by.lorikeet, butterfly: d.by.butterfly }));
  ok(d.by.magpie.n + d.by.lapwing.n + d.by.lorikeet.n + d.by.butterfly.n >= 1, 'lawn birds spawn in a park by day');
  await freeze();
  const mg = await p.evaluate(() => __city.wildlife.animals('magpie').concat(__city.wildlife.animals('lapwing')).filter((a) => a.st === 'ground'));
  if (mg.length) { const a = mg[0]; await cam([a.x + 1.6, a.y + 0.45, a.z + 1.6], [a.x, a.y + 0.2, a.z]); await p.waitForTimeout(2000); await shot('3-lawn-birds'); await thaw(); }
  await thaw();
  ok(d.by.possum.n === 0, 'no possums by day');

  // --- night: possums and flying foxes
  await p.evaluate(() => { const c = __city.cameraSystem; delete c.update; });
  await setTime('midnight');
  await p.waitForTimeout(3000);
  await p.evaluate(() => __city.wildlife.clear());
  let best = null;
  for (const [x, z] of [[740, 40], [1190, -230], [560, 1388], [300, 900]]) {
    await at(x, z, 0);
    await p.waitForTimeout(14000);
    d = await dbg();
    log('night', x, z, JSON.stringify({ possum: d.by.possum, bat: d.by.bat, night: d.night }));
    if (d.by.possum.n > 0 || d.by.bat.n > 0) { best = d; break; }
  }
  for (let k = 0; k < 6 && (await dbg()).by.bat.n === 0; k++) await p.waitForTimeout(8000);
  d = await dbg();
  ok(best && best.by.possum.n > 0, 'possums at night');
  ok(d.by.bat.n > 0, 'flying foxes at night');
  await freeze();
  const ps = await p.evaluate(() => __city.wildlife.animals('possum')[0] || __city.wildlife.animals('bat')[0]);
  if (ps) { await cam([ps.x + Math.sin(ps.yaw + 1.1) * 1.6, ps.y + 0.3, ps.z + Math.cos(ps.yaw + 1.1) * 1.6], [ps.x, ps.y + 0.1, ps.z]); await p.waitForTimeout(2000); await shot('4-possum-night'); await thaw(); }
  await p.evaluate(() => { const c = __city.cameraSystem; delete c.update; });
  await thaw();
  await setTime('midday');
  await p.waitForTimeout(4000);
  d = await dbg();
  ok(d.by.possum.n === 0, 'possums gone by midday');
  ok(errs.length === 0, `no page errors ${errs.slice(0, 4).join(' | ')}`);
  await b.close();
})();
