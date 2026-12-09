// tools/melbourne/arms-sheet.cjs: contact sheets of the player's arms, hands and weapon holds (tools/ara/arms-sheet.html):
// idle, walk and run unarmed; each weapon lowered while walking, aimed, firing; from the front, side and back, close up.
// No web server needed:  NODE_OPTIONS="--require ./tools/melbourne/disk-hook.cjs" OUT=/some/dir node tools/melbourne/arms-sheet.cjs [set ...]
// Sets: unarmed, pistol, uzi, long, hands (close on the hands), gunmen (hostiles, js/combat.js), seq (8 frames over a second of each), all (default: unarmed pistol uzi long)
const { chromium } = require('playwright');
const fs = require('fs');
const OUT = process.env.OUT || '/tmp/arms';
fs.mkdirSync(OUT, { recursive: true });
const V = (t, views) => views.map((view) => ({ t, view }));
const SETS = {
  unarmed: [
    { label: 'idle', weapon: null, shots: [...V(1.2, ['front', 'side', 'q', 'back'])] },
    { label: 'walk', weapon: null, speed: [[0, 1.5]], shots: [...V(1.6, ['front', 'side']), ...V(1.95, ['side', 'q'])] },
    { label: 'run', weapon: null, speed: [[0, 5.5]], shots: [...V(1.6, ['front', 'side']), ...V(1.83, ['side', 'q'])] }
  ],
  pistol: [
    { label: 'pistol idle', weapon: 'pistol', shots: [...V(1.4, ['front', 'side', 'q', 'left'])] },
    { label: 'pistol walk', weapon: 'pistol', speed: [[0, 1.5]], shots: [...V(1.6, ['front', 'side']), ...V(1.95, ['side', 'q'])] },
    { label: 'pistol aim', weapon: 'pistol', aim: [[0, true]], shots: [...V(1.2, ['front', 'side', 'q', 'over'])] },
    { label: 'pistol fire', weapon: 'pistol', aim: [[0, true]], fire: [1.0], shots: [{ t: 1.04, view: 'side' }, { t: 1.1, view: 'side' }, { t: 1.2, view: 'side' }, { t: 1.4, view: 'side' }] }
  ],
  uzi: [
    { label: 'uzi idle', weapon: 'uzi', shots: [...V(1.4, ['front', 'side', 'q', 'left'])] },
    { label: 'uzi walk', weapon: 'uzi', speed: [[0, 1.5]], shots: [...V(1.6, ['front', 'side']), ...V(1.95, ['side', 'q'])] },
    { label: 'uzi aim', weapon: 'uzi', aim: [[0, true]], shots: [...V(1.2, ['front', 'side', 'q', 'over'])] }
  ],
  long: [
    { label: 'shotgun aim', weapon: 'shotgun', aim: [[0, true]], shots: [...V(1.2, ['front', 'side', 'q', 'over'])] },
    { label: 'm4 aim', weapon: 'm4', aim: [[0, true]], shots: [...V(1.2, ['front', 'side', 'q', 'over'])] },
    { label: 'm4 walk', weapon: 'm4', speed: [[0, 1.5]], shots: [...V(1.6, ['front', 'side']), ...V(1.6, ['q', 'left'])] },
    { label: 'rocket aim', weapon: 'rocket', aim: [[0, true]], shots: [...V(1.2, ['front', 'side', 'q', 'over'])] }
  ],
  hands: [
    { label: 'pistol low', weapon: 'pistol', shots: ['side', 'front', 'left', 'back'].map((view) => ({ t: 1.4, view, focus: 'R' })) },
    { label: 'pistol aim', weapon: 'pistol', aim: [[0, true]], shots: ['side', 'q', 'left', 'over'].map((view) => ({ t: 1.2, view, focus: 'R' })) },
    { label: 'uzi aim', weapon: 'uzi', aim: [[0, true]], shots: [...['side', 'q'].map((view) => ({ t: 1.2, view, focus: 'R' })), ...['left', 'front'].map((view) => ({ t: 1.2, view, focus: 'L' }))] },
    { label: 'm4 aim', weapon: 'm4', aim: [[0, true]], shots: [...['side', 'q'].map((view) => ({ t: 1.2, view, focus: 'R' })), ...['left', 'front'].map((view) => ({ t: 1.2, view, focus: 'L' }))] },
    { label: 'unarmed', weapon: null, shots: [...['side', 'front'].map((view) => ({ t: 1.2, view, focus: 'R' })), ...['left', 'front'].map((view) => ({ t: 1.2, view, focus: 'L' }))] }
  ],
  gunmen: [
    { label: 'gang uzi aim', who: 'Male_Adult_04', weapon: 'uzi', aim: [[0, true]], shots: [{ t: 1.2, view: 'front' }, { t: 1.2, view: 'side' }, { t: 1.2, view: 'side', focus: 'R', d: 0.6 }, { t: 1.2, view: 'left', focus: 'L', d: 0.6 }] },
    { label: 'gang pistol walk', who: 'Male_Adult_10', weapon: 'pistol', speed: [[0, 1.5]], shots: [{ t: 1.6, view: 'front' }, { t: 1.6, view: 'side' }, { t: 1.9, view: 'q' }, { t: 1.6, view: 'side', focus: 'R', d: 0.6 }] },
    { label: 'police pistol aim', who: 'ara:sgt', weapon: 'pistol', aim: [[0, true]], shots: [{ t: 1.2, view: 'front' }, { t: 1.2, view: 'side' }, { t: 1.2, view: 'q' }, { t: 1.2, view: 'side', focus: 'R', d: 0.6 }] }
  ],
  seq: [
    { label: 'walk', weapon: null, speed: [[0, 1.5]], shots: Array.from({ length: 8 }, (_, i) => ({ t: 1 + i / 8, view: 'side', d: 3 })) },
    { label: 'run', weapon: null, speed: [[0, 5.5]], shots: Array.from({ length: 8 }, (_, i) => ({ t: 1 + i / 8, view: 'side', d: 3 })) },
    { label: 'pistol run', weapon: 'pistol', speed: [[0, 5]], shots: Array.from({ length: 8 }, (_, i) => ({ t: 1 + i / 8, view: 'side', d: 3 })) },
    { label: 'raise', weapon: 'pistol', aim: [[1, true]], shots: Array.from({ length: 8 }, (_, i) => ({ t: 0.95 + i * 0.05, view: 'q' })) },
    { label: 'uzi raise', weapon: 'uzi', aim: [[1, true]], shots: Array.from({ length: 8 }, (_, i) => ({ t: 0.95 + i * 0.05, view: 'q' })) },
    { label: 'pistol reload', weapon: 'pistol', aim: [[0, true]], reload: [1, 1.2], shots: Array.from({ length: 8 }, (_, i) => ({ t: 1.05 + i * 0.15, view: 'q' })) },
    { label: 'm4 reload', weapon: 'm4', aim: [[0, true]], reload: [1, 1.9], shots: Array.from({ length: 8 }, (_, i) => ({ t: 1.1 + i * 0.24, view: 'q' })) },
    { label: 'aim 30deg left of body', weapon: 'm4', aim: [[0, true]], yawOff: 0.5, shots: ['front', 'q', 'side', 'over'].map((view) => ({ t: 1.2, view })).concat([{ t: 1.2, view: 'ql' }]) },
    { label: 'm4 burst', weapon: 'm4', aim: [[0, true]], fire: [1, 1.11, 1.22, 1.33], shots: Array.from({ length: 8 }, (_, i) => ({ t: 1.02 + i * 0.06, view: 'side' })) }
  ]
};
(async () => {
  const sets = process.argv.slice(2).length ? process.argv.slice(2) : ['unarmed', 'pistol', 'uzi', 'long'];
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await (await b.newContext({ viewport: { width: 1800, height: 1400 } })).newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
  p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
  await p.goto('http://localhost:' + (process.env.PORT || 8765) + '/melbourne3d/tools/ara/arms-sheet.html?w=' + (process.env.CW || 220), { timeout: 120000 });
  await p.waitForFunction(() => window.__ready, null, { timeout: 240000 });
  console.log('loaded', await p.evaluate(() => window.load(['Male_Adult_04', 'Male_Adult_10', 'ara:sgt'])));
  for (const s of sets) {
    const r = await p.evaluate(({ rows, s }) => window.sheet(rows, s), { rows: SETS[s], s });
    const c = await p.$('canvas:last-of-type');
    await c.screenshot({ path: `${OUT}/${s}.png`, timeout: 120000 });
    console.log('sheet', s, 'posePlayer ms median', r.median.toFixed(2), 'p95', r.p95.toFixed(2));
  }
  if (errs.length) console.log('errors', JSON.stringify(errs.slice(0, 5)));
  await b.close();
})();
