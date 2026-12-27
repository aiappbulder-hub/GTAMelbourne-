// Plays the story in a headless browser with js/autoplay.js and reports what happened.
//   (cdn.jsdelivr.net failing: CDN=dir, or node -r a preload that serves three.js locally)
//   PORT=8852 [OUT=dir] [PART=1] [PARTS=1] [MINUTES=30] [CDN=dir of three@0.187.0] node melbourne3d/tools/melbourne/autoplay.cjs
// Serve the repo's root first (python3 -m http.server PORT). A screenshot at each step's start and at every stuck or fail;
// the log as it goes, then a table per part: time (game and real), tries, stuck, crashes, health lost.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const PORT = process.env.PORT || 8852, OUT = process.env.OUT || 'autoplay-shots', PART = +(process.env.PART || 1), PARTS = +(process.env.PARTS || 1), MINUTES = +(process.env.MINUTES || 30), W = +(process.env.WIDTH || 640); // (WIDTH: the picture's; software rendering is slow, smaller plays faster)

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await (await browser.newContext({ viewport: { width: W, height: W * 9 / 16 } })).newPage();
  if (process.env.CDN) await page.route('https://cdn.jsdelivr.net/npm/three@0.187.0/**', (r) => r.fulfill({ path: path.join(process.env.CDN, r.request().url().split('three@0.187.0/')[1].split('?')[0]), contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' } }));
  const log = [], errors = [], shots = [];
  let shooting = Promise.resolve(), n = 0;
  const shot = (name) => {
    shooting = shooting.then(async () => {
      const file = path.join(OUT, `p${PART}-${String(++n).padStart(3, '0')}-${name}.jpg`.replace(/[^\w./-]+/g, '_'));
      await page.screenshot({ path: file, type: 'jpeg', quality: 70, timeout: 90000 }).then(() => shots.push(file)).catch(() => {});
    });
  };
  page.on('requestfailed', (r) => console.log('REQFAILED', r.url().slice(0, 160), r.failure()?.errorText));
  page.on('response', (r) => { if (r.status() >= 400) console.log('HTTP', r.status(), r.url().slice(0, 160)); });
  if (process.env.DEBUG) page.on('console', (m) => { if (!m.text().startsWith('[autoplay]')) console.log('PAGE', m.text().slice(0, 200)); });
  page.on('pageerror', (e) => { errors.push(e.message); console.log('PAGEERROR', e.message.slice(0, 300)); });
  page.on('console', (m) => {
    const s = m.text();
    if (!s.startsWith('[autoplay]')) { if (m.type() === 'error') console.log('CONSOLE', s.slice(0, 200)); return; }
    const e = JSON.parse(s.slice(11));
    log.push(e);
    console.log(`${String(e.t).padStart(7)} ${String(e.wall).padStart(5)}s ${e.ev.padEnd(10)} ${e.part} | ${e.ev === 'start' ? e.step : e.text}`);
    if (['start', 'STUCK', 'fail', 'unstick', 'died', 'off'].includes(e.ev)) shot(`${e.ev}-${e.step.split(':')[0]}`);
  });
  // (a module now and then fails to load from a CDN: the page is opened again)
  for (let go = 0; ; go++) {
    const before = errors.length;
    await page.goto(`http://localhost:${PORT}/melbourne3d/index.html?rat=${PART}&webgl&quality=low&nogovern&nointro&autoplay`, { timeout: 300000 });
    const got = await Promise.race([
      page.waitForFunction(() => window.__city?.autoplay?.on, null, { timeout: 480000, polling: 500 }).then(() => true).catch(() => false),
      (async () => { while (errors.length === before) await new Promise((r) => setTimeout(r, 1000)); return false; })()
    ]);
    if (got) break;
    if (go >= 3) throw new Error('the game did not load');
    console.log('loading again');
  }
  if (process.env.SCALE) await page.evaluate((r) => __city.renderer.setPixelRatio(r), +process.env.SCALE);
  const t0 = Date.now();
  let last = 0;
  for (;;) {
    await page.waitForTimeout(5000);
    const s = await page.evaluate(() => { const c = __city, p = c.controllerManager.getActiveEntity().position; return { on: c.autoplay.on, state: c.autoplay.state, progress: c.missions.progress, job: c.missions.jobName, at: [p.x | 0, p.z | 0], mode: c.controllerManager.activeMode }; }).catch(() => null);
    if (!s) continue;
    const min = (Date.now() - t0) / 60000;
    if (min - last > 0.75) { last = min; console.log(`   .. ${min.toFixed(1)} min: ${s.job} / ${s.state} / ${s.mode} ${s.at}`); shot('now'); }
    if (!s.on || s.progress >= PART - 1 + PARTS || min > MINUTES) { console.log('END', JSON.stringify(s), `${min.toFixed(1)} min`); break; }
  }
  shot('end');
  await shooting;
  // the table
  const parts = {};
  let cur = null;
  for (const e of log) {
    if (e.ev === 'part start') { cur = parts[e.text] ||= { from: e.t, wall: e.wall, to: e.t, wall1: e.wall, tries: 1, stuck: 0, unstick: 0, crashes: 0, health: 0, footpath: 0, done: false }; continue; }
    if (!cur) continue;
    cur.to = e.t; cur.wall1 = e.wall;
    if (e.ev === 'fail') cur.tries++;
    if (e.ev === 'STUCK') cur.stuck++;
    if (e.ev === 'unstick') cur.unstick++;
    if (e.ev === 'crash') cur.crashes++;
    if (e.ev === 'damage') cur.health += +(/\((\d+) lost/.exec(e.text)?.[1] || 0);
    if (e.ev === 'footpath') cur.footpath = parseFloat(e.text);
    if (e.ev === 'part done') { cur.done = true; cur = null; }
  }
  console.log('\npart | passed | game s | real s | tries | stuck | unsticks | crashes | health lost');
  for (const [name, q] of Object.entries(parts)) console.log(`${name} | ${q.done ? 'yes' : 'NO'} | ${(q.to - q.from).toFixed(0)} | ${q.wall1 - q.wall} | ${q.tries} | ${q.stuck} | ${q.unstick} | ${q.crashes} | ${q.health}`);
  console.log(`page errors: ${errors.length}; pictures: ${shots.length} in ${path.resolve(OUT)}`);
  fs.writeFileSync(path.join(OUT, `p${PART}-log.json`), JSON.stringify({ log, errors }, null, 1));
  await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 20000))]);
  process.exit(0); // (a closed browser has been seen to leave the run hanging)
})().catch((e) => { console.error(e); process.exit(1); });
