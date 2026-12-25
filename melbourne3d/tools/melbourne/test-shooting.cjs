// tools/melbourne/test-shooting.cjs: what can be shot (js/gameplay.js trace/applyHit). PART=1..5:
//   1 people who belong to a place (pub, Young & Jackson, beach, laneways, airport), 2 drivers, 3 tyres, 4 buses and trams,
//   5 bikes. Serve the repo root; PORT=8765, OUT=/dir for screenshots.
const { chromium } = require('playwright');
const base = `http://localhost:${process.env.PORT || 8765}/melbourne3d/`, OUT = process.env.OUT, PART = +(process.env.PART || 1);
const t0 = Date.now(), log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s]`, ...a);
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 640, height: 360 } }), errs = [];
  p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
  const ok = (c, w) => { log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  const until = (f, a, ms = 90000) => p.waitForFunction(f, a, { timeout: ms, polling: 100 }).then(() => true, () => false);
  const shot = (n) => (OUT ? p.screenshot({ path: `${OUT}/${n}.jpg`, type: 'jpeg', quality: 85, timeout: 60000 }).catch(() => {}) : null);
  const ev = (f, a) => p.evaluate(f, a);
  const frames = (n) => ev(async (n) => { while (n-- > 0) await new Promise((r) => requestAnimationFrame(r)); }, n);
  await p.goto(base + 'index.html?webgl&quality=low&nogovern&nointro&nofilm', { timeout: 200000 });
  ok(await until(() => window.__city?.gameplay && __city.wanted && __city.missions, null, 300000), 'the game is up');
  await ev(async () => {
    window.__fixedDt = 0.05; __city.selectMode('person');
    const S = await import('./js/shootables.js');
    window.__crimes = []; const crime = __city.wanted.crime; __city.wanted.crime = (k, x, z) => { __crimes.push(k); return crime(k, x, z); };
    // everyone (of a place) still up, and a shot at one of them from `d` m off at chest height
    window.__local = () => { const out = []; for (const src of S.peopleSources) src.each((o, x, y, z, low = 0) => out.push({ src, o, x, y, z, low })); return out; };
    window.__shootAt = (h, id = 'pistol', d = 1.6) => {
      for (const a of [0, 1.57, 3.14, 4.71, 0.8, 2.4, 4, 5.5]) {
        const y = h.y + 1.15 - h.low, r = __city.gameplay.testShot([h.x + Math.sin(a) * d, y + (h.low > 0.8 ? 1.2 : 0.1), h.z + Math.cos(a) * d], [h.x, y, h.z], id);
        if (r.kind === 'local' || r.kind === 'car') return r;
      }
      return null;
    };
  });
  const parts = {};
  parts[1] = async () => {
    const place = async (name, go, ready, pick, shotName) => {
      await ev(go); const up = await until(ready, null, 120000); await frames(8);
      if (!up) return ok(false, `${name}: not built`);
      const R = await ev((pick) => {
        const all = __local().filter((h) => eval(pick)(h)), h = all[0]; if (!h) return { none: true };
        const others = __local().length; __crimes.length = 0; const r = window.__shootAt(h);
        window.__victim = h;
        return { others, kind: r?.kind, mark: r?.mark, down: !!(h.o.down || h.o.dead), crimes: __crimes.join() };
      }, pick);
      await frames(14);
      const after = await ev(() => ({ gone: !__local().some((h) => h.o === __victim.o), ducking: __local().filter((h) => h.o.crouch > 0.5 || h.o.st === 'run' || h.o.gone === false).length }));
      if (shotName) { await shot(shotName); }
      ok(R.kind === 'local' && !!R.mark && R.down && after.gone, `${name}: shot, down, hit marker ${JSON.stringify(R)}`);
      ok(/kill/.test(R.crimes), `${name}: it is a crime (${R.crimes})`);
      await ev(() => __city.wanted.reset());
      return after;
    };
    const pub = await place('Young & Jackson, outside', () => __city.teleportTo(-17.4, 220, -Math.PI * 0.75), () => __local().some((h) => h.y < 30) && __city.pub.ready, '(h) => h.o.sit !== undefined || h.o.pose !== undefined');
    await ev(() => { const c = __city, L = c.pub.layout; c.controllerManager.placePerson(-31.8, c.pub.plan.Y + 0.72, L.bar.edge + 1.6, Math.PI); });
    await until(() => __city.pub.inside); await frames(20);
    const fired = await ev(async () => { const g = __city.gameplay, was = g.state.lastShot; g.fire(); await new Promise((r) => requestAnimationFrame(r)); return g.state.lastShot !== was; });
    ok(fired, 'a gun fires inside the pub');
    await ev(() => __city.wanted.reset());
    const inner = await ev(() => { const l = __city.pub.people().list, n0 = l.filter((q) => q.down).length, h = __local().find((h) => h.o === l[3]); const P = __city.controllerManager.entities.person.position;
      const r = h && __city.gameplay.testShot([P.x, P.y + 1.45, P.z], [h.x, h.y + 1.15, h.z]); window.__victim = h; return { r: r?.kind, down: l.filter((q) => q.down).length > n0 }; });
    ok(inner.r === 'local' && inner.down, 'a drinker inside is shot ' + JSON.stringify(inner));
    await frames(25);
    const duck = await ev(() => __city.pub.people().list.filter((q) => q.crouch > 0.5).length);
    ok(duck >= 5, `the others get down (${duck})`); await shot('p1-pub');
    await place('the beach', () => { const q = __city.beach.P(100, 12); __city.controllerManager.placePerson(q.x, __city.controllerManager.getGroundHeight(q.x, q.z, 'person'), q.z, -1.2); }, () => !!__city.beach.life && __city.beach.group.visible !== false,
      '(h) => h.o.pose !== undefined && h.src !== null && Math.hypot(h.x - __city.controllerManager.entities.person.position.x, h.z - __city.controllerManager.entities.person.position.z) < 60', 'p1-beach');
    await place('a laneway', () => { const l = __city.laneway.lanes[0]; __city.teleportTo(l.x, l.z0 ?? l.z, 0); }, () => __city.laneway.active.size > 0, '(h) => h.o.role !== undefined');
    await place('the airport', () => __city.teleportTo(-2850, -3590, 0), () => !!__city.airport?.built, '(h) => h.y !== 0 && h.o.rig && h.z < -3000');
    // punches and a blast
    const R = await ev(() => { const g = __city.gameplay, all = __local().filter((h) => h.o.rig && h.z < -3000), h = all[0]; if (!h) return null; g.explode(h.x + 1, h.y, h.z, { r: 5, dmg: 200 }); return { down: !!h.o.down }; });
    ok(R?.down, 'a blast knocks them over');
  };
  await parts[PART]();
  ok(!errs.length, 'no page errors ' + JSON.stringify(errs.slice(0, 3)));
  await b.close();
})().catch((e) => { console.error('ERR', e.message.slice(0, 400)); process.exit(1); });
