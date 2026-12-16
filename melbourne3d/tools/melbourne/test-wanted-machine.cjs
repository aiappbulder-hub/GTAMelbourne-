// tools/melbourne/test-wanted-machine.cjs: the wanted state machine (js/wanted-machine.js), no browser.
//   node tools/melbourne/test-wanted-machine.cjs
const path = require('path');
let bad = 0;
const ok = (c, w) => { console.log(c ? 'PASS' : 'FAIL', w); if (!c) bad = 1; };
(async () => {
  const { WantedMachine, WANTED_CONFIG } = await import(path.join(__dirname, '../../js/wanted-machine.js'));
  const log = [];
  const mk = () => new WantedMachine({ changed: (l, s) => log.push(`${l}:${s}`), cleared: (r) => log.push('clear:' + r), searching: () => log.push('searching') });
  const P = { x: 100, y: 0, z: 50 };

  // 1. a cop saw the crime: active; stays active while seen
  let m = mk(); m.tick(0.1, P, false);
  m.syncLevel(3, P, true);
  ok(m.state === 'active' && m.level === 3, 'a crime a cop saw: active, 3 stars');
  for (let i = 0; i < 100; i++) m.tick(0.1, P, true);
  ok(m.state === 'active' && !m.circle(), 'seen all the time: stays active, no circle');

  // 2. lose sight: searching only after loseSightAfter
  const seenAt = { x: 120, y: 0, z: 60 };
  m.tick(0.1, seenAt, true);
  for (let i = 0; i < 25; i++) m.tick(0.1, { x: 500, y: 0, z: 500 }, false); // 2.5 s
  ok(m.state === 'active', 'unseen for 2.5 s: still active');
  for (let i = 0; i < 10; i++) m.tick(0.1, { x: 500, y: 0, z: 500 }, false);
  ok(m.state === 'searching', 'unseen for over 3 s: searching');
  let c = m.circle();
  ok(c && c.x === 120 && c.z === 60, 'the circle is centred on the last-seen spot');
  const r0 = c.r;
  for (let i = 0; i < 50; i++) m.tick(0.1, { x: 500, y: 0, z: 500 }, false);
  ok(m.circle().r > r0, `the circle grows (${r0.toFixed(0)} -> ${m.circle().r.toFixed(0)} m)`);
  // radius scales with stars and is capped
  const small = mk(), big = mk();
  small.syncLevel(1, P, true); big.syncLevel(5, P, true);
  small.fastForward(1); big.fastForward(1);
  ok(big.circle().r > small.circle().r, `circle scales with stars (1 star ${small.circle().r.toFixed(0)} m, 5 stars ${big.circle().r.toFixed(0)} m)`);
  big.searchTime = 1e6; big.tick(0.1, { x: 9999, y: 0, z: 9999 }, false);
  ok(big.circle() === null || big.circle().r <= big.maxSearchRadius + 1e-6, 'the circle never exceeds the cap');
  ok(m.evasionSeconds > small.evasionSeconds, 'evasion time scales with stars');

  // 3. seen again: back to active, evasion reset
  m.tick(0.1, P, true);
  ok(m.state === 'active' && m.evasion === 0 && !m.circle(), 'seen again: back to active');

  // 4. escape: unseen outside the circle clears the level in evasionSeconds
  m = mk(); m.tick(0.1, P, false); m.syncLevel(2, P, true);
  const need = m.evasionSeconds; let t = 0;
  const far = { x: 900, y: 0, z: 900 };
  while (m.level > 0 && t < 400) { m.tick(0.1, far, false); t += 0.1; }
  ok(m.level === 0 && m.state === 'none', `unseen outside the circle clears it (${t.toFixed(1)} s, evasion ${need} s + 3 s to lose sight)`);
  ok(log.includes('clear:evaded') && log.includes('searching'), 'hooks fired: searching, clear:evaded');
  ok(Math.abs(t - (need + 3.1)) < 1.5, 'clears about evasionSeconds after sight is lost');

  // 5. hiding inside the circle is slower than being outside
  const inside = mk(), outside = mk();
  for (const q of [inside, outside]) { q.tick(0.1, P, false); q.syncLevel(3, P, true); q.tick(0.1, P, true); }
  for (let i = 0; i < 100; i++) { inside.tick(0.1, P, false); outside.tick(0.1, far, false); }
  ok(inside.evasion < outside.evasion, `inside the circle counts slower (${inside.evasion.toFixed(1)} vs ${outside.evasion.toFixed(1)})`);

  // 6. an unwitnessed crime: responding, circle on the scene, can clear
  m = mk(); m.tick(0.1, P, false);
  m.syncLevel(1, { x: 10, y: 0, z: 10 }, false);
  ok(m.state === 'responding' && m.circle().x === 10, 'a crime nobody saw: responding, circle on the scene');
  m.tick(0.1, P, true);
  ok(m.state === 'active', 'a unit sees you while responding: active');

  // 7. more stars mid-chase: stays searching, evasion restarts only if seen; clear on 0
  m = mk(); m.tick(0.1, P, false); m.syncLevel(2, P, true); m.fastForward(1);
  ok(m.state === 'searching', 'fastForward lands in searching');
  m.syncLevel(4, P, false);
  ok(m.level === 4 && m.state === 'searching', 'more stars while searching: still searching');
  m.syncLevel(0);
  ok(m.level === 0 && !m.circle(), 'syncLevel(0) clears');
  m = mk(); m.syncLevel(3, P, true); m.fastForward(1e5);
  ok(m.level === 0, 'fastForward past the evasion time clears');
  process.exit(bad);
})().catch((e) => { console.error(e); process.exit(1); });
