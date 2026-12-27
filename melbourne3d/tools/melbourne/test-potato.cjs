// GFX Potato: the Graphics menu reaches it and comes back, it is remembered after a reload, and at five spots it draws at
// most half of Low's draw calls and triangles. Serve the repo root, then: PORT=8765 node melbourne3d/tools/melbourne/test-potato.cjs
const { chromium } = require('playwright');
const PORT = process.env.PORT || 8765;
const URL_ = `http://localhost:${PORT}/melbourne3d/index.html?old&webgl&nogovern&nointro&nofilm&freeroam`;
const ok = (c, what) => { console.log(c ? 'PASS' : 'FAIL', what); if (!c) process.exitCode = 1; };
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 640, height: 360 } });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  const ready = async () => {
    await p.waitForFunction(() => window.__city && __city.gameplay && document.querySelector('.hidden#loading-overlay, #loading-overlay.hidden, .loading-overlay.hidden'), null, { timeout: 480000, polling: 1000 });
    await p.waitForTimeout(8000);
  };
  const label = () => p.evaluate(() => document.getElementById('quality-label').textContent);
  const pick = async (q) => { await Promise.all([p.waitForNavigation({ timeout: 300000 }), p.evaluate((q) => document.querySelector(`[data-quality="${q}"]`).click(), q)]); await ready(); };
  async function measure() {
    const spots = await p.evaluate(async () => {
      const tl = (await import('./js/melbourne-config.js')).TELEPORT_LOCATIONS, bz = tl.bourke.z - 40;
      return { swanston: [tl.flinders.x, tl.flinders.z, 0], bourke: [tl.bourke.x - 30, bz, Math.PI / 2], southbank: [-450, 432, Math.PI / 2], stkilda: [tl.shrine.x, tl.shrine.z, 0], fitzroy: [tl.parliament.x + 330, bz + 100, Math.PI / 2] };
    });
    const out = {};
    for (const [name, s] of Object.entries(spots)) {
      await p.evaluate((s) => __city.teleportTo(...s), s);
      await p.waitForTimeout(9000);
      out[name] = await p.evaluate(async () => {
        let n = 0; window.__perfHook = () => n++;
        while (n < 3) await new Promise((f) => setTimeout(f, 100));
        window.__perfHook = undefined;
        const r = __city.renderer.info.render; return { draws: r.drawCalls, tris: r.triangles };
      });
      if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}-${name}.png`, timeout: 120000 });
      console.log(' ', name, out[name].draws, out[name].tris);
    }
    return out;
  }
  await p.goto(URL_, { timeout: 300000 });
  await p.evaluate(() => localStorage.setItem('gta-melbourne-quality', 'low'));
  await p.reload({ timeout: 300000 }); await ready();
  ok(await label() === 'GFX Low', 'starts on Low');
  const low = await measure();
  await pick('potato');
  ok(await label() === 'GFX Potato', 'the menu reaches Potato');
  await p.reload({ timeout: 300000 }); await ready();
  ok(await label() === 'GFX Potato', 'Potato is remembered after a reload');
  const pot = await measure();
  for (const k of Object.keys(low)) {
    ok(pot[k].draws <= low[k].draws / 2, `${k} draws ${pot[k].draws} of Low ${low[k].draws}`);
    ok(pot[k].tris <= low[k].tris / 2, `${k} triangles ${pot[k].tris} of Low ${low[k].tris}`);
  }
  await p.setViewportSize({ width: 390, height: 844 });
  await p.evaluate(() => document.getElementById('btn-quality').click());
  await p.waitForTimeout(3000);
  if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}-panel.png`, timeout: 120000 });
  await pick('low');
  ok(await label() === 'GFX Low', 'the menu comes back to Low');
  ok(!errs.length, `no page errors ${errs.join(' | ')}`);
  await b.close();
})().catch((e) => { console.log('FAIL', e.message); process.exit(1); });
