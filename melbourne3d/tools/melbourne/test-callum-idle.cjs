// Serve repository root; PORT=8090 OUT=/tmp/callum-idle node melbourne3d/tools/melbourne/test-callum-idle.cjs
// Tests the real cast's player animation in isolation (same Low rig, renderer and posePlayer as gameplay).
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const PORT = process.env.PORT || 8090, OUT = process.env.OUT;
const ok = (pass, label) => { console.log(pass ? 'PASS' : 'FAIL', label); if (!pass) process.exitCode = 1; };
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-dev-shm-usage'] });
  try {
    const p = await b.newPage({ viewport: { width: 640, height: 540 } });
    const errors = [];
    p.on('pageerror', e => errors.push(e.message));
    p.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await p.goto(`http://localhost:${PORT}/melbourne3d/tools/melbourne/callum-idle-preview.html?quality=low`);
    await p.waitForFunction(() => window.probe, null, { timeout: 120000 });
    const state = () => p.evaluate(() => probe.info());
    const act = fn => p.evaluate(fn);
    const shot = async (name, angle=-0.6) => {
      if (!OUT) return;
      fs.mkdirSync(OUT, { recursive: true });
      await p.evaluate(angle => probe.shot(angle), angle);
      await p.screenshot({ path: path.join(OUT, name+'.png') });
    };
    const gap = s => s.phone && Math.hypot(...s.phone.map((v,i) => v-s.hand[i]));
    await act(() => { probe.cast.setPlayerPhone(true); probe.step(75); });
    const one=await state();
    ok(one.phone && gap(one) < .12, 'phone sits in the solved palm');
    await shot('phone');
    await act(() => { probe.p.heading = 1.1; probe.step(75); });
    const two=await state();
    ok(two.phone && Math.abs(gap(two)-gap(one)) < .005, 'phone stays attached when Callum turns');
    await act(() => { probe.p.heading=0; probe.step(60); probe.cast.setPlayerPhone(false); probe.step(90); });
    ok(!(await state()).phone, 'phone disappears after hang-up');
    const nextScratch=()=>act(()=>{for(let i=0;i<3000;i++){probe.step(1);if(probe.info().scratch>0.9&&probe.info().scratch<1.1)return probe.info();}return null;});
    const s=await nextScratch();
    ok(s && s.scratch>0 && !s.phone, 'occasional scratch activates after standing');
    await shot('scratch',-.9);
    await act(()=>{probe.p.speed=2;probe.step(25);});
    ok((await state()).scratch===0,'movement interrupts scratch');
    await act(()=>{probe.p.speed=0;probe.step(60);});
    ok(!!(await nextScratch()),'scratch returns after another quiet interval');
    await act(()=>{probe.cast.setPlayerPhone(true);probe.step(75);});
    ok((await state()).scratch===0 && (await state()).phone,'phone call interrupts scratch');
    await act(()=>probe.step(2400));
    ok((await state()).scratch===0,'scratch never activates during a call');
    await act(()=>{probe.cast.setPlayerPhone(false);probe.step(90);});
    ok(!!(await nextScratch()),'scratch resumes after the call');
    await act(()=>{probe.cm.activeMode='car';probe.step(1);});
    ok((await state()).scratch===0,'entering a vehicle cancels the fidget');
    ok(!errors.length,'no page errors '+JSON.stringify(errors.slice(0,4)));
  } finally { await b.close(); }
})().catch(e=>{console.error(e);process.exit(1)});
