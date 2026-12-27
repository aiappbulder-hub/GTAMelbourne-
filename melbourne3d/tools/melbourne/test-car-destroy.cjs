// tools/melbourne/test-car-destroy.cjs: car health (smoke, fire, explosion, hulk, chain blast, wanted), headshots that kill, Snake's Aventador
// in the vehicle picker only once earned, and the player's motorbike. Serve the worktree root (python3 -m http.server 8786), then:
// PORT=8786 [OUT=dir] node melbourne3d/tools/melbourne/test-car-destroy.cjs
const { chromium } = require('playwright');
const fs = require('fs');
const OUT = process.env.OUT || '/tmp/claude-0/s/730792368869/scratchpad/combat';
fs.mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--disable-dev-shm-usage'] });
  const ctx = await b.newContext({ viewport: { width: 800, height: 450 } });
  await ctx.addInitScript(() => { if (!sessionStorage.getItem('s')) { sessionStorage.setItem('s', '1'); localStorage.clear(); localStorage.setItem('gta-melbourne3d-save-v2', JSON.stringify({ version: 2, story: 2, money: 1000, progress: 3, flags: {} })); } });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => { errs.push(e.message.slice(0, 200)); log('PAGEERROR', e.message.slice(0, 200)); });
  const ok = (c, w) => { log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  await p.goto(`http://localhost:${process.env.PORT || 8786}/melbourne3d/index.html?old&webgl&quality=low&nointro&nofilm`, { timeout: 120000 });
  await p.waitForFunction(() => window.__city && __city.gameplay && __city.trafficSystem && __city.cast && __city.cast.ready && __city.vehiclePicker && __city.missions, null, { timeout: 480000 });
  await p.waitForTimeout(3000);
  const snap = async (f) => { // (a frame can come out blank in the software renderer: keep the fullest of a few)
    let best = null;
    for (let i = 0; i < 3; i++) { const buf = await p.screenshot({ timeout: 180000 }).catch((e) => { log('screenshot failed', f, e.message.slice(0, 60)); return null; }); if (buf && (!best || buf.length > best.length)) best = buf; await p.waitForTimeout(400); }
    if (best) fs.writeFileSync(OUT + f, best);
  };
  const sim = (secs) => p.evaluate((secs) => { for (let t = 0; t < secs - 1e-9; t += 0.05) { __city.gameplay.update(0.05); __city.cast.posePlayer(0.05); } }, secs).catch(() => {});
  const SPOT = { x: -240.68, z: -221 };
  const setup = () => p.evaluate((SPOT) => {
    const gp = __city.gameplay;
    gp.leaveCarNow(); __city.teleportTo(SPOT.x, SPOT.z, 0);
    const e = __city.controllerManager.entities.person;
    e.position.x = SPOT.x; e.position.z = SPOT.z; e.heading = 0; e.speed = 0;
    gp.health = 100; gp.combat.clear(); __city.wanted.reset?.(); gp.selectSlot(0); gp.giveAmmo('pistol');
  }, SPOT);
  await p.waitForFunction(() => !/Compiling scene shaders|Preparing shadows/.test(document.body.innerText), null, { timeout: 400000 }).catch(() => {});
  await p.evaluate(() => document.querySelector('[data-time="midday"]')?.click()); // (daylight, so the hulk can be seen)
  await setup(); await sim(2);

  // ---- headshots ------------------------------------------------------------------------------------------------------------
  const head = await p.evaluate(({ SPOT }) => {
    const gp = __city.gameplay, gm = gp.combat;
    const g = gm.spawn({ x: SPOT.x, z: SPOT.z + 8, weapon: 'pistol', hp: 150, sight: 0.1 });
    for (let t = 0; t < 1; t += 0.05) gp.update(0.05);
    const rnd = Math.random; Math.random = () => 0.5;
    g.y -= 0.45; gp.fire();
    for (let t = 0; t < 0.3; t += 0.05) gp.update(0.05);
    Math.random = rnd;
    const r = { dead: g.dead, part: gp.state.lastShot && gp.state.lastShot.part, hp: g.hp };
    gm.clear(); return r;
  }, { SPOT });
  ok(head.part === 'head' && head.dead, 'a pistol headshot kills a 150 hp gunman in one shot ' + JSON.stringify(head));
  const noKill = await p.evaluate(({ SPOT }) => {
    const gp = __city.gameplay, gm = gp.combat;
    const g = gm.spawn({ x: SPOT.x, z: SPOT.z + 8, weapon: 'pistol', hp: 150, sight: 0.1 }); g.noHeadKill = true;
    for (let t = 0; t < 1; t += 0.05) gp.update(0.05);
    const rnd = Math.random; Math.random = () => 0.5;
    g.y -= 0.45; gp.fire(); for (let t = 0; t < 0.3; t += 0.05) gp.update(0.05);
    Math.random = rnd; const r = { dead: g.dead, hp: g.hp }; gm.clear(); return r;
  }, { SPOT });
  ok(!noKill.dead && noKill.hp > 0, 'a noHeadKill story NPC survives the headshot ' + JSON.stringify(noKill));
  await setup();

  // ---- shoot a traffic car until it blows up ---------------------------------------------------------------------------------
  await p.evaluate(({ SPOT }) => {
    const ts = __city.trafficSystem, cars = ts.cars.filter((v) => !v.driven && !v.isPolice && !v.bus);
    const park = (v, x, z) => { ts.takeCar(v); ts.parkCar(v); v.x = x; v.z = z; v.prevX = x; v.prevZ = z; v.yaw = Math.PI / 2; v.yawOffset = 0; v.y = undefined; v.hits = 0; };
    window.__A = cars[0]; window.__B = cars[1];
    park(__A, SPOT.x - 2.2, SPOT.z + 7); park(__B, SPOT.x - 7, SPOT.z + 8.5); __A.paint = [0.75, 0.08, 0.06]; __B.paint = [0.1, 0.25, 0.7];
    __city.gameplay.carFire.subs.clear();
  }, { SPOT });
  await sim(1);
  const stages = new Set(); let smoke = 0, fire = 0, flames = 0, shots = 0, line = '', shotKind = '';
  for (let i = 0; i < 30; i++) {
    const r = await p.evaluate(() => { const gp = __city.gameplay; gp.fire(); for (let t = 0; t < 0.3; t += 0.05) gp.update(0.05); return { st: gp.carFire.stage(__A), hp: gp.carFire.hp(__A), kind: gp.state.lastShot?.kind, smoke: gp.carFire.cfx.smokeLive, flames: gp.carFire.cfx.flameLive, heat: __city.wanted.heat }; }).catch(() => null);
    if (!r) break;
    shots++; shotKind ||= r.kind; stages.add(r.st); line += `${r.st}:${Math.round(r.hp)} `;
    if (r.st === 1 && !smoke) { smoke = r.smoke; await snap('/car-smoking-800x450.png'); }
    if (r.st === 2) { fire = 1; flames = Math.max(flames, r.flames); break; }
  }
  log('shots to fire', shots, line, 'first hit kind', shotKind);
  ok(shotKind === 'car' || shotKind === '', 'the pistol hits the car (' + shotKind + ')');
  ok(stages.has(1) && stages.has(2), 'smoke then fire stages reached: ' + [...stages]);
  ok(smoke > 0 && flames > 0, `smoke puffs (${smoke}) and flames (${flames}) are live`);
  log('car A at', JSON.stringify(await p.evaluate(() => [__A.x, __A.gy, __A.z, __city.controllerManager.entities.person.position.x, __city.controllerManager.entities.person.position.z, __city.gameplay.carFire.cfx.flamePositions()])));
  await sim(1.5);
  await snap('/car-on-fire-800x450.png');
  const blasts0 = await p.evaluate(() => __city.gameplay.blastLog.length);
  await p.evaluate(() => { const gp = __city.gameplay; for (let t = 0; t < 4 && gp.carFire.stage(__A) < 3; t += 0.05) gp.update(0.05); gp.update(0.05); });
  const post = await p.evaluate(() => ({ st: __city.gameplay.carFire.stage(__A), burnt: !!__A.burnt, blasts: __city.gameplay.blastLog.length, parked: __A.parked, hpB: __city.gameplay.carFire.hp(__B), stB: __city.gameplay.carFire.stage(__B) }));
  ok(post.st === 3 && post.burnt && post.blasts > blasts0, 'it explodes after about 4 s of fire and leaves a burnt hulk ' + JSON.stringify(post));
  await p.waitForTimeout(300);
  await snap('/car-explosion-800x450.png');
  ok(post.hpB < 220 || post.stB > 0, 'the car next to it took blast damage (hp ' + Math.round(post.hpB) + ', stage ' + post.stB + ')');
  await sim(0.5);
  await p.waitForTimeout(2500); // (let the frame catch up: the first draw of the new effect materials can blank a frame)
  await snap('/car-hulk-800x450.png');
  await p.evaluate(() => { for (let t = 0; t < 12; t += 0.25) __city.gameplay.update(0.25); }); // (nobody saw it: the report reaches the police a few seconds later)
  ok((await p.evaluate(() => __city.wanted.heat)) > 0, 'shooting the car raised the wanted heat: ' + await p.evaluate(() => __city.wanted.heat));
  await p.evaluate(() => { for (let t = 0; t < 62; t += 0.5) __city.gameplay.update(0.5); });
  const gone = await p.evaluate(() => ({ parked: __A.parked, edge: !!__A.edge, tracked: __city.gameplay.carFire.subs.has(__A) }));
  ok(!gone.parked && !gone.tracked, 'the hulk is removed after about 60 s ' + JSON.stringify(gone));

  // ---- a rocket destroys at once; the player's own car burns and kills ---------------------------------------------------------
  const rocket = await p.evaluate(({ SPOT }) => {
    const gp = __city.gameplay, ts = __city.trafficSystem, v = ts.cars.find((c) => !c.driven && c !== __A && c !== __B && !c.burnt && !c.isPolice);
    ts.takeCar(v); ts.parkCar(v); v.x = SPOT.x + 20; v.z = SPOT.z + 20; v.prevX = v.x; v.prevZ = v.z;
    gp.explode(v.x, 1, v.z, { r: 9, dmg: 150 });
    for (let t = 0; t < 0.5; t += 0.05) gp.update(0.05);
    return { st: gp.carFire.stage(v), burnt: !!v.burnt };
  }, { SPOT });
  ok(rocket.st === 3 && rocket.burnt, 'a rocket blast destroys a car at once ' + JSON.stringify(rocket));
  await setup();
  await p.evaluate(() => __city.gameplay.pickCar('clubbie')); await p.waitForFunction(() => __city.controllerManager.activeMode === 'car', null, { timeout: 90000 });
  await sim(1);
  const dead = await p.evaluate(() => {
    const gp = __city.gameplay; const sub = (() => { gp.carFire.hurtPlayersCar(8); return [...gp.carFire.subs.values()].find((c) => c.kind === 'own'); })();
    for (let i = 0; i < 40; i++) gp.carFire.hurtPlayersCar(8);
    const st2 = sub ? sub.stage : -1;
    for (let t = 0; t < 4.5; t += 0.05) gp.update(0.05);
    return { st2, hp: gp.health, mode: __city.controllerManager.activeMode, dying: gp.state.dying };
  });
  ok(dead.st2 === 2 && (dead.hp <= 0 || dead.dying), 'a player who stays in the burning car dies ' + JSON.stringify(dead));
  await p.waitForTimeout(6000);

  // ---- Snake's car and the picker ----------------------------------------------------------------------------------------------
  await setup(); await sim(2);
  const ids = () => p.evaluate(() => { __city.vehiclePicker.open(true); const r = [...document.querySelectorAll('#vehicle-picker [data-vehicle]')].map((e) => e.dataset.vehicle); __city.vehiclePicker.open(false); return r; });
  const without = await ids();
  ok(!without.includes('skyline-snake') && without.includes('motorbike'), 'Snake\'s car is not in the picker without the flag; Motorbike is: ' + without.join(','));
  ok(await p.evaluate(() => !(__city.gameplay.carDrives && false) && __city.trafficSystem.cars.every((v) => !/snake/.test(v.spKind || ''))), 'and it is not in the traffic');
  await p.evaluate(() => __city.missions.setFlag('ownSnakeCar', true));
  const withFlag = await ids();
  const card = await p.evaluate(() => { __city.vehiclePicker.open(true); const c = document.querySelector('#vehicle-picker [data-vehicle="skyline-snake"]'); const t = c && c.textContent; __city.vehiclePicker.open(false); return t; });
  ok(withFlag.includes('skyline-snake') && /Snake's Aventador SVJ/.test(card || '') && /Earned\. He won't need it/.test(card || ''), 'with the flag it is listed: ' + card);
  await snap('/picker-snake-800x450.png');

  // ---- the motorbike ------------------------------------------------------------------------------------------------------------
  await p.evaluate(() => { __city.vehiclePicker.open(true); document.querySelector('#vehicle-picker [data-vehicle="motorbike"]').click(); });
  await p.waitForFunction(() => __city.controllerManager.activeMode === 'car' && /Motorbike/.test(__city.controllerManager.entities.car.label), null, { timeout: 90000 });
  await p.waitForTimeout(1500);
  const start = await p.evaluate(() => { const c = __city.controllerManager.entities.car; return { x: c.position.x, z: c.position.z }; });
  await p.keyboard.down('KeyW');
  let dist = 0, maxSpd = 0;
  for (let i = 0; i < 40 && dist < 32; i++) {
    await p.waitForTimeout(500);
    const r = await p.evaluate((s) => { const c = __city.controllerManager.entities.car; return { d: Math.hypot(c.position.x - s.x, c.position.z - s.z), v: c.speed }; }, start);
    dist = r.d; maxSpd = Math.max(maxSpd, r.v);
    if (i === 3) await snap('/motorbike-riding-800x450.png');
  }
  await p.keyboard.down('KeyA'); await p.waitForTimeout(900);
  await snap('/motorbike-leaning-800x450.png');
  await p.keyboard.up('KeyA'); await p.keyboard.up('KeyW');
  ok(dist >= 30, `rode the motorbike ${dist.toFixed(1)} m (top ${maxSpd.toFixed(1)} m/s)`);
  await p.evaluate(() => { const c = __city.controllerManager.entities.car; c.speed = 0; });
  await p.evaluate(() => __city.gameplay.exitCar());
  await p.waitForFunction(() => __city.controllerManager.activeMode === 'person', null, { timeout: 15000 }).catch(() => {});
  ok(await p.evaluate(() => __city.controllerManager.activeMode === 'person'), 'got off the motorbike');
  ok(errs.length === 0, 'no page errors ' + errs.join(' | '));
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
