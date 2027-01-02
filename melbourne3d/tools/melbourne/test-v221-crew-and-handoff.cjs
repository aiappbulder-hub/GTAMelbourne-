// Actual full-game check of crew loading/cleanup and the R8 control handoff.
const {chromium}=require('playwright'),assert=require('node:assert/strict');
(async()=>{const b=await chromium.launch({executablePath:process.env.CHROME||undefined,args:['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--mute-audio']});
try{
const p=await b.newPage({viewport:{width:400,height:260}}),errs=[];
p.on('pageerror',e=>{errs.push(e.message);console.log('PAGEERROR',e.message)});
await p.goto(`http://127.0.0.1:${process.env.PORT||8111}/melbourne3d/index.html?rat&freeroam&webgl&quality=low&nogovern&nointro&nofilm&nopolice`,{timeout:100000,waitUntil:'domcontentloaded'});
await p.waitForFunction(()=>window.__city?.gameplay&&window.__city?.missions&&__city.cast?.ready&&document.querySelector('#loading-overlay')?.classList.contains('hidden'),null,{timeout:100000,polling:500});
console.log('Game ready');
const ids=await p.evaluate(async()=>{const c=__city,{STORY_CAST,NEW_CAST}=await import('./js/people.js');const ids=[c.cast.playerModel,NEW_CAST.Davo,STORY_CAST['Little G'],NEW_CAST.Brayden];if(ids.some(x=>!x))throw Error('invalid test character');const seat=[[-.4,.8,.25],[.4,.8,.25],[-.4,.86,-.75],[.4,.86,-.75]];await c.gameplay.boardCar('territorial',-50,-30,0);c.gameplay.setCrew(ids.map((id,i)=>({id,seat:{x:seat[i][0],y:seat[i][1],z:seat[i][2]}})),'territorial');return ids});
const crew=()=>p.evaluate(ids=>{const c=__city, car=c.scene.getObjectByName('PlayerCar_territorial');return {mode:c.controllerManager.activeMode,car:!!car,loaded:ids.map(id=>c.cast.isLoaded(id)),counts:ids.map(id=>car?.children.filter(o=>o.name==='Person:'+id&&o.visible).length||0),names:car?.children.filter(o=>o.name.startsWith('Person:')).map(o=>({name:o.name,visible:o.visible}))}},ids);
let c;for(let i=0;i<12;i++){await p.waitForTimeout(600);c=await crew();console.log('Crew',i,JSON.stringify(c));if(c.counts.every(n=>n===1))break;}
assert(c.car&&c.mode==='car'&&c.counts.every(n=>n===1),'one visible character in each seat');
await p.evaluate(()=>{const c=__city;c.gameplay.setCrew(null);c.gameplay.leaveCarNow();c.selectMode('person')});
await p.waitForFunction(()=>!__city.scene.getObjectByName('PlayerCar_territorial')?.children.some(o=>o.name.startsWith('Person:')&&o.visible),null,{timeout:15000,polling:200});
console.log('PASS crew load and cleanup');
const tick=async(n=40)=>{await p.evaluate(n=>{const c=__city;for(let i=0;i<n;i++)c.missions.update(.05,performance.now()/1000);},n);await p.waitForTimeout(200)};
await p.evaluate(()=>{const m=__city.missions;m.startNow(m.missions.findIndex(x=>x.id==='R8'))});
for(let i=0;i<8;i++){await tick();const d=await p.evaluate(()=>__city.missions.debug());console.log('R8 begin',i,d.step,d.blackout);if(d.step>=0&&!d.blackout)break;}
const r=await p.evaluate(()=>{const c=__city,m=c.missions,g=c.gameplay;m.skipCut();const i=m.steps.findIndex(x=>x.controlGrace>0);if(i<0)throw Error('grace missing');m.debugGotoStep(i);const pre=g.state.hp+g.state.shield;g.hurtPlayer(35);const after=g.state.hp+g.state.shield;return {pre,after,grace:m.combatGrace,step:m.debug().step,mode:c.controllerManager.activeMode,hasCut:m.debug().inCut}});
console.log('R8 protected handoff',JSON.stringify(r));assert(r.grace>0&&r.pre===r.after,'damage ignored while grace active');
const end=await p.evaluate(()=>{const c=__city,m=c.missions,g=c.gameplay;m.debugAdvance(4);return {grace:m.combatGrace,step:m.step?.controlGrace};});
console.log('R8 grace expiry',JSON.stringify(end));assert(end.step===3.5&&end.grace===0,'grace expires in the normal mission step');
assert.deepEqual(errs,[]);console.log('PASS actual R8 mission protection and expiry; no page errors');
}finally{await b.close().catch(()=>{})}})().catch(e=>{console.error(e);process.exitCode=1})
