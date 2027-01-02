// Isolated character + read-only reload cue regression. Serve the repo root on PORT (8100 default).
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined, headless: true,
    args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
  try {
    const p = await b.newPage({ viewport: { width: 720, height: 580 } }), errors = [];
    p.on('pageerror', err => errors.push(err.message));
    await p.goto(`http://127.0.0.1:${process.env.PORT || 8100}/melbourne3d/tools/melbourne/reload-preview.html?quality=low`);
    await p.waitForFunction(() => !!window.probe, null, { timeout: 30000 });
    const sample = r => p.evaluate(r => { probe.step(12,r); probe.shot(); return probe.sample(); }, r);
    const initial = await sample(0);
    assert(initial.cueHidden);
    const x = await sample(.2);
    assert(!x.cueHidden && x.progress === '0.2');
    const mid = await sample(.5);
    assert(!mid.cueHidden && mid.progress === '0.5');
    assert.deepEqual(mid.hip,initial.hip,'no hip or locomotion change');
    assert(mid.head.every(Number.isFinite));
    const angle = 2 * Math.acos(Math.min(1, Math.abs(mid.head.reduce((sum,v,i)=>sum+v*initial.head[i],0))));
    assert(angle > .2,'visible character head movement');
    const late = await sample(.8);
    assert(!late.cueHidden && late.progress === '0.8');
    const done = await sample(0);
    assert(done.cueHidden,'completion hides the cue');
    await p.setViewportSize({ width: 390, height: 844 });
    assert(await p.evaluate(() => {
      probe.cue.update(true,0); const e=document.querySelector('.gp-reload-cue'), r=e.getBoundingClientRect();
      return !e.hidden && e.style.getPropertyValue('--reload-progress')==='0' && r.left>=0 && r.right<=innerWidth && r.top>=0 && r.bottom<=innerHeight && getComputedStyle(e).pointerEvents==='none';
    }),'small viewport: the cue is visible at start, fits, and is noninteractive');
    await p.evaluate(()=>probe.cue.update(false,.5));
    assert(await p.evaluate(()=>document.querySelector('.gp-reload-cue').hidden),'hidden when the scene does not allow the visual');
    assert.deepEqual(errors,[]);
    console.log('PASS: character glance, 20/50/80% progress, hidden on completion and outside active scene, compact noninteractive mobile cue; no page errors');
  } finally { await b.close(); }
})().catch(e=>{console.error(e);process.exit(1)});
