// tools/melbourne/test-stashes.cjs: hidden stashes (js/stashes.js). Serve the repo root (python3 -m http.server 8765), then:
//   node tools/melbourne/test-stashes.cjs   (screenshots to $SHOTS or ./stash-shots)
const { chromium } = require('playwright');
const PORT = process.env.PORT || 8765;
const SHOTS = process.env.SHOTS || 'stash-shots';
const URL_ = `http://localhost:${PORT}/melbourne3d/index.html?old&webgl&quality=low&nointro&nofilm`;
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
(async () => {
  require('fs').mkdirSync(SHOTS, { recursive: true });
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await (await b.newContext({ viewport: { width: 800, height: 450 } })).newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  const ok = (c, w) => { log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  const ready = () => p.waitForFunction(() => window.__city && __city.gameplay && __city.stashes && __city.controllerManager, null, { timeout: 480000 });
  await p.goto(URL_, { timeout: 120000 });
  await ready();
  await p.waitForTimeout(3000);
  await p.evaluate(() => __city.stashes.resetAll());
  const dbg = () => p.evaluate(() => __city.stashes.debug());
  const at = (x, z, h = 0) => p.evaluate(([x, z, h]) => { __city.gameplay?.leaveCarNow?.(); __city.teleportTo(x, z, h); }, [x, z, h]);
  const money = () => p.evaluate(() => document.querySelector('.gm-money').textContent);
  const d0 = await dbg();
  ok(d0.total === 50 && d0.collected === 0, `50 stashes placed (${d0.total}), 0 collected`);
  const far = await p.evaluate(() => { const L = __city.artworks.list, out = []; for (const s of __city.stashes.debug().items) { const w = L.find((o) => o.name === s.work); out.push(Math.hypot(w.x - s.x, w.z - s.z)); } return [Math.min(...out), Math.max(...out)]; });
  ok(far[0] >= 3 - 1e-6 && far[1] <= 8 + 1e-6, `3-8 m from artwork: ${far.map((v) => v.toFixed(1))}`);
  const xs = d0.items.map((s) => s.x), zs = d0.items.map((s) => s.z);
  ok(Math.max(...xs) - Math.min(...xs) > 4000 || Math.max(...zs) - Math.min(...zs) > 4000, `spread: ${(Math.max(...xs) - Math.min(...xs)).toFixed(0)} x ${(Math.max(...zs) - Math.min(...zs)).toFixed(0)} m`);
  // day for screenshots
  await p.evaluate(() => { try { __city.weather.set('midday'); } catch (e) {} document.querySelector('[data-time="midday"]')?.click(); });
  // shot 1: a stash beside its artwork
  const s1 = d0.items[0];
  const w1 = await p.evaluate((n) => __city.artworks.list.find((o) => o.name === n), s1.work);
  const L = Math.hypot(s1.x - w1.x, s1.z - w1.z), ux = (s1.x - w1.x) / L, uz = (s1.z - w1.z) / L;
  const px = s1.x + ux * 4.5 - uz * 1.8, pz = s1.z + uz * 4.5 + ux * 1.8, hd = Math.atan2(s1.x - px, s1.z - pz);
  await at(px, pz, hd);
  await p.waitForTimeout(7000);
  await p.screenshot({ path: `${SHOTS}/stash-by-artwork.png` });
  log('shot 1', s1.work, JSON.stringify(await dbg().then((d) => d.nearest)));
  // collect it: teleport on top
  const m0 = await money();
  await at(s1.x, s1.z, hd);
  await p.waitForTimeout(1500);
  const d1 = await dbg();
  const m1 = await money();
  ok(d1.collected === 1, `collected on contact: ${d1.collected}`);
  ok(m1 !== m0, `money changed ${m0} -> ${m1}`);
  const toast = await p.evaluate(() => document.getElementById('stash-toast')?.textContent);
  ok(/Stash 1\/50/.test(toast || '') && /\$500/.test(toast) && toast.includes(s1.work), `toast: ${toast}`);
  await p.screenshot({ path: `${SHOTS}/stash-toast.png` });
  // does not collect twice
  await at(s1.x + 0.1, s1.z, hd); await p.waitForTimeout(800);
  ok((await dbg()).collected === 1, 'not collected twice');
  // reload
  await p.reload({ timeout: 120000 });
  await ready();
  await p.waitForTimeout(2000);
  const d2 = await dbg();
  ok(d2.collected === 1 && d2.items[s1.id].got, `still collected after reload: ${d2.collected}`);
  // bonus at 10
  for (let i = 1; i < 10; i++) { const s = d2.items[i]; for (let k = 0; k < 3 && !(await dbg()).items[i].got; k++) { await at(s.x + (k ? 0.3 : 0), s.z, 0); await p.waitForTimeout(900); } }
  const d3 = await dbg();
  ok(d3.collected === 10, `10 collected: ${d3.collected}`);
  const saved = await p.evaluate(() => JSON.parse(localStorage.getItem('gta-melbourne3d-save-v2')));
  ok(saved.stashes.length === 10, `save has ${saved.stashes.length} ids`);
  ok(saved.money >= 5000 + 10 * 500, `bonus paid: money ${saved.money}`);
  const line = await p.evaluate(() => document.getElementById('stash-progress')?.textContent);
  ok(line === 'Stashes 10/50', `progress line: ${line}`);
  await at(d2.items[0].x + 30, d2.items[0].z + 30, 0); await p.waitForTimeout(500);
  await p.evaluate(() => __city.stashes.resetAll());
  await p.waitForTimeout(300);
  ok((await dbg()).collected === 0, 'resetAll');
  ok(errs.length === 0, `no page errors ${errs.slice(0, 3).join(' | ')}`);
  await b.close();
})();
