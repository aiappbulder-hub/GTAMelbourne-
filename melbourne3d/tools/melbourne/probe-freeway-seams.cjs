// tools/melbourne/probe-freeway-seams.cjs: screenshots along the freeways for hunting seams (gaps, steps, overlaps, missing
// barriers, sky through a deck, open tunnel portals). Run from melbourne3d/ with the repo root served on 8765 (or the
// disk hook of tools/melbourne/disk-hook.cjs):
//   node tools/melbourne/probe-freeway-seams.cjs OUTDIR 'name:x,z,h,eye:lx,lz,lh' ...
// x,z is the eye's place on the map, h the deck's height over the ground there (the way's `h`, from js/freeway-data.js:
// 0 at grade, 19 on a CityLink viaduct, -7 in a tunnel), eye the metres above the deck (1.5 = car height), and lx,lz,lh
// the point looked at (lh over the ground, as h). The game loop is stopped and the frame is plain renderer.render at
// 960x600, deviceScaleFactor 1, saved to OUTDIR/name.png. TIME=midnight sets the time of day. WAIT=ms to stream chunks.
const { chromium } = require('playwright');
const fs = require('node:fs');
(async () => {
  const [out, ...vs] = process.argv.slice(2);
  fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: 960, height: 600 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message.slice(0, 160)));
  await p.goto('http://localhost:' + (process.env.PORT || 8765) + '/melbourne3d/index.html?old&webgl&nointro&nofilm' + (process.env.Q || ''), { timeout: 120000 });
  await p.waitForFunction(() => window.__city && __city.gameplay, null, { timeout: 480000 });
  await p.waitForTimeout(6000);
  for (const v of vs) {
    const [name, pos, look] = v.split(':');
    const P = pos.split(',').map(Number), L = look.split(',').map(Number);
    await p.evaluate(({ T, L }) => { if (T) document.querySelector(`[data-time="${T}"]`)?.click(); __city.teleportTo(L[0], L[1], 0); }, { T: process.env.TIME || '', L });
    await p.waitForTimeout(+(process.env.WAIT || 5000));
    const url = await p.evaluate(async ({ P, L }) => {
      const R = __city.renderer, cam = __city.cameraSystem.camera.clone();
      window.__probeLoop = window.__probeLoop || R.getAnimationLoop();
      R.setAnimationLoop(null);
      const g = (x, z) => __city.controllerManager.getGroundHeight(x, z, 'person');
      cam.position.set(P[0], g(P[0], P[1]) + P[2] + P[3], P[1]);
      cam.lookAt(L[0], g(L[0], L[1]) + L[2], L[1]); cam.updateMatrixWorld(true);
      await R.renderAsync(__city.scene, cam);
      const c = document.createElement('canvas'); c.width = R.domElement.width; c.height = R.domElement.height;
      c.getContext('2d').drawImage(R.domElement, 0, 0);
      R.setAnimationLoop(window.__probeLoop);
      return c.toDataURL('image/png');
    }, { P, L });
    fs.writeFileSync(`${out}/${name}.png`, Buffer.from(url.split(',')[1], 'base64'));
    console.log('shot', name);
  }
  if (errs.length) console.log('errors', JSON.stringify(errs.slice(0, 3)));
  await b.close();
})().catch((e) => { console.error('ERR', e.message.slice(0, 300)); process.exit(1); });
