// Serve repository root; PORT=8092 OUT=/tmp/wall-check node melbourne3d/tools/melbourne/test-wall-contact.cjs
// The actual game cast and parkour stepMove, with a rendered 1.85 m wall. Tests visible ledge contact and unchanged endpoint.
const {chromium}=require('playwright'), fs=require('fs'), path=require('path');
const PORT=process.env.PORT||8092, OUT=process.env.OUT;
(async()=>{const b=await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage']});try{
for(const quality of ['low','medium']){
const p=await b.newPage({viewport:{width:840,height:600}}),errs=[];p.on('pageerror',e=>errs.push(e.message));
await p.goto(`http://localhost:${PORT}/melbourne3d/tools/melbourne/climb-preview.html?quality=${quality}`);
await p.waitForFunction(()=>window.probe,null,{timeout:120000});
const ok=(c,s)=>{console.log(c?'PASS':'FAIL',quality,s);if(!c)process.exitCode=1};
const shot=async(name)=>{await p.evaluate(()=>probe.shot());if(OUT){fs.mkdirSync(OUT,{recursive:true});await p.screenshot({path:path.join(OUT,quality+'-'+name+'.png')})}};
const report=()=>p.evaluate(()=>probe.info());
for (let k=0;k<2;k++){await p.evaluate(()=>probe.step(10));const s=await report();ok([s.L,s.R].every(v=>Math.abs(v[1]-1.85)<.12&&v[2]>=.5&&v[2]<.8),'both hands contact top early in climb');await shot('contact-'+k);}
await p.evaluate(()=>probe.step(20));await shot('pull');
await p.evaluate(()=>probe.step(30));
const end=await report();ok(end.t===1 && Math.abs(end.feet[1]-1.85)<.03 && Math.abs(end.feet[2]-1.2)<.03,'climb lands on exactly the original stepMove endpoint');
ok(!errs.length,'no page errors '+JSON.stringify(errs));await p.close();}
}finally{await b.close()}})().catch(e=>{console.error(e);process.exit(1)});
