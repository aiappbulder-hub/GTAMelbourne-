// Plays parts 1 and 2 of the new story (js/story/rat1.js, rat2.js) from start to passed, teleporting through the drives, and
// saves pictures of every filmed shot. PASS/FAIL lines.
//   PORT=8811 OUT=/some/dir node melbourne3d/tools/melbourne/test-rat1.cjs  (the repo root served on PORT; ONLY=1 or ONLY=2: just that part)
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const PORT = process.env.PORT || 8000, OUT = process.env.OUT || 'shots-rat1';
let failed = 0;
const check = (ok, name, extra = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? '  (' + extra + ')' : ''}`); };

(async () => {
  for (const d of ['part1', 'part2']) fs.mkdirSync(path.join(OUT, d), { recursive: true });
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 854, height: 480 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.stack || e)));
  page.on('console', (m) => { if (/\[missions\]|\[stage\]|TypeError/.test(m.text())) console.log('console:', m.text().slice(0, 300)); });
  await page.goto(`http://localhost:${PORT}/melbourne3d/index.html?rat&webgl&quality=low&nogovern&nointro&nofilm&nopolice`);
  await page.waitForFunction(() => window.__city?.missions && window.__city?.gameplay && window.__city?.cast?.ready, null, { timeout: 420000, polling: 1000 });
  await page.waitForFunction(() => { const o = document.getElementById('loading-overlay'); return !o || o.classList.contains('hidden') || getComputedStyle(o).display === 'none' || +getComputedStyle(o).opacity === 0; }, null, { timeout: 420000, polling: 1000 });
  const t0 = Date.now(), log = (s) => console.log(`[${Math.round((Date.now() - t0) / 1000)} s] ${s}`);
  // count the frames on which the scene (not the follow camera) had the camera: a picture is only taken after a fresh one
  await page.evaluate(() => { const m = window.__city.missions, own = m.applyCamera; window.__camN = 0; m.applyCamera = (dt) => { const on = own(dt); if (on) window.__camN++; return on; }; });
  const fresh = async () => {
    const n = await page.evaluate(() => window.__camN);
    return page.waitForFunction((n) => window.__camN >= n + 2 || !window.__city.shots.active, n, { timeout: 120000, polling: 250 }).then(() => true, () => false);
  };
  const state = () => page.evaluate(() => {
    const m = window.__city.missions, S = window.__city.shots, d = m.debug();
    return { job: m.jobName, step: d.step, blackout: d.blackout, lead: d.lead, progress: m.progress, shots: !!S?.active, shot: S?.active ? S.shot : -1, at: S?.active ? S.at : 0, len: S?.active ? S.seconds : 0, text: m.step?.text };
  });
  let part = 1;
  const snap = async (name) => {
    const shoot = () => page.screenshot({ path: path.join(OUT, `part${part}`, `${name}.png`), timeout: 120000 });
    try { await shoot(); } catch (e) { console.log(`picture ${name} again: ${e.message.split('\n')[0]}`); await shoot(); }
  };
  // is everyone in this shot on clear ground, and whoever is speaking in the picture?
  const look = () => page.evaluate(() => {
    const C = window.__city, S = C.shots, cam = C.cameraSystem.camera, out = { blocked: [], unseen: [] };
    if (!S.active || S.shot < 0) return out;
    const speaker = document.querySelector('.gm-cut:not([hidden]) b')?.textContent;
    for (const n of S.people) {
      const q = S.api.person(n);
      if (!q) continue;
      const a = C.cast.actor(S.api.key(n)), at = a?.group.position;
      if (!a?.group.visible) out.unseen.push(`${n} not drawn (${C.controllerManager.activeMode})`);
      else if (Math.hypot(at.x - q.x, at.z - q.z) > 1) out.unseen.push(`${n} drawn ${Math.hypot(at.x - q.x, at.z - q.z).toFixed(1)} m from their mark (${C.controllerManager.activeMode})`);
      if (!C.missions.staging.around(q.x, q.z, 3).clear(q.x, q.z, 0.12)) out.blocked.push(`${n} ${q.x.toFixed(1)},${q.z.toFixed(1)}`);
      if (n === speaker) { const v = S.api.pos(n); v.y += q.cfg.hips !== undefined ? 0.7 : 1.55; v.project(cam); if (Math.abs(v.x) > 0.95 || Math.abs(v.y) > 0.95 || v.z > 1) out.unseen.push(`${n} ${v.x.toFixed(2)},${v.y.toFixed(2)}`); }
    }
    return out;
  });
  async function film(label) {
    const taken = {}, bad = new Set();
    for (let i = 0; i < 900; i++) {
      const s = await state();
      if (!s.shots) break;
      if (s.shot >= 0) {
        const k = s.at / s.len, done = (taken[s.shot] ||= 0);
        if (done < 3 && k > [0.15, 0.5, 0.85][done]) {
          if (!(await fresh())) bad.add(`shot ${s.shot + 1}: the scene never got the camera`);
          await snap(`${label}-shot${s.shot + 1}-${done + 1}`);
          taken[s.shot]++;
          const r = await look();
          r.blocked.forEach((b) => bad.add(`shot ${s.shot + 1}: ${b} not on clear ground`));
          r.unseen.forEach((b) => bad.add(`shot ${s.shot + 1}: ${b} (unseen)`));
        }
      }
      // (software drawing is a few frames a second: the scene's clock is nudged on between pictures)
      await page.evaluate(() => { window.__city.shots.update(0.1); });
      await page.waitForTimeout(400);
    }
    check(!(await state()).shots, `${label}: the scene ends by itself`);
    check(!bad.size, `${label}: everyone drawn on clear ground, the speaker in view`, [...bad].join('; '));
    log(`${label} filmed (${Object.keys(taken).length} shots)`);
  }
  const until = async (what, fn, secs = 240) => {
    for (let i = 0; i < secs * 2; i++) { const s = await state(); if (fn(s)) return s; await page.waitForTimeout(500); }
    check(false, `waiting for ${what}`, JSON.stringify(await state()));
    throw new Error(`stuck: ${what}`);
  };
  // be in a car at a named place
  const drive = (id, far) => page.evaluate(async ([id, far]) => {
    const C = window.__city, { RAT_PLACES } = await import('/melbourne3d/js/story/rat.js'), p = RAT_PLACES[id];
    C.gameplay.leaveCarNow(); // (the car is brought on foot: moved while driving, the step would end before boardCar does)
    C.teleportTo(p.x + (far || 0), p.z, 0);
    await C.gameplay.boardCar('comodo', p.x + (far || 0), p.z, 2.67);
  }, [id, far]);
  async function driveStep(label, place, i) {
    await drive(place);
    await page.waitForTimeout(6000);
    await snap(label);
    await until(label, (s) => s.step !== i || !s.job);
  }
  async function chase(label, i) {
    await until('the runner to move', (s) => s.lead?.moving, 120);
    await page.waitForTimeout(5000);
    let pictured = false;
    for (let k = 0; k < 160; k++) {
      const s = await state();
      if (s.step !== i) return;
      if (s.lead) {
        await page.evaluate(([x, z, behind]) => window.__city.teleportTo(x - behind, z + behind * 0.4, 1.9), [s.lead.x, s.lead.z, pictured ? 1.5 : 9]);
        await page.waitForTimeout(pictured ? 1500 : 6000);
        if (!pictured) { await snap(label); pictured = true; }
      }
    }
    check(false, `${label}: caught`, JSON.stringify(await state()));
    throw new Error('stuck chase');
  }

  try {
    if (process.env.ONLY !== '2') {
      let s = await until('part 1 to open by itself', (s) => s.job === 'First Job', 60);
      check(true, 'part 1 opens the game by itself');
      await until('the first scene', (s) => s.shots);
      await film('1-meet');
      await until('the drive', (s) => s.step === 1 && !s.blackout);
      await page.evaluate(async () => { await window.__city.gameplay.boardCar('comodo', 505, -1300, 2.67); });
      await page.waitForTimeout(12000);
      await snap('2-driving-with-davo');
      await driveStep('3-gertrude', 'R1_GERT_CAR', 1);
      await until('the man', (s) => s.shots);
      await film('4-man');
      await until('the chase', (s) => s.step === 3);
      await chase('5-chase', 3);
      await until('the hand-over', (s) => s.shots);
      await film('5-handover');
      await until('the drive back', (s) => s.step === 5 && !s.blackout);
      await driveStep('6-back', 'R1_CAR', 5);
      await until('the table', (s) => s.shots);
      await film('7-table');
      await until('part 1 passed', (s) => s.progress >= 1, 60);
      check(true, 'part 1 passed');
      // you drive about until the phone rings (js/story/bridges.js): Skip makes it ring, then answer it and skip the talk
      await page.waitForFunction(() => window.__city.bridge?.wait, null, { timeout: 60000, polling: 500 });
      await page.evaluate(() => { const t = setInterval(() => { const w = window.__city.bridge.wait; if (!w) return clearInterval(t); if (w.phase === 'ring') window.__city.phone.answer(); else window.__city.bridge.skip(); }, 1500); });
    } else {
      await page.evaluate(() => window.__city.missions.startNow(1));
    }
    if (process.env.ONLY === '1') { check(!errors.length, 'no page errors', errors.slice(0, 3).join(' | ')); console.log(failed ? `${failed} FAILED` : 'ALL PASS'); await browser.close(); process.exit(failed ? 1 : 0); }
    part = 2;
    await until('part 2 to follow on', (s) => s.job === 'Bikie Trouble', 90);
    check(true, 'part 2 follows on');
    // (after part 1 Davo has already rung while you drove, so the job opens on the drive: started afresh, it opens with his call)
    if (process.env.ONLY !== '2') await page.evaluate(() => window.__city.missions.startNow(1));
    await until('the call', (s) => s.shots);
    await film('1-call');
    await until('the drive to the pub', (s) => s.step === 1);
    await driveStep('2-arrive', 'R2_CAR', 1);
    await until('the corner', (s) => s.shots);
    await film('3-corner');
    await until('the fight', (s) => s.step === 3);
    await page.waitForTimeout(8000);
    await snap('4-fight');
    const n = await page.evaluate(() => { const l = window.__city.gameplay.combat.list.filter((g) => !g.dead); for (const g of l) window.__city.gameplay.combat.hurt(g, 999); return l.length; });
    check(n === 3, 'three bikies to fight', String(n));
    await until('the runner', (s) => s.step === 4 && s.shots);
    await film('5-runner');
    await until('the chase', (s) => s.step === 5);
    await drive('R2_CAR');
    await chase('6-bike-chase', 5);
    await driveStep('7-back', 'R2_CAR', 6);
    await until('Tess', (s) => s.shots);
    await film('8-tess');
    await until('driving off', (s) => s.step === 8);
    await drive('R2_CAR');
    await page.waitForTimeout(10000);
    await snap('9-drive-off');
    await page.waitForTimeout(8000);
    await drive('R2_CAR', 220);
    await until('part 2 passed', (s) => s.progress >= 2, 200);
    check(true, 'part 2 passed');
  } catch (e) { console.log(String(e.message || e)); failed++; await snap('stuck'); }
  check(!errors.length, 'no page errors', errors.slice(0, 3).join(' | '));
  console.log(failed ? `${failed} FAILED` : 'ALL PASS');
  await browser.close();
  process.exit(failed ? 1 : 0);
})();
