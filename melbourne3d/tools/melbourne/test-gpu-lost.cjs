// The graphics taken away in play: a message, the place kept, and the game loaded again one setting lower. ?webgl, PORT, quality=low
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 844, height: 390 } });
  let bad = 0; const check = (n, ok, x = '') => { if (!ok) bad++; console.log(ok ? 'PASS' : 'FAIL', n, x); };
  const url = `http://localhost:${process.env.PORT || 8765}/melbourne3d/index.html?old&webgl`;
  const ready = () => p.waitForFunction(() => window.__city?.peopleSolid, null, { timeout: 240000 });
  await p.goto(url + '&quality=low'); await ready(); await p.waitForTimeout(3000);
  const nav = p.waitForNavigation({ timeout: 60000 });
  await p.evaluate(() => { const c = document.querySelector('canvas[data-engine]') || document.querySelector('canvas'); const g = c.getContext('webgl2'); g.getExtension('WEBGL_lose_context').loseContext(); });
  await p.waitForSelector('#gpu-lost', { timeout: 15000 });
  check('a message, not a black screen', /place is saved/.test(await p.textContent('#gpu-lost')));
  if (process.env.OUT) await p.screenshot({ path: process.env.OUT + '/gpu-lost.png' });
  await nav;
  const st = await p.evaluate(() => ({ url: location.search, saved: Object.entries(localStorage).filter(([k]) => /melbourne/.test(k)).map(([k, v]) => k + '=' + v.slice(0, 60)) }));
  check('loads again by itself', true, st.url);
  check('one setting lower', !/quality=low/.test(st.url) && st.saved.some((s) => /=potato$/.test(s)), JSON.stringify(st.saved));
  await ready();
  check('and it plays again', true);
  await b.close(); console.log(bad ? `${bad} FAILED` : 'ALL OK'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('ERR', e.message); process.exit(1); });
