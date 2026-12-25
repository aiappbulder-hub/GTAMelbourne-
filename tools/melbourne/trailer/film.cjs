// Films trailer shots in the game's engine. Serve the repo root (PORT, default 8793), then:
//   node film.cjs prev name...   3 stills per shot at 640x360 (OUT/prev)
//   node film.cjs full name...   every frame at 1280x720, 24 fps (OUT/frames/name/NNNN.jpg)
// Shots are in shots.js (page side). Frames are read off the canvas, so no page UI is in them.
const { chromium } = require('playwright'), fs = require('fs'), path = require('path');
const [mode, ...names] = process.argv.slice(2), full = mode === 'full';
const OUT = process.env.OUT || '/tmp/claude-0/s/118523784818/scratchpad/trailer';
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--js-flags=--max-old-space-size=3500', '--disable-dev-shm-usage'] });
  const ctx = await b.newContext({ viewport: full ? { width: 1280, height: 720 } : { width: 640, height: 360 } });
  await ctx.addInitScript(() => Object.defineProperty(window, 'speechSynthesis', { value: undefined }));
  const p = await ctx.newPage();
  p.on('pageerror', (e) => log('ERR', e.message.slice(0, 200)));
  p.on('console', (m) => { if (/^(beach|wg|kick)/.test(m.text())) log(m.text()); });
  await p.exposeFunction('saveFrame', (name, i, url) => {
    const d = path.join(OUT, full ? 'frames' : 'prev', full ? name : ''); fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, full ? `${String(i).padStart(4, '0')}.jpg` : `${name}-${i}.jpg`), Buffer.from(url.split(',')[1], 'base64'));
    if (i % 12 === 0) log(name, 'frame', i);
  });
  await p.goto(`http://localhost:${process.env.PORT || 8793}/melbourne3d/index.html?webgl&nogovern&nointro&nofilm&freeroam&quality=${process.env.Q || 'medium'}`, { timeout: 300000 });
  await p.waitForFunction(() => window.__city?.rooPlayer && __city.cast?.ready && __city.knockdown && document.getElementById('loading-overlay')?.classList.contains('hidden'), null, { timeout: 500000, polling: 500 });
  log('loaded');
  await p.addScriptTag({ path: path.join(__dirname, 'shots.js') });
  p.setDefaultTimeout(0);
  for (const n of names) {
    log('shot', n);
    try { log(n, await p.evaluate(([n, full]) => window.__film(n, full), [n, full])); } catch (e) { log('FAILED', n, e.message.slice(0, 500)); }
  }
  await b.close();
})();
