// tools/melbourne/test-intro-ground.cjs: every shot of the intro (js/intro.js) has its people standing on the ground and its camera
// above it: the city is on hills, and shots written for a flat map once filmed it from underneath. Serve the repo root: PORT=8765.
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await (await b.newContext({ viewport: { width: 480, height: 240 }, serviceWorkers: 'block' })).newPage(), errs = [];
  p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
  const ok = (c, w) => { console.log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  await p.goto(`http://localhost:${process.env.PORT || 8765}/melbourne3d/index.html?old&webgl&quality=low&nogovern&nointro&nofilm`);
  await p.waitForFunction(() => window.__city?.intro && __city.cast?.ready && __city.gameplay, null, { timeout: 300000 });
  await p.evaluate(() => __city.intro.jump(0));
  let people = 0;
  for (let i = 0; i < 8; i++) {
    let r;
    for (let k = 0; k < 12; k++) { // (the actors' models load as they are wanted)
      await p.evaluate((i) => __city.intro.jump(i, 1), i); await p.waitForTimeout(700);
      r = await p.evaluate(async () => {
        const { terrainHeight } = await import('./js/terrain.js'), c = __city.cameraSystem.camera.position, off = [];
        __city.scene.traverse((o) => { const q = o.position; if (/^Person:/.test(o.name) && o.visible && Math.hypot(q.x - c.x, q.z - c.z) < 12) off.push(+(q.y - terrainHeight(q.x, q.z)).toFixed(2)); });
        return { eye: +(c.y - terrainHeight(c.x, c.z)).toFixed(1), off };
      });
      if (r.eye > 1.2 && (r.off.length || ![2, 3, 4, 5].includes(i))) break; // (and the first frame may not be drawn yet)
    }
    people += r.off.length;
    ok(r.eye > 1.2 && r.off.every((d) => d > -0.1 && d < 0.6), `shot ${i}: camera ${r.eye} m above the ground, people at ${JSON.stringify(r.off)}`);
  }
  ok(people >= 7, `the people are there (${people})`);
  ok(!errs.length, `no page errors ${JSON.stringify(errs)}`);
  await b.close();
})().catch((e) => { console.error('ERR', e.message.slice(0, 300)); process.exit(1); });
