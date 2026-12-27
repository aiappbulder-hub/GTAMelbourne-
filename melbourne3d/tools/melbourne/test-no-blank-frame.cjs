// The frame-rate governor changes the render scale while you drive. Every frame the browser shows must hold a picture:
// samples the canvas at the end of each frame over forced scale changes. PORT, OLD=1 (print only, for the version before)
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 640, height: 320 } }); p.setDefaultTimeout(240000);
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  await p.addInitScript(() => {
    window.__sizes = []; window.__blank = [];
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (t, a) { const c = get.call(this, t, a); if (/webgl/.test(t) && this.isConnected) window.__gl = c; return c; };
    const raf = window.requestAnimationFrame.bind(window);
    // the last callback of a frame looks at what is about to be shown
    window.__watch = () => { let w = 0; const look = () => { const g = window.__gl; if (g) {
      const W = g.canvas.width, H = g.canvas.height, px = new Uint8Array(4); let sum = 0;
      g.bindFramebuffer(g.FRAMEBUFFER, null);
      for (const [x, y] of [[.5, .85], [.2, .8], [.8, .8], [.5, .6]]) { g.readPixels(W * x | 0, H * y | 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, px); sum += px[0] + px[1] + px[2]; }
      if (W !== w) window.__sizes.push(W); w = W; window.__blank.push(sum === 0 ? 1 : 0);
    } raf(look); }; raf(look); };
  });
  await p.goto(`http://localhost:${process.env.PORT || 8765}/melbourne3d/index.html?old&webgl&quality=low&nointro&nofilm&freeroam&nopolice`, { timeout: 200000 });
  await p.waitForFunction(() => window.__city?.missions && document.getElementById('loading-overlay')?.classList.contains('hidden'), null, { timeout: 240000 });
  await p.evaluate(() => window.__watch());
  // (this machine draws far under 45 fps, so the governor steps down by itself)
  await p.waitForFunction(() => window.__sizes.length >= 3, null, { timeout: 200000 }).catch(() => {});
  const r = await p.evaluate(() => ({ sizes: window.__sizes, frames: window.__blank.length, blank: window.__blank.reduce((a, c) => a + c, 0) }));
  console.log(JSON.stringify(r));
  const ok = r.sizes.length >= 3 && r.blank === 0 && !errors.length;
  console.log(`${ok ? 'PASS' : 'FAIL'} no blank frame over ${r.sizes.length - 1} scale changes (${r.blank} blank of ${r.frames}); page errors ${errors.length} ${errors[0] || ''}`);
  await b.close(); process.exit(ok ? 0 : 1);
})().catch((e) => { console.error('ERR', e.message.slice(0, 300)); process.exit(1); });
