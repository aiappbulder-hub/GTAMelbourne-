// tools/melbourne/test-real-sounds.cjs: the recorded sounds (js/real-sounds.js) load, each game event plays its recording, none is silent,
// clipped or far off the level of the synthesised sound it replaces, and the loops join up. PORT=8765 node tools/melbourne/test-real-sounds.cjs
const { chromium } = require('playwright');
let bad = 0; const errs = []; const ok = (c, m) => { console.log(c ? 'PASS' : 'FAIL', m); if (!c) bad++; };
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
  const p = await b.newPage({ viewport: { width: 720, height: 405 } });
  p.on('pageerror', (e) => errs.push(e.message.slice(0, 200))); p.on('response', (r) => { if (/audio\/real/.test(r.url()) && r.status() >= 400) errs.push(r.status() + r.url()); });
  await p.goto(`http://localhost:${process.env.PORT || 8765}/melbourne3d/index.html?old&webgl&quality=low&nogovern&nointro&nofilm&nopolice`);
  await p.waitForFunction(() => window.__city && __city.gameplay && __city.cast?.ready && document.elementFromPoint(360, 200)?.tagName === 'CANVAS', null, { timeout: 240000 });
  await p.evaluate(() => { __city.selectMode('person'); __city.teleportTo(-520, 6, 0); }); await p.mouse.click(360, 200);
  const n = await p.evaluate(async () => { const R = await import('/melbourne3d/js/real-sounds.js'); window.__R = R; const t = performance.now(); while (R.realSoundState().loaded.length < 42 && performance.now() - t < 150000) await new Promise((r) => setTimeout(r, 200)); return R.realSoundState().loaded.length; });
  ok(n === 42, `recordings loaded: ${n} of 42`);
  // levels, rendered offline: the event with recordings against the synthesised one
  const lv = await p.evaluate(async () => {
    const E = await import('/melbourne3d/js/audio-events.js'), Y = await import('/melbourne3d/js/audio-synthesis.js'), out = {};
    for (const [kind, o] of [['footstep', { speed: 1.5 }], ['horn', {}], ['crash', { severity: 0.3 }], ['crash', { severity: 1 }]]) {
      const c = new OfflineAudioContext(1, 44100 * 2, 44100), res = E.createEventResources(c, Y.createSynthResources(c)); let pk = 0, loud = 0;
      E.playEvent(c, res, kind, c.destination, { seed: 5, ...o }); const buf = await c.startRendering(); for (const v of buf.getChannelData(0)) pk = Math.max(pk, Math.abs(v)); loud = __R.loudness(buf);
      const src = { footstep: res.footsteps[0], horn: res.horns[1], crash: res.crashes.body[0] }[kind], lev = { footstep: 0.22, horn: 0.23, crash: 0.35 }[kind];
      out[kind + (o.severity || '')] = [pk, loud, loud / (__R.loudness(src) * lev)].map((v) => +v.toFixed(3));
    }
    // the loops: no step where the end meets the start
    for (const g of ['horn-hold', 'traffic']) { const s = __R.realSound(g), d = s.buffer.getChannelData(0), r = s.buffer.sampleRate, L = Math.round({ 'horn-hold': 1.15, traffic: 25 }[g] * r), i = Math.round(s.start * r); let e = 0, w = 0; for (let k = -200; k < 200; k++) { e += (d[i + k] - d[i + L + k]) ** 2; w += d[i + k] ** 2; } out[g] = +Math.sqrt(e / w).toFixed(3); }
    return out;
  });
  console.log(JSON.stringify(lv));
  for (const k of ['footstep', 'horn', 'crash0.3', 'crash1']) ok(lv[k][0] > 0.01 && lv[k][0] < 0.95 && lv[k][2] > 0.4 && lv[k][2] < 2.6, `${k}: peak ${lv[k][0]}, ${lv[k][2]} times the old one`);
  ok(lv['horn-hold'] < 0.35 && lv.traffic < 0.35, `loops join up (${lv['horn-hold']}, ${lv.traffic})`);
  // the game's own events
  const count = () => p.evaluate(() => __R.realSoundState().played), had = async (g, f, ms = 2500) => { const a = (await count())[g] || 0; await p.evaluate(f); await p.waitForTimeout(ms); return ((await count())[g] || 0) > a; };
  ok(await p.evaluate(() => __city.audio.context.state) === 'running', 'the audio is running');
  ok((await count()).traffic === 1, 'the street plays, once'); 
  for (const [g, k] of [['pistol', undefined], ['pistol', 'uzi'], ['m4', 'm4'], ['shotgun', 'shotgun'], ['sniper', 'sniper'], ['boom', 'boom'], ['cock', 'draw']]) ok(await had(g, `__city.gameplay.bang(${JSON.stringify(k)})`, 300), `gun sound ${k || 'pistol'}`);
  ok(await had('shot-far', "__city.gameplay.bang('m4', 90)", 300), 'a far shot');
  await p.evaluate(() => { const c = __city, T = c.trafficSystem, P = c.controllerManager.entities.person, q = T.cars.find((v) => !v.driven && v.edge); T.takeCar(q); T.parkCar(q); q.x = P.position.x + Math.cos(P.heading) * 2.6; q.z = P.position.z - Math.sin(P.heading) * 2.6; q.y = P.position.y; q.yaw = P.heading; });
  await p.waitForTimeout(1200); await p.keyboard.press('f');
  const inCar = await p.waitForFunction(() => __city.controllerManager.activeMode === 'car', null, { timeout: 120000 }).then(() => true, () => false), c1 = await count();
  if (!inCar) console.log(await p.evaluate(() => JSON.stringify({ mode: __city.controllerManager.activeMode, p: __city.controllerManager.entities.person.position, prompt: document.body.innerText.match(/F[^\n]{0,40}(get in|drive|car)/i)?.[0], near: __city.trafficSystem.cars.filter((v) => v.parked).map((v) => [v.x, v.z].map(Math.round)).slice(0, 5) })));
  ok(inCar && c1['door-open'] >= 1 && c1['door-shut'] >= 1, `doors, getting in (${inCar}, ${c1['door-open']}, ${c1['door-shut']})`);
  if (inCar) { await p.keyboard.down('b'); await p.waitForTimeout(1500); ok((await count())['horn-hold'] >= 1, 'the horn, held'); await p.keyboard.up('b');
    ok(await had('skid', () => { const c = __city.controllerManager.entities.car; window.__i = setInterval(() => { c.speed = 16; c.vx = Math.cos(c.heading) * 7 + Math.sin(c.heading) * 14; c.vz = -Math.sin(c.heading) * 7 + Math.cos(c.heading) * 14; }, 30); setTimeout(() => clearInterval(window.__i), 2500); }, 3500), 'tyres squeal in a slide'); }
  const off = await p.evaluate(async () => { (await import('/melbourne3d/js/settings.js')).settings.set('street', false); return true; }); await p.waitForTimeout(2500);
  ok(off && await p.evaluate(() => __city.streetSounds.level) === 0, 'the option turns the street off');
  ok(!errs.length, 'no page errors ' + JSON.stringify(errs)); await b.close(); process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('ERR', e.message.slice(0, 300), errs); process.exit(1); });
