// tools/melbourne/test-vehicle-picker.cjs: the vehicle window (js/vehicle-picker.js). X opens it with only the fast cars, the
// helicopter and the bike; picking puts the player in; Esc closes it; the bottom mode bar (#mode-switch) is gone.
// Serve the repo root (python3 -m http.server 8765), then: [OUT=/dir] node melbourne3d/tools/melbourne/test-vehicle-picker.cjs
const { chromium } = require('playwright');
const fs = require('fs');
const OUT = process.env.OUT || '/tmp/claude-0/s/730792368869/scratchpad/picker';
fs.mkdirSync(OUT, { recursive: true });
const ALLOWED = ['clubbie', 'eo-exoticCoupe', 'skyline-mustang', 'eo-coupe', 'eo-sedanSport', 'comodo', 'police', 'motorbike', 'heli', 'bike'];
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: 800, height: 450 } });
  await ctx.addInitScript(() => { if (!sessionStorage.getItem('s')) { sessionStorage.setItem('s', '1'); localStorage.clear(); localStorage.setItem('gta-melbourne3d-save-v2', JSON.stringify({ version: 2, story: 2, money: 1000, progress: 3, flags: {} })); } });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
  const ok = (c, w) => { log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  await p.goto(`http://localhost:${process.env.PORT || 8765}/melbourne3d/index.html?old&webgl&quality=low&nointro&nofilm`, { timeout: 120000 });
  await p.waitForFunction(() => window.__city && __city.gameplay && __city.vehiclePicker && __city.mustangSpot, null, { timeout: 480000 });
  await p.waitForTimeout(3000);
  const mode = () => p.evaluate(() => __city.controllerManager.activeMode);
  const isOpen = () => p.evaluate(() => !document.getElementById('vehicle-picker').hidden);
  const ids = () => p.evaluate(() => [...document.querySelectorAll('#vehicle-picker [data-vehicle]')].map((e) => e.dataset.vehicle));
  ok(await p.evaluate(() => !document.getElementById('mode-switch') && !document.querySelector('.mode-btn')), '#mode-switch is gone');
  await p.evaluate(() => __city.gameplay.leaveCarNow());
  await p.keyboard.press('KeyX');
  ok(await isOpen(), 'X opens the window');
  const got = await ids();
  ok(got.length === ALLOWED.length && ALLOWED.every((i) => got.includes(i)), 'only the allowed entries: ' + got.join(','));
  ok(!got.some((i) => /ute|hatch|bus|ambulance|fire|territorial|strainger|minivan|Suv/i.test(i)), 'no slow vehicles');
  await p.screenshot({ path: OUT + '/picker-800x450.png' });
  await p.keyboard.press('Escape');
  ok(!(await isOpen()), 'Esc closes it');
  // the game ignores keys while it is open
  await p.keyboard.press('KeyX');
  const m0 = await mode();
  await p.keyboard.press('Digit2'); // the 2nd card: picks Redback
  await p.waitForFunction(() => __city.controllerManager.activeMode === 'car', null, { timeout: 90000 }).catch(() => {});
  ok(await mode() === 'car' && !(await isOpen()), `pick 2 (from ${m0}) puts the player in a car: ${await p.evaluate(() => __city.controllerManager.entities.car.label)}`);
  // pick a named fast car by clicking while already in a car (swap)
  await p.keyboard.press('KeyX');
  await p.click('#vehicle-picker [data-vehicle="eo-coupe"]');
  await p.waitForFunction(() => /Falcor/.test(__city.controllerManager.entities.car.label), null, { timeout: 90000 }).catch(() => {});
  ok(await p.evaluate(() => /Falcor/.test(__city.controllerManager.entities.car.label) && __city.controllerManager.activeMode === 'car'), 'swapped to the Falcor in a car');
  await p.keyboard.press('KeyX');
  await p.click('#vehicle-picker [data-vehicle="heli"]');
  await p.waitForTimeout(800);
  ok(await mode() === 'helicopter', 'helicopter: ' + await mode());
  await p.keyboard.press('KeyX');
  await p.click('#vehicle-picker [data-vehicle="bike"]');
  await p.waitForTimeout(800);
  ok(await mode() === 'cyclist', 'bike: ' + await mode());
  // from the bike, a car is brought round and boarded
  await p.click('#btn-car-cycle');
  ok(await isOpen(), 'the Vehicles button opens it');
  await p.click('#vehicle-picker [data-vehicle="clubbie"]');
  await p.waitForFunction(() => __city.controllerManager.activeMode === 'car', null, { timeout: 90000 }).catch(() => {});
  ok(await mode() === 'car', 'Clubbie from the bike: ' + await p.evaluate(() => __city.controllerManager.entities.car.label));
  await p.evaluate(() => __city.gameplay.leaveCarNow());
  ok(await mode() === 'person', 'out of the car');
  // phone size
  await p.setViewportSize({ width: 390, height: 844 });
  await p.keyboard.press('KeyX');
  await p.waitForTimeout(500);
  await p.screenshot({ path: OUT + '/picker-390x844.png' });
  await p.keyboard.press('Escape');
  ok(errs.length === 0, 'no page errors ' + errs.join(' | '));
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
