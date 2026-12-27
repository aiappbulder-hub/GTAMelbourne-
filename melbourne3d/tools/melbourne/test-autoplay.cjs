// Autoplay's hand-over, in a headless browser: it plays; a key, a click or a touch takes it back at once with no jump; the
// Menu's row turns it off and on; the pill is hidden in films and the "Click the game" hint while it plays.
//   PORT=8852 [OUT=dir] node [-r a preload that serves three.js locally] melbourne3d/tools/melbourne/test-autoplay.cjs
const { chromium } = require('playwright');
const PORT = process.env.PORT || 8852, OUT = process.env.OUT || '.';
(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await (await browser.newContext({ viewport: { width: 640, height: 360 }, hasTouch: true })).newPage();
  const errors = [];
  page.on('pageerror', (e) => { errors.push(e.message); console.log('PAGEERROR', e.message.slice(0, 200)); });
  let failed = 0;
  const ok = (name, v, more = '') => { if (!v) failed++; console.log(v ? 'ok  ' : 'FAIL', name, more); };
  await page.goto(`http://localhost:${PORT}/melbourne3d/index.html?rat=1&webgl&quality=low&nogovern&nointro&autoplay`, { timeout: 300000 });
  await page.waitForFunction(() => window.__city?.autoplay?.on, null, { timeout: 600000, polling: 500 });
  const see = () => page.evaluate(() => {
    const c = __city, p = c.controllerManager.getActiveEntity().position, shown = (s) => { const e = document.querySelector(s); return !!e && getComputedStyle(e).display !== 'none'; };
    return { on: c.autoplay.on, state: c.autoplay.state, x: p.x, z: p.z, pill: shown('.ap-pill'), hint: shown('.gp-mouse:not([hidden])'), film: document.body.classList.contains('cinematic') || document.body.classList.contains('cutscene'),
      held: Object.entries(c.controllerManager.keys).filter(([, v]) => v).map(([k]) => k), auto: c.autoDrive.on };
  });
  await page.waitForFunction(() => document.body.classList.contains('cutscene'), null, { timeout: 300000, polling: 500 });
  ok('pill hidden in a film', !(await see()).pill);
  // the first film over, it gets in and drives
  await page.waitForFunction(() => /driving|getting in|walking/.test(__city.autoplay.state) && !document.body.classList.contains('cutscene'), null, { timeout: 600000, polling: 500 });
  await page.waitForTimeout(8000);
  let s = await see();
  ok('plays: pill shown', s.pill, s.state);
  ok('no "click the game" hint while it plays', !s.hint);
  await page.screenshot({ path: `${OUT}/takeover-playing.jpg`, timeout: 120000 });
  const handOver = async (name, act) => {
    if (!(await see()).on) { await page.evaluate(() => __city.autoplay.start()); await page.waitForTimeout(5000); }
    const a = await see();
    await act();
    const b = await see();
    ok(`${name} takes over`, !b.on && !b.auto, `${b.state}`);
    ok(`${name}: no jump, no key left held`, Math.hypot(b.x - a.x, b.z - a.z) < 12 && !b.held.length, `moved ${Math.hypot(b.x - a.x, b.z - a.z).toFixed(1)} m, held ${b.held}`);
    ok(`${name}: pill gone`, !b.pill);
  };
  await handOver('a movement key', () => page.keyboard.press('KeyW'));
  await handOver('any other key', () => page.keyboard.press('KeyM'));
  await page.keyboard.press('KeyM'); // (shut the map again)
  await handOver('a click on the game', () => page.mouse.click(320, 120));
  await handOver('a touch', () => page.touchscreen.tap(320, 120));
  await handOver('a tap on the pill', async () => { const r = await page.locator('.ap-pill').boundingBox(); await page.touchscreen.tap(r.x + r.width / 2, r.y + r.height / 2); });
  // the menu's row
  const row = page.locator('#teleport-popover button', { hasText: 'Autoplay' });
  const open = async () => { await page.locator('#btn-teleport').click({ timeout: 60000 }); await row.scrollIntoViewIfNeeded(); };
  await page.evaluate(() => __city.autoplay.stop());
  await open();
  ok('menu row reads OFF', /OFF/.test(await row.innerText()), await row.innerText());
  await page.screenshot({ path: `${OUT}/takeover-menu.jpg`, timeout: 120000 });
  await row.click({ timeout: 60000 });
  ok('menu row turns it on', (await see()).on);
  await page.waitForTimeout(4000);
  await open();
  ok('menu open leaves it playing', (await see()).on);
  ok('menu row reads ON', /ON/.test(await row.innerText()), await row.innerText());
  await row.click({ timeout: 60000 });
  ok('menu row turns it off', !(await see()).on);
  console.log(`${failed} failed, ${errors.length} page errors`);
  await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 20000))]);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
