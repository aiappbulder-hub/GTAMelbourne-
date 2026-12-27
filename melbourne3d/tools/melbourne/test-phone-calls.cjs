// Phone check: a story call rings and can be answered or declined with the next job still there either way; Little G rings
// on a long mission drive and not with the police after you. Serve the repo root, then:
// node melbourne3d/tools/melbourne/test-phone-calls.cjs [port] [shots-dir]
const { chromium } = require('playwright');
const PORT = process.argv[2] || 8765, SHOTS = process.argv[3] || '';
let failed = 0;
const ok = (c, what) => { console.log(c ? 'PASS' : 'FAIL', what); if (!c) failed++; };
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--disable-dev-shm-usage'] });
  const errs = [];
  for (const [tag, w, h, touch] of [['land', 844, 390, true], ['port', 390, 844, true], ['desk', 1280, 720, false]]) {
    if (process.env.SIZE && process.env.SIZE !== tag) continue;
    const c = await b.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch });
    const p = await c.newPage();
    p.on('pageerror', (e) => errs.push(e.message));
    // (the live weather and map services turn a busy test machine away: only our own files count)
    p.on('console', (m) => { if (m.type() === 'error' && !/^https?:\/\/(?!localhost)/.test(m.location().url || '')) errs.push(m.text()); });
    const shot = async (n) => {
      if (!SHOTS) return;
      await draw(true); await p.waitForTimeout(2500);
      await p.screenshot({ path: `${SHOTS}/${tag}_${n}.png`, timeout: 60000 }).catch((e) => console.log('no shot', n, e.message.slice(0, 80)));
      await draw(false);
    };
    const until = (fn) => p.waitForFunction(fn, null, { timeout: 120000, polling: 500 }).then(() => true, () => false);
    await p.goto(`http://localhost:${PORT}/melbourne3d/index.html?old&webgl&quality=low&nogovern&nointro&nofilm&nopolice&story`, { timeout: 300000 });
    await p.waitForFunction(() => window.__city?.phone && __city.missions && __city.gameplay, null, { timeout: 300000, polling: 1000 });
    // (software rendering runs a frame or two a second and the game's clock with it: nothing is drawn while we wait)
    const draw = (on) => p.evaluate((on) => { const r = __city.renderer; window.__render ||= r.render; r.render = on ? window.__render : () => {}; }, on);
    await draw(false);
    await p.evaluate(() => __city.selectMode('person'));
    // stand well away from the marker so the job's call comes
    await p.evaluate(() => { const e = __city.controllerManager.getActiveEntity(); e.position.x += 60; });
    ok(await until(() => __city.phone.state === 'ringing'), `${tag} the story call rings`);
    await p.waitForTimeout(1500);
    const hit = await p.evaluate(() => {
      const bad = [];
      const me = __city.phone.el.getBoundingClientRect();
      for (const bt of __city.phone.el.querySelectorAll('button')) { const r = bt.getBoundingClientRect(); if (r.width < 44 || r.height < 44) bad.push('small'); }
      if (me.left < 0 || me.top < 0 || me.right > innerWidth || me.bottom > innerHeight) bad.push('off screen');
      for (const e of document.querySelectorAll('button, canvas')) {
        if (__city.phone.el.contains(e)) continue;
        const r = e.getBoundingClientRect(), s = getComputedStyle(e);
        if (!r.width || r.width * r.height > innerWidth * innerHeight * 0.4 || s.visibility === 'hidden' || +s.opacity === 0) continue;
        if (r.left < me.right && r.right > me.left && r.top < me.bottom && r.bottom > me.top) bad.push(e.id || e.className || e.tagName);
      }
      return bad;
    });
    ok(!hit.length, `${tag} the phone covers nothing ${JSON.stringify(hit)}`);
    await shot('ringing');
    await p.evaluate(() => __city.phone.el.querySelector('.ph-yes').click());
    ok(await p.evaluate(() => __city.phone.state === 'call'), `${tag} answered`);
    await p.waitForTimeout(800);
    await shot('call');
    const slim = await p.evaluate(() => {
      const me = __city.phone.el.getBoundingClientRect(), bad = [];
      for (const e of document.querySelectorAll('button, canvas, .gm-sub')) {
        if (__city.phone.el.contains(e)) continue;
        const r = e.getBoundingClientRect(), s = getComputedStyle(e);
        if (!r.width || r.width * r.height > innerWidth * innerHeight * 0.4 || s.visibility === 'hidden' || +s.opacity === 0) continue;
        if (r.left < me.right && r.right > me.left && r.top < me.bottom && r.bottom > me.top) bad.push(e.id || e.className || e.tagName);
      }
      return { bad, h: Math.round(me.height), left: me.left, top: me.top };
    });
    ok(!slim.bad.length && slim.h <= 60, `${tag} in a call it is a slim bar covering nothing ${JSON.stringify(slim)}`);
    if (SHOTS) {
      // close up on the phone at the ear: the camera in front and to the phone's side
      for (const [n, side] of [['ear', 0.75], ['ear_front', 0.15]]) {
        await p.evaluate((side) => {
          const a = __city.cast.actor('player'), cam = __city.cameraSystem.camera, h = a.heading, g = a.group.position;
          window.__pin = () => { cam.position.set(g.x + Math.sin(h) * 1.0 - Math.cos(h) * side, g.y + 1.65, g.z + Math.cos(h) * 1.0 + Math.sin(h) * side); cam.lookAt(g.x, g.y + 1.45, g.z); cam.updateMatrixWorld(); };
          const cs = __city.cameraSystem; if (!window.__orig) { window.__orig = cs.update; cs.update = function (...r) { window.__orig.apply(this, r); window.__pin?.(); }; }
        }, side);
        await shot(n);
      }
      await p.evaluate(() => { window.__pin = null; });
    }
    if (tag === 'desk') {
      await p.keyboard.press('Period');
      ok(await p.evaluate(() => __city.phone.state === 'idle'), 'hung up with the key');
      await p.evaluate(() => __city.phone.ring({ from: 'Davo', onDecline: () => { window.__declined = true; } }));
      await p.keyboard.press('Period');
      ok(await p.evaluate(() => window.__declined && __city.phone.state === 'idle'), 'declined with the key');
      ok(await p.evaluate(() => __city.missions.progress === 0 && !!document.querySelector('[data-job]')?.textContent.includes('pink marker')), 'the next job is still there');
      // the job itself still starts after the call was turned down
      await p.evaluate(() => __city.missions.start(0));
      ok(await until(() => __city.missions.debug().mission !== null), 'the job starts');
      // Little G, on a made-up long drive: the scheduler with the real phone
      const r = await p.evaluate(async () => {
        const { createLittleGCalls, STORIES } = await import('./js/little-g-calls.js');
        const calls = createLittleGCalls({ phone: __city.phone });
        const drive = (o) => ({ key: 'k', distance: 800, calm: true, quiet: true, ...o });
        const run = (o, s) => { for (let i = 0; i < s * 10; i++) calls.update(0.1, o); };
        __city.phone.end();
        run(drive({ calm: false }), 20); const chase = __city.phone.state;
        run(drive({ distance: 100 }), 20); const near = __city.phone.state;
        run(drive({}), 6); const long = __city.phone.state + ' ' + __city.phone.from;
        __city.phone.answer(); run(drive({}), 2); const telling = calls.telling;
        run(null, 0.2); const ended = __city.phone.state;
        run(drive({}), 20); const again = __city.phone.state;
        run(drive({ key: 'soon' }), 20); const soon = __city.phone.state;
        run(drive({ key: 'wait' }), 120); const later = __city.phone.state; __city.phone.end();
        const all = new Set();
        for (let n = 0; n < Object.keys(STORIES).length - 1; n++) { run(drive({ key: `d${n}` }), 130); __city.phone.answer(); run(drive({ key: `d${n}` }), 90); all.add(calls.told.length); }
        const told = calls.told.length, after = __city.phone.state;
        __city.phone.end(); run(null, 1);
        const far = drive({ key: 'far', distance: 4000 });
        run(far, 130); __city.phone.answer(); const first = calls.telling; run(far, 200); const second = !!first && __city.phone.state === 'ringing'; __city.phone.end();
        return { second, soon, later, chase, near, long, telling, ended, again, told, total: Object.keys(STORIES).length, after };
      });
      ok(r.chase === 'idle', 'no call in a chase');
      ok(r.near === 'idle', 'no call on a short drive');
      ok(r.long === 'ringing Little G' && !!r.telling, `rings on a long drive and tells a story ${r.telling}`);
      ok(r.ended === 'idle' && r.again === 'idle', 'ends with the drive, once a drive');
      ok(r.soon === 'idle' && r.later === 'ringing', `a gap between calls ${r.soon} ${r.later}`);
      ok(r.second, 'a really long drive gets a second story');
      ok(r.told === r.total && r.after === 'idle', `no repeats until all ${r.total} are told (${r.told})`);
    }
    await c.close();
  }
  ok(!errs.length, 'no errors ' + JSON.stringify(errs.slice(0, 4)));
  await b.close();
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('ERR', e.message.slice(0, 400)); process.exit(1); });
