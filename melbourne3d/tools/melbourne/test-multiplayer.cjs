// tools/melbourne/test-multiplayer.cjs: two pages join one room; checks the player list, that B's copy of A follows A,
// the car mode, the name tag, leave, and page errors; screenshots page B.
// usage: PORT=8788 SHOTS=/tmp/dir [MP=local|real] node tools/melbourne/test-multiplayer.cjs   (serve the repo root with any static server)
// MP=local (default): the test-only ?mpLocal BroadcastChannel transport (two pages of ONE context, since contexts don't share channels)
// MP=real: Trystero over the public relays (two separate contexts)
const { chromium } = require('playwright');
const out = process.env.SHOTS || '/tmp';
const real = process.env.MP === 'real';
const port = process.env.PORT || 8788;
let fails = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${info}`); if (!ok) fails++; };
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--disable-dev-shm-usage'] });
  const mk = async (ctx) => {
    const p = await ctx.newPage();
    p.errs = [];
    p.on('pageerror', (e) => p.errs.push(e.message.slice(0, 200)));
    p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::ERR/.test(m.text())) p.errs.push(m.text().slice(0, 200)); });
    return p;
  };
  const c1 = await b.newContext({ viewport: { width: 800, height: 450 } });
  const c2 = real ? await b.newContext({ viewport: { width: 800, height: 450 } }) : c1;
  const A = await mk(c1), B = await mk(c2);
  const q = '?webgl&quality=low&nointro&nofilm' + (real ? '' : '&mpLocal');
  const url = `http://localhost:${port}/melbourne3d/index.html${q}`;
  await Promise.all([A.goto(url, { timeout: 120000 }), B.goto(url, { timeout: 120000 })]);
  await Promise.all([A, B].map((p) => p.waitForFunction(() => window.__city && __city.gameplay && __city.multiplayer && __city.cast?.ready, null, { timeout: 540000 })));
  await Promise.all([A, B].map((p) => p.waitForFunction(() => { const o = document.getElementById('loading-overlay'); return !o || o.classList.contains('hidden') || getComputedStyle(o).display === 'none' || getComputedStyle(o).visibility === 'hidden' || +getComputedStyle(o).opacity === 0; }, null, { timeout: 300000 })));
  await A.waitForTimeout(3000);
  check('button visible', await A.evaluate(() => { const e = document.getElementById('btn-multiplayer'); return !!e && !e.hidden; }));
  // A creates a room through the UI
  await A.evaluate((q) => document.querySelector(q).click(), '#btn-multiplayer');
  await A.evaluate((q) => document.querySelector(q).click(), '#mp-create');
  await A.waitForFunction(() => __city.multiplayer.connected, null, { timeout: 60000 });
  const aid = await A.evaluate(() => __city.multiplayer.selfId);
  const code = await A.evaluate(() => __city.multiplayer.room);
  check('room code format', /^MELB-[A-Z0-9]{4}$/.test(code), code);
  await A.evaluate(() => { __city.selectMode('person'); __city.teleportTo(-237, 160, 0); });
  // B joins through the UI
  await B.evaluate((q) => document.querySelector(q).click(), '#btn-multiplayer');
  await B.evaluate((c) => { const i = document.getElementById('mp-code-input'); i.value = c; }, code.toLowerCase());
  await B.evaluate((q) => document.querySelector(q).click(), '#mp-join');
  const peersOf = (p) => p.evaluate(() => __city.multiplayer.peers());
  try { await Promise.all([A, B].map((p) => p.waitForFunction(() => __city.multiplayer.peers().length === 1, null, { timeout: 60000 }))); } catch (e) { /* reported below */ }
  const [pa, pb] = [await peersOf(A), await peersOf(B)];
  check('A sees B in list', pa.length === 1, JSON.stringify(pa.map((x) => x.name)));
  check('B sees A in list', pb.length === 1, JSON.stringify(pb.map((x) => x.name)));
  check('player list in UI', (await B.locator('#mp-list .mp-row').count()) === 2);
  await A.evaluate(() => { const i = document.getElementById('mp-name'); i.value = 'Alice'; i.dispatchEvent(new Event('input')); });
  await B.waitForFunction(() => __city.multiplayer.peers()[0]?.name === 'Alice', null, { timeout: 10000 }).catch(() => {});
  check('name synced', (await peersOf(B))[0]?.name === 'Alice');
  // A on foot: B draws a person
  await B.waitForFunction(() => __city.multiplayer.peers()[0]?.avatar, null, { timeout: 60000 }).catch(() => {});
  let s = (await peersOf(B))[0];
  check('B draws A on foot', s?.mode === 'foot' && s.avatar, JSON.stringify(s));
  const ax = await A.evaluate(() => { const p = __city.controllerManager.entities.person.position; return [p.x, p.z]; });
  // teleport A 20 m; B's copy follows within ~1 s
  await A.evaluate(([x, z]) => __city.teleportTo(x + 20, z, 0), ax);
  await A.waitForTimeout(600); await B.waitForTimeout(1200);
  s = (await peersOf(B))[0];
  const ap = await A.evaluate(() => { const p = __city.controllerManager.entities.person.position; return [p.x, p.z]; });
  const moved = Math.hypot(ap[0] - ax[0], ap[1] - ax[1]);
  const d = Math.hypot(s.x - ap[0], s.z - ap[1]);
  check('A moved by the teleport', moved > 10, `${moved.toFixed(1)} m`);
  check('B copy of A followed within 1.2 s', d < 3, `off by ${d.toFixed(1)} m`);
  // name tag + screenshot of B looking at A
  await B.evaluate(([x, z]) => { __city.selectMode('person'); __city.teleportTo(x, z - 7, 0); }, ap);
  await B.evaluate(() => document.getElementById('mp-popover')?.hidePopover?.());
  await B.waitForTimeout(3500);
  s = (await peersOf(B))[0];
  check('name tag shown on B', s?.label);
  await B.screenshot({ path: `${out}/mp-B-sees-A.png` });
  // B shoots A: A's own game takes the damage, goes down, and B is told
  const hit = await B.evaluate(async () => {
    const g = __city.gameplay, f = g.friends()[0], P = __city.controllerManager.entities.person; if (!f) return null;
    g.selectSlot(0); for (let i = 0; i < 12; i++) g.update(0.05);
    P.heading = Math.atan2(f.sx - P.position.x, f.sz - P.position.z); g.gun.rest(); const r = Math.random; Math.random = () => 0; g.fire(); Math.random = r;
    return g.state.lastShot;
  });
  check('a shot hits a friend', hit?.kind === 'player', JSON.stringify(hit));
  await A.waitForTimeout(700);
  const hurt = await A.evaluate(() => ({ hp: __city.gameplay.state.hp, sh: __city.gameplay.shield, dying: __city.gameplay.state.dying }));
  check('and hurts them', hurt.dying || hurt.hp + hurt.sh < 150, JSON.stringify(hurt));
  await B.evaluate(() => { const g = __city.gameplay, f = g.friends()[0]; if (f) for (let i = 0; i < 5; i++) g.hitFriend(f, 40); });
  await B.waitForFunction(() => /You took out/.test(document.body.innerText), null, { timeout: 15000, polling: 100 }).catch(() => {});
  check('B is told A went down', await B.evaluate(() => /You took out/.test(document.body.innerText)));
  await A.evaluate(() => { for (let i = 0; i < 300 && __city.gameplay.state.dying; i++) __city.gameplay.update(0.05); }); // (a tab in the background hardly draws: stepped by hand)
  check('A gets up again', await A.evaluate(() => !__city.gameplay.state.dying && __city.gameplay.state.hp === 100));
  // A gets into a car
  await A.evaluate(() => __city.selectMode('car'));
  await B.waitForFunction(() => { const p = __city.multiplayer.peers()[0]; return p && p.mode === 'car' && p.avatar; }, null, { timeout: 60000 }).catch(() => {});
  s = (await peersOf(B))[0];
  check('B shows A in a car', s?.mode === 'car' && s.avatar, JSON.stringify(s));
  // events must not throw
  await A.evaluate(() => { window.dispatchEvent(new Event('mp-horn')); window.dispatchEvent(new Event('mp-shot')); });
  await B.waitForTimeout(500);
  // A leaves: B's avatar goes
  await A.evaluate(() => __city.multiplayer.leave());
  await B.waitForFunction(() => __city.multiplayer.peers().length === 0, null, { timeout: 15000 }).catch(() => {});
  check('leave removes the avatar', (await peersOf(B)).length === 0);
  check('actor hidden after leave', await B.evaluate((id) => !__city.cast.actor('mp_' + id)?.group.visible, aid));
  check('no page errors A', A.errs.length === 0, JSON.stringify(A.errs.slice(0, 3)));
  check('no page errors B', B.errs.length === 0, JSON.stringify(B.errs.slice(0, 3)));
  await b.close();
  process.exitCode = fails ? 1 : 0;
})();
