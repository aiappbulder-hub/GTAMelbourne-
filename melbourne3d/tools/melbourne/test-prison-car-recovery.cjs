// Test R6/R7 car state and actual mission transition. Serve repo root, PORT=8189 (optional CHROME and OUT).
const {chromium}=require('playwright'),assert=require('node:assert/strict');
(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROME||undefined, args:['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 try {
 const p=await b.newPage({viewport:{width:400,height:260}}),errs=[];
 p.on('pageerror',e=>{errs.push(e.message);console.log('PAGEERROR',e.message)});
 await p.goto(`http://127.0.0.1:${process.env.PORT||8189}/melbourne3d/index.html?webgl&quality=low&nogovern&nointro&nofilm&nopolice&rat=6`,{timeout:100000,waitUntil:'domcontentloaded'});
 await p.waitForFunction(()=>window.__city?.gameplay&&window.__city?.missions&&document.querySelector('#loading-overlay')?.classList.contains('hidden'),null,{timeout:100000,polling:500});
 console.log('Game ready');
 const info=()=>p.evaluate(()=>{const c=__city,m=c.missions;return {debug:m.debug(),titling:m.titling,step:m.step?.text,mode:c.controllerManager.activeMode,model:c.gameplay.sportsId,car:c.scene.getObjectByName('PlayerCar_comodo')?{visible:c.scene.getObjectByName('PlayerCar_comodo').visible,parent:!!c.scene.getObjectByName('PlayerCar_comodo').parent,pos:c.scene.getObjectByName('PlayerCar_comodo').position.toArray()}:null,boxes:c.gameplay.sportsBoxes().map(v=>({x:v.x,z:v.z,kind:v.kind})),player:c.controllerManager.getActiveEntity().position.toArray()};});
 // Drive the existing mission clock directly between rendered frames in software Chromium.
 // No mission code, entity state or spawn method is replaced.
 const tick=async(n=40)=>{await p.evaluate(n=>{const c=__city;for(let i=0;i<n;i++)c.missions.update(.05,performance.now()/1000);},n);await p.waitForTimeout(200);};
 let r=await info();console.log('Initial',JSON.stringify(r));
 if(r.debug.mission!=='Breakout'){await p.evaluate(()=>{const m=__city.missions,i=m.missions.findIndex(d=>d.id==='R6');m.startNow(i);});}
 for(let i=0;i<8;i++){await tick();r=await info();console.log('Begin',i,r.debug.step,r.titling,r.debug.blackout,r.debug.inCut);if(r.debug.step>=0&&!r.debug.blackout)break;}
 assert(r.debug.step>=0&&!r.debug.blackout,'R6 began without a blackout');
 // Use actual game checkpoint API and a pre-existing arcade vehicle-state fault.
 await p.evaluate(async()=>{const c=__city,g=c.gameplay;c.missions.skipCut();await g.placeCar('comodo',-85,-4326,0);const slot=g.sportsBoxes().find(b=>Math.abs(b.x+85)<.1&&Math.abs(b.z+4326)<.1);if(!slot)throw Error('preceding game car missing');g.hurtCar('own',slot.key,0,true,1.2);c.missions.debugGotoStep(3);});
 await p.waitForTimeout(2000);r=await info();console.log('R6 gate',JSON.stringify(r));assert(r.car?.visible&&r.car.parent&&r.boxes.some(b=>Math.abs(b.x-r.car.pos[0])<.1&&Math.abs(b.z-r.car.pos[2])<.1),'R6 gate car and parked solid are present');
 await p.evaluate(()=>__city.missions.debugGotoStep(4));await p.waitForTimeout(1500);r=await info();console.log('R6 lift',JSON.stringify(r));assert(r.car?.visible&&r.car.parent,'R6 next scene retains car');
 // Skip existing scene dialogue for test timing, then advance ordinary R6 scene updates.
 await p.evaluate(()=>{__city.missions.skipCut();});
 for(let i=0;i<18;i++){await tick(20);r=await info();console.log('Transition',i,r.debug.mission,r.debug.step,r.debug.blackout,r.mode,r.car?.visible,r.model);if(r.debug.mission==='Nan\'s Place'&&r.mode==='car')break;}
 assert(r.debug.mission==="Nan's Place"&&r.mode==='car'&&r.car?.visible&&r.car.parent,'R6 progresses to R7 with visible car at wheel');
 assert.deepEqual(errs,[]);console.log('PASS R6 gate, lift, and R7 transition; no page errors');
 if(process.env.OUT) await p.screenshot({path:process.env.OUT,timeout:7000}).catch(()=>{});
 }finally{await b.close().catch(()=>{})}
})().catch(e=>{console.error(e);process.exitCode=1});
