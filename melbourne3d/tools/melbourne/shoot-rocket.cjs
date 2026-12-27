// Screenshot helper: a rocket blast 14 m ahead of the player (PORT=8787 OUT=dir node melbourne3d/tools/melbourne/shoot-rocket.cjs)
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

  await p.waitForFunction(() => !/Compiling scene shaders|Preparing shadows/.test(document.body.innerText), null, { timeout: 400000 }).catch(() => {});
  await p.evaluate(() => document.querySelector('[data-time="midday"]')?.click());
  await setup(); await sim(2);
  await p.waitForFunction(() => __city.gameplay.carFire.cfx.fxReady, null, { timeout: 60000 }).catch(() => {});
  // a rocket blast 14 m ahead (r 9): the live loop keeps running during a (slow) screenshot, so fire a few and keep the one that caught the fireball
  let best = null;
  for (let i = 0; i < 6; i++) {
    await p.evaluate(({ SPOT, i }) => { __city.gameplay.explode(SPOT.x + 1, 12.2, SPOT.z + 14, { r: 9, dmg: 150 }); for (let t = 0; t < 0.2 + 0.1 * (i % 3); t += 0.05) __city.gameplay.update(0.05); }, { SPOT, i });
    const buf = await p.screenshot({ timeout: 180000 }).catch(() => null);
    const live = await p.evaluate(() => __city.gameplay.carFire.cfx.explosionLive);
    log('shot', i, 'explosion sprites live', live);
    if (buf && live > 0 && (!best || buf.length > best.length)) best = buf;
    await p.waitForTimeout(1500);
  }
  if (best) fs.writeFileSync(OUT + '/rocket-explosion-800x450.png', best);
  ok(errs.length === 0, 'no page errors ' + errs.join(' | '));
  await b.close();
})();
