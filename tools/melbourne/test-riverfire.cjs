// Small free-roam regression check; serve repo root. CHROME=/usr/bin/chromium is optional.
const { chromium } = require('playwright');
const base = process.argv[2] || 'http://localhost:8765', out = process.env.OUT;
let failed=0; const check=(ok,what,extra='')=>{console.log(ok?'PASS':'FAIL',what,extra); if(!ok)failed++;};
(async()=>{
 const b=await chromium.launch({ ...(process.env.CHROME?{executablePath:process.env.CHROME}:{}),args:['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const ctx=await b.newContext({viewport:{width:740,height:360},hasTouch:true,isMobile:true});
 const p=await ctx.newPage(), errors=[];p.on('pageerror',e=>errors.push(e.message));
 const wait=(f,t=150000)=>p.waitForFunction(f,null,{timeout:t,polling:500});
 const shot=async(n)=>{if(out)await p.screenshot({path:out+'/'+n+'.png',timeout:60000});};
 try{
  await p.goto(base+'/melbourne3d/index.html?webgl&quality=low&nogovern&nointro',{timeout:150000});
  await wait(()=>window.__city?.airport&&document.getElementById('loading-overlay')?.classList.contains('hidden'));
  console.log('Loaded Low'); check(await p.evaluate(()=>!__city.airport.jet),'secret jet not allocated before airport visit');
  await p.evaluate(async()=>{const D=await import('./js/airport-data.js');__city.selectMode('person');__city.teleportTo(D.STAND.x+3,D.STAND.z+3,0);});
  await wait(()=>__city.airport.built&&__city.airport.plane.near());
  console.log('Arrived at ordinary plane'); await shot('ordinary-plane');
  await wait(()=>Array.from(document.querySelectorAll('.in-prompt:not([hidden])')).some(el=>el.textContent.includes('Fly the plane')));await p.evaluate(()=>Array.from(document.querySelectorAll('.in-prompt:not([hidden])')).find(el=>el.textContent.includes('Fly the plane')).click());
  await wait(()=>__city.airport.plane.flying());
  check(await p.evaluate(()=>__city.controllerManager.getActiveEntity().label==='Light Plane'),'ordinary plane still boards');
  await p.evaluate(()=>__city.airport.plane.leave());
  await wait(()=>__city.controllerManager.activeMode==='person');
  await p.evaluate(()=>{const J=__city.airport.jet.state;__city.teleportTo(J.x+3,J.z+3,0);});
  await wait(()=>__city.airport.jet.near()); console.log('Found jet'); await shot('secret-jet');
  await wait(()=>Array.from(document.querySelectorAll('.in-prompt:not([hidden])')).some(el=>el.textContent.includes('Riverfire')));await p.evaluate(()=>Array.from(document.querySelectorAll('.in-prompt:not([hidden])')).find(el=>el.textContent.includes('Riverfire')).click());
  await wait(()=>__city.airport.jet.flying()&&!document.querySelector('[data-touch-action="nitro"]').hidden);
  check(await p.locator('[data-touch-label="nitro"]').textContent()==='Burn','jet has a mobile Burn button');
  const r=await p.evaluate(async()=>{
    const C=__city,A=C.airport,J=A.jet,S=J.state,cm=C.controllerManager,D=await import('./js/airport-data.js'),w=await import('./js/waterways.js');
    const key=(k,v)=>cm.setTouchInput(k,v); const put=(x,y,z,heading,speed,air,throttle)=>{Object.assign(S,{x,y,z,heading,speed,air,throttle,vy:0,pitch:0,roll:0});J.ent.position.set(x,y,z);};
    const fly=(n)=>{for(let i=0;i<n;i++){cm.update(.05,i*.05);A.update(.05,S);}};
    put(-2140,D.AP.y,D.RUNWAY.z,-Math.PI/2,0,false,0);key('forward',1);fly(60);key('up',1);fly(240);key('forward',0);key('up',0);
    const tookOff=S.air&&J.flying();const ordinaryUntouched=!A.plane.state.air;
    const {BIG_BRIDGES}=await import('./js/big-bridges.js'), {fromLonLat}=await import('./js/melbourne-config.js');
    const bridge=fromLonLat(BIG_BRIDGES.westGate.lon,BIG_BRIDGES.westGate.lat); // test the EXISTING game bridge collider, not a real flight route
    put(bridge.x, BIG_BRIDGES.westGate.top*.45, bridge.z, 0, 55, true, .55); fly(4);
    const underBridge=J.flying()&&S.air&&S.y<BIG_BRIDGES.westGate.top;
    // Move to an in-game water tile for the cosmetic effect (not a flight-route simulation).
    let water=null;
    outer:for(let z=330;z<650;z+=8)for(let x=-280;x<250;x+=8)if(w.waterAt(x,z)!==null){water={x,z};break outer;}
    if(!water)throw new Error('No scenic water tile found');
    put(water.x,16,water.z,0,55,true,.55);C.weather?.set('dusk');key('nitro',1);
    for(let i=0;i<12;i++)A.update(.05,S);
    return {tookOff,ordinaryUntouched,underBridge,burning:J.riverFx.active,flames:J.riverFx.flames,glass:J.riverFx.glass,broken:J.riverFx.broken};
  });
  check(r.tookOff,'jet uses working flight controls');check(r.ordinaryUntouched,'ordinary plane not moved');check(r.underBridge,'flight remains active below West Gate game bridge');check(r.burning&&r.flames>0,'Burn renders pooled flames',JSON.stringify(r));
  check(r.broken>0&&r.glass>0,'cosmetic window shatter renders',JSON.stringify(r));
  await p.evaluate(()=>__city.cameraSystem.setCameraPreset('chase',true));await shot('riverfire-burn');
  const off=await p.evaluate(()=>{let J=__city.airport.jet;__city.controllerManager.setTouchInput('nitro',0);for(let i=0;i<40;i++)__city.airport.update(.05,J.state);return !J.riverFx.active&&J.riverFx.flames===0;});
  check(off,'flames stop and clear after release');
  await p.evaluate(()=>{const J=__city.airport.jet;J.park();J.leave();});
  await wait(()=>__city.controllerManager.activeMode==='person'); check(await p.locator('[data-touch-action="nitro"]').evaluate(e=>e.hidden),'Burn hidden after leaving jet');
 }catch(e){check(false,'test completed',e.stack);try{await shot('riverfire-error');}catch{}}
 check(!errors.length,'no page errors',errors.slice(0,5).join(' | '));await b.close();process.exitCode=failed?1:0;
})();
