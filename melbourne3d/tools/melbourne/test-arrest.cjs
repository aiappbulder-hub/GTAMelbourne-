// tools/melbourne/test-arrest.cjs: the BUSTED cut scene (js/bust-scene.js), officers and cars (js/combat.js setCarBoxes), and the
// recorded street voices (js/voice-manager.js localLine). Serve the repo root (python3 -m http.server 8782), then:
//   PORT=8782 [OUT=/dir] node melbourne3d/tools/melbourne/test-arrest.cjs
//  - two stars: officers get out and run at the player, and never stand inside a car's footprint on the way
//  - the arrest starts the scene; the wrists end up together behind the back, the cuffs sit on them
//  - the scene reaches the station with the wanted level 0 and the fine paid; no page errors
//  - a hold-up plays a recorded clip (voices.active), in a voice that matches the passer-by's sex
// Screenshots (800x450) of the cuffing and the back seat go to OUT/.
const { chromium } = require('playwright');
const fs = require('fs');
const OUT = process.env.OUT || '/tmp/arrest';
fs.mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: 800, height: 450 } });
  await ctx.addInitScript(() => {
    if (!sessionStorage.getItem('s')) { sessionStorage.setItem('s', '1'); localStorage.clear(); localStorage.setItem('gta-melbourne3d-save-v2', JSON.stringify({ version: 2, story: 2, money: 5000, progress: 3, flags: {} })); }
  });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
  await p.goto(`http://localhost:${process.env.PORT || 8782}/melbourne3d/index.html?old&webgl&nogovern&quality=low&nointro&nofilm&story&police=1`, { timeout: 120000 });
  await p.waitForFunction(() => window.__city && __city.wanted && __city.gameplay && __city.police && __city.cast && __city.cast.ready && __city.bustScene, null, { timeout: 600000 });
  await p.waitForTimeout(3000);
  const ok = (c, w) => { log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  // step `secs`; returns the most officers seen standing inside a car footprint (the box itself, not its margin)
  const sim = (secs) => p.evaluate(([secs]) => {
    let inside = 0;
    for (let t = 0; t < secs; t += 0.05) {
      __city.wanted.update(0.05); __city.police.update(0.05); __city.gameplay.update(0.05); __city.bustScene.update(0.05); __city.cast.tick(0.05); __city.cast.posePlayer(0.05); __city.bustScene.applyCamera();
      const boxes = __city.wanted.boxes().concat(__city.trafficSystem.cars.filter((v) => v.isPolice && !v.driven && (v.edge || v.parked)).map((v) => ({ x: v.x, z: v.z, yaw: Math.atan2(v.tx, v.tz) + (v.yawOffset || 0), halfL: v.halfL || v.half, halfW: v.halfWidth })));
      for (const c of __city.police.debug().crews) for (const o of c.officers) {
        if (o.dead || o.boarded) continue;
        for (const bx of boxes) {
          const fx = Math.sin(bx.yaw), fz = Math.cos(bx.yaw), dx = o.x - bx.x, dz = o.z - bx.z;
          if (Math.abs(dx * fx + dz * fz) < bx.halfL - 0.1 && Math.abs(dx * fz - dz * fx) < bx.halfW - 0.1) inside++;
        }
      }
    }
    return inside;
  }, [secs]);
  await p.evaluate(() => { __city.selectMode('person'); });
  await p.waitForTimeout(3000);
  await p.evaluate(() => { __city.teleportTo(-600, -221, Math.PI / 2); });
  await p.waitForTimeout(25000);
  for (let i = 0; i < 24; i++) {
    await p.evaluate((i) => { const e = __city.controllerManager.entities.person; e.position.x = -600 + i * 12; e.position.z = -218; }, i);
    await p.waitForTimeout(900);
  }
  await p.evaluate(() => { __city.gameplay.leaveCarNow?.(); __city.gameplay.health = 100; __city.wanted.tuning.spawnBack = [55, 65]; __city.police.tuning.arrest = false; });
  const crime = (k) => p.evaluate((k) => { const e = __city.controllerManager.getActiveEntity().position; __city.wanted.crime(k, e.x, e.z); }, k);
  await crime('kill'); await crime('theft'); await crime('kill');
  let violations = 0, crewSeen = false;
  for (let i = 0; i < 40 && !crewSeen; i++) {
    violations += await sim(1);
    await p.waitForTimeout(250);
    crewSeen = await p.evaluate(() => __city.police.debug().crews.some((c) => c.officers.length));
  }
  ok(crewSeen, 'officers got out of a police car');
  for (let i = 0; i < 16; i++) { violations += await sim(1); await p.waitForTimeout(200); }
  ok(violations === 0, `no officer stood inside a car's footprint during the approach (${violations} samples)`);
  const carBumps = await p.evaluate(() => __city.police.debug().crews.flatMap((c) => c.officers).length);
  log('officers seen', carBumps);

  // ---- the arrest ----
  const money0 = await p.evaluate(() => __city.missionSystem?.money ?? null);
  await p.evaluate(() => { __city.police.tuning.arrest = true; });
  let busted = false;
  for (let i = 0; i < 30 && !busted; i++) { await sim(1); await p.waitForTimeout(200); busted = await p.evaluate(() => __city.bustScene.active); }
  if (!busted) { log('(the officers did not close in by themselves: calling the bust)'); await p.evaluate(() => __city.wanted.bust()); busted = await p.evaluate(() => __city.bustScene.active); }
  ok(busted, 'the arrest started the cut scene');
  ok(await p.evaluate(() => document.body.classList.contains('cinematic') && document.body.classList.contains('bust-scene')), 'letterbox is up (body.cinematic)');
  ok(await p.evaluate(() => __city.wanted.stars === 0), 'the wanted level is cleared');
  if (money0 !== null) { const m1 = await p.evaluate(() => __city.missionSystem.money); ok(m1 < money0, `the fine was docked (${money0} -> ${m1})`); }
  // wait for the models (officers, the police car)
  await p.waitForFunction(() => __city.cast.isLoaded('Police_Male_01') && __city.cast.isLoaded('Police_Male_03') && __city.bustScene.debug()?.carReady, null, { timeout: 240000 });
  await sim(3);
  const dbg = () => p.evaluate(() => __city.bustScene.debug());
  const seek = async (stage, t, settle = 2) => { await p.evaluate(([s, t]) => __city.bustScene.seek(s, t), [stage, t]); await sim(settle); await p.waitForTimeout(2500); await sim(0.2); await p.waitForTimeout(2500); };
  // the officers walked in
  await seek('close', 0.5, 0.5);
  await p.screenshot({ path: `${OUT}/1-close.png` });
  await seek('turn', 0.5, 1.5);
  await seek('cuff', 0.4, 1.6);
  const d1 = await dbg();
  log('cuff stage', JSON.stringify(d1));
  ok(d1 && d1.wristGap !== undefined && d1.wristGap < 0.3, `the wrists are together (gap ${d1 && d1.wristGap} m)`);
  ok(d1 && d1.behindL < -0.05 && d1.behindR < -0.05, `both wrists are behind the spine (${d1 && d1.behindL}, ${d1 && d1.behindR})`);
  ok(d1 && d1.cuffs, 'the cuffs are on');
  const fit = await p.evaluate(() => __city.bustScene.cuffFit());
  ok(fit && fit.left < 0.08 && fit.right < 0.08, `the cuff rings sit on the wrists (${JSON.stringify(fit)})`);
  await p.screenshot({ path: `${OUT}/2-cuffing.png` });
  await seek('walk', 1.5, 0.5);
  await p.screenshot({ path: `${OUT}/3-walk.png` });
  await p.evaluate(() => __city.bustScene.seek('seat', 0.9));
  await sim(0.2);
  const d2 = await dbg();
  ok(d2 && d2.door > 0.5, `the rear door is open (${d2 && d2.door})`);
  await seek('seat', 1.0, 0.1);
  await p.screenshot({ path: `${OUT}/4-back-seat.png` });
  await seek('drive', 1.5, 0.5);
  await p.screenshot({ path: `${OUT}/5-drive-off.png` });
  await seek('station', 3.2, 0.5);
  const d3 = await dbg();
  ok(d3 && d3.stationVisible, 'the police station is up');
  await p.screenshot({ path: `${OUT}/6-station.png` });
  await sim(8);
  for (let i = 0; i < 20 && (await p.evaluate(() => __city.bustScene.active)); i++) { await sim(1); await p.waitForTimeout(200); }
  ok(await p.evaluate(() => !__city.bustScene.active && !document.body.classList.contains('cinematic')), 'the scene ended and the player has control');
  const end = await p.evaluate(() => { const e = __city.controllerManager.entities.person.position, S = __city.bustScene.STATION; return { mode: __city.controllerManager.activeMode, d: Math.hypot(e.x - S.x, e.z - S.z), stars: __city.wanted.stars }; });
  ok(end.d < 12 && end.mode === 'person', `the player is released at the station steps (${end.d.toFixed(1)} m from the front)`);
  ok(end.stars === 0, 'wanted is 0 at the station');

  // ---- the street voices ----
  await p.evaluate(() => { __city.wanted.reset(); });
  let ped = null;
  for (let i = 0; i < 40 && !ped; i++) {
    ped = await p.evaluate(() => {
      const cm = __city.controllerManager, pe = cm.entities.person;
      const q = __city.trafficSystem.peds.filter((q) => q.placed && !q.dead && !q.held && q.castId).sort((a, b) => Math.hypot(a.x - pe.position.x, a.z - pe.position.z) - Math.hypot(b.x - pe.position.x, b.z - pe.position.z))[0];
      if (!q) return null;
      __city.cast.preload([q.castId]);
      if (!__city.cast.isLoaded(q.castId)) return null;
      window.__q = q;
      cm.placePerson(q.x + 2, cm.getGroundHeight(q.x + 2, q.z, 'person'), q.z, 0);
      return { female: !!q.female, id: q.castId };
    });
    if (!ped) await p.waitForTimeout(1500);
  }
  ok(!!ped, 'a passer-by with a model');
  if (ped) {
    const started = await p.evaluate(() => __city.gameplay.streetTalk.start(window.__q, { mug: true, cash: 50, defy: false }));
    ok(started, 'the hold-up started');
    // beat 1 is the plea: seek to it and read the voices
    await p.evaluate(() => __city.gameplay.streetTalk.seek(1, 0.2));
    await p.waitForTimeout(1500);
    const act = await p.evaluate(() => ({ ready: __city.voices.ready !== false, active: __city.voices.active, lines: __city.voices.lines ? __city.voices.lines.length : null }));
    log('voices', JSON.stringify(act));
    const want = ped.female ? /^lf2?_plead/ : /^lm2?_plead/;
    ok(act.active.some((v) => want.test(v.id)), `a recorded plea of the right sex plays (${ped.female ? 'woman' : 'man'}): ${JSON.stringify(act.active.map((v) => v.id))}`);
    await p.evaluate(() => __city.gameplay.streetTalk.seek(2, 9));
  }
  // both sexes have recorded lines in every pool (matched by id prefix: lm = men, lf = women)
  const pools = await p.evaluate(() => { const r = {}; for (const f of [false, true]) for (const c of ['talk', 'plead', 'defy', 'flee']) { const q = __city.voices.localLine({ female: f, castId: 'x' + c }, c); r[`${f ? 'f' : 'm'}_${c}`] = q ? q.id : null; } return r; });
  log('pools', JSON.stringify(pools));
  for (const [k, id] of Object.entries(pools)) ok(!!id && (k[0] === 'f' ? /^lf/ : /^(lm|male)/).test(id), `a recorded ${k} line in a matching voice (${id})`);
  ok(errs.length === 0, `no page errors${errs.length ? ': ' + errs.join(' | ') : ''}`);
  await b.close();
})();
