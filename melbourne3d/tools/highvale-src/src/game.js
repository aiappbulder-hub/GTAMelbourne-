import * as T from 'three'
import {makeWorld,clamp} from './atlas.js'
import {createArchitecture} from './architecture.js'
import {createGround} from './ground.js'
import {roadsides} from './streets.js'
import {climate,makeProbe,skies} from './climate.js'
import {createBMW} from './bmw.js'
import {createTraffic} from './traffic.js'
import {createFlora} from './flora.js'
import {Soundscape} from './sound.js'
import {controller} from './control.js'
import {makeExhaust} from './exhaust.js'
import {makeBrakes} from './brakes.js'
import {makeWake} from './wake.js'
import {primeMap} from './prime.js'
import {frameClock} from './frameClock.js'
import {finish} from './finish.js'
import {hud} from './ui.js'
import {constructPass} from './crossing.js'
import {loadScans} from './patina.js'
import {isMobile} from './mobileQuality.js'
import {graphics} from './graphics.js'
import {configureMobileTextures,prepareMobileTextures} from './mobileTextures.js'

export async function start(qa){
 const defaultSky='Valley mist'
 const settings={weather:skies.findIndex(s=>s.name===defaultSky),weatherProfile:defaultSky,quality:1,blur:1,bloom:1,volume:.63,ev:1,sensitivity:1,showFps:true,
   autoGraphics:true,renderScale:1,reflectionQuality:-1,shadowRate:0,fpsLimit:60}
 if(!qa){
   try{
     const saved=JSON.parse(localStorage.getItem('highvale1'))
     for(const key in settings){
       if(key==='weatherProfile'||(key==='weather'&&saved?.weatherProfile!==defaultSky))continue
       if(typeof saved?.[key]===typeof settings[key])settings[key]=saved[key]
     }
   }catch{}
 }
 for(const [key,lo,hi] of [['blur',0,1],['bloom',0,2],['ev',.6,1.65],['volume',0,1],['sensitivity',.15,1.9],['quality',0,2],['weather',0,skies.length-1]]){
    const n=clamp(settings[key],lo,hi)
    settings[key]=(key==='quality'||key==='weather')?Math.round(n):n
 }
 settings.renderScale=clamp(settings.renderScale,.6,1.25)
 if(![-1,0,1,2].includes(settings.reflectionQuality))settings.reflectionQuality=-1
 if(![0,1,2,3].includes(settings.shadowRate))settings.shadowRate=0
 if(![30,60].includes(settings.fpsLimit))settings.fpsLimit=60
 const tuning=graphics(settings)
 configureMobileTextures(settings.quality)
 const canvas=document.getElementById('world')
 const renderer=new T.WebGLRenderer({canvas,alpha:false,antialias:!isMobile,powerPreference:'high-performance',preserveDrawingBuffer:!!qa})
 renderer.toneMapping=T.ACESFilmicToneMapping
 renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFSoftShadowMap;renderer.shadowMap.autoUpdate=false
 const scene=new T.Scene(),camera=new T.PerspectiveCamera(60,16/9,.155,6200)
 const stage=(t)=>{document.getElementById('stage').textContent=t}
 const audio=new Soundscape(),compose=finish(renderer)
 const resize=()=>{
   const pixels=isMobile?[.52e6,.78e6,1.05e6]:[1.1e6,2.08e6,3.69e6]
   const ratio=Math.min(window.devicePixelRatio*[.79,1,1.25][settings.quality],Math.sqrt(pixels[settings.quality]/Math.max(1,innerWidth*innerHeight)))
   renderer.setPixelRatio(ratio*tuning.scale)
   renderer.setSize(innerWidth,innerHeight,false)
   camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix()
 }
 resize();window.addEventListener('resize',resize)
 stage('SHAPING THE PASS')
 const loader=T.DefaultLoadingManager
 loader.onProgress=(_url,n,total)=>{
   if(total>10){
     stage('LOADING THE VALLEY  ·  '+n+' ASSETS')
   }
 }
 const world=makeWorld(),street=roadsides(scene,world)
 const [water]=await Promise.all([constructPass(scene,world),loadScans()])
 const [ground,arch,sky,car,flora,traffic]=await Promise.all([createGround(scene,world),createArchitecture(scene,world),climate(scene,renderer),createBMW(scene),createFlora(scene,world),createTraffic(scene,world)])
 const wake=makeWake(scene),exhaust=makeExhaust(scene,car,audio),brakes=makeBrakes(scene,car,world)
 traffic.connect(car.showroom)
 const probe=makeProbe(renderer,scene,car,arch,ground,traffic)
 loader.onProgress=undefined
 stage('LIGHTING THE VALLEY')
 let ui,weather=-1,t=0,full=true,frame=0,last=performance.now(),mark=last,ticks=0,fps=0
 const game=controller({world,bmw:car,traffic,camera,audio,settings,notice:s=>ui.notice(s)})
 let workMs=12,congested=false
 function draw(dt=0,force=false){
   const start=performance.now()
   t+=dt;frame++
   const p=skies[settings.weather]
   const skyChanged=weather!==settings.weather
   if(skyChanged){weather=settings.weather;sky.select(weather);ground.wet.value=p.wet;full=true}
   if(ui.mode==='play'){ui.stepLook(dt);game.tick(dt,t)}
   game.pose(dt,t,p,ui.mode==='intro')
   if(qa&&api.qaView)api.qaView(camera)
   wake.update(dt,game.car,world,p)
   exhaust.update(dt,game.car,p)
   brakes.update(dt,game.car,p)
   const pos=camera.position
   traffic.update(dt,game.position,game.car,p.night,pos,settings.quality,!game.driving,p.rain,camera)
   arch.update(pos,p.night);street.update(pos,p.night)
   flora.update(dt,t,pos,p.wind,game.driving?car.root.position:null)
   ground.windTime.value=t
   sky.update(pos,t,settings.ev,camera)
   const near=game.driving||game.distance()<235
   car.root.visible=near
   // Transforms are identical across the probe, mirrors and main pass.
   scene.updateMatrixWorld()
   const reflection=tuning.reflections
   const captured=probe.sample(force||skyChanged,t,reflection,game.driving?null:pos,congested)
   ground.mirrorOn.value=0
   traffic.detail.setCapture(true)
   try{
     const didWater=water(renderer,camera,p,t,reflection,force||full)
     ground.reflect(renderer,camera,car,reflection,t,force||full,didWater||(captured&&congested))
   }finally{
     traffic.detail.setCapture(false)
   }
   const frames=settings.shadowRate?tuning.shadowInterval:Math.max(tuning.shadowInterval,settings.quality===2||(!isMobile&&game.driving)?1:2)
   renderer.shadowMap.needsUpdate=force||full||frame%frames===0
   compose(scene,camera,game,settings.quality,sky,t,car,settings.blur,settings.bloom)
   // Alternate secondary passes under load without resizing the main view.
   if(!force&&!full&&ui.mode==='play'){
     const ms=Math.min(36,performance.now()-start)
     workMs+=(ms-workMs)*.085
     congested=workMs>(congested?11.25:14.5)
   }
   full=false
   ui.sync(dt,fps)
 }
 stage('PREPARING THE ROAD')
 const initial=skies[settings.weather]
 sky.select(settings.weather)
 game.pose(0,0,initial,true)
 arch.update(camera.position,initial.night);street.update(camera.position,initial.night)
 traffic.update(0,game.position,game.car,initial.night)
 flora.update(0,0,camera.position,initial.wind,null)
 sky.update(camera.position,0,settings.ev,camera)
 await prepareMobileTextures(renderer,scene,car.showroom,traffic.detail.samples,settings.quality)
 stage('PREPARING SHADERS')
 const primed=await primeMap(renderer,scene,camera,car.showroom,traffic.detail.samples)
 scene.matrixWorldAutoUpdate=false
 if(qa)window.chrome.webview.postMessage('log:'+JSON.stringify({primed}))
 const api={qa:!!qa,primed,scene,camera,renderer,game,settings,world,car,traffic,draw,audio,exhaust,brakes,resize,get time(){return t},refresh(){full=true}}
 api.tuning=tuning
 ui=hud(api);api.ui=ui
 draw(.016,true)
 
 let next=0,mode=''
 function render(now){
   const interval=ui.mode==='play'?1000/settings.fpsLimit:ui.mode==='intro'?1000/24:500
   if(mode!==ui.mode){
     mode=ui.mode
     next=last=mark=now
     ticks=fps=0
     tuning.clear()
   }
   if(!document.hidden&&(now+.65>=next||ui.dirty||full)){
     const dt=clamp((now-last)*.001,0,.09)
     next=ui.dirty||full?now+interval:Math.max(next+interval,now+interval*.7)
     last=now
     if(now-mark>750){
       fps=Math.round(ticks*1000/(now-mark))
       if(mode==='play'&&now-mark<1200&&tuning.sample(fps))resize()
       ticks=0;mark=now
     }
     ticks++
     draw(mode==='pause'?0:dt)
   }
   return next
 }
 frameClock(render,()=>ui.mode==='play')
}
