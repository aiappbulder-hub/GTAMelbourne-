// Verify the exact R7 flashback dialogue through the game film and existing voice manager.
const {chromium}=require('playwright'),assert=require('node:assert/strict');
(async()=>{const b=await chromium.launch({executablePath:process.env.CHROME||undefined,args:['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try{
const p=await b.newPage({viewport:{width:720,height:480}}),errs=[],fetched=[];p.on('pageerror',e=>{errs.push(e.message);console.log('ERROR',e.message)});
let attempts=0,delayed=false;
await p.route('**/data/character-voices.json*',r=>{attempts++;return attempts===1?r.fulfill({status:503,body:'transient test failure'}):r.continue()});
await p.route('**/assets/audio/dialogue/marsh/marsh_n057.mp3*',async r=>{if(!delayed){delayed=true;await new Promise(s=>setTimeout(s,1500));}await r.continue()});
p.on('response',r=>{if(/(marsh_n0?57|little_g_n058|marsh_n059|little_g_n060|marsh_n123|little_g_n125|marsh_n124|little_g_n062)\.mp3/.test(r.url()))fetched.push([r.url().split('/').pop(),r.status()])});
await p.goto(`http://127.0.0.1:${process.env.PORT||8106}/melbourne3d/tools/melbourne/marsh-flashback-preview.html?quality=low`);
await p.waitForFunction(()=>window.readyForTap,null,{timeout:90000});
await p.click('#start');
await p.waitForFunction(()=>window.probe?.done,null,{timeout:90000,polling:200});
const s=await p.evaluate(()=>({expected:probe.expected,ready:probe.ready,log:probe.log,starts:window.audioStarts}));
console.log(JSON.stringify({manifestAttempts:attempts,delayed,expected:s.expected.length,spoken:s.expected.map(t=>s.log.some(x=>x.text===t&&x.speaking)),audioStarts:s.starts,fetched,errors:errs}));
assert(s.ready&&attempts>=2&&delayed);
assert(s.expected.length===8&&s.expected.every(t=>s.log.some(x=>x.text===t&&x.speaking)),'all eight actual lines spoken with subtitles');
assert(s.starts.length===8&&s.starts.every(x=>x.offset<0.15),'recordings start at the beginning');
assert(fetched.length>=8&&fetched.every(x=>x[1]===200||x[1]===206||x[1]===304));assert.deepEqual(errs,[]);
console.log('PASS: actual Marsh / Little G flashback, all eight recordings, first manifest retry and delayed clip, no game errors');
}finally{await b.close()}
})().catch(e=>{console.error(e);process.exit(1)});
