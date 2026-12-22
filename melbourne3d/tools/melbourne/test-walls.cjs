// tools/melbourne/test-walls.cjs: no two buildings have walls facing the same way in nearly the same plane (they flicker). Serve the repo root on 8765.
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(); const p = await b.newPage(); const log = []; p.on('console', (m) => log.push(m.text()));
  await p.goto('http://localhost:8765/melbourne3d/manifest.webmanifest').catch(() => {});
  await p.goto('http://localhost:8765/melbourne3d/tools/').catch(() => {});
  const r = await p.evaluate(async () => { const m = await import('/melbourne3d/js/city-buildings.js'); const bad = m.REAL_BUILDINGS.filter((b) => b.polygons.some((q) => q.outer.some((v) => !Number.isFinite(v.x + v.z)))).length; return { left: m.separateWalls(m.REAL_BUILDINGS, false), n: m.REAL_BUILDINGS.length, bad }; });
  console.log(log.join('\n'), JSON.stringify(r)); console.log(r.left < 40 && !r.bad ? 'PASS' : 'FAIL', 'walls in one plane left:', r.left); await b.close(); if (r.left >= 40) process.exitCode = 1;
})().catch((e) => { console.error('ERR', e.message.slice(0, 500)); process.exit(1); });
