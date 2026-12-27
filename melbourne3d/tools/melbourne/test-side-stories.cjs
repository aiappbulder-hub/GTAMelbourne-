// tools/melbourne/test-side-stories.cjs: the side stories of js/side-stories.js (S2..S4) and js/girlfriend.js (G1..G4).
// Every job from start to finish (players' moves made by teleporting; "talk to three people" reported straight to the
// missions), every option of every choice (and the talk that hangs on it), places and actors resolve, nobody in a talk
// stands in a wall or a car, the reward is paid, the next one unlocks, a reload keeps it all, no page errors.
// Serve the repo root: python3 -m http.server 8765. PORT=, OUT=/dir for screenshots, ONLY=S2,G1 to play some of them (SEEN: only the check that being seen at Nan's fails).
const { chromium } = require('playwright');
const OUT = process.env.OUT || '/tmp', ONLY = process.env.ONLY?.split(',');
const URL_ = `http://localhost:${process.env.PORT || 8765}/melbourne3d/index.html?old&choices&webgl&quality=low&nogovern&nointro&nofilm&nopolice`;
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const ORDER = ['S2', 'S3', 'S4', 'G1', 'G2', 'G3', 'G4'];
const FIRSTS = { nan_brayden: 'dob', market_buyer: 'refund', brayden_end: 'contract', tess_opener: 'honest', tess_truth: 'truth', tess_family: 'bar', tess_end: 'slow' };
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: 640, height: 360 } });
  // (headless Chromium has no voices and ends every spoken line at once, which races the talks past before a picture can be taken)
  await ctx.addInitScript(() => Object.defineProperty(window, 'speechSynthesis', { value: undefined }));
  const p = await ctx.newPage();
  const errs = [], noPlace = [];
  p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
  p.on('console', (m) => { if (/no such place|could not load/.test(m.text())) noPlace.push(m.text().slice(0, 160)); });
  const ok = (c, w) => { log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  const ready = () => p.waitForFunction(() => window.__city && __city.missions && __city.gameplay && __city.cast?.ready && document.getElementById('loading-overlay')?.classList.contains('hidden') !== false, null, { timeout: 420000, polling: 500 });
  const dbg = () => p.evaluate(() => ({ ...__city.missions.debug(), name: __city.missions.jobName, money: __city.missions.money }));
  const until = (f, a, ms = 90000) => p.waitForFunction(f, a, { timeout: ms, polling: 200 }).then(() => true, () => false);
  const shot = (n) => p.screenshot({ path: `${OUT}/${n}.jpg`, type: 'jpeg', quality: 70, timeout: 90000 }).catch((e) => log('no shot', n, e.message.slice(0, 80)));
  // everyone drawn near the player: clear of walls and cars
  const crowded = () => p.evaluate(() => {
    const S = __city.missions.staging, bad = [];
    const me = __city.controllerManager.getActiveEntity().position;
    __city.scene.traverse((o) => {
      if (!/^Person:/.test(o.name) || !o.visible) return;
      const { x, y, z } = o.position;
      if (y > 1000 || Math.hypot(x - me.x, z - me.z) > 25) return;
      if (!S.around(x, z, 3).clear(x, z, 0.12)) bad.push(`${o.name} at ${x.toFixed(1)},${z.toFixed(1)}`);
    });
    return bad;
  });

  await p.goto(URL_, { timeout: 200000 }); await ready(); log('loaded');
  const idx = await p.evaluate(() => Object.fromEntries(__city.missions.missions.map((m, i) => [m.id, i])));
  ok(ORDER.every((id) => idx[id] !== undefined), `all seven jobs are in the list`);

  // static: every place resolves, everyone who speaks in a talk is in it, everyone has a body
  const stat = await p.evaluate(async (ids) => {
    const { STORY_CAST } = await import('./js/people.js');
    const bad = [];
    for (const m of __city.missions.missions.filter((q) => ids.includes(q.id))) {
      const who = [m.giver, ...(m.cut || []).map((l) => l[0])];
      for (const [w] of m.cut || []) if (w !== 'You' && w !== m.giver && !(m.with || []).includes(w)) bad.push(`${m.id} cut: ${w}`);
      for (const st of m.steps) {
        for (const a of st.actors || []) who.push(a.who);
        if (st.choice) who.push(st.choice.who);
        if (st.talk) { const inIt = ['You', st.talk.who, ...(st.talk.with || [])]; who.push(st.talk.who, ...(st.talk.with || [])); for (const [w] of st.talk.lines) if (!inIt.includes(w)) bad.push(`${m.id} talk: ${w}`); }
      }
      for (const w of who) if (w !== 'You' && !STORY_CAST[w]) bad.push(`${m.id} no body: ${w}`);
    }
    return [...new Set(bad)];
  }, ORDER);
  ok(!stat.length, `speakers and actors resolve ${JSON.stringify(stat)}`);
  const lock = await p.evaluate(() => Object.fromEntries(__city.missions.missions.map((m, i) => [m.id, __city.missions.openState(i)])));
  ok(lock.S2 === 'locked' && lock.S3 === 'locked' && lock.G2 === 'locked' && lock.G1 === 'open' && lock.S1 === 'open', `locked until their turn ${JSON.stringify([lock.S1, lock.S2, lock.S3, lock.G1, lock.G2])}`);
  await p.evaluate(() => __city.missions.setFlag('little_g', 'fryer'));
  ok(await p.evaluate((i) => __city.missions.openState(i) === 'open', idx.S2), 'Little G done (an old save) opens S2');

  /** Put the player on a spot, on foot or driving */
  const go = (x, z, mode) => p.evaluate(([x, z, mode]) => {
    if (mode && __city.controllerManager.activeMode !== mode) { if (mode === 'person') { __city.gameplay.leaveCarNow(); __city.selectMode('person'); } else __city.selectMode('car'); }
    __city.teleportTo(x, z, 0);
  }, [x, z, mode]);
  const start = async (id) => {
    const q = await p.evaluate((i) => __city.missions.jumpTo(i), idx[id]);
    await go(q.x + 4, q.z + 4, 'person');
    await p.waitForTimeout(500);
    // (the drive behind Tess is 1.8 km: ten minutes at this frame rate. Here she drives only its last stretch, the same array the
    // game follows cut down in place, to the same kerb. The whole route was watched once by hand)
    await p.evaluate(async () => { const { SIDE_ROUTES: R } = await import('./js/side-stories.js'); R.TESS_RUN.splice(0, R.TESS_RUN.length - 5); });
    await p.evaluate((i) => __city.missions.startNow(i), idx[id]);
  };
  const shots = new Set();
  const stories = [];
  let checkedChatter = false;
  const seenBad = new Set();

  /** Play the job under way to its end. picks: which option to take, by flag */
  async function play(id, picks = {}) {
    const t0 = Date.now();
    let last = -2;
    while (Date.now() - t0 < 420000) {
      const d = await dbg();
      if (d.name === null) return true;
      if (d.blackout) { await p.waitForTimeout(600); continue; }
      if (d.inCut) {
        const key = `${id}-${d.step < 0 ? 'open' : `step${d.step}`}`;
        await p.waitForTimeout(2500); // the people load and the camera settles
        const bad = await crowded();
        for (const x of bad) seenBad.add(`${key} ${x}`);
        if (!shots.has(key)) { shots.add(key); await shot(key); }
        await p.evaluate(() => __city.missions.skipCut());
        await p.waitForTimeout(400);
        continue;
      }
      if (d.step < 0) { await p.waitForTimeout(500); continue; }
      const s = await p.evaluate(() => { const s = __city.missions.step; return s && { text: s.text, car: !!s.car, foot: !!s.foot, at: !!s.at, choice: s.choice && s.choice.options.map((o) => ({ set: o.set, cost: o.cost || 0 })), talk: !!s.talk, lead: s.lead && !s.lead.hold, evade: !!s.evade, talkTo: s.talkTo, watch: !!s.watch, chatter: s.chatter, wait: s.wait, r: s.r, catch: s.lead?.catch }; });
      if (!s) { await p.waitForTimeout(300); continue; }
      if (d.step !== last) { last = d.step; log(`  ${id} step ${d.step}: ${s.text.slice(0, 70)}`); }
      if (s.choice) {
        const flag = Object.keys(s.choice[0].set)[0];
        const k = Math.max(0, s.choice.findIndex((o) => o.set[flag] === picks[flag]));
        await p.waitForTimeout(1500);
        for (const x of await crowded()) seenBad.add(`${id} choice ${x}`);
        if (!shots.has(`${id}-choice`)) { shots.add(`${id}-choice`); await shot(`${id}-choice`); }
        await p.evaluate((k) => __city.missions.choose(k), k);
        await until((si) => __city.missions.debug().step !== si || !__city.missions.jobName, d.step, 60000);
        continue;
      }
      if (s.talk) { await p.waitForTimeout(400); continue; }
      if (s.chatter && !checkedChatter) {
        // the first drive: sit in the car and hear a story
        checkedChatter = true;
        await p.evaluate(() => __city.selectMode('car'));
        const heard = await until((who) => { const t = [...document.querySelectorAll('div')].find((e) => e.childElementCount === 0 && e.textContent.startsWith(who + ': ')); return import('./js/side-stories.js').then((m) => !!t && m.CHATTER[who].includes(t.textContent.slice(who.length + 2))); }, s.chatter, 200000);
        ok(heard, `a housemate story is told on the drive (${s.chatter})`);
      }
      if (s.talkTo) { await p.evaluate(() => __city.missions.onTalk(false)); await p.waitForTimeout(300); continue; }
      if (s.lead) {
        const q = d.lead; if (!q) { await p.waitForTimeout(500); continue; }
        // (someone being followed, with no `catch`, is given room: a car put against theirs stops them dead)
        const room = s.catch ? 4 : 24;
        if (s.catch || q.arrived || q.dist > 90) await go(q.x + room, q.z + 3, 'car'); // (moving the player streams the city in again: not every turn)
        await p.waitForTimeout(700);
        continue;
      }
      if (s.evade) {
        const q = d.tail; if (q && q.dist < 300) await go(q.x + 500, q.z + 400, 'car');
        await p.waitForTimeout(2000);
        continue;
      }
      if (s.watch) {
        // in when the watcher is looking away
        const g = d.goal;
        if (!g) { await p.waitForTimeout(500); continue; }
        const away = await p.evaluate(([x, z]) => {
          const a = __city.cast.actor('s2_brayden');
          if (!a?.group.visible) return false;
          const w = a.group.position, dx = x - w.x, dz = z - w.z, off = Math.abs(Math.atan2(Math.sin(Math.atan2(dx, dz) - a.heading), Math.cos(Math.atan2(dx, dz) - a.heading)));
          return off > 1.2 || Math.hypot(dx, dz) > 16;
        }, [g.x, g.z]);
        const me = await p.evaluate(() => ({ ...__city.controllerManager.getActiveEntity().position, mode: __city.controllerManager.activeMode }));
        const there = Math.hypot(me.x - g.x, me.z - g.z) < 2.5 && me.mode === 'person';
        if (away && d.seen < 0.3) { if (!there) await go(g.x, g.z, 'person'); }
        else if (d.seen > 0.45) await go(g.x + 40, g.z, 'person');
        else if (!there && me.mode !== 'person') await go(g.x + 40, g.z, 'person');
        await p.waitForTimeout(500);
        continue;
      }
      if (s.at) {
        const g = d.goal;
        if (g) {
          const me = await p.evaluate(() => ({ ...__city.controllerManager.getActiveEntity().position, mode: __city.controllerManager.activeMode }));
          const mode = s.car ? 'car' : s.foot ? 'person' : me.mode;
          // (in a car, pulled up a few metres short of the middle, as a player would: the car is not left on the spot the next step stands on)
          const off = s.car && s.r >= 14 ? 7 : 0;
          if (Math.hypot(me.x - g.x - off, me.z - g.z) > 2 || me.mode !== mode) await go(g.x + off, g.z, mode);
          await p.waitForTimeout(1200);
          if (s.foot && !s.wait) for (const x of await crowded()) seenBad.add(`${id} step${d.step} ${x}`);
        } else await p.waitForTimeout(500);
        continue;
      }
      if (s.car) { await p.evaluate(() => __city.selectMode('car')); await p.waitForTimeout(800); continue; }
      await p.waitForTimeout(500);
    }
    log('stuck', JSON.stringify(await dbg()));
    await shot(`${id}-stuck`);
    return false;
  }

  const costs = { nan_brayden: { pay: 50 }, market_buyer: { refund: 80 }, brayden_end: { geelong: 40 } };
  const paid = (def, picks) => def.reward - def.flags.reduce((n, f) => n + (costs[f]?.[picks[f]] || 0), 0);
  for (const id of ORDER) {
    if (ONLY && !ONLY.includes(id)) continue;
    const def = await p.evaluate((i) => { const m = __city.missions.missions[i]; return { reward: m.reward, name: m.name, flags: m.steps.filter((s) => s.choice).map((s) => Object.keys(s.choice.options[0].set)[0]) }; }, idx[id]);
    const before = (await dbg()).money;
    await start(id);
    const done = await play(id, FIRSTS);
    ok(done, `${id} ${def.name}: played to the end`);
    const after = await p.evaluate(([i]) => ({ money: __city.missions.money, state: __city.missions.openState(i), flags: __city.missions.flags, obj: document.querySelector('.gm-objective').textContent }), [idx[id]]);
    ok(after.money - before === paid(def, FIRSTS) && after.state === 'done', `${id}: paid $${after.money - before} of $${paid(def, FIRSTS)}, marked ${after.state}`);
    for (const f of def.flags) ok(after.flags[f] === FIRSTS[f], `${id}: ${f} = ${after.flags[f]}`);
    const next = ORDER[ORDER.indexOf(id) + 1];
    if (next) ok(await p.evaluate((i) => __city.missions.openState(i) !== 'locked', idx[next]), `${next} is open after ${id}`);
    if (!done) await p.evaluate(() => __city.missions.failJob('test'));
    await p.waitForTimeout(1000);
  }

  // every other option of every choice, from the choice on (with the talk that hangs on it)
  const others = [['S2', 'nan_brayden', 'pay'], ['S2', 'nan_brayden', 'wifi'], ['S3', 'market_buyer', 'haunted'], ['S4', 'brayden_end', 'nan'], ['S4', 'brayden_end', 'geelong'],
    ['G1', 'tess_opener', 'smooth'], ['G2', 'tess_truth', 'lie'], ['G3', 'tess_family', 'logistics'], ['G3', 'tess_family', 'washing'], ['G4', 'tess_end', 'key']];
  for (const [id, flag, value] of others) {
    if (ONLY && !ONLY.includes(id)) continue;
    const picks = { ...FIRSTS, [flag]: value };
    // the earlier choices this job's later talks hang on, as this run would have them
    if (id === 'G3' || id === 'G4') picks.tess_truth = 'lie';
    if (id === 'S4' && value === 'nan') picks.little_g = 'cash';
    for (const f of ['little_g', 'tess_truth']) if (picks[f]) await p.evaluate(([k, v]) => __city.missions.setFlag(k, v), [f, picks[f]]);
    await start(id);
    await until(() => __city.missions.debug().inCut || __city.missions.debug().step >= 0, null, 60000);
    await p.evaluate(() => __city.missions.skipCut());
    const at = await p.evaluate((flag) => __city.missions.steps.findIndex((s) => s.choice && flag in s.choice.options[0].set), flag);
    // from the talk before the choice (and, for S4, from the chase's end, so that the S1 flag's talk is played too)
    const from = id === 'S4' && picks.little_g === 'cash' ? await p.evaluate(() => __city.missions.steps.findIndex((s) => s.when?.little_g) - 1) : at - 1;
    await p.evaluate((i) => __city.missions.debugGotoStep(i), from);
    const done = await play(`${id}`, picks);
    const flags = await p.evaluate(() => __city.missions.flags);
    ok(done && flags[flag] === value, `${id}: the choice "${value}" plays through`);
    if (!done) await p.evaluate(() => __city.missions.failJob('test'));
  }

  ok(!seenBad.size, `nobody stands in a wall or a car ${JSON.stringify([...seenBad].slice(0, 8))}`);

  // being seen at Nan's fails the job
  if (!ONLY || ONLY.includes('SEEN')) {
    await start('S2');
    await until(() => __city.missions.debug().inCut, null, 60000);
    await until(() => __city.cast.actor('Little G')?.group.visible, null, 60000);
    await p.waitForTimeout(1500);
    await shot('S2-giver');
    await p.evaluate(() => __city.missions.skipCut());
    await until(() => __city.missions.debug().step === 0, null, 60000);
    await p.evaluate(() => __city.missions.debugGotoStep(1));
    await until(() => __city.cast.actor('s2_brayden')?.group.visible, null, 60000);
    let failed = false;
    for (let k = 0; k < 40 && !failed; k++) {
      const q = await p.evaluate(() => { const a = __city.cast.actor('s2_brayden'), w = a.group.position; return [w.x + Math.sin(a.heading) * 4, w.z + Math.cos(a.heading) * 4]; });
      await go(q[0], q[1], 'person');
      await p.waitForTimeout(900);
      failed = (await dbg()).name === null;
    }
    ok(failed, 'Brayden sees you in front of him: the job fails');
  }

  // Tess rings afterwards
  // (since the phone came in, js/phone.js, she rings on it: the card shows who, and it can be answered)
  const msg = await p.evaluate(() => __city.missions.messages.send());
  ok(!!msg && await until(() => { const e = document.querySelector('.ph.on'); return e && /Tess/.test(e.textContent); }, null, 30000), `a message from Tess: the phone rings ("${msg}")`);
  await shot('tess-message');
  await p.evaluate(() => __city.refreshJobs());
  await shot('after-all');

  // reload: it is all still there
  const saved = await p.evaluate(() => ({ money: __city.missions.money, flags: __city.missions.flags, states: __city.missions.missions.map((m, i) => __city.missions.openState(i)) }));
  await p.reload({ timeout: 200000 }); await ready(); log('reloaded');
  const again = await p.evaluate(() => ({ money: __city.missions.money, flags: __city.missions.flags, states: __city.missions.missions.map((m, i) => __city.missions.openState(i)) }));
  ok(JSON.stringify(saved) === JSON.stringify(again), `saved and reloaded ${JSON.stringify(again)}`);
  if (!ONLY) ok(again.states.filter((s) => s === 'done').length >= 7, 'all seven still done');
  const rows = await p.evaluate(() => { __city.refreshJobs(); return [...document.querySelectorAll('.job-row')].slice(-7).map((r) => r.textContent); });
  ok(rows.length === 7 && (ONLY || rows.every((r) => r.startsWith('\u2713'))), `the Jobs list ticks them ${JSON.stringify(rows.map((r) => r.slice(0, 30)))}`);

  ok(!noPlace.length, `every place and model loads ${JSON.stringify([...new Set(noPlace)].slice(0, 4))}`);
  ok(!errs.length, `no page errors ${JSON.stringify(errs.slice(0, 4))}`);
  await b.close();
})().catch((e) => { console.error('ERR', e.message.slice(0, 500)); process.exit(1); });
