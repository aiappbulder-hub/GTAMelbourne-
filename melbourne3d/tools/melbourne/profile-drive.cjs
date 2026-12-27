// tools/melbourne/profile-drive.cjs: scripted-drive profiling harness (Android-phone emulation, swiftshader).
// Serve the worktree root (python3 -m http.server 8786), then:
//   PORT=8786 TIER=low node tools/melbourne/profile-drive.cjs
// env: TIER low|medium, SECS game seconds (default 30), EXTRA extra query string (e.g. "&ao"), OUT=path.json to save the
// samples, LABEL=text, SHOT=path.png to screenshot (960x600) at the end (pass EXTRA="&stats" to show the overlay).
// Same route every run: teleport to Flinders St, drive east to Swanston St, then north up Swanston St, steering at fixed
// waypoints through the player car's own controller input. The loop runs on a fixed dt (window.__fixedDt, see main.js) so
// game time does not depend on swiftshader's slow frames. GPU time under swiftshader is meaningless: the numbers that
// matter are the CPU ms of the JS update and of the render submit (pipeline.render), draw calls, triangles, visible city
// chunks, vehicles and people. A sample is taken every 0.5 s of game time; the table prints mean and p95.
const { chromium, devices } = require('playwright');
const fs = require('fs');
const PORT = process.env.PORT || 8786, TIER = process.env.TIER || 'low', SECS = +(process.env.SECS || 30), DT = 0.05;
const URL_ = `http://localhost:${PORT}/melbourne3d/index.html?old&webgl&nointro&nofilm&nogovern&quality=${TIER}${process.env.EXTRA || ''}`;
const log = (...a) => console.error(new Date().toISOString().slice(11, 19), ...a);
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await b.newContext({ ...devices['Pixel 7'], ...(process.env.SHOT ? { viewport: { width: 960, height: 600 }, screen: { width: 960, height: 600 } } : {}) });
  await ctx.addInitScript(() => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.clear(); } });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(URL_, { timeout: 300000 });
  await p.waitForFunction(() => window.__city && __city.missions && __city.gameplay && window.__perfCounts, null, { timeout: 600000 });
  await p.waitForTimeout(8000);
  const info = await p.evaluate(async () => ({ mobile: (await import('/melbourne3d/js/quality.js')).IS_MOBILE, ua: navigator.userAgent.slice(0, 60) }));
  log('loaded', JSON.stringify(info));
  const res = await p.evaluate(async ({ secs, dt }) => {
    const { TELEPORT_LOCATIONS } = await import('/melbourne3d/js/melbourne-config.js');
    const f = TELEPORT_LOCATIONS.flinders; // x = Swanston + 3.6, z = Flinders - 40
    const swan = f.x - 3.6, zF = f.z + 40;
    const route = [[swan - 20, zF - 3.5], [swan + 3.6, zF - 25], [swan + 3.6, zF - 400], [swan + 3.6, zF - 900]];
    const C = __city, cm = C.controllerManager;
    C.teleportTo(swan - 330, zF - 3.5, Math.PI / 2);
    await new Promise((r) => setTimeout(r, 3000));
    window.__fixedDt = dt;
    const samples = []; let n = 0, uSum = 0, rSum = 0, wp = 0, gameT = 0, nextS = 0.5;
    await new Promise((done) => {
      window.__perfHook = (u, r) => {
        gameT += dt; uSum += u; rSum += r; n++;
        const e = cm.getActiveEntity(), pos = e.position;
        while (wp < route.length - 1 && Math.hypot(route[wp][0] - pos.x, route[wp][1] - pos.z) < 14) wp++;
        const [tx, tz] = route[wp];
        const want = Math.atan2(tx - pos.x, tz - pos.z);
        let err = want - e.heading; err = Math.atan2(Math.sin(err), Math.cos(err));
        cm.setTouchInput('forward', 1);
        cm.setTouchInput('left', err > 0.04 ? Math.min(1, err * 2) : 0);
        cm.setTouchInput('right', err < -0.04 ? Math.min(1, -err * 2) : 0);
        if (gameT >= nextS) {
          nextS += 0.5;
          const ri = C.renderer.info.render, c = window.__perfCounts();
          samples.push({ t: gameT, upd: uSum / n, rnd: rSum / n, calls: ri.drawCalls, tris: ri.triangles, chunks: c.chunks.visible, chunksTotal: c.chunks.total, veh: c.veh, ppl: c.ppl, x: pos.x, z: pos.z, spd: Math.abs(e.speed) });
          uSum = rSum = 0; n = 0;
        }
        if (gameT >= secs) { window.__perfHook = null; cm.clearTouchInput(); done(); }
      };
    });
    window.__fixedDt = 0;
    return samples;
  }, { secs: SECS, dt: DT });
  if (process.env.SHOT) { await p.waitForTimeout(1500); await p.screenshot({ path: process.env.SHOT, timeout: 240000 }); }
  await b.close();
  const q = (a, f) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(s.length * f))]; };
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  const keys = [['upd', 'update ms (CPU)'], ['rnd', 'render-submit ms (CPU)'], ['calls', 'draw calls'], ['tris', 'triangles'], ['chunks', 'visible chunks'], ['veh', 'vehicles'], ['ppl', 'people']];
  const skip = res.slice(2); // drop the first second (shader / pipeline compile for the new area)
  console.log(`## ${process.env.LABEL || ''} tier=${TIER} ${SECS}s game, ${res.length} samples (first 2 dropped), end x=${res[res.length - 1].x.toFixed(0)} z=${res[res.length - 1].z.toFixed(0)}, mean speed ${mean(res.map((s) => s.spd)).toFixed(1)} m/s${errs.length ? ', PAGE ERRORS ' + errs.slice(0, 2) : ''}`);
  console.log('| metric | mean | p95 |\n|---|---|---|');
  for (const [k, n] of keys) console.log(`| ${n} | ${mean(skip.map((s) => s[k])).toFixed(k === 'upd' || k === 'rnd' ? 2 : 0)} | ${q(skip.map((s) => s[k]), 0.95).toFixed(k === 'upd' || k === 'rnd' ? 2 : 0)} |`);
  if (process.env.OUT) fs.writeFileSync(process.env.OUT, JSON.stringify(res));
})();
