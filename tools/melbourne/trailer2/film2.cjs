// node film2.cjs prev|full name...  (serve the worktree on PORT, default 8821). Frames: OUT/frames/<name>/NNNN.jpg; full skips done shots.
const { chromium } = require('playwright'), fs = require('fs'), path = require('path');
const [mode, ...names] = process.argv.slice(2), full = mode === 'full';
const S = '/tmp/claude-0/s/118523784818/scratchpad', OUT = process.env.OUT || S + '/trailer2';
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const { lines } = require('./lines.cjs');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--js-flags=--max-old-space-size=3500', '--disable-dev-shm-usage'] });
  const ctx = await b.newContext({ viewport: full ? { width: 1280, height: 720 } : { width: 640, height: 360 } });
  await ctx.addInitScript(() => { Object.defineProperty(window, 'speechSynthesis', { value: undefined }); localStorage.clear(); });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => log('ERR', e.message.slice(0, 200)));
  await p.exposeFunction('saveFrame', (name, i, url) => {
    const d = path.join(OUT, full ? 'frames' : 'prev', full ? name : ''); fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, full ? `${String(i).padStart(4, '0')}.jpg` : `${name}-${i}.jpg`), Buffer.from(url.split(',')[1], 'base64'));
    if (i % 12 === 0) log(name, 'frame', i);
  });
  await p.goto(`http://localhost:${process.env.PORT || 8821}/melbourne3d/index.html?rat&webgl&nogovern&nointro&nofilm&nopolice&quality=${process.env.Q || 'medium'}`, { timeout: 600000 });
  await p.waitForFunction(() => window.__city?.missions && __city.voices && __city.rooPlayer && __city.cast?.ready && document.getElementById('loading-overlay')?.classList.contains('hidden'), null, { timeout: 600000, polling: 500 });
  log('loaded');
  await p.addScriptTag({ path: path.join(__dirname, '../trailer/shots.js') });
  await p.evaluate((l) => { window.LINES = l; }, lines(true));
  await p.addScriptTag({ path: path.join(__dirname, 'shots2.js') });
  p.setDefaultTimeout(0);
  for (const n of names) {
    const done = path.join(OUT, 'frames', n, 'done');
    if (full && fs.existsSync(done)) { log('skip', n); continue; }
    log('shot', n);
    try {
      await p.evaluate((l) => Object.assign(window.LINES, l), lines(true));
      const r = await p.evaluate(([n, full]) => window.__film(n, full), [n, full]); log(n, r);
      if (full && r.startsWith('done')) fs.writeFileSync(done, r);
    } catch (e) { log('FAILED', n, e.message.slice(0, 500)); }
  }
  await b.close();
})();
