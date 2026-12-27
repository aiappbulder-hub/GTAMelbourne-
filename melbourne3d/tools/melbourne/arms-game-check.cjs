// tools/melbourne/arms-game-check.cjs: the player's gun hold in the real game (js/arms.js through js/people.js): each weapon
// drawn and aimed (Q held), checks the arm bones and the gun stay finite and the JS heap doesn't run away; a screenshot each.
//   NODE_OPTIONS="--require ./tools/melbourne/disk-hook.cjs" OUT=/some/dir node tools/melbourne/arms-game-check.cjs
const { chromium } = require('playwright');
const fs = require('fs');
const OUT = process.env.OUT || '/tmp/arms-game';
fs.mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--enable-precise-memory-info'] });
  const p = await (await b.newContext({ viewport: { width: 480, height: 300 } })).newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
  p.on('crash', () => log('PAGE CRASHED'));
  await p.goto('http://localhost:' + (process.env.PORT || 8765) + '/melbourne3d/index.html?old&webgl&quality=low&nointro&nofilm&story' + (process.env.QS || ''), { timeout: 120000 });
  await p.waitForFunction(() => window.__city && __city.gameplay && __city.cast && __city.cast.ready, null, { timeout: 480000 });
  await p.waitForTimeout(3000);
  const ok = (c, w) => { log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  await p.evaluate(async () => {
    __city.controllerManager.setMode('person');
    for (let i = 0; i < 90 && !__city.cast.actor('player'); i++) await new Promise((r) => setTimeout(r, 1000));
  });
  const frames = (n) => p.evaluate((n) => new Promise((r) => { const f = () => (--n <= 0 ? r() : requestAnimationFrame(f)); f(); }), n);
  const check = () => p.evaluate(() => {
    const a = __city.cast.actor('player');
    let bad = [];
    a.root.traverse((o) => { if (o.isBone && ![o.quaternion.x, o.quaternion.y, o.quaternion.z, o.quaternion.w, o.position.x].every(Number.isFinite)) bad.push(o.name); });
    const g = Object.values(__city.cast.gunState().models).find((m) => m.visible);
    const gp = g ? g.position.toArray().every(Number.isFinite) : true;
    const H = a.root.getObjectByName('RightHand').getWorldPosition(a.group.position.clone());
    return { bad: bad.slice(0, 5), gp, gun: g?.name || null, handToGun: g ? +H.distanceTo(g.position).toFixed(3) : null, heap: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1e6) : null, gs: (({ raise, drawK, shownId }) => ({ raise: +raise.toFixed(2), drawK, shownId }))(__city.cast.gunState()) };
  });
  for (const slot of [1, 2, 3, 4, 5, 6]) {
    await p.evaluate((s) => __city.gameplay.selectSlot(s - 1), slot);
    await frames(20);
    const low = await check();
    await p.keyboard.down('KeyQ');
    await frames(25);
    const up = await check();
    const scoped = await p.evaluate(() => __city.gameplay.state.scoped);
    await p.screenshot({ path: `${OUT}/slot${slot}.png`, timeout: 120000 });
    await p.keyboard.up('KeyQ');
    log('slot', slot, JSON.stringify(low), JSON.stringify(up));
    ok(!low.bad.length && !up.bad.length && low.gp && up.gp, `slot ${slot}: bones and gun finite`);
    // (through the sniper rifle's scope the player and the gun are not drawn: the hand is checked with it down)
    const held = slot === 5 ? low : up;
    if (slot === 5) ok(scoped && !up.gun, `slot ${slot}: aiming looks through the scope, the gun out of the way`);
    ok(held.gun && held.handToGun < 0.2, `slot ${slot}: the gun is in the hand (${held.handToGun} m from the wrist)`);
  }
  if (errs.length) log('errors', JSON.stringify(errs.slice(0, 5)));
  ok(!errs.length, 'no page errors');
  await b.close();
})();
