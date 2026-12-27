// tools/melbourne/test-weather.cjs: every weather preset applies without console errors; screenshots a few.
// usage: PORT=8765 SHOTS=/tmp/dir node tools/melbourne/test-weather.cjs   (serve the repo root with any static server)
const { chromium } = require('playwright');
const out = process.env.SHOTS || '/tmp';
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await (await b.newContext({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 1 })).newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
  p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
  await p.goto('http://localhost:' + (process.env.PORT || 8765) + '/melbourne3d/index.html?old&webgl&quality=low&nointro&nofilm', { timeout: 120000 });
  await p.waitForFunction(() => window.__city && __city.weather && __city.gameplay, null, { timeout: 480000 });
  await p.waitForTimeout(3000);
  const shot = ['midnight', 'midday', 'thunderstorm', 'sunset-rain'];
  for (const id of ['realtime', ...__ids()]) { }
  function __ids() { return ['midnight', 'dawn', 'midday', 'overcast', 'golden-drizzle', 'sunset-rain', 'dusk', 'thunderstorm', 'cycle']; }
  for (const id of __ids()) {
    const r = await p.evaluate((id) => { __city.weather.set(id, { instant: true }); return { ok: 1, mode: __city.weather.get() }; }, id);
    await p.waitForTimeout(shot.includes(id) ? 2500 : 800);
    if (shot.includes(id)) await p.screenshot({ path: `${out}/weather-${id}.png` });
    console.log(id, JSON.stringify(r));
  }
  // cross-fade runs and Real time restores
  await p.evaluate(() => __city.weather.set('midday', { instant: true }));
  await p.evaluate(() => __city.weather.set('thunderstorm'));
  await p.waitForTimeout(13500);
  console.log('stored', await p.evaluate(() => localStorage.getItem('gta-melbourne3d-opt-weather')));
  await p.evaluate(() => __city.weather.set('realtime'));
  await p.waitForTimeout(1500);
  console.log('owns after realtime', await p.evaluate(() => __city.weather.owns));
  console.log('errors', errs.length, JSON.stringify(errs.slice(0, 5)));
  await b.close();
  process.exitCode = errs.length ? 1 : 0;
})();
