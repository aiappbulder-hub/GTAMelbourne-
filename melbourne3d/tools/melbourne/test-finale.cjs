// tools/melbourne/test-finale.cjs: Act III (js/finale.js, jobs C1..C3). Each job from start to finish (moves made by teleporting,
// the gunmen taken down through the combat system), every option of C2's and C3's choices and what hangs on it, a fail picking
// up where it was, the end card on a phone both ways up, the clue lines, an old save with B5 done, no page errors.
// Serve the repo root: python3 -m http.server 8765. PORT=, OUT=/dir for screenshots, PART=1|2|3 (one job; 3 also the card and clues).
const { chromium } = require('playwright');
const OUT = process.env.OUT || '/tmp', PART = +process.env.PART || 0;
const URL_ = `http://localhost:${process.env.PORT || 8765}/melbourne3d/index.html?old&choices&webgl&quality=low&nogovern&nointro&nofilm&nopolice`;
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const ORDER = ['C1', 'C2', 'C3'];
const FIRSTS = { diary: 'given', davo_end: 'forgive' };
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

  /** Put the player on a spot, on foot or driving */
  const go = (x, z, mode) => p.evaluate(([x, z, mode]) => {
    if (mode && __city.controllerManager.activeMode !== mode) { if (mode === 'person') { __city.gameplay.leaveCarNow(); __city.selectMode('person'); } else __city.selectMode('car'); }
    __city.teleportTo(x, z, 0);
  }, [x, z, mode]);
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
      if (await p.evaluate(() => !!__city.missions.step?.enter)) { await p.evaluate(() => __city.interiors.enter()); await p.waitForTimeout(1200); continue; }
      if (await p.evaluate(() => !!__city.missions.step?.targets)) {
        await p.evaluate(() => __city.gameplay.combat.list.length);
        await p.waitForTimeout(1500);
        if (!shots.has(`${id}-fight`)) { shots.add(`${id}-fight`); await shot(`${id}-fight`); }
        await p.evaluate(() => { const c = __city.gameplay.combat; for (const g of [...c.list]) if (!g.dead) c.hurt(g, 1000); });
        await p.waitForTimeout(800);
        continue;
      }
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
        if (!shots.has(`${id}-chase`)) { await p.waitForTimeout(3000); shots.add(`${id}-chase`); await shot(`${id}-chase`); }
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


  const go2 = () => p.goto(URL_, { timeout: 200000 }).then(ready);
  await go2(); log('loaded');
  const idx = await p.evaluate(() => Object.fromEntries(__city.missions.missions.map((m, i) => [m.id, i])));
  ok(idx.C1 === idx.B5 + 1 && idx.C2 === idx.C1 + 1 && idx.C3 === idx.C2 + 1 && idx.S1 === idx.C3 + 1, 'C1..C3 sit between B5 and the side stories');
  // an old save (no `act3`) with B5 done and side stories passed early opens C1, and keeps them
  await p.evaluate(([b5]) => localStorage.setItem('gta-melbourne3d-save-v2', JSON.stringify({ version: 2, story: 2, money: 700, progress: b5 + 3, flags: {}, done: [] })), [idx.B5]);
  await go2();
  const old = await p.evaluate(([i]) => ({ prog: __city.missions.progress, s1: __city.missions.openState(i.S1), s2: __city.missions.openState(i.S2), money: __city.missions.money }), [idx]);
  ok(old.prog === idx.C1 && old.s1 === 'done' && old.money === 700, `an old save past B5 opens C1 ${JSON.stringify(old)}`);
  await p.evaluate(([b5]) => localStorage.setItem('gta-melbourne3d-save-v2', JSON.stringify({ version: 2, story: 2, money: 700, progress: b5 + 1, flags: {}, done: [] })), [idx.B5]);
  await go2();
  ok(await p.evaluate((i) => __city.missions.progress === i, idx.C1), 'an old save with B5 just done: C1 is next');
  const clues = () => p.evaluate(() => { __city.refreshJobs(); return [...document.querySelectorAll('.job-clues span')].map((e) => e.textContent); });
  const before = await clues();
  ok(before.length === 3 && !before.join().includes('Davo'), `three clues before Act III ${JSON.stringify(before)}`);

  const stat = await p.evaluate(async (ids) => {
    const { STORY_CAST } = await import('./js/people.js');
    const bad = [];
    for (const m of __city.missions.missions.filter((q) => ids.includes(q.id))) {
      const who = [m.giver];
      for (const [w] of m.cut || []) if (w !== 'You' && w !== m.giver) bad.push(`${m.id} cut: ${w}`);
      for (const st of m.steps) {
        for (const a of st.actors || []) who.push(a.who);
        if (st.talk) { who.push(st.talk.who); for (const [w] of st.talk.lines) if (w !== 'You' && w !== st.talk.who) bad.push(`${m.id} talk: ${w}`); }
      }
      for (const w of who) if (!STORY_CAST[w]) bad.push(`${m.id} no body: ${w}`);
    }
    return [...new Set(bad)];
  }, ORDER);
  ok(!stat.length, `speakers and actors resolve ${JSON.stringify(stat)}`);

  const run = async (id, picks) => {
    const money = (await dbg()).money;
    await p.evaluate((i) => __city.missions.startNow(i), idx[id]);
    const done = await play(id, picks);
    ok(done, `${id} played to the end (${JSON.stringify(picks)})`);
    const def = await p.evaluate((i) => __city.missions.missions[i].reward, idx[id]);
    const got = (await dbg()).money - money;
    ok(got === def, `${id}: paid $${got} of $${def}`);
    if (!done) await p.evaluate(() => __city.missions.failJob('test'));
  };

  if (!PART || PART === 1) {
    await run('C1', FIRSTS);
    ok((await clues()).includes('One initial: D.'), 'the C1 clue');
  }
  if (!PART || PART === 2) {
    // fail in the chase: it picks up from the car, not the start
    await p.evaluate((i) => __city.missions.startNow(i), idx.C2);
    await until(() => __city.missions.debug().inCut, null, 60000);
    await p.evaluate(() => __city.missions.skipCut());
    await until(() => __city.missions.debug().step >= 0, null, 60000);
    await p.evaluate(() => __city.missions.debugGotoStep(4));
    await p.waitForTimeout(800);
    await p.evaluate(() => __city.missions.failJob('test'));
    await p.evaluate((i) => __city.missions.startNow(i), idx.C2);
    ok(await until(() => __city.missions.debug().step >= 3 && !__city.missions.debug().blackout, null, 90000), 'a failed chase picks up at the car');
    ok((await dbg()).step >= 3 && await play('C2', FIRSTS), 'C2 finishes from there');
    for (const diary of ['given', 'kept', 'copy']) {
      if (diary === 'given') await run('C2', { diary });
      else {
        await p.evaluate((i) => __city.missions.startNow(i), idx.C2);
        await until(() => __city.missions.debug().inCut, null, 60000);
        await p.evaluate(() => __city.missions.skipCut());
        await until(() => __city.missions.debug().step >= 0, null, 60000);
        await p.evaluate(() => __city.missions.skipCut());
        ok(await until(() => __city.missions.debug().choice, null, 60000), 'the offer is made');
        await p.evaluate((k) => __city.missions.choose(k), ['given', 'kept', 'copy'].indexOf(diary));
        ok((await p.evaluate(() => __city.missions.flags.diary)) === diary, `diary: ${diary}`);
        await p.evaluate(() => __city.missions.failJob('test'));
      }
    }
  }
  if (!PART || PART === 3) {
    const card = async (name) => {
      ok(await until(() => !!document.querySelector('.gm-end'), null, 90000), `${name}: the end card`);
      for (const [w, h] of [[844, 390], [390, 844]]) {
        await p.setViewportSize({ width: w, height: h });
        await p.waitForTimeout(1200);
        const fit = await p.evaluate(() => [...document.querySelectorAll('.gm-end button')].every((b) => { const r = b.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight; }));
        ok(fit, `${name}: both buttons on screen at ${w}x${h}`);
        await shot(`C3-card-${name}-${w}x${h}`);
      }
      const text = await p.evaluate(() => document.querySelector('.gm-end').textContent);
      await p.setViewportSize({ width: 640, height: 360 });
      return text;
    };
    await run('C3', { davo_end: 'forgive' });
    ok(/Davo came home/.test(await card('forgive')), 'forgive: its own line');
    for (const end of ['boat', 'marsh']) {
      await p.click('.gm-end button:nth-child(2)');
      ok(await until(() => __city.missions.debug().choice, null, 90000), 'play the ending again: back at the choice');
      ok(await play(`C3-${end}`, { davo_end: end }), `C3: "${end}" plays through`);
      ok((await p.evaluate(() => __city.missions.flags.davo_end)) === end, `davo_end = ${end}`);
      ok((await card(end)).includes(end === 'boat' ? 'noon boat' : 'Sundays'), `${end}: its own line`);
    }
    await p.click('.gm-end button:nth-child(1)');
    ok(await p.evaluate(() => !document.querySelector('.gm-end') && !__city.missions.onJob), 'Keep playing: free roam');
    ok((await clues()).at(-1) === 'It was Davo.', 'the answer, after C3');
    await p.setViewportSize({ width: 390, height: 844 });
    await p.evaluate(() => document.getElementById('teleport-popover').showPopover());
    await p.waitForTimeout(800);
    await shot('clues');
  }

  ok(!noPlace.length, `every place and model loads ${JSON.stringify([...new Set(noPlace)].slice(0, 4))}`);
  ok(!errs.length, `no page errors ${JSON.stringify(errs.slice(0, 4))}`);
  await b.close();
})().catch((e) => { console.error('ERR', e.message.slice(0, 500)); process.exit(1); });
