import {mouseLook} from './mouse.js'
import {isMobile} from './mobileQuality.js'
import {touchControls} from './touch.js'
import {skies} from './climate.js'
import {depots,spot,clamp,PI} from './atlas.js'
import {routeHud} from './routeHud.js'
const icons={
 play:'M4 12h15m-6-6 6 6-6 6',
 pin:'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0z M15 10a3 3 0 1 0-6 0 3 3 0 1 0 6 0',
 sliders:'M4 6h9m4 0h3M4 12h3m4 0h9M4 18h7m4 0h5M13 4v4h4V4zM7 10v4h4v-4zM11 16v4h4v-4z',
 back:'M20 12H4m6-6-6 6 6 6',
 power:'M12 2v9m-5-6a9 9 0 1 0 10 0',
 check:'m4 12 5 5L20 6',
 foot:'M12 4a1.6 1.6 0 1 1 3.2 0 1.6 1.6 0 1 1-3.2 0M5 13l2-4 5-2 4 5 4 1m-8-6-2 7 5 3 1 5M10 14l-2 4-5 2',
 auto:'M3 11l2-5h14l2 5m-18 0h18v8h-2v-2H5v2H3zM6 14h2m8 0h2M2 9h2m16 0h2',
 0:'M6 16a4 4 0 0 1 0-8 6 6 0 0 1 11 1 3.5 3.5 0 1 1 1 7zM8 20h8',
 1:'M7 12a5 5 0 1 1 10 0 5 5 0 1 1-10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1',
 2:'M2 16h20M6 16a6 6 0 1 1 12 0M12 2v3M3 7l2 2m14 0 2-2M6 20h12',
 3:'M5 14a4 4 0 0 1 1-8 6 6 0 0 1 11 1 3.5 3.5 0 1 1 1 7M8 13l-2 6m7-6-3 8m8-8-2 6',
 4:'M3 6h8m3 0h5M7 10h15M2 14h11m3 0h4M5 18h12',
 5:'M21 14a9 9 0 0 1-11-11A9.4 9.4 0 1 0 21 14zM18 3v6m-3-3h6'
}
const icon=n=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+icons[n]+'"/></svg>'
const get=id=>document.getElementById(id)
const row=(id,label,ic,tail='',cls='')=>'<button class="row '+cls+'" data-act="'+id+'">'+icon(ic)+'<span>'+label+'</span><small>'+tail+'</small></button>'
const key=t=>'<kbd>'+t+'</kbd>'
const heading=(a,b)=>'<button class="back" data-act="back">'+icon('back')+' Back</button><div class="eyebrow">'+a+'</div><h2>'+b+'</h2>'
const svgLogo='<svg viewBox="0 0 45 25" fill="none" stroke="currentColor" stroke-width="4" stroke-linejoin="miter"><path d="M3 23 14 4l9 16 9-16 10 19"/><path d="M21 5h4"/></svg>'
export function hud(api){
 const {audio,game:g,settings:s,world:W,resize}=api
 const app=get('app')
 let releasedAt=-1000
 let mode='intro',page='root',hide=false,hold=0,now=0,dirty=true
 const isHost=!!window.chrome?.webview
 app.innerHTML='<div id="menu"><div id="brand">'+svgLogo+' MORAX HUB</div><div id="panel"></div><div id="edition">HIGHVALE &nbsp; / &nbsp; 1.1</div><div id="meta"></div></div><div id="hud" hidden><div id="area"></div><div id="drift"></div><div id="pickup"></div><div id="readout"></div><div id="action"></div><div id="hint"></div></div><div id="fps"></div><div id="note"></div>'
 const panel=get('panel'),menu=get('menu'),info=get('hud'),note=get('note'),area=get('area'),action=get('action'),read=get('readout')
 const blurb=()=>get('meta').innerHTML=mode==='intro'?'<b>PORSCHE 911</b><span>TURBO S &nbsp; / &nbsp; SUMMIT LODGE</span>':'<b>'+g.car.name.toUpperCase()+'</b><span>'+spot(g.position.x,g.position.z).toUpperCase()+'</span>'
 const save=()=>{if(api.qa)return;try{localStorage.setItem('highvale1',JSON.stringify(s))}catch{}}
 const notice=text=>{
  if(touch)text=text.replace('Press E to start the engine','Tap Start').replace('E to start','Tap Start').replace(/press G|Press G/g,'Tap Hail').replace('M to set a route','Map to set a route')
  note.textContent=text;hold=2.25;note.classList.add('up')
 }
 const route=routeHud(api,info,notice)
 let navigate=false
 const touch=isMobile?touchControls(api,pause):null
 const mouse=touch?{reset(){},cancel(){},acquire(){},stepLook(){}}:mouseLook(api,()=>mode==='play',notice,()=>{releasedAt=performance.now();pause()})
 function open(p='root'){
  touch?.hide()
  if(page!==p)panel.scrollTop=0
  dirty=true;page=p
  menu.hidden=false;info.hidden=true;get('fps').hidden=true;note.classList.remove('up')
  menu.classList.toggle('wide',p==='map')
  menu.classList.toggle('garage',p==='garage')
  blurb()
  if(p==='root'){
   const init=mode==='intro'
   panel.innerHTML='<div class="eyebrow"><i></i>RAVEN VALLEY  &nbsp; / &nbsp;  FREE ROAM</div><h1>HIGHVALE</h1><div class="sub"></div>'+
     row('play',init?'Enter valley':'Resume','play',key('Enter'),'primary')+
     (init?row('garage','Choose car','auto',api.traffic.fleet.length+' vehicles'):'')+
     row('map','Map','pin',init?depots[0][0]:spot(g.position.x,g.position.z))+
     row('climate','Weather',s.weather,skies[s.weather].name)+
     row('settings','Settings','sliders')+
     (isHost?'<button class="quit" data-act="exit">'+icon('power')+'Quit</button>':'')
  }else if(p==='garage'){
   const list=api.traffic.fleet.map((v,i)=>'<button class="row'+(i===g.car.type?' active':'')+'" data-act="car'+i+'"><em>'+String(i+1).padStart(2,'0')+'</em><span>'+v.label+'</span></button>').join('')
   panel.innerHTML=heading('SUMMIT LODGE','Choose car')+'<div class="garageList">'+list+'</div><p class="foot">Pick a car to start in the exit lane. You can also explore the lot on foot.</p>'
  }else if(p==='climate'){
   panel.innerHTML=heading('ENVIRONMENT','Weather')+skies.map(({name},i)=>row('w'+i,name,i,s.weather===i?icon('check'):'',s.weather===i?'active':'')).join('')+
    '<p class="foot">Select a sky to change the light and road conditions.</p>'
  }else if(p==='map'){
   const tip=navigate?(touch?'Tap a stop or the map to set a route.':'Select a stop or click the map. Press Z for the driving line.'):'Travel instantly with your car.'
   const toggle='<div class="quality travel"><button data-act="fast" class="'+(!navigate?'active':'')+'">Fast travel</button><button data-act="guide" class="'+(navigate?'active':'')+'">Navigate</button></div>'
   const list=depots.map(([name],i)=>'<button class="row'+(i===route.active?' active':'')+'" data-act="'+(navigate?'n':'d')+i+'"><em>'+String(i+1).padStart(2,'0')+'</em><span>'+name+'</span>'+icon(navigate?'pin':'play')+'</button>').join('')
   const footer=route.active>=0?'<button class="cancelNav" data-act="clearNav">End route to '+(depots[route.active]?.[0]??'map pin')+'</button>':'<p class="foot">'+tip+'</p>'
   panel.innerHTML=heading('RAVEN VALLEY','Map')+toggle+'<div class="mapList">'+list+'</div>'+footer+'<div id="chart"><canvas width="680" height="916"></canvas></div>'
   drawMap()
  }else if(p==='graphics'){
   const value=Math.round(s.renderScale*100)
   panel.innerHTML=heading('DISPLAY','Graphics')+
    row('automatic','Auto graphics','sliders',s.autoGraphics?'On':'Off')+
    row('limit','Frame limit','sliders',s.fpsLimit+' FPS')+
    row('reflections','Reflections','sliders',['Preset','Eco','High','Ultra'][s.reflectionQuality+1])+
    row('shadow','Shadow updates','sliders',['Preset','Every frame','Every 2 frames','Every 3 frames'][s.shadowRate])+
    '<label><span>Render scale</span><output>'+value+'%</output><input aria-label="Render scale" type="range" data-id="renderScale" min="60" max="125" step="5" value="'+value+'"></label>'+
    '<p class="foot">'+(s.autoGraphics?'Auto adjusts resolution, reflections and shadow updates during play. Current scale '+Math.round(api.tuning.scale*100)+'%.':'Manual settings stay fixed during play.')+(touch?' Choose Ultra and reload to use full-size car textures on high-memory devices.':'')+'</p>'+
    row('restoreGraphics','Reset graphics','sliders')
   const scale=panel.querySelector('input')
   scale.oninput=()=>{scale.previousElementSibling.value=scale.value+'%'}
   scale.onchange=()=>{s.renderScale=scale.value/100;applyGraphics()}
  }else if(p==='settings'){
   const bar=(k,title,lo,hi)=>'<label><span>'+title+'</span><output>'+Math.round(s[k]*100)+'%</output><input aria-label="'+title+'" type="range" data-id="'+k+'" min="'+lo+'" max="'+hi+'" value="'+Math.round(s[k]*100)+'"></label>'
   panel.innerHTML=heading('HIGHVALE','Settings')+'<div class="quality">'+['Eco','High','Ultra'].map((t,i)=>'<button class="'+(s.quality===i?'active':'')+'" data-act="q'+i+'">'+t+'</button>').join('')+'</div>'+
    row('graphics','Graphics','sliders',s.autoGraphics?'Auto':'Manual')+
    bar('ev','Brightness',60,165)+(s.quality?bar('bloom','Bloom',0,200):'')+
    bar('sensitivity','Look speed',15,190)+bar('blur','Motion blur',0,100)+bar('volume','Volume',0,100)+
    row('stats','Show FPS','sliders',s.showFps?'On':'Off')+
    (isHost||document.fullscreenEnabled?row('screen','Fullscreen','play',key('F11')):'')+
    (touch?row('touch','Touch layout','sliders','Edit')+'<p class="foot">Drag buttons to move them. Use − or + to resize. Switch between Drive and Walk to edit both layouts. Swipe the scene to look around. Tap the camera to change views, or hold it for the cockpit.</p>':row('keys','Controls','auto'))
   for(const o of panel.querySelectorAll('input'))o.oninput=()=>{
    s[o.dataset.id]=o.value/100;o.previousElementSibling.value=o.value+'%';audio.volume(s.volume);dirty=true;save()
   }
  }else if(p==='keys'){
   panel.innerHTML=heading('HIGHVALE','Controls')+[
    ['W A S D','Move / drive'],['Mouse','Look around'],['Shift','Run / nitrous'],['F','Enter / leave vehicle'],['E','Start engine'],['G on foot','Flag down traffic'],['Space','Handbrake / drift'],['C / B','Change view / look back'],['J','Cockpit'],['Wheel','Chase distance'],['G / V','Auto / manual gearbox'],[', / .','Left / right indicator'],['Q / E','Shift down / up'],['I','Switch engine off'],['T','Assist'],['Z','Route line'],['K / L','Horn / headlights'],['M · Tab / P','Map / weather'],['R','Locate car / recover'],['H / Esc','Hide HUD / pause']
   ].map(([k,t])=>'<div class="keyrow">'+key(k)+t+'</div>').join('')
  }
 }
 function drawMap(){
  const chart=get('chart'),c=chart.querySelector('canvas'),a=c.getContext('2d')
  if(navigate){
    c.style.cursor='crosshair'
    c.onclick=e=>{
      const rect=c.getBoundingClientRect()
      const x=((e.clientX-rect.left)*c.width/rect.width-340)/.229
      const z=((e.clientY-rect.top)*c.height/rect.height-458)/.229
      if(route.start(depots.length,{x,z}))resume()
    }
  }
  const loc=(x,z)=>[340+x*.229,458+z*.229]
  const gradient=a.createLinearGradient(0,0,680,916)
  gradient.addColorStop(0,'#17282c');gradient.addColorStop(1,'#202f32')
  a.fillStyle=gradient;a.fillRect(0,0,680,916)
  for(let z=-1880;z<1880;z+=20)for(let x=-1400;x<1400;x+=20){
    const [X,Z]=loc(x,z),h=W.height(x,z)
    if(W.waterDistance(x,z)<0)a.fillStyle='#4295ad'
    else if(h>2)a.fillStyle='rgba(128,163,143,'+clamp(h/430,.018,.4)+')'
    else continue
    a.fillRect(Math.round(X),Math.round(Z),Math.round(X+4.58)-Math.round(X),Math.round(Z+4.58)-Math.round(Z))
  }
  a.fillStyle='#45585a'
  for(const b of W.buildings){
    a.save();a.translate(...loc(b.x,b.z));a.rotate(-b.yaw);a.fillRect(-b.w*.115,-b.d*.115,b.w*.23,b.d*.23);a.restore()
  }
  for(const {pts,kind} of W.roads){
    a.beginPath();a.strokeStyle=kind==='main'?'#cbf7dd':'#89999b';a.lineWidth=kind==='main'?3.6:2
    for(const [x,z] of pts)a.lineTo(...loc(x,z));a.stroke()
  }
  a.save();a.translate(340,458);a.scale(.229,.229);route.paint(a,.229);a.restore()
  for(let i=0;i<depots.length;i++){
    const [n,x,z]=depots[i],[X,Z]=loc(x,z),q=document.createElement('button')
    q.dataset.act=(navigate?'n':'d')+i;q.textContent=String(i+1).padStart(2,'0');q.title=n;q.ariaLabel=n;q.style.left=X/6.8+'%';q.style.top=Z/9.16+'%'
    if(i===route.active)q.classList.add('target')
    chart.append(q)
  }
  for(const [o,c,r] of [[g.car,'#6cccf6',10],[g.driving?g.car:g.walk,'#fdf6d9',5]]){
    a.beginPath();a.fillStyle=c;a.arc(...loc(o.x,o.z),r,0,PI*2);a.fill()
  }
 }
 function resume(){
  if(!api.qa){audio.start();audio.volume(s.volume);audio.pause(false)}
  mode='play';hold=0;note.classList.remove('up');dirty=true;menu.hidden=true;info.hidden=hide
  g.keys.clear();api.refresh()
  now=0
  mouse.cancel();mouse.acquire()
 }
 function pause(p='root'){
  if(mode==='play'){
   mouse.cancel();g.keys.clear();audio.pause(true)
   mode='pause';if(document.pointerLockElement)document.exitPointerLock()
  }
  open(p)
 }
 function applyGraphics(){
  api.tuning.reset();save();resize();api.refresh();open('graphics')
 }
 function command(id){
  if(id==='touch'&&touch){menu.hidden=true;touch.edit(()=>open('settings'));return}
  if(id==='play')resume()
   if(mode==='intro'&&id==='garage')open('garage')
  if(mode==='intro'&&/^car\d+$/.test(id)){
    if(!api.qa){audio.start();audio.volume(s.volume)}
    if(g.chooseCar(+id.slice(3)))resume()
  }
  if(id==='back')open(page==='keys'||page==='graphics'?'settings':'root')
  if(['climate','map','settings','keys','graphics'].includes(id))open(id)
  if(id==='automatic'){s.autoGraphics=!s.autoGraphics;applyGraphics()}
  if(id==='limit'){s.fpsLimit=s.fpsLimit===60?30:60;applyGraphics()}
  if(id==='reflections'){s.reflectionQuality=s.reflectionQuality===2?-1:s.reflectionQuality+1;applyGraphics()}
  if(id==='shadow'){s.shadowRate=(s.shadowRate+1)%4;applyGraphics()}
  if(id==='restoreGraphics'){
    Object.assign(s,{quality:1,autoGraphics:true,renderScale:1,reflectionQuality:-1,shadowRate:0,fpsLimit:60,ev:1,bloom:1,blur:1})
    applyGraphics()
  }
  if(/^w\d$/.test(id)){s.weather=+id[1];save();open('climate');api.refresh()}
  if(id==='guide'||id==='fast'){navigate=id==='guide';open('map')}
  if(id==='clearNav'){route.clear();open('map')}
  if(/^n\d+$/.test(id)&&route.start(+id.slice(1))){navigate=true;resume()}
  if(/^d\d+$/.test(id)){if(g.jump(+id.slice(1))!==false){route.clear();navigate=false;api.refresh();resume()}}
  if(/^q\d$/.test(id)){s.quality=+id[1];s.autoGraphics=false;api.tuning.reset();save();resize();open('settings');api.refresh()}
  if(id==='screen'){
    if(isHost)window.chrome.webview.postMessage('fullscreen-toggle')
    else if(document.fullscreenElement)document.exitFullscreen().catch(()=>{});else document.documentElement.requestFullscreen?.().catch(()=>notice('Fullscreen unavailable'))
  }
  if(id==='stats'){s.showFps=!s.showFps;save();open('settings')}
  if(id==='exit')window.chrome?.webview?.postMessage('exit')
 }
 function set(o,v){if(o.dataset.html!==v){o.dataset.html=v;o.innerHTML=v}}
 function sync(dt,fps){
  dirty=false
  if(mode!=='play')return
  now+=dt
  const drive=g.driving
  get('fps').hidden=!s.showFps||hide||!fps
  set(get('fps'),'<i></i>'+(fps||'—')+' FPS')
  route.update(dt,hide)
  if(hide)return
  if(g.car.engine&&note.textContent.endsWith(touch?'Tap Start':'E to start')||g.hailed&&g.hailed.speed<.32&&note.textContent.endsWith('Stopping nearby'))hold=0
  hold-=dt
  if(hold<=0)note.classList.remove('up')
  set(area,icon('pin')+spot(g.position.x,g.position.z))
  const car=g.car, speed=Math.abs(car.speed), near=g.target?.(), points=g.score||{total:0,combo:0}
  const prompt=drive?(car.starting>0?'Starting engine':!car.engine?key('E')+' Start engine':car.launch==='timing'?key('Shift')+' Release at 70–84% &nbsp; '+Math.round(car.needle*100)+'%':car.launch==='armed'?key('Shift')+' Hold for launch':car.launch==='launch'&&car.grade?car.grade.toUpperCase():speed<1.8?key('F')+' Leave car':''):
    near?key('F')+' Enter '+near.name:''
  touch?.sync(near)
  set(action,touch?(drive?(car.launch==='timing'||car.launch==='armed'?prompt.replace(key('Shift'),'Nitro'):''):near?.name||''):prompt)
  set(read,drive?'<div class="model">'+(car.name||'')+'</div><b>'+Math.round(speed*3.6)+'</b> km/h &nbsp; '+(!car.engine?'OFF':car.speed<-.15?'R':speed<.2?'P':(car.automatic===false?'M':'D')+car.gear)+
   '<span class="charge'+(car.boosting?' active':'')+'"><i style="width:'+Math.round(car.nitro*100)+'%"></i></span><small>'+(touch?'':'SHIFT &nbsp; ')+'NITRO &nbsp; '+Math.round(car.nitro*100)+'%</small>':'')
  set(get('drift'),drive?'DRIFT &nbsp; <b>'+Math.floor(points.total).toLocaleString('en-US')+'</b>'+(points.combo>=1?' &nbsp; +'+Math.round(points.combo)+' ×'+Number(points.multiplier||1).toFixed(1):''):'')
  const h=g.hailed
  set(get('pickup'),h?(h.speed>.32?'STOPPING &nbsp; ':'STOPPED &nbsp; ')+h.name+' &nbsp; / &nbsp; '+Math.ceil(Math.hypot(h.x-g.position.x,h.z-g.position.z))+' m':!drive&&!near&&g.distance()>4.05?(car.name||'Car')+' &nbsp; / &nbsp; '+Math.ceil(g.distance())+' m':'')
  if(touch)return
  set(get('hint'),drive?key('Shift')+' Nitro '+key('Space')+' Drift '+key('G')+' Gearbox '+key('C')+' View '+key('M')+' Map':key('WASD')+' Walk '+key('Shift')+' Run '+key('G')+' Stop traffic '+key('M')+' Map '+key('Esc')+' Menu')
  get('hint').style.opacity=(now<11||drive&&Math.abs(g.car.speed)<4)?1:0
 }
 app.addEventListener('click',e=>{const b=e.target.closest('[data-act]');if(b)command(b.dataset.act)})
 window.addEventListener('keydown',e=>{
   if(touch?.editing){if(e.code==='Escape')touch.done();return}
   if(e.altKey||e.ctrlKey||e.metaKey||e.repeat)return
   const k=e.code==='Tab'?'KeyM':e.code
   if(e.code==='Tab'&&(mode==='play'||page==='map'))e.preventDefault()
   if(k==='Escape'){if(mode==='play')pause();else if(page!=='root')command('back');else if(mode==='pause'&&performance.now()-releasedAt>195)resume();return}
   if(mode!=='play'){
     if(k==='Enter'&&e.target.tagName!=='BUTTON')resume()
     else if(k==='KeyM'&&page==='map')mode==='pause'?resume():open()
     return
   }
   if(k==='KeyM'){pause('map');return}
   if(k==='KeyH'&&!touch){hide=!hide;info.hidden=hide;note.classList.remove('up');return}
   if(k==='KeyP'){pause('climate');return}
   if(k==='Space'||k.startsWith('Arrow'))e.preventDefault()
   if(k==='KeyF'||k==='KeyC')mouse.reset()
   g.key(k,true)
 })
 window.addEventListener('keyup',e=>g.key(e.code,false))
 window.addEventListener('blur',()=>{if(mode==='play'&&!api.qa)pause()})
 window.addEventListener('wheel',e=>{if(mode==='play'){e.preventDefault();g.wheel(e.deltaY)}},{passive:false})
 open()
 return {get mode(){return mode},set mode(m){mode=m;menu.hidden=m!=='intro'},get dirty(){return dirty},sync,command,notice,pause,stepLook:mouse.stepLook,route}
}
