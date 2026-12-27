// tools/melbourne/test-live-weather.cjs: Live Melbourne weather (js/live-weather.js, js/weather-presets.js). Open-Meteo is mocked with
// Playwright route interception (no network). Checks: a forced rain code (?wx=63) rains and wets the road, a forced clear code (?wx=0)
// clears, a mocked reply is used, a failed fetch is silent and the game stays up, no page errors; one screenshot of each forced look.
// Serve the repository root (python3 -m http.server 8765), then: node tools/melbourne/test-live-weather.cjs
const { chromium } = require('playwright');
const PORT = process.env.PORT || 8765;
const BASE = `http://localhost:${PORT}/melbourne3d/index.html?old&webgl&quality=low&nointro&nofilm`;
const SHOTS = process.env.SHOTS || '/tmp/claude-0/s/730792368869/scratchpad/wx';
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const reply = (code, cloud, precip) => JSON.stringify({ current: { weather_code: code, cloud_cover: cloud, precipitation: precip, rain: precip, wind_speed_10m: 12, is_day: 1 } });
(async () => {
  require('fs').mkdirSync(SHOTS, { recursive: true });
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const ok = (c, w) => { log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  const errs = [];
  // mode: 'forced' (?wx=code, no network), 'mock' (route fulfils Open-Meteo), 'fail' (route aborts)
  async function load(query, mode, body) {
    const ctx = await b.newContext({ viewport: { width: 800, height: 450 } });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errs.push(e.message));
    let hits = 0;
    await p.route('**/api.open-meteo.com/**', (r) => { hits++; if (mode === 'fail') return r.abort(); return r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body }); });
    await p.goto(BASE + query, { timeout: 120000 });
    await p.waitForFunction(() => window.__city && __city.weather && __city.weather.live && __city.weather.live.debug().enabled, null, { timeout: 480000 });
    await p.waitForTimeout(mode === 'forced' ? 2500 : 6000);
    return { ctx, p, hits: () => hits };
  }
  const info = (p) => p.evaluate(() => ({ ...__city.weather.shownState(), mode: __city.weather.mode, owns: __city.weather.owns, live: __city.weather.live.debug() }));

  // forced rain
  let s = await load('&wx=63', 'forced', '{}');
  let i = await info(s.p);
  ok(i.mode === 'live', `Live Melbourne is the default mode (${i.mode})`);
  ok(i.live.code === 63 && i.live.mapped.kind === 'rain' && i.live.source === 'forced', `forced code 63 maps to rain ${JSON.stringify(i.live.mapped)}`);
  ok(i.owns && i.rain > 0.3 && i.wet > 0.6, `it rains: rain ${i.rain.toFixed(2)}, wet ${i.wet.toFixed(2)}`);
  ok(s.hits() === 0, 'a forced code does not touch the network');
  await s.p.evaluate(() => { __city.teleportTo(-224, 122, 0); });
  await s.p.waitForTimeout(4000);
  await s.p.screenshot({ path: SHOTS + '/forced-rain.png' });
  await s.ctx.close();

  // forced clear
  s = await load('&wx=0', 'forced', '{}');
  i = await info(s.p);
  ok(i.live.mapped.kind === 'clear' && i.rain < 0.01 && i.wet < 0.2, `forced code 0 clears: rain ${i.rain.toFixed(2)}, wet ${i.wet.toFixed(2)}`);
  await s.p.evaluate(() => { __city.teleportTo(-224, 122, 0); });
  await s.p.waitForTimeout(4000);
  await s.p.screenshot({ path: SHOTS + '/forced-clear.png' });
  // changing code live (a new reading) cross-fades in
  await s.p.evaluate(() => __city.weather.live.force(95));
  await s.p.waitForTimeout(1500);
  i = await info(s.p);
  ok(i.live.mapped.kind === 'storm' && i.fading, 'a new reading starts a cross-fade (storm)');
  await s.ctx.close();

  // mocked network reply (heavy rain), then it is cached for a reload
  s = await load('', 'mock', reply(65, 100, 6));
  i = await info(s.p);
  ok(s.hits() >= 1 && i.live.source === 'network' && i.live.mapped.kind === 'heavy', `mocked Open-Meteo reply used ${JSON.stringify(i.live.mapped)}`);
  ok(i.live.fetchedAt && i.live.raw.cloud_cover === 100, 'fetched time and raw values exposed');
  ok(await s.p.evaluate(() => !!localStorage.getItem('gta-melbourne3d-live-wx')), 'result cached in localStorage');
  await s.p.waitForFunction(() => __city.weather.shownState().rain > 0.3, null, { timeout: 120000, polling: 500 }).catch(() => {}); // (the 12 s fade runs slowly under software GL)
  i = await info(s.p);
  ok(i.rain > 0.3, `the mocked rain fades in (rain ${i.rain.toFixed(2)})`);
  await s.p.reload({ timeout: 120000 });
  await s.p.waitForFunction(() => window.__city && __city.weather && __city.weather.live.debug().source, null, { timeout: 480000 });
  i = await info(s.p);
  ok(i.live.source === 'cache' && i.live.fetches === 0, `a reload uses the cache, no refetch (${i.live.source}, ${i.live.fetches} fetches)`);
  await s.ctx.close();

  // failed fetch: silent, falls back to the current behaviour
  s = await load('', 'fail', '');
  i = await info(s.p);
  ok(i.live.fetches >= 1 && i.live.lastError && !i.owns && i.live.mapped === null, `a failed fetch is silent, Real time look kept (${i.live.lastError})`);
  ok(await s.p.evaluate(() => { __city.weather.set('overcast', { persist: false }); return __city.weather.owns; }), 'presets still selectable after a failed fetch');
  await s.ctx.close();

  ok(errs.length === 0, `no page errors ${JSON.stringify(errs.slice(0, 5))}`);
  await b.close();
})().catch((e) => { console.error('ERROR', e.message.slice(0, 600)); process.exit(1); });
