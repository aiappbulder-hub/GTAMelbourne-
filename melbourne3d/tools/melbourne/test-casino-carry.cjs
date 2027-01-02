// Serve repository root; PORT=8095 OUT=/tmp/casino-carry node melbourne3d/tools/melbourne/test-casino-carry.cjs
const { chromium }=require('playwright'),fs=require('fs'),path=require('path');
(async()=>{const b=await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage']});try{const p=await b.newPage({viewport:{width:840,height:600}}),errs=[];p.on('pageerror',e=>errs.push(e.message));await p.goto(`http://localhost:${process.env.PORT||8095}/melbourne3d/tools/melbourne/casino-carry-preview.html?quality=medium`);await p.waitForFunction(()=>window.probe,null,{timeout:120000});
const ok=(c,l)=>{console.log(c?'PASS':'FAIL',l);if(!c)process.exitCode=1};const shot=async n=>{await p.evaluate(()=>probe.shot());if(process.env.OUT){fs.mkdirSync(process.env.OUT,{recursive:true});await p.screenshot({path:path.join(process.env.OUT,n+'.png')})}};
const s=()=>p.evaluate(()=>probe.info()),close=x=>x.visible&&Math.hypot(...x.handle.map((v,i)=>v-x.hand[i]))<.12;
ok(close(await s()),'cash duffel handle follows Callum’s hand');await shot('standing');
await p.evaluate(()=>{probe.p.speed=3.2;probe.step(60);});ok(close(await s()),'duffel follows the hand during a jog');await shot('running');
await p.evaluate(()=>{probe.cast.setPlayerWeapon({id:'pistol',armed:true,aiming:false,reload:0});probe.step(30);});
ok(close(await s()),'duffel remains visible in default idle pose');
await p.evaluate(()=>{probe.cast.setPlayerWeapon({id:'pistol',armed:true,aiming:true,reload:0});probe.step(20);});
ok(!(await s()).visible,'bag clears during conflicting upper-body action');
await p.evaluate(()=>{probe.cast.setPlayerWeapon({id:'pistol',armed:false,aiming:false,reload:0});probe.cm.activeMode='car';probe.step(1);});ok(!(await s()).visible,'duffel hidden in vehicle');
await p.evaluate(()=>{probe.cm.activeMode='person';probe.p.speed=0;probe.step(40);probe.cast.setPlayerCargo(false);probe.step(1);});ok(!(await s()).visible,'duffel removed when the scene ends');ok(!errs.length,'no page errors '+JSON.stringify(errs));
}finally{await b.close()}})().catch(e=>{console.error(e);process.exit(1)});
