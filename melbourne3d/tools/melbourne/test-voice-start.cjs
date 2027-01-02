// Isolated production voice manager using exact R6 recordings, real WebAudio.
// Serve the repo root and use PORT and CHROME to select the server/browser.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{const b=await chromium.launch({executablePath:process.env.CHROME||undefined,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
try{for(const mode of ['normal','manifest','slow','retry','missing']){
 const p=await b.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true}),e=[];
 p.on('pageerror',x=>e.push(x.message));await p.addInitScript(()=>{window.starts=[];const s=AudioBufferSourceNode.prototype.start;
 AudioBufferSourceNode.prototype.start=function(...a){window.starts.push({offset:a[1]||0,dur:this.buffer?.duration});return s.apply(this,a)};});
 let mf=0,clips=0;
 if(mode==='manifest')await p.route('**/character-voices.json*',async r=>{mf++;if(mf===1)return r.fulfill({status:503,body:'transient'});return r.continue()});
 if(['slow','retry','missing'].includes(mode))await p.route('**/little_g_n041.mp3',async r=>{
   clips++;if(mode==='slow')await new Promise(x=>setTimeout(x,1500));
   if(mode==='missing'||mode==='retry'&&clips===1)return r.fulfill({status:503,body:'transient'});return r.continue();
 });
 await p.goto(`http://127.0.0.1:${process.env.PORT||8104}/melbourne3d/tools/melbourne/voice-start-preview.html`);await p.click('#start');
 await p.waitForFunction(()=>probe.ready()!==undefined);
 assert(await p.evaluate(()=>probe.ready()),'voice manager initializes after tap');
 if(mode==='manifest')assert.equal(mf,2);
 await p.evaluate(()=>probe.play());
 if(mode==='missing'){
  await p.waitForFunction(()=>probe.state().results.length>0,null,{timeout:12000});
  assert.equal(clips,3);assert(!(await p.evaluate(()=>probe.state().pending)));
  assert.equal(await p.evaluate(()=>starts.length),0);
 }else{
  if(mode==='slow')assert(await p.evaluate(()=>probe.state().pending));
  await p.waitForFunction(()=>starts.length>0,null,{timeout:12000});
  assert.equal(await p.evaluate(()=>starts[0].offset),0);
  if(mode==='retry')assert.equal(clips,2);
  await p.waitForFunction(()=>probe.state().results.length>0,null,{timeout:12000});
 }
 await p.evaluate(()=>probe.playSecond());
 await p.waitForFunction(()=>starts.some(s=>s.dur<1.7),null,{timeout:12000});
 assert.equal((await p.evaluate(()=>starts.at(-1).offset)),0);
 assert.deepEqual(e,[]);
 console.log('PASS',mode,'manifest requests',mf,'clip requests',clips,'second R6 line played; no page errors');
 await p.close();
}}finally{await b.close()}})().catch(e=>{console.error(e);process.exit(1)})
