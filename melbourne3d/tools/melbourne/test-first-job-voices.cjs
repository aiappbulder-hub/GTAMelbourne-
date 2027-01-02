const {chromium}=require('playwright'),assert=require('node:assert/strict');
(async()=>{const b=await chromium.launch({executablePath:process.env.CHROME||undefined,args:['--no-sandbox','--disable-dev-shm-usage']});try{
const p=await b.newPage({viewport:{width:400,height:800},isMobile:true,hasTouch:true}),errs=[],requests=[];p.on('pageerror',e=>errs.push(e.message));
let manifest=0,slow=false;await p.route('**/data/character-voices.json*',r=>++manifest===1?r.fulfill({status:503,body:'test failure'}):r.continue());await p.route('**/davo_n001.mp3*',async r=>{if(!slow){slow=true;await new Promise(x=>setTimeout(x,1500));}await r.continue()});
p.on('response',r=>{if(/_n00[1-8]\.mp3/.test(r.url()))requests.push([r.url().split('/').pop(),r.status()])});
await p.goto(`http://127.0.0.1:${process.env.PORT||8113}/melbourne3d/tools/melbourne/first-job-voices-preview.html`);await p.click('#start');await p.waitForFunction(()=>window.probe?.done,null,{timeout:90000,polling:200});
const r=await p.evaluate(()=>({probe,starts:audioStarts}));console.log(JSON.stringify({manifest,slow,requests,...r,errs}));assert(r.probe.ready&&!r.probe.error&&r.probe.played.length===8&&r.starts.length===8&&r.starts.every(x=>x.offset<0.15));assert(manifest===2&&slow&&requests.length===8&&requests.every(x=>x[1]===200));assert.deepEqual(errs,[]);console.log('PASS all eight First Job recordings played from the beginning after simulated cold network failure.')
}finally{await b.close()}})().catch(e=>{console.error(e);process.exit(1)});
