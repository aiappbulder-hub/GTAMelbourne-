// tools/melbourne/test-boom.cjs: cars that blow up (js/car-wreck.js, car-tumble.js, blast-fx.js). First hundreds of throws in plain node, then
// the game: a traffic car, its neighbours, people, a police car, the player's own car, Kids mode, the clean-up. Serve the repo root; PORT=, OUT=/dir.
const { chromium } = require('playwright');
const path = require('path'), OUT = process.env.OUT || '/tmp', log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const ok = (c, w) => { log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
(async () => {
  const { createTumble } = await import(path.join(__dirname, '../../js/car-tumble.js')), R = (a, b) => a + Math.random() * (b - a);
  const N = 300, end = { wheels: 0, side: 0, roof: 0 }; let gap = 0, slow = 0, never = 0, sunk = 0;
  for (let i = 0; i < N; i++) {
    const sx = R(-0.1, 0.1), sz = R(-0.1, 0.1), a = R(0, 6.28), b = createTumble({ x: 0, y: 0, z: 0, yaw: a, vel: [Math.sin(a) * 2.5, R(6.5, 9), Math.cos(a) * 2.5], spin: [R(-1.5, 1.5), R(-1, 1), (i % 2 ? 1 : -1) * R(2.6, 5.4)], ground: (x, z) => x * sx + z * sz });
    let t = 0; while (!b.rest && t < 15) { b.step(0.05); t += 0.05; sunk = Math.min(sunk, b.gap()); }
    if (!b.rest) never++; slow = Math.max(slow, t); gap = Math.max(gap, Math.abs(b.gap())); const u = b.up(); end[u > 0.6 ? 'wheels' : u < -0.6 ? 'roof' : 'side']++;
  }
  ok(!never && slow < 9, `${N} throws all come to rest, the longest in ${slow.toFixed(1)} s`); ok(gap < 0.01 && sunk > -0.25, `none floats or sinks (gap ${gap.toFixed(4)} m, deepest on landing ${sunk.toFixed(2)} m)`);
  ok(end.wheels > 20 && end.side > 20 && end.roof > 20, `they end up every way: ${JSON.stringify(end)}`);

  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
  const p = await b.newPage({ viewport: { width: 640, height: 360 } }), errs = [];
  p.on('pageerror', (e) => { errs.push(e.message.slice(0, 300)); log('page error', e.message.slice(0, 300), (e.stack || '').split('\n').slice(1, 4).join(' ')); if (/SyntaxError/.test(e.name + e.message) || /export named/.test(e.message)) process.exit(1); }); p.on('console', (m) => { if (m.type() === 'error' && !/404|Failed to load/.test(m.text())) errs.push(m.text().slice(0, 200)); });
  await p.addInitScript(() => localStorage.setItem('gta-melbourne3d-storymode', '0'));
  await p.goto(`http://localhost:${process.env.PORT || 8803}/melbourne3d/index.html?webgl&quality=${process.env.Q || 'low'}&nogovern&nointro&nofilm`, { timeout: 120000 });
  if (process.env.DBG) setInterval(() => p.evaluate(() => JSON.stringify([!!window.__city?.gameplay, window.__city?.cast?.ready, !!window.__city?.missions, !!window.__city?.knockdown, document.body.innerText.slice(0, 80)])).then(log, () => {}), 20000).unref();
  await p.waitForFunction(() => window.__city?.gameplay && __city.cast?.ready && __city.missions && __city.knockdown && !/Compiling scene shaders|Preparing shadows/.test(document.body.innerText), null, { timeout: 330000, polling: 1000 });
  log('loaded');
  const shot = async (n) => { if (process.env.OUT) await p.screenshot({ path: `${OUT}/${n}.jpg`, type: 'jpeg', quality: 88, timeout: 60000 }).catch(() => log('no picture', n)); };
  const game = (s) => p.evaluate((s) => new Promise((done) => { let n = s / 0.05; const go = () => (--n < 0 ? done() : requestAnimationFrame(go)); go(); }), s); // (the game's own frames, 0.05 s each)
  await p.evaluate(() => { window.__fixedDt = 0.05; document.querySelector('[data-time="midday"]')?.click(); __city.selectMode?.('person'); __city.teleportTo(-240.68, -221, 0); });
  await game(1);
  const set = (list) => p.evaluate((list) => { // cars side by side in front of the player: [[across, ahead, yaw], ...]
    const ts = __city.trafficSystem, P = __city.controllerManager.entities.person; window.__cars = [];
    const P0 = window.__spot ||= { x: P.position.x, z: P.position.z }; P.position.x = P0.x; P.position.z = P0.z; P.heading = 0; P.speed = 0; __city.gameplay.health = 100;
    const free = ts.cars.filter((v) => !v.driven && !v.isPolice && !v.burnt); free.sort((a, b) => (b.sp ? 1 : 0) - (a.sp ? 1 : 0));
    list.forEach(([a, d, yaw], i) => { const v = free[i]; ts.takeCar(v); ts.parkCar(v); v.x = v.prevX = P0.x + a; v.z = v.prevZ = P0.z + d; v.yaw = yaw; v.yawOffset = 0; v.y = undefined; v.vx = v.vz = v.yawVel = 0; __cars.push(v); });
    for (const v of ts.cars) if (!__cars.includes(v) && v.edge && Math.hypot(v.x - P0.x, v.z - P0.z) < 40) { v.edge = null; v.parked = false; }
  }, list);
  await set([[-1.5, 13, 1.4], [-6.5, 14.5, 1.7], [5, 17, 0.4]]); await game(0.6);
  if (process.env.OUT) await p.addStyleTag({ content: 'body > *:not(canvas):not(:has(canvas)), .hud, header { visibility: hidden !important }' });
  await p.evaluate(() => { const q = __city.trafficSystem.peds.filter((x) => x.placed && !x.dead).slice(0, 2), A = __cars[0]; q.forEach((x, i) => { x.x = A.x + (i ? 11.5 : 4); x.z = A.z - 1; }); window.__q = q; __city.gameplay.carFire.hurt('traffic', A, 0, true); window.__r = q.map((x) => ({ dead: x.dead, up: !!x.upAt })); }); await shot('0-flash');
  let peak = 0, live = null; for (let i = 0; i < 7; i++) { const r = await p.evaluate(() => { const w = __city.gameplay.wrecks.of(__cars[0]); return { up: w ? w.b.p[1] - w.b.floor : 0, live: __city.gameplay.carFire.cfx.fx.live }; }); peak = Math.max(peak, r.up); if (i === 1) live = r.live; await shot(`1-blast-${i}`); await game(0.1); }
  ok(peak > 1.6, `the car is thrown up (${peak.toFixed(1)} m)`); ok(live.smoke > 5 && live.chunks > 5 && live.scorches >= 1, `smoke, doors and glass, a scorch: ${JSON.stringify(live)}`);
  const ped = await p.evaluate(() => __r); ok(ped[0]?.dead && !ped[0].up && ped[1]?.up, `whoever stood beside it is dead, someone further off is only thrown over ${JSON.stringify(ped)}`);
  await game(4.5); await shot('2-rest');
  const rest = await p.evaluate(() => { const w = __city.gameplay.wrecks.of(__cars[0]); return { rest: w.b.rest, gap: w.b.gap(), up: w.b.up(), solid: __cars[0].parked && Math.abs(__cars[0].x - w.b.p[0]) < 0.01, near: __cars.slice(1).map((v) => __city.gameplay.carFire.stage(v)) }; });
  ok(rest.rest && Math.abs(rest.gap) < 0.05 && rest.solid, `it lies on the road, solid ${JSON.stringify(rest)}`); ok(rest.near.some((s) => s >= 1), 'its neighbours smoke or burn');
  await game(4); await shot('3-chain'); ok(await p.evaluate(() => __city.gameplay.wrecks.list.length) >= 2, 'one of them goes up in its turn');
  // a floored person gets up again
  const up = await p.evaluate(() => { const q = __city.trafficSystem.peds.find((x) => x.placed && !x.dead); __city.trafficSystem.floorPed(q, q.x + 1, q.z, 1); window.__f = q; return q.dead; }); await game(1.4); ok(up && await p.evaluate(() => !__f.dead), 'someone thrown over gets up');
  // the cap, and Kids mode
  const cap = await p.evaluate(() => { const gp = __city.gameplay, ts = __city.trafficSystem; let n = 0; for (const v of ts.cars) if (!v.driven && !v.burnt && n < 9) { ts.takeCar(v); ts.parkCar(v); v.y = undefined; v.x = __spot.x + (n % 3) * 5 - 5; v.z = __spot.z + 60 + n * 3; gp.carFire.hurt('traffic', v, 0, true); n++; } return { n, left: gp.wrecks.list.length }; });
  ok(cap.left <= 9 && cap.left < cap.n + 2, `at most a handful of wrecks ${JSON.stringify(cap)}`); await game(1);
  const calls = await p.evaluate(() => __city.renderer?.info?.render?.drawCalls); log('draw calls with it all going', calls);
  const kids = await p.evaluate(async () => { const { settings } = await import('./js/settings.js'), gp = __city.gameplay, P = __city.controllerManager.entities.person.position; settings.set('kidsMode', true); const q = __city.trafficSystem.peds.filter((x) => x.placed && !x.dead).slice(0, 3); q.forEach((x, i) => { x.x = P.x + i + 1; x.z = P.z + 2; }); gp.health = 100; gp.explode(P.x, P.y + 0.6, P.z + 2, { r: 10, dmg: 340 }); settings.set('kidsMode', false); return { dead: q.filter((x) => x.dead).length, n: q.length, hp: gp.health }; });
  ok(!kids.dead && kids.n && !(kids.hp <= 0), `Kids mode: nobody dies ${JSON.stringify(kids)}`);
  // the player's own car
  await p.evaluate(async () => { __city.gameplay.health = 100; await __city.gameplay.boardCar('clubbie', __spot.x, __spot.z + 4, 0); }); await game(0.5);
  const own = await p.evaluate(() => { const gp = __city.gameplay, n = gp.wrecks.list.filter((e) => !e.v).length; gp.carFire.hurtPlayersCar(500); return n; }); await shot('4-own-fire'); await game(4.6); await shot('5-own');
  const o2 = await p.evaluate(() => ({ mode: __city.controllerManager.activeMode, wreck: __city.gameplay.wrecks.list.filter((e) => !e.v).length, hp: __city.gameplay.health, solid: __city.gameplay.sportsBoxes().length }));
  ok(o2.mode === 'person' && o2.wreck === own + 1 && o2.solid >= 1, `their own car goes up with them in it ${JSON.stringify(o2)}`);
  await p.evaluate(() => { for (let t = 0; t < 76; t += 0.25) __city.gameplay.update(0.25); });
  const left = await p.evaluate(() => ({ n: __city.gameplay.wrecks.list.length, burnt: __city.trafficSystem.cars.filter((v) => v.burnt && v.parked).length })); ok(!left.n && !left.burnt, `towed away ${JSON.stringify(left)}`);
  ok(!errs.length, `no page errors ${[...new Set(errs)].slice(0, 4).join(' | ')}`);
  await b.close();
})().catch((e) => { log('FAIL', e.message); process.exit(1); });
