// The joins of the new story (?rat): from the end of each part into the first thing you do in the next (the insides are skipped).
// Serve the repo root: python3 -m http.server 8843. PORT=, OUT=/dir, JOIN=6 (one join: from part 6 into 7; 9 = into the credits
// and free roam), TIMING=1 (instead: how long each part takes a player, worked out from the data).
const { chromium } = require('playwright');
const OUT = process.env.OUT || '/tmp', JOIN = +process.env.JOIN || 0;
const BASE = `http://localhost:${process.env.PORT || 8843}/melbourne3d/index.html?rat&webgl&quality=low&nogovern&nointro&nofilm&nopolice`;
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const errs = [];
  const ok = (c, w) => { log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  async function open() {
    const ctx = await b.newContext({ viewport: { width: 640, height: 360 } });
    await ctx.addInitScript(() => Object.defineProperty(window, 'speechSynthesis', { value: undefined }));
    const p = await ctx.newPage();
    p.on('pageerror', (e) => { errs.push(e.message.slice(0, 200)); log('PAGEERROR', e.message.slice(0, 200)); });
    await p.goto(BASE, { timeout: 300000 });
    await p.waitForFunction(() => window.__city && __city.missions && __city.gameplay && __city.cast?.ready && document.getElementById('loading-overlay')?.classList.contains('hidden') !== false, null, { timeout: 420000, polling: 500 });
    return p;
  }
  const state = (p) => p.evaluate(() => {
    const C = __city, M = C.missions, S = C.shots, d = M.debug(), cm = C.controllerManager, s = M.step;
    const at = cm.getActiveEntity().position, car = cm.entities.car.position;
    return { name: M.jobName, step: d.step, text: s?.text, needCar: !!(s?.car || s?.evade), mode: cm.activeMode, blackout: d.blackout, shot: S?.active ? S.shot : null,
      carAway: Math.round(Math.hypot(car.x - at.x, car.z - at.z)), goal: !!d.goal || !!s?.evade, stars: C.wanted?.stars || 0, sky: C.weather?.mode, time: C.timeId?.(),
      card: document.querySelector('.gm-black.on')?.innerText || '', ring: C.phone?.state === 'ringing' ? C.phone.from : null, progress: M.progress };
  });
  for (let n = 1; n <= 9; n++) {
    if (JOIN && JOIN !== n) continue;
    if (process.env.TIMING) break;
    const p = await open();
    const i = await p.evaluate((n) => __city.missions.missions.findIndex((m) => m.id === `R${n}`), n);
    await p.evaluate((i) => __city.missions.startNow(i), i);
    // (part 3 opens with the long West Gate film: skip openings until there is a first step)
    for (let k = 0; k < 250; k++) {
      const go = await p.evaluate(() => { const C = __city, d = C.missions.debug(); if (d.step >= 0 && !d.blackout) return true;
        if (C.shots?.active) C.shots.skip(); else if (d.inCut) C.missions.skipCut(); return false; });
      if (go) break;
      if (k === 249) throw new Error(`part ${n} never got to its first step: ${JSON.stringify(await state(p))}`);
      await p.waitForTimeout(700);
    }
    await p.evaluate(() => { __city.wanted?.setStars?.(2); const M = __city.missions; M.debugGotoStep(M.steps.length - 1); });
    // finish the last step, whatever it is
    const t0 = Date.now();
    let seen = '', cards = [], d;
    while (Date.now() - t0 < 300000) {
      d = await state(p);
      if (d.card && d.card !== cards[cards.length - 1]) { cards.push(d.card); if (/TEN YEARS|2026/.test(d.card)) await p.screenshot({ path: `${OUT}/card${n}-${cards.length}.jpg`, timeout: 90000 }).catch(() => {}); }
      const now = `${d.name} ${d.step} ${d.shot}`;
      if (now !== seen) { seen = now; log(`  join ${n}:`, now, d.text || ''); }
      if (d.progress > i && (n === 9 || (d.name && d.step >= 0 && !d.blackout))) break;
      if (d.progress <= i && d.name) await p.evaluate(() => {
        const C = __city, M = C.missions, S = C.shots, s = M.step;
        if (S?.active) return S.skip();
        if (!s) return;
        if (s.run) return M.debugGotoStep(M.steps.length);
        if (M.debug().inCut) return M.skipCut();
        if (s.targets) { for (const g of [...C.gameplay.combat.list]) if (!g.dead) C.gameplay.combat.hurt(g, 1000); return; }
        const g = M.debug().goal;
        if (g) C.teleportTo(g.x + (s.car ? 4 : 0), g.z, 0);
        else M.debugGotoStep(M.steps.length);
      });
      await p.waitForTimeout(700);
    }
    if (n < 9) {
      await p.waitForTimeout(3000);
      // into the next part: past its opening scenes to the first thing the player does, if it has one
      for (let k = 0; k < 40; k++) {
        d = await state(p);
        if (d.shot === null && !d.blackout && d.step >= 0) break;
        if (n === 8 && d.shot >= 0) break; // (part 9 is all film: skipping it would end it)
        if (d.shot !== null && d.shot >= 0) await p.evaluate(() => __city.shots.skip());
        else if (d.step < 0 && !d.blackout) { await p.keyboard.press('Escape'); await p.evaluate(() => __city.missions.skipCut()); }
        await p.waitForTimeout(700);
      }
      await p.waitForTimeout(2500);
      d = await state(p);
      log(`  join ${n} ->`, JSON.stringify(d), JSON.stringify(cards));
      ok(d.progress > i && d.name && d.name !== null, `${n}->${n + 1}: the next part started by itself`);
      ok(!d.needCar || d.mode === 'car' || d.carAway < 30, `${n}->${n + 1}: car ${d.mode === 'car' ? 'boarded' : `${d.carAway} m away`}`);
      ok(!d.stars && !d.ring, `${n}->${n + 1}: no wanted level, no phone ringing`);
      await p.screenshot({ path: `${OUT}/join${n}.jpg`, timeout: 90000 }).catch(() => {});
    } else {
      await p.waitForTimeout(12000);
      await p.screenshot({ path: `${OUT}/credits.jpg`, timeout: 90000 }).catch(() => {});
      d = await state(p);
      ok(d.shot !== null, '9: the credits are on');
      await p.evaluate(() => __city.shots.skip());
      await p.waitForTimeout(8000);
      d = await state(p);
      log('  after credits', JSON.stringify(d));
      ok(!d.name && !d.ring && d.shot === null && d.mode === 'car', '9: free roam after, no old job');
    }
    await p.context().close();
  }
  if (process.env.TIMING) {
    // shots: each lasts its seconds or its lines, whichever is longer; drives: straight distance x 1.3 at 14 m/s (50 km/h);
    // on foot 3 m/s; fights 12 s a man; chases 45 s; the evade 40 s; sneaking 60 s
    const p = await open();
    const rows = await p.evaluate(async () => {
      const C = __city, M = C.missions, v = await (await fetch('../data/character-voices.json')).json();
      const norm = (t) => t.toLowerCase().replace(/[^a-z0-9]/g, '');
      const dur = new Map(v.lines.map((l) => [norm(l.text), l.duration]));
      const line = (t) => (dur.get(norm(t)) || 0.8 + t.length / 14) + 0.35;
      const P = M.driveSteps().filter((r) => /^R\d/.test(r.job));
      const out = [];
      for (const def of M.missions.filter((m) => /^R\d$/.test(m.id))) {
        let film = 0, play = 0; const drives = [], bad = [];
        if (def.call) play += 0; film += 3;
        def.steps.forEach((s, si) => {
          const lines = (s.lines || []).map((l) => l[2] ?? l[1]).filter((t) => typeof t === 'string');
          if (s.shots) {
            try { const q = typeof s.shots === 'function' ? s.shots() : s.shots; for (const h of q.shots) film += Math.max(h.seconds || 2, (h.lines || []).reduce((a, l) => a + line(l[1]), 0.3)); q.end?.(C.shots?.api); } catch (e) { bad.push(`${si}:${e.message}`); film += 25; }
          } else if (s.talk) film += s.talk.lines.reduce((a, l) => a + line(l[1]), 0);
          else if (s.run) film += s.run.name === 'sneak' ? 0 : (s.run.q.lines || []).reduce((a, l) => a + line(l[1]), 4), play += s.run.name === 'sneak' ? 60 : s.run.name === 'gate' ? 10 : 0;
          else if (s.targets) play += 12 * s.targets;
          else if (s.lead) play += 45;
          else if (s.evade) play += 40;
          else if (s.at) { const r = P.find((r) => r.job === def.id && r.si === si); if (r) { const t = ((r.metres > 650 ? 500 : r.metres) * 1.3) / 14 + 5; play += t; drives.push(`${si}:${r.metres}m`); } else play += 20; }
          else play += 20;
        });
        out.push({ id: def.id, name: def.name, film: Math.round(film), play: Math.round(play), min: +((film + play) / 60).toFixed(1), drives: drives.join(' '), bad: bad.join(' ') });
      }
      return out;
    });
    console.table(rows);
    log('total minutes', rows.reduce((a, r) => a + r.min, 0).toFixed(1), JSON.stringify(rows));
  }
  ok(!errs.length, `no page errors ${JSON.stringify(errs.slice(0, 4))}`);
  await b.close();
})().catch((e) => { console.error('ERR', e.message.slice(0, 500)); process.exit(1); });
