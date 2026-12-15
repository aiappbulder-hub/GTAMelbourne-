import {createGraphics} from './graphics.js?v=2'
import {expressway} from './expressway.js'
import {createMustang} from './car.js'
import {createTraffic} from './traffic.js'
import {createSkids} from './skids.js'
import {DriveAudio} from './sound.js'
import {createFrameBudget} from './frameBudget.js'
import {STEP,step,player,road,zone,clamp,follow} from './drive.js'

import {cockpit} from './interface.js?v=2'
import {weather,skies} from './weather.js'
import {createRain} from './rain.js'
import {createFX} from './fx.js'
const post=()=>{}, log=()=>{}, qa=false
function fail(e){
  const msg=String(e?.stack||e?.message||e)
  console.error(msg)
  document.getElementById('load').hidden=false
  document.getElementById('load').innerHTML='<b>SKYLINE <em>RUN</em></b><span>Could not start. Check WebGL 2 and your connection.</span><button onclick="location.reload()">RETRY</button>'
}
window.addEventListener('error',e=>fail(e.error||e.message))
window.addEventListener('unhandledrejection',e=>fail(e.reason))
async function init(){
  const g=createGraphics(document.querySelector('canvas'))
  log(g.gpu)
  const [world,car,traffic]=await Promise.all([expressway(g.scene),createMustang(g.scene),createTraffic(g.scene)])
  const skids=createSkids(g.scene),audio=new DriveAudio(),budget=createFrameBudget()
  const fx=createFX(g.scene),rain=createRain(g.scene)
  const settings={weather:"night",cam:0,shake:.62,exposure:1.04,density:.74,quality:'Auto',blur:.62,volume:.72}
  let p=player(),prev={},pose={},scale=1,home=true,look=false,orbit=0,acc=0
  const keys={brake:0,throttle:0,steer:0,hand:0,nitro:0}
  function reset(){
    Object.assign(p,player());Object.assign(prev,p)
    fx.reset();skids.reset();traffic.reset();traffic.step(STEP,p,settings.density)
    g.cut();acc=0;orbit=0;look=false
  }
  function resize(s=scale){
    scale=s;g.resize(s,settings.quality)
  }
  g.connectSurface(world.uniforms)
  reset();resize()
  function paint(dt,alpha=1){
    Object.assign(pose,p)
    for(const k of ['s','x','yaw','time','vx','speed','lateralAcc','accel'])pose[k]=prev[k]+(p[k]-prev[k])*alpha
    weather(pose,settings.weather,g.scene);rain(pose,traffic.cars,settings.quality);fx.update(pose,dt,traffic.cars,alpha,traffic.events)
    car.update(pose,dt,home)
    world.update(pose)
    traffic.render(pose,road,pose.lights,look||home||Math.abs(orbit)>1.44,alpha)
    g.draw(pose,car,dt,settings,home,look,orbit,traffic.cars,alpha)
  }
  function move(dt){
    acc+=Math.min(dt,.1)
    while(acc>=STEP){
      Object.assign(prev,p);weather(p,settings.weather,g.scene)
      if(p.engineOff){
        p.time+=STEP;traffic.step(STEP,p,settings.density)
      }else if(p.launching){
        const x=p.x
        step(p,{...keys,steer:0,hand:0,nitro:0},traffic,settings.density)
        const q=clamp((p.s+41)/38)
        p.x=14-8.45*q*q*(3-2*q);p.vx=(p.x-x)/STEP
        p.yaw=Math.atan2(p.vx,Math.max(1,p.speed))
        if(q>=1){p.launching=false;p.clean=0;p.streak=0}
      }else step(p,keys,traffic,settings.density)
      skids.update(p,settings.quality);acc-=STEP
    }
    audio.update(dt,p,traffic.cars)
    paint(dt,acc/STEP)
  }
  function switchMode(menu,reverse=false,angle=0){home=menu;look=reverse;orbit=angle}
  const ui=cockpit({p,g,keys,paint,move,reset,resize,switchMode,settings,traffic,budget,audio,post,qa})
}
init().catch(fail)
