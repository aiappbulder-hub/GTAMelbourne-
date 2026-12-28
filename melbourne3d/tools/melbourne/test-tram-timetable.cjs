// tools/melbourne/test-tram-timetable.cjs: trams run to the real timetable (js/trams.js, js/tram-timetable.js).
// Serve the repository root (python3 -m http.server 8765), then: node tools/melbourne/test-tram-timetable.cjs
const { chromium } = require('playwright');
const fs = require('fs');
const PORT = process.env.PORT || 8765;
const URL_ = `http://localhost:${PORT}/melbourne3d/index.html?old&webgl&quality=low&nointro&nofilm`;
const SHOTS = process.env.SHOTS || '/tmp/claude-0/s/730792368869/scratchpad/tram';
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: 800, height: 450 } });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  const ok = (c, w) => { log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  await p.goto(URL_, { timeout: 120000 });
  await p.waitForFunction(() => window.__city && __city.trams && __city.trams.debug, null, { timeout: 480000 });
  await p.waitForTimeout(3000);
  const at = (wd, h) => p.evaluate(([wd, h]) => { __city.trams.setClock(wd, h); return __city.trams.debug(); }, [wd, h]);
  const d8 = await at(2, 8); // Tuesday 8 am
  const d23 = await at(2, 23); // Tuesday 11 pm
  const d3 = await at(2, 3); // Tuesday 3 am (Monday night's 27h: no service)
  const r86 = (d) => d.routes['86'];
  log('86 at 8am', JSON.stringify(r86(d8)), 'at 11pm', JSON.stringify(r86(d23)));
  ok(r86(d8) && r86(d8).headway[0] > 0 && r86(d8).headway[0] < r86(d23).headway[0], `route 86 headway at 8 am (${r86(d8).headway}) is shorter than at 11 pm (${r86(d23).headway})`);
  ok(r86(d8).trams > r86(d23).trams, `route 86 has more trams at 8 am (${r86(d8).trams}) than at 11 pm (${r86(d23).trams})`);
  ok(d8.total > d3.total && d3.total === 0, `all trams: ${d8.total} at 8 am, ${d23.total} at 11 pm, ${d3.total} at 3 am (cap ${d8.cap})`);
  ok(d8.total <= d8.cap, 'never over the quality cap');
  // run the 8 am timetable for a while and check where the trams stop
  await at(2, 8);
  const stops = await p.evaluate(async () => {
    const T = __city.trams, seen = [];
    const lineStops = T.debug().lineStops;
    for (let i = 0; i < 6000; i++) {
      T.update(0.1, null, { x: 1e5, z: 1e5 });
      if (i % 20 === 0) for (const t of T.debug().trams) if (t.stopped && t.dwell > 6 && t.s > 20) seen.push({ ref: t.ref, x: t.x, z: t.z, at: t.at });
    }
    return { seen, lineStops, after: T.debug() };
  });
  const near = (s) => { let best = 1e9; for (const l of stops.lineStops) if (l.ref === s.ref) for (const q of l.stops) best = Math.min(best, Math.hypot(q.x - s.x, q.z - s.z)); return best; };
  const bad = stops.seen.filter((s) => near(s) > 15);
  ok(stops.seen.length > 20, `${stops.seen.length} stops seen`);
  ok(bad.length === 0, `every stopped tram is within 15 m of a real stop (${bad.length} not); e.g. ${stops.seen.slice(0, 3).map((s) => s.ref + ' ' + s.at).join(' | ')}`);
  ok(stops.after.total <= stops.after.cap, `after 10 min of running: ${stops.after.total} trams`);
  // a tram at a stop, in daylight
  await at(2, 8);
  const shot = await p.evaluate(async () => {
    const T = __city.trams;
    for (let i = 0; i < 20000; i++) {
      T.update(0.1, null, { x: 1e5, z: 1e5 });
      const t = T.debug().trams.find((q) => q.stopped && q.dwell > 5 && q.dwell < 6.5 && Math.hypot(q.x, q.z) < 1500);
      if (t) {
        __city.weather.set('midday');
        __city.gameplay.leaveCarNow();
        __city.teleportTo(t.x + 13, t.z + 13, -Math.PI * 0.75);
        return t;
      }
    }
    return null;
  });
  ok(!!shot, 'a tram found at a stop');
  await p.waitForTimeout(4000);
  await p.screenshot({ path: `${SHOTS}/tram-at-stop.png` });
  log('screenshot', `${SHOTS}/tram-at-stop.png`, JSON.stringify(shot));
  ok(errs.length === 0, `no page errors ${errs.slice(0, 3).join(' | ')}`);
  await b.close();
})();
