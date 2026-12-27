// tools/melbourne/view.cjs: screenshots from fixed cameras, for checking how something looks. Serve the repo root on port
// 8765, then: node tools/melbourne/view.cjs OUTDIR 'name:px,py,pz:lx,ly,lz' ...  (eye and target in world metres)
// TIME=midnight (or another [data-time] id) sets the time of day first; BURST=1 lights Crown's fire towers. Each view borrows the first scenic camera slot (SCENIC_VIEWS is live in js/cameras.js).
const { chromium } = require('playwright');
(async () => {
  const [out, ...views] = process.argv.slice(2);
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: 960, height: 600 }, deviceScaleFactor: 1 });
  if (process.env.DISK) await require('./disk-route.cjs')(ctx, process.env.PORT || 8765); // (no web server: files from disk)
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message.slice(0, 160)));
  await p.goto('http://localhost:' + (process.env.PORT || 8765) + '/melbourne3d/index.html?old&webgl&nointro&nofilm' + (process.env.Q || ''), { timeout: 120000 });
  await p.waitForFunction(() => window.__city && __city.gameplay, null, { timeout: 480000 });
  await p.waitForTimeout(8000); // (the first frames after loading come out black)
  for (const v of views) {
    const [name, pos, look] = v.split(':');
    const P = pos.split(',').map(Number), L = look.split(',').map(Number);
    await p.evaluate(async ({ P, L, T, B }) => {
      if (T) document.querySelector(`[data-time="${T}"]`)?.click(); // (set again for each view: the game sets its own once it starts)
      const { SCENIC_VIEWS } = await import('/melbourne3d/js/city-config.js');
      Object.assign(SCENIC_VIEWS.centralPark, { pos: P, look: L }); delete SCENIC_VIEWS.centralPark.centre;
      __city.teleportTo(L[0], L[2], 0);
      __city.selectCamera('centralPark');
      if (B) window.__melbNight?.burstAll(true); // BURST=1: Crown's fire towers all alight
    }, { P, L, T: process.env.TIME || '', B: !!process.env.BURST });
    await p.waitForTimeout(+(process.env.WAIT || 14000));
    await p.screenshot({ path: `${out}/${name}.png` });
    console.log('shot', name);
  }
  if (errs.length) console.log('errors', JSON.stringify(errs.slice(0, 3)));
  await b.close();
})().catch((e) => { console.error('ERR', e.message.slice(0, 300)); process.exit(1); });
