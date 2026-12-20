// tools/melbourne/test-artworks.cjs: the public artworks (js/artworks.js). Serve the repo root (python3 -m http.server 8765), then:
//   node tools/melbourne/test-artworks.cjs   (screenshots to $SHOTS or ./art-shots)
const { chromium } = require('playwright');
const PORT = process.env.PORT || 8765;
const SHOTS = process.env.SHOTS || 'art-shots';
const URL_ = `http://localhost:${PORT}/melbourne3d/index.html?webgl&quality=low&nointro&nofilm`;
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
(async () => {
  require('fs').mkdirSync(SHOTS, { recursive: true });
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await (await b.newContext({ viewport: { width: 800, height: 450 } })).newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  const ok = (c, w) => { log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  await p.goto(URL_, { timeout: 120000 });
  await p.waitForFunction(() => window.__city && __city.artworks && __city.controllerManager, null, { timeout: 480000 });
  await p.waitForTimeout(3000);
  const dbg = () => p.evaluate(() => { const d = __city.artworks.debug(); delete d.list; delete d.find; return d; });
  const at = (x, z, h) => p.evaluate(([x, z, h]) => { __city.gameplay?.leaveCarNow?.(); __city.teleportTo(x, z, h); }, [x, z, h]);
  const lbl = () => p.evaluate(() => { const e = document.getElementById('artwork-label'); return e && e.style.display !== 'none' ? e.textContent : null; });
  const d0 = await dbg();
  log(JSON.stringify({ ...d0, skippedNames: d0.skippedNames.length }));
  ok(d0.placed > 100, `placed ${d0.placed} (> 100), skipped ${d0.skipped}`);
  // a spot near the Burke and Wills Monument
  const bw = await p.evaluate(() => __city.artworks.debug().find('Burke and Wills')[0]);
  ok(!!bw, 'Burke and Wills Monument placed');
  await at(bw.x + 2.8, bw.z, 0);
  await p.waitForTimeout(3000);
  const t = await lbl();
  ok(t && /Burke and Wills/.test(t) && /Summers/.test(t), `label near it: ${t}`);
  await at(bw.x + 60, bw.z + 60, 0);
  await p.waitForTimeout(3000);
  ok((await lbl()) === null, 'label hidden when far');
  // screenshots of three kinds, from 6 m away
  const shots = {};
  for (const v of ['statue', 'fountain', 'abstract']) {
    const o = await p.evaluate((v) => { const l = __city.artworks.debug().list.filter((o) => (v === 'abstract' ? ['rings', 'blocks', 'twist', 'arch'].includes(o.variant) : o.variant === v)); return l[Math.floor(l.length / 2)]; }, v);
    await at(o.x + 6, o.z, -Math.PI / 2); // (looking west, at the work)
    await p.waitForTimeout(4000);
    await p.screenshot({ path: `${SHOTS}/${v}.png` });
    log('shot', v, o.name, o.variant);
  }
  const d1 = await dbg();
  ok(d1.visible > 0, `${d1.visible} instances drawn, ${d1.drawCalls} draw calls, ${d1.triangles} tris/set`);
  ok(errs.length === 0, 'no page errors ' + errs.slice(0, 3).join(' | '));
  await b.close();
})();
