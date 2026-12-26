// The rideable hot air balloon (js/balloon-ride.js), on Low: PASS/FAIL lines. Needs playwright and melbourne3d served from
// the repo root:  PORT=8765 PART=1 node melbourne3d/tools/melbourne/test-balloon.cjs   (OUT=dir saves pictures)
// PART=1: the float on plain numbers, a building in the way, the arrows, no stepping out in the air, going home, Kids mode.
// PART=2: an emulated phone: Teleport, climb in, burner, vent, land and get out, every step a tap.
const { chromium } = require('playwright');
const base = `http://localhost:${process.env.PORT || 8765}/melbourne3d/`, OUT = process.env.OUT, PART = +(process.env.PART || 1);
let failed = 0;
const check = (ok, name, extra = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? '  (' + extra + ')' : ''}`); };
const ready = (p) => p.waitForFunction(() => window.__city?.balloonRide && document.getElementById('loading-overlay')?.classList.contains('hidden'), null, { timeout: 250000 });

async function part1(b) {
  const p = await b.newPage({ viewport: { width: 480, height: 270 } }), errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(base + 'index.html?webgl&quality=low&nogovern&nointro&kids', { timeout: 200000 });
  await ready(p);
  await p.evaluate(() => { window.__fixedDt = 0.001; });
  const r = await p.evaluate(async () => {
    const C = window.__city, cm = C.controllerManager, A = C.balloonRide, M = await import('./js/balloon-ride.js'), S = A.state, o = {};
    const run = (secs, until) => { for (let k = 0; k < secs * 20; k++) { cm.update(0.05, k * 0.05); A.update(0.05, S); if (until && until()) return true; } return !until; };
    const key = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code }));
    const n = { x: 0, y: 0, z: 0, heading: 0, vx: 0, vy: 0, vz: 0, air: false };
    for (let k = 0; k < 200; k++) M.stepBalloon(n, { burn: true, vent: false, push: 0, turn: 0 }, 0.05, 0);
    o.up = +n.y.toFixed(1);
    let hit = 0; for (let k = 0; k < 2000 && n.y > 0; k++) { M.stepBalloon(n, { burn: false, vent: true, push: 0, turn: 0 }, 0.05, 0); if (n.y < 0.5 && !hit) hit = -n.vy; }
    o.down = { y: n.y, air: n.air, touch: +hit.toFixed(2) };
    C.selectMode('person'); cm.placePerson(M.HOME.x + 3, 1, M.HOME.z, 0);
    o.board = A.board() && cm.activeMode === 'helicopter' && cm.getActiveEntity().balloon === true;
    key('keydown', 'ArrowUp'); run(8); key('keyup', 'ArrowUp'); o.arrowUp = +S.y.toFixed(1);
    C.selectMode('car'); o.held = cm.activeMode === 'helicopter';
    o.noExit = !A.leave();
    key('keydown', 'ArrowDown'); run(4); key('keyup', 'ArrowDown'); o.arrowDown = +S.y.toFixed(1);
    // a building in the wind's way (the wind blows towards -x): it must rise over, never go in
    let c = null;
    for (const q of cm.colliders) if ((q.maxY ?? 0) > 40 && (q.maxY ?? 0) < 200 && q.maxX - q.minX > 12 && q.maxZ - q.minZ > 12 && (!c || Math.hypot(q.minX - M.HOME.x, q.minZ - M.HOME.z) < Math.hypot(c.minX - M.HOME.x, c.minZ - M.HOME.z))) c = q;
    // (starting in clear air to the east of it)
    let x0 = c.maxX + 12; while (A.roof(x0, (c.minZ + c.maxZ) / 2, 9) > 15 && x0 < c.maxX + 200) x0 += 4;
    Object.assign(S, { x: x0, z: (c.minZ + c.maxZ) / 2, y: 20, vx: -3, vy: 0, vz: 0, air: true }); cm.getActiveEntity().position.set(S.x, S.y, S.z);
    let inside = 0, top = 0;
    run(90, () => { for (const q of cm.nearColliders(S.x, S.z, 2)) if (S.x > q.minX - 1 && S.x < q.maxX + 1 && S.z > q.minZ - 1 && S.z < q.maxZ + 1 && S.y < (q.maxY ?? 30) - 0.5) { inside++; o.first ||= { at: [Math.round(S.x), +S.y.toFixed(1), Math.round(S.z)], q: [Math.round(q.minX), Math.round(q.maxX), Math.round(q.minZ), Math.round(q.maxZ), +(q.maxY ?? -1).toFixed(1)], x0: Math.round(x0) }; } top = Math.max(top, S.y); return S.x < c.minX; });
    o.building = { first: o.first, height: Math.round(c.maxY), inside, top: Math.round(top), past: Math.round(c.minX - S.x) };
    C.teleportTo(M.HOME.x + 5, M.HOME.z); o.teleport = cm.activeMode === 'person' && !cm.entities.helicopter.balloon && S.x === M.HOME.x && !S.air;
    // left somewhere: home again after a while
    S.x += 200; for (let k = 0; k < 1000; k++) A.update(0.05, { x: 0, y: 0, z: 0 }); o.home = S.x === M.HOME.x && S.z === M.HOME.z;
    o.icon = C.map.extraIcons?.some((i) => i.kind === 'balloon') ?? null;
    o.button = !!document.querySelector('[data-teleport="balloon"]');
    A.update(0.05, S); let draws = 0; C.scene.getObjectByName('RideBalloon').traverseVisible((m) => { if (m.isMesh) draws++; }); o.draws = draws;
    return o;
  });
  console.log(JSON.stringify(r));
  check(r.up > 45, 'the burner lifts it', `${r.up} m in 10 s`);
  check(r.down.y === 0 && !r.down.air && r.down.touch < 2, 'venting sets it down softly', JSON.stringify(r.down));
  check(r.board, 'you can climb in (Kids mode)');
  check(r.arrowUp > 12 && r.arrowDown < r.arrowUp, 'the up and down arrows burn and vent', `${r.arrowUp} then ${r.arrowDown}`);
  check(r.held && r.noExit, 'you cannot leave it in the air');
  check(!r.building.inside && r.building.past >= 0, 'it rises over a building, never through', JSON.stringify(r.building));
  check(r.teleport, 'a teleport sets you down and sends it home');
  check(r.home, 'left away from the park it goes home');
  check(r.icon !== false && r.button, 'it has a map marker and a Teleport entry', `icon ${r.icon}`);
  check(r.draws <= 4, 'four draws or fewer', `${r.draws}`);
  check(!errs.length, 'no page errors', errs.slice(0, 3).join(' | '));
}

async function part2(b) {
  const ctx = await b.newContext({ viewport: { width: 740, height: 360 }, hasTouch: true, isMobile: true }), p = await ctx.newPage(), errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  const shot = (n) => OUT && p.screenshot({ path: `${OUT}/${n}.png` });
  const cdp = await ctx.newCDPSession(p), touch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  const mid = async (s) => { const r = await p.locator(s).boundingBox(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; };
  const until = (f, t = 200000) => p.waitForFunction(f, null, { timeout: t, polling: 500 });
  await p.goto(base + 'index.html?webgl&quality=low&nogovern&nointro', { timeout: 200000 });
  await ready(p);
  await p.locator('#btn-teleport').tap(); await p.locator('[data-fold=places] summary').tap(); await p.locator('[data-teleport="balloon"]').tap();
  await until(() => window.__city.balloonRide.near()); await p.waitForTimeout(5000); await shot('balloon-ground');
  check(true, 'phone: Teleport puts you beside the basket');
  await p.setViewportSize({ width: 360, height: 740 }); await p.waitForTimeout(3000); await shot('balloon-portrait');
  const box = await p.locator('.in-prompt[data-balloon]').boundingBox(), stick = await p.locator('#touch-stick').boundingBox(), jump = await p.locator('[data-touch-action="up"]').boundingBox();
  const apart = (a, c) => a.x + a.width <= c.x || c.x + c.width <= a.x || a.y + a.height <= c.y || c.y + c.height <= a.y;
  check(apart(box, stick) && apart(box, jump), 'phone, portrait: the button is clear of the controls');
  await p.setViewportSize({ width: 740, height: 360 }); await p.waitForTimeout(3000);
  await p.locator('.in-prompt[data-balloon]').tap();
  await until(() => window.__city.balloonRide.riding());
  const up = await mid('[data-touch-action="up"]'), dn = await mid('[data-touch-action="down"]');
  await touch('touchStart', [{ ...up, id: 1 }]);
  await until(() => window.__city.balloonRide.state.y > 55); await shot('balloon-air'); await touch('touchEnd', []);
  if (OUT) { await p.setViewportSize({ width: 360, height: 740 }); await p.waitForTimeout(2500); await shot('balloon-air-portrait'); await p.setViewportSize({ width: 740, height: 360 }); await p.waitForTimeout(1500); }
  check(true, 'phone: holding Burner rises');
  const y = await p.evaluate(() => window.__city.balloonRide.state.y);
  await touch('touchStart', [{ ...dn, id: 2 }]);
  await until(() => window.__city.balloonRide.state.y < 40);
  check(y > 40, 'phone: holding Vent sinks');
  await touch('touchEnd', []);
  // (brought back low over the park, so the rest of the way down does not take all day)
  await p.evaluate(() => { const A = window.__city.balloonRide; Object.assign(A.state, { x: 920, z: 60, y: 9, vx: 0, vy: 0, vz: 0, air: true }); A.ent.position.set(920, 9, 60); });
  await touch('touchStart', [{ ...dn, id: 3 }]);
  await until(() => !window.__city.balloonRide.state.air); await touch('touchEnd', []);
  await p.locator('.in-prompt[data-balloon]', { hasText: 'Get out' }).tap();
  await until(() => window.__city.controllerManager.activeMode === 'person');
  check(true, 'phone: lands and one tap gets out');
  check(!errs.length, 'phone: no page errors', errs.slice(0, 3).join(' | '));
}

(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try { await (PART === 2 ? part2 : part1)(b); } catch (e) { check(false, 'ran to the end', e.message.slice(0, 300)); }
  await b.close();
  process.exit(failed ? 1 : 0);
})();
