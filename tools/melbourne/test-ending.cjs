// The last scene (job R9, js/story/rat9.js): Callum's left arm round Tess, the New Year's Eve show (js/story/nye-fireworks.js),
// and everything gone afterwards. Serve the repo root, then: OUT=dir node tools/melbourne/test-ending.cjs [http://localhost:8765]
const { chromium } = require('playwright');
const base = process.argv[2] || 'http://localhost:8765', out = process.env.OUT;
let failed = 0;
const check = (ok, what, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', what, extra); if (!ok) failed++; };

async function open(b, quality, viewport, phone) {
  const ctx = await b.newContext({ viewport, serviceWorkers: 'block', ...(phone ? { isMobile: true, hasTouch: true } : {}) });
  const p = await ctx.newPage(), errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(`${base}/melbourne3d/index.html?rat=9&webgl&quality=${quality}&nogovern&nointro&nofilm&nopolice`, { timeout: 200000 });
  await p.waitForFunction(() => window.__city?.shots?.active && __city.shots.shot >= 0, null, { timeout: 400000, polling: 500 });
  await p.mouse.click(5, 5); // (a touch, so sound may play)
  await balcony(p);
  return { ctx, p, errors };
}
// past the party to the balcony
async function balcony(p) {
  await p.evaluate(() => __city.shots.skip());
  await p.waitForFunction(() => __city.shots.active && __city.shots.count === 3 && __city.shots.shot >= 0 && __city.nye, null, { timeout: 400000, polling: 200 });
}
// hold the scene `t` s into shot `k`, the show at `T`
async function still(p, k, t, T) {
  await p.evaluate(([k, t]) => { const S = __city.shots; window.__upd ||= S.update; S.update = window.__upd; S.jump(k, t); }, [k, t]);
  await p.waitForTimeout(3500);
  await p.evaluate((T) => { __city.shots.update = () => {}; __city.nye.seek(T); }, T);
  await p.waitForTimeout(1200);
}
const go = (p) => p.evaluate(() => { __city.shots.update = window.__upd; });
const shot = async (p, n) => { if (out) await p.screenshot({ path: `${out}/${n}.png`, timeout: 90000 }); };
// a camera of our own for close looks at the two of them
const look = (p, from, to) => p.evaluate(([from, to]) => {
  const C = __city, S = C.shots, cam = C.cameraSystem.camera, Y = C.penthouse.Y;
  window.__cam ||= S.camera;
  S.camera = () => { cam.position.set(from[0], Y + from[1], from[2]); cam.lookAt(to[0], Y + to[1], to[2]); cam.fov = 40; cam.updateProjectionMatrix(); cam.updateMatrixWorld(); C.cameraSystem.currentPos.copy(cam.position); C.cameraSystem.currentLookAt.set(to[0], Y + to[1], to[2]); return true; };
}, [from, to]);
const unlook = (p) => p.evaluate(() => { __city.shots.camera = window.__cam; });
const gone = async (p) => {
  await p.waitForFunction(() => !document.body.classList.contains('nye'), null, { timeout: 30000, polling: 500 }).catch(() => {}); // (the card fades first; frames are slow here)
  return p.evaluate(() => ({ nye: !!__city.nye, mesh: !!__city.scene.getObjectByName('NyeFireworks'), css: document.body.classList.contains('nye') }));
};

(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
  // ---- Low -------------------------------------------------------------------------------------------------------------
  {
    const { ctx, p, errors } = await open(b, 'low', { width: 960, height: 540 });
    await still(p, 0, 3, 3); await shot(p, 'pull-start');
    const arm = await p.evaluate(() => {
      const api = __city.shots.api, y = api.person('You'), r = [].concat(y.cfg.reach(3, api)), l = api.hand('You', true), right = api.hand('You', false);
      return { n: r.length, left: r[0].left, off: Math.hypot(l.x - r[0].x, l.y - r[0].y, l.z - r[0].z), rightUp: right.y - y.y, past: Math.hypot(l.x - y.x, l.z - y.z) };
    });
    check(arm.n === 1 && arm.left === true, 'only the left arm reaches');
    check(arm.off < 0.15, 'left hand is at its target', `${arm.off.toFixed(3)} m`);
    check(arm.rightUp < 1.0, 'right arm hangs at his side', `${arm.rightUp.toFixed(2)} m up`);
    await look(p, [-399.25, 1.75, 589.0], [-399.4, 1.2, 586.7]); await p.waitForTimeout(1500); await shot(p, 'arm-back');
    await look(p, [-399.45, 1.7, 584.2], [-399.4, 1.2, 586.75]); await p.waitForTimeout(1500); await shot(p, 'arm-front');
    await unlook(p);
    for (const [name, k, t, T] of [['pull-mid-chrysanthemums', 1, 4, 8], ['pull-crimson', 1, 8, 12.5], ['pull-late-violet', 1, 11.5, 17.3], ['finale-card-low', 2, 6, 23], ['finale-pink', 2, 11.5, 29]]) {
      await still(p, k, t, T);
      const alive = await p.evaluate(() => __city.nye.alive());
      check(alive > 0, `bursts alive: ${name}`, String(alive));
      await shot(p, name);
    }
    const cost = await p.evaluate(async () => {
      const draw = async () => { await new Promise((f) => requestAnimationFrame(() => requestAnimationFrame(f))); const r = __city.renderer.info.render; return { calls: r.drawCalls ?? r.calls, tri: r.triangles }; };
      const on = await draw(); __city.nye.mesh.visible = false; const off = await draw(); __city.nye.mesh.visible = true;
      return { on, off, instances: __city.nye.count };
    });
    console.log('cost', JSON.stringify(cost));
    // the sound, running for a few seconds
    await go(p); await p.evaluate(() => { __city.shots.jump(1, 0); }); await p.waitForTimeout(8000);
    const snd = await p.evaluate(() => ({ state: __city.audio?.context?.state, enabled: __city.audio?.enabled, n: __city.nye.sounded, time: __city.nye.time }));
    check(snd.state !== 'running' || snd.n > 0, 'booms sound when audio is running', JSON.stringify(snd));
    // to the end by itself
    await p.evaluate(() => __city.shots.jump(2, 12.8));
    await p.waitForFunction(() => __city.shots.count !== 3 || !__city.shots.active, null, { timeout: 200000, polling: 300 });
    await p.waitForTimeout(3000);
    let g = await gone(p);
    check(!g.nye && !g.mesh && !g.css, 'all gone after the end', JSON.stringify(g));
    // again, and skipped half way
    await p.evaluate(() => { __city.shots.skip(); });
    await p.waitForTimeout(2000);
    await p.evaluate(() => { const M = __city.missions; M.startNow(M.missions.findIndex((m) => m.id === 'R9')); });
    await p.waitForFunction(() => __city.shots.active && __city.shots.count > 3 && __city.shots.shot >= 0, null, { timeout: 300000, polling: 300 });
    await balcony(p);
    await p.waitForTimeout(3000);
    await p.evaluate(() => __city.shots.skip());
    await p.waitForTimeout(3000);
    g = await gone(p);
    check(!g.nye && !g.mesh && !g.css, 'all gone after a skip', JSON.stringify(g));
    check(!errors.length, 'no page errors (low)', errors.slice(0, 3).join(' | '));
    await ctx.close();
  }
  // ---- Medium, and a phone lying down ------------------------------------------------------------------------------------
  for (const [name, quality, view, phone] of [['finale-card-medium', 'medium', { width: 960, height: 540 }], ['finale-card-phone', 'low', { width: 844, height: 390 }, true], ['finale-card-potato', 'potato', { width: 960, height: 540 }]]) {
    const { ctx, p, errors } = await open(b, quality, view, phone);
    await still(p, 2, 6, 23); await shot(p, name);
    console.log(name, 'quads', await p.evaluate(() => __city.nye.count));
    check(await p.evaluate(() => __city.nye.alive()) > 0, `bursts alive (${name})`);
    check(!errors.length, `no page errors (${name})`, errors.slice(0, 3).join(' | '));
    await ctx.close();
  }
  await b.close();
  process.exitCode = failed ? 1 : 0;
})().catch((e) => { console.log('FAIL', e.stack); process.exit(1); });
