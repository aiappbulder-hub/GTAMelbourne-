// tools/melbourne/test-radio.cjs: car-only music, the wheel changing stations, real track playback, the Weather chooser.
// Serve the repository root (python3 -m http.server 8781), then: PORT=8781 node tools/melbourne/test-radio.cjs
const { chromium } = require('playwright');
const PORT = process.env.PORT || 8781;
const URL_ = `http://localhost:${PORT}/melbourne3d/index.html?old&webgl&quality=low&nointro&nofilm`;
const SHOTS = process.env.SHOTS || '/tmp/claude-0/s/730792368869/scratchpad/radio';
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
(async () => {
  require('fs').mkdirSync(SHOTS, { recursive: true });
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
  const ctx = await b.newContext({ viewport: { width: 800, height: 450 } });
  await ctx.addInitScript(() => { try { if (!sessionStorage.getItem('m')) { sessionStorage.setItem('m', '1'); localStorage.removeItem('gta-melbourne3d-music'); } } catch (e) {} });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  const ok = (c, w) => { log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  const st = () => p.evaluate(() => __city.music.state);
  const until = async (fn, ms = 30000) => { const t = Date.now(); let s; while (Date.now() - t < ms) { s = await st(); if (fn(s)) return s; await p.waitForTimeout(300); } return s; };
  await p.goto(URL_, { timeout: 120000 });
  await p.waitForFunction(() => window.__city && __city.music && __city.gameplay, null, { timeout: 480000 });
  await p.mouse.click(400, 225); await p.evaluate(() => __city.selectMode('person'));
  await p.waitForTimeout(3000);
  let s = await st();
  ok(s.scene === 'none' && !s.playing, `no music on foot (scene ${s.scene})`);
  ok(!(await p.$('#btn-music')), 'the music button is gone');
  ok(!!(await p.$('#mu-vol')) && !!(await p.$('#mu-mute')), 'volume and mute are in the Graphics panel');

  await p.evaluate(() => __city.selectMode('car'));
  s = await until((x) => x.inCar && x.scene.startsWith('radio:') && x.source === 'file' && x.playing, 60000);
  ok(s.inCar && s.source === 'file' && s.playing, `music in a car, real track ${JSON.stringify({ st: s.station, tr: s.track, src: s.source })}`);
  const el = await p.evaluate(() => { const a = __city.music.audioElement; return a ? { rs: a.readyState, paused: a.paused, t: a.currentTime, src: a.src.split('/').slice(-2).join('/') } : null; });
  ok(el && el.rs >= 2 && !el.paused, `audio element plays ${JSON.stringify(el)}`);
  const i0 = s.stationIndex;
  await p.mouse.move(400, 225); await p.mouse.wheel(0, 100); await p.waitForTimeout(800);
  s = await st();
  ok(s.stationIndex !== i0, `wheel changed the station (${i0} -> ${s.stationIndex})`);
  const zoom = await p.evaluate(() => __city.cameraSystem.zoomMultiplier);
  ok(Math.abs(zoom - 1) < 1e-6, `camera did not zoom in the car (${zoom})`);
  s = await until((x) => x.source === 'file' && x.playing, 30000);
  ok(s.source === 'file' && s.playing, `new station playing a file (${s.station}: ${s.track})`);

  await p.evaluate(() => __city.selectMode('person'));
  s = await until((x) => !x.inCar && x.scene === 'none', 10000);
  const paused = await p.evaluate(() => __city.music.audioElement.paused);
  ok(!s.inCar && s.scene === 'none' && paused, 'leaving the car pauses the music');

  // Weather chooser
  await p.click('#btn-weather');
  await p.waitForTimeout(600);
  ok(await p.evaluate(() => document.getElementById('weather-popover').matches(':popover-open')), 'Weather button opens the chooser');
  await p.screenshot({ path: `${SHOTS}/weather-chooser.png` });
  await p.click('#wx-overcast'); await p.waitForTimeout(500);
  ok(await p.evaluate(() => __city.weather.owns && __city.weather.mode === 'overcast'), 'Overcast applies');
  await p.click('#btn-weather'); await p.waitForTimeout(400);
  await p.click('#wx-midnight'); await p.waitForTimeout(500);
  ok(await p.evaluate(() => __city.weather.mode === 'midnight'), 'Midnight applies');
  await p.click('#btn-weather'); await p.waitForTimeout(400);
  await p.click('#time-midday'); await p.waitForTimeout(500);
  ok(await p.evaluate(() => document.getElementById('time-midday').classList.contains('active')), 'a time of day applies from the chooser');
  ok(errs.length === 0, `no page errors ${JSON.stringify(errs.slice(0, 5))}`);
  await b.close();
})();
