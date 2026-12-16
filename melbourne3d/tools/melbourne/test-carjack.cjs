// tools/melbourne/test-carjack.cjs: carjacking (js/carjack.js, js/gameplay.js). Serve the repo root (python3 -m http.server 8765), then:
//   [PORT=8765] [OUT=/dir] node melbourne3d/tools/melbourne/test-carjack.cjs
// 1. the player jacks a car in the traffic: the sequence completes, the player ends up driving, the victim is out and fleeing
// 2. a forced NPC jack (__city.carjack.debugNpcJack()): a thief walks up, the driver is dragged out, an NPC drives off in that car
// Mid-animation screenshots go to OUT/jack-*.png (default /tmp/claude-0/s/048249807203/scratchpad).
const { chromium } = require('playwright');
const fs = require('fs');
const OUT = process.env.OUT || '/tmp/claude-0/s/048249807203/scratchpad';
fs.mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: 960, height: 600 }, deviceScaleFactor: 1 });
  await ctx.addInitScript(() => {
    if (!sessionStorage.getItem('s')) { sessionStorage.setItem('s', '1'); localStorage.clear(); localStorage.setItem('gta-melbourne3d-save-v2', JSON.stringify({ version: 2, story: 2, money: 1000, progress: 3, flags: {} })); }
  });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
  const ok = (c, w) => { log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  await p.goto(`http://localhost:${process.env.PORT || 8765}/melbourne3d/index.html?webgl&quality=low&nointro&nofilm&story&police=1`, { timeout: 120000 });
  await p.waitForFunction(() => window.__city && __city.gameplay && __city.carjack && __city.cast && __city.trafficSystem, null, { timeout: 480000 });
  await p.waitForTimeout(3000);
  await p.evaluate(() => { document.querySelector('[data-mode="person"]')?.click(); __city.carjack.enabled = false; });

  // a traffic car with a driver near the player: put the player a few metres from its door
  async function findCar() {
    for (let i = 0; i < 40; i++) {
      const r = await p.evaluate(() => {
        const cm = __city.controllerManager, pe = cm.entities.person;
        const v = __city.trafficSystem.cars.find((c) => c.edge && !c.driven && !c.parked && !c.bus && !c.isPolice && Math.hypot(c.x - pe.position.x, c.z - pe.position.z) < 60);
        if (!v) return null;
        return { x: v.x, z: v.z, yaw: v.yaw };
      });
      if (r) return r;
      await p.evaluate(() => { const cm = __city.controllerManager; __city.gameplay.leaveCarNow(); cm.placePerson(0, cm.getGroundHeight(0, 0, 'person'), 0, 0); });
      await p.waitForTimeout(1500);
    }
    return null;
  }
  const car = await findCar();
  ok(!!car, 'a traffic car with a driver is near the player');
  if (!car) { await b.close(); return; }

  // --- the player's jack ---
  await p.evaluate(() => {
    const cm = __city.controllerManager, pe = cm.entities.person, tr = __city.trafficSystem;
    const v = tr.cars.filter((c) => c.edge && !c.bus && !c.isPolice).sort((a, b) => Math.hypot(a.x - pe.position.x, a.z - pe.position.z) - Math.hypot(b.x - pe.position.x, b.z - pe.position.z))[0];
    window.__v = v;
    const d = { x: v.x - Math.cos(v.yaw) * 4.5, z: v.z + Math.sin(v.yaw) * 4.5 };
    __city.gameplay.leaveCarNow();
    cm.placePerson(d.x, cm.getGroundHeight(d.x, d.z, 'person'), d.z, 0);
    __city.cameraSystem.resetForTeleport();
  });
  await p.waitForTimeout(1200);
  await p.evaluate(() => { __city.gameplay.tryEnter(); });
  // (waits for the sequence to start, then shoots it mid-way)
  await p.waitForFunction(() => __city.gameplay.state.boarding?.jack, null, { timeout: 60000, polling: 100 });
  let shots = 0;
  const shot = async (t0, name) => {
    await p.waitForFunction((t) => !__city.gameplay.state.boarding || __city.gameplay.state.boarding.t >= t, t0, { timeout: 30000, polling: 30 });
    if (await p.evaluate(() => !!__city.gameplay.state.boarding)) { await p.screenshot({ path: `${OUT}/${name}.png` }); shots++; }
  };
  await shot(0.65, 'jack-1-grab');
  await shot(1.05, 'jack-2-yank');
  await p.waitForFunction(() => __city.gameplay.state.mode === 'car', null, { timeout: 60000, polling: 100 });
  ok(true, 'the jack completed and the player is driving');
  ok(await p.evaluate(() => __city.controllerManager.activeMode === 'car' && !__city.gameplay.state.boarding), 'mode is car, sequence over');
  ok(await p.evaluate(() => window.__v.driven === true), 'the jacked traffic car is now the player\'s');
  const vic = await p.evaluate(() => { const j = __city.carjack.victims[0]; return j ? { t: j.t, at: j.at } : null; });
  ok(!!vic, 'the victim exists after the jack');
  // the victim ends up out of the car and running
  await p.waitForFunction(() => { const j = __city.carjack.victims[0]; return !j || j.t > 3.4; }, null, { timeout: 90000, polling: 100 });
  const fl = await p.evaluate(() => {
    const j = __city.carjack.victims[0], v = window.__v;
    if (!j) return { gone: true };
    return { d: Math.hypot(j.at.x - v.x, j.at.z - v.z), speed: j.pose.speed || 0, fall: j.pose.fall, fight: j.fightback };
  });
  ok(fl.gone || fl.d > 2.2, `the victim is out of the car (${fl.gone ? 'already gone' : fl.d.toFixed(1) + ' m away'})`);
  ok(fl.gone || fl.fall === 0, 'the victim is back on their feet');

  // --- an NPC jack ---
  await p.evaluate(() => { __city.gameplay.exitCar(true); __city.gameplay.leaveCarNow(); const cm = __city.controllerManager; cm.placePerson(0, cm.getGroundHeight(0, 0, 'person'), 0, 0); });
  await p.waitForTimeout(2500);
  const started = await p.evaluate(async () => {
    for (let i = 0; i < 30; i++) { if (__city.carjack.debugNpcJack()) { window.__nv = __city.carjack.npc.car; return true; } await new Promise((r) => setTimeout(r, 1000)); }
    return false;
  });
  ok(started, 'debugNpcJack() started an NPC jack');
  if (started) {
    // (software rendering runs few frames: the carjack logic is stepped by hand, 0.1 s at a time)
    const stepUntil = (cond) => p.evaluate(async (cond) => { const f = new Function(`return (${cond})`); for (let i = 0; i < 400 && !f(); i++) { __city.carjack.step(0.1); if (i % 5 === 0) await new Promise((r) => setTimeout(r, 30)); } return f(); }, cond);
    ok(await stepUntil("__city.carjack.npc?.state === 'jack' && __city.carjack.npc.t > 0.9"), 'the thief walked up to the car and started the jack');
    await p.waitForTimeout(600);
    await p.screenshot({ path: `${OUT}/jack-3-npc.png` }); shots++;
    ok(await p.evaluate(() => !!__city.carjack.npc.victim || __city.carjack.victims.length > 0), 'the NPC thief hauled the driver out');
    ok(await stepUntil("__city.carjack.npc?.state === 'drive'"), 'an NPC is driving the car');
    await p.evaluate(() => { for (let i = 0; i < 30; i++) __city.carjack.step(0.1); }); // (three seconds of pulling away)
    ok(await p.evaluate(() => { const v = window.__nv; return v.npcDriver === true; }), 'the car is flagged NPC-driven');
    ok(await p.evaluate(() => __city.carjack.log.join(',').startsWith('start,jack,victim,drive')), 'sequence: start, jack, victim, drive');
  }
  ok(shots >= 1, `${shots} mid-animation screenshots saved`);
  ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
