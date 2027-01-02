// Isolated Low preview of the cosmetic posture in the game's actual cast renderer.
// Serve repository root; PORT=8090 OUT=/tmp/police-pose node melbourne3d/tools/melbourne/test-police-pose.cjs
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const PORT = process.env.PORT || 8090, OUT = process.env.OUT;
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage'] });
  const errs = [];
  try {
    const p = await b.newPage({ viewport: { width: 720, height: 580 } });
    p.on('pageerror', e => errs.push(e.message));
    await p.goto(`http://localhost:${PORT}/melbourne3d/tools/melbourne/police-pose-preview.html?quality=low`);
    await p.waitForFunction(() => window.probe, null, { timeout: 120000 });
    const ok = (c, label) => { console.log(c ? 'PASS' : 'FAIL', label); if (!c) process.exitCode=1; };
    const shot = async (name, angle) => { await p.evaluate(angle=>probe.shot(angle),angle); if(OUT){fs.mkdirSync(OUT,{recursive:true});await p.screenshot({path:path.join(OUT,name+'.png')});} };
    await shot('stand',-.6);
    ok(await p.evaluate(()=>probe.cast._gunman('police').logical==='idle'), 'standing officer uses the natural idle pose');
    await p.evaluate(()=>{probe.o.speed=3.2;probe.step(60)});
    await shot('run',-1.4);
    ok(await p.evaluate(()=>probe.cast._gunman('police').vs>3), 'moving officer still uses normal locomotion');
    await p.evaluate(()=>{probe.o.speed=0;probe.o.armed=false;probe.step(60)});
    ok(await p.evaluate(()=>!Object.values(probe.cast._gunman('police').gs.models).some(o=>o.visible)), 'put-away prop is not visible');
    ok(errs.length===0,'no page errors '+JSON.stringify(errs));
  } finally { await b.close(); }
})().catch(e=>{console.error(e);process.exit(1)});
