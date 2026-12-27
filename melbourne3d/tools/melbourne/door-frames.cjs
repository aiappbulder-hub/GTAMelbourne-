// tools/melbourne/door-frames.cjs: frame sequences of the walk-in door cut scenes (js/door-scene.js), for the eye.
// node tools/melbourne/door-frames.cjs <casino|penthouse|quiet> <out-dir> [in|out|both]
// Walks the player into the street door (holding W) and screenshots the scene as it plays; then (out/both) walks into the
// door from inside and does the same.
const { chromium } = require('playwright');
const fs = require('fs');
const PORT = process.env.PORT || 8765;
const [, , WHICH = 'casino', OUT = '/tmp/door-frames', DIR = 'both'] = process.argv;
fs.mkdirSync(OUT, { recursive: true });
const MOD = { casino: 'casino', penthouse: 'penthouse', quiet: 'interiors' }[WHICH];
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await (await b.newContext({ viewport: { width: 800, height: 500 } })).newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(`http://localhost:${PORT}/melbourne3d/index.html?old&webgl&quality=low&nointro&nofilm`, { timeout: 120000 });
  await p.waitForFunction((m) => window.__city && __city[m] && __city.gameplay && __city.doorScene, MOD, { timeout: 480000 });
  await p.waitForTimeout(3000);
  const frames = async (tag) => {
    let n = 0;
    await p.waitForFunction(() => __city.doorScene.active, null, { timeout: 120000, polling: 100 });
    await p.keyboard.up('KeyW');
    while (n < 40 && await p.evaluate(() => __city.doorScene.active)) {
      await p.screenshot({ path: `${OUT}/${tag}-${String(n).padStart(2, '0')}.png` });
      console.log(tag, n, JSON.stringify(await p.evaluate(() => __city.doorScene.debug())));
      n++;
      await p.waitForTimeout(250);
    }
    await p.waitForTimeout(1200);
    await p.screenshot({ path: `${OUT}/${tag}-end.png` });
    console.log(tag, 'end: camera', JSON.stringify(await p.evaluate(() => { const c = __city.cameraSystem.camera.position, e = __city.controllerManager.entities.person; return { cam: [c.x, c.y, c.z].map((v) => +v.toFixed(2)), me: [e.position.x, e.position.y, e.position.z].map((v) => +v.toFixed(2)), h: +e.heading.toFixed(2), fade: getComputedStyle(document.querySelector('.ds-fade')).opacity }; })));
  };
  if (DIR !== 'out') {
    const door = await p.evaluate((m) => __city[m].door, MOD);
    await p.evaluate(([x, z, h]) => { const cm = __city.controllerManager; __city.gameplay.leaveCarNow(); cm.placePerson(x, cm.getGroundHeight(x, z, 'person'), z, h); __city.cameraSystem.resetForTeleport(); },
      [door.x + Math.sin(door.heading) * 3, door.z + Math.cos(door.heading) * 3, door.heading + Math.PI]);
    await p.waitForTimeout(6000);
    await p.keyboard.down('KeyW');
    await frames('in');
    console.log('inside:', await p.evaluate((m) => __city[m].inside, MOD));
  }
  if (DIR !== 'in') {
    if (!(await p.evaluate((m) => __city[m].inside, MOD))) await p.evaluate((m) => __city[m].enter(), MOD);
    const ex = await p.evaluate((m) => __city[m].exitApproach, MOD);
    await p.evaluate((e) => { __city.controllerManager.placePerson(e.x, e.y, e.z, e.heading); __city.cameraSystem.resetForTeleport(); }, ex);
    await p.waitForTimeout(3000);
    await p.keyboard.down('KeyW');
    await frames('out');
    console.log('inside:', await p.evaluate((m) => __city[m].inside, MOD));
  }
  console.log('errors:', errs.slice(0, 5));
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
