import {skies} from './weather.js'
import {zone,clamp,follow} from './drive.js'
import {walker} from './depot.js'
import {mobile,bindPedals} from './touch.js'
const $=id=>document.getElementById(id)
const fmt=n=>Math.floor(n).toLocaleString('en-US')
export function cockpit({p,g,keys,paint,move,reset,resize,switchMode,settings,traffic,budget,audio,post,qa}){
  document.body.classList.toggle('mobile',mobile)
  const touch=bindPedals($('touch'))
  if(!document.fullscreenEnabled)$('full').hidden=true
  let pads=!!navigator.getGamepads
  function pad(){
    if(!pads)return
    try{return navigator.getGamepads()[0]}catch{pads=false}
  }
  const person=walker(p),held=new Set()
  let mode='home',paused=false,hidden=false,drag=null,yaw=0,tilt=0,dist=8,muted=false
  let score=0,best=0,streak=1,drift=0,radars=0,nextGate=38,notice='',until=0
  let fps=0,count=0,elapsed=0,spent=0,prev=0,padF=false,padE=false,angle=0
  const speed=$('speed'),play=$('play'),action=$('action'),help=$('help'),ui=$('ui')
  const controls=['density','volume','exposure','shake','blur']
  const options=[...Object.keys(skies),'auto']
  const name=w=>skies[w]?.[0]||'Dynamic'
  try{
    best=Number(localStorage.getItem('express.best'))||0
    const old=JSON.parse(localStorage.getItem('express.options')||'{}')
    for(const id of controls)if(Number.isFinite(old[id]))settings[id]=clamp(old[id],+$(id).min,+$(id).max)
    if(options.includes(old.weather))settings.weather=old.weather
    if(['High','Auto','Ultra','Eco'].includes(old.quality))settings.quality=old.quality
    if([0,1,2,3].includes(old.cam))settings.cam=old.cam
  }catch{}
  function save(){
    try{if(!qa){localStorage.setItem('express.options',JSON.stringify(settings));localStorage.setItem('express.best',Math.floor(best))}}catch{}
  }
  function text(el,t){if(el.textContent!==t)el.textContent=t}
  function message(t,time=1.28){notice=t;until=p.time+time}
  function cue(k,t,guide=false){
    if(mobile&&k==='W'){t='HOLD GAS TO MERGE';guide=true}
    if(mobile)k=''
    const html=(k?'<kbd>'+k+'</kbd>':'')+t
    if(action.innerHTML!==html)action.innerHTML=html
    action.classList.toggle('guide',guide)
    action.hidden=hidden||paused
  }
  function state(){
    const home=mode==='home',drive=mode==='drive'
    ui.className=home?'home':''
    ui.dataset.mode=mode
    touch.clear();drag=null
    $('menu').hidden=$('brand').hidden=$('best').hidden=!home||paused
    ui.hidden=false;$('load').hidden=true
    $('best').querySelector('strong').textContent=fmt(best)
    $('hud').hidden=!drive||paused||hidden
    $('panel').hidden=!paused
    $('top').hidden=hidden&&!paused
    $('touch').hidden=!mobile||home||paused||hidden
    $('changeCam').hidden=!mobile||paused||!(drive||mode==='seat')
    action.hidden=paused||home||hidden||drive
    help.hidden=mobile||paused||hidden
    if(home)help.innerHTML='<span><kbd>WASD</kbd> Move</span><span><kbd>F</kbd> Enter car</span><span><kbd>E</kbd> Start engine</span><span><kbd>ESC</kbd> Options</span>'
    if(mode==='walk')help.innerHTML='<span><kbd>WASD</kbd> Walk</span><span><kbd>Shift</kbd> Run</span><span>Drag to look</span>'
    if(mode==='seat')help.innerHTML='<span><kbd>F</kbd> Get out</span><span><kbd>C</kbd> Camera</span>'
    if(drive)help.innerHTML='<span><kbd>Space</kbd> Drift</span><span><kbd>Shift</kbd> N₂O</span><span><kbd>C</kbd> Camera</span><span><kbd>B</kbd> Rear</span>'
    $('resume').textContent=home?'BACK':'RESUME'
    $('restart').textContent=home?'RESET SETTINGS':'RESTART'
  }
  function updateSettings(){
    $('weather').querySelector('b').textContent=name(settings.weather)
    $('weather').querySelector('span').textContent=({night:'☾',midday:'☀',storm:'ϟ',overcast:'☁',auto:'↻'})[settings.weather]||'◒'
    $('preset').value=settings.weather;$('quality').value=settings.quality;$('camera').selectedIndex=settings.cam
    for(const k of controls)$(k).value=settings[k]
    $('sound').classList.toggle('muted',muted||settings.volume===0)
    audio.setVolume(muted?0:settings.volume)
    g.cut()
    save()
  }
  function park(){
    if(mode==='drive')save()
    paused=hidden=false;mode='walk'
    held.clear();person.reset();reset()
    Object.assign(p,{s:-60,x:14,engineOff:true,lights:false,launching:true,rpm:0})
    dist=person.update(0,keys,false);traffic.reset();traffic.step(1/120,p,settings.density)
    score=drift=radars=until=yaw=angle=tilt=0;streak=1;nextGate=38;prev=0
    switchMode(false);audio.pause(false);audio.start().then(ok=>{if(!ok)$('sound').classList.add('muted')})
    state()
  }
  function seat(){
    if(mode==='walk'&&dist<=3.75){
      held.clear();mode='seat';p.eye=null;g.cut();state()
    }else if(mode==='seat'){
      mode='walk';person.update(0,keys,false);g.cut();state()
    }
  }
  function ignite(){
    if(mode!=='seat')return
    p.engineOff=false;p.lights=true;p.rpm=1460;g.cut();mode='drive'
    held.clear();state()
  }
  function act(){
    if(mode==='home')park()
    else if(mode==='seat')ignite()
    else if(mode==='walk')seat()
  }
  function pause(){
    held.clear();drag=null;paused=!paused;prev=0
    audio.pause(paused);state();save()
  }
  function mute(){
    muted=!muted;updateSettings()
    if(!muted&&!paused)audio.start()
  }
  function camera(){settings.cam=(settings.cam+1)%4;updateSettings()}
  function fullscreen(){
    if(window.chrome?.webview)post('fullscreen-toggle')
    else if(document.fullscreenElement)document.exitFullscreen().catch(()=>{})
    else document.documentElement.requestFullscreen?.().catch(()=>{})
  }
  for(const key of options)$('preset').add(new Option(name(key),key))
  $('options').onclick=$('resume').onclick=$('close').onclick=pause
  $('sound').onclick=mute;$('full').onclick=fullscreen
  $('changeCam').onclick=camera
  $('leaveCar').onclick=seat
  $('restart').onclick=()=>{
    if(mode!=='home'){park();return}
    Object.assign(settings,{weather:'night',cam:0,shake:.62,exposure:1.04,density:.74,quality:'Auto',blur:.62,volume:.72})
    muted=false;updateSettings();budget.reset(true);resize(1);pause()
  }
  action.onclick=play.onclick=act
  $('weather').onclick=()=>{settings.weather=options[(options.indexOf(settings.weather)+1)%options.length];updateSettings()}
  $('preset').onchange=e=>{settings.weather=e.target.value;updateSettings()}
  $('quality').onchange=e=>{settings.quality=e.target.value;budget.reset(true);resize(1);updateSettings()}
  $('camera').onchange=e=>{settings.cam=e.target.selectedIndex;updateSettings()}
  for(const k of controls)$(k).oninput=e=>{settings[k]=Number(e.target.value);if(k==='volume')muted=false;updateSettings()}
  addEventListener('resize',()=>resize())
  addEventListener('keydown',e=>{
    const k=e.code
    if(k==='Escape'&&!e.repeat){pause();return}
    if(paused||e.altKey||e.metaKey||e.ctrlKey)return
    if(!/^(Key[ACBFELHWRMSD]|Arrow.*|Space|Shift.*|Enter)$/.test(k))return
    e.preventDefault()
    if(e.repeat)return
    held.add(k)
    if(k==='KeyM')mute()
    if(k==='Enter')act()
    if(mode==='home')return
    if(k==='KeyR')park()
    if(k==='KeyF')seat()
    if(k==='KeyE')ignite()
    if(k==='KeyC'&&mode!=='walk')camera()
    if(k==='KeyL'&&mode==='drive')p.lights=!p.lights
    if(k==='KeyH'){hidden=!hidden;state()}
  })
  addEventListener('keyup',e=>held.delete(e.code))
  function lostFocus(){
    held.clear();drag=null
    if(mode!=='home'&&!paused&&!qa)pause()
  }
  addEventListener('blur',lostFocus)
  document.addEventListener('visibilitychange',()=>{if(document.hidden)lostFocus()})
  const game=$('game')
  game.onpointerdown=e=>{
    if(mode==='home'||paused||drag)return
    game.setPointerCapture(e.pointerId);drag={x:e.clientX,y:e.clientY,id:e.pointerId}
  }
  game.onpointermove=e=>{
    if(!drag||e.pointerId!==drag.id)return
    const dx=e.clientX-drag.x,dy=e.clientY-drag.y
    drag.x=e.clientX;drag.y=e.clientY
    if(mode==='walk')person.look(dx,dy)
    else{yaw+=dx*.005;tilt=clamp(tilt+dy*.002,-.24,.67)}
  }
  game.onlostpointercapture=game.onpointerup=game.onpointercancel=e=>{if(drag?.id===e.pointerId)drag=null}
  function inputs(dt){
    const h=k=>+(held.has(k)||touch.down.has(k)),gamepad=pad()
    const val=i=>gamepad?.buttons[i]?.value||0
    const sx=gamepad?.axes[0]||0
    const left=h('KeyA')||h('ArrowLeft'),right=h('KeyD')||h('ArrowRight')
    keys.analog=Math.abs(sx)>.11;keys.steer=keys.analog?sx:right-left
    keys.throttle=h('KeyW')||h('ArrowUp')||Number(touch.down.has('ShiftLeft'))||val(7)
    keys.brake=h('KeyS')||h('ArrowDown')||val(6)
    keys.nitro=h('ShiftLeft')||h('ShiftRight')||val(0)
    keys.hand=h('Space')||val(1)
    if(val(2)&&!padF)seat()
    if(val(3)&&!padE)ignite()
    padF=!!val(2);padE=!!val(3)
    if(!drag){yaw=follow(yaw,0,5,dt);tilt=follow(tilt,0,6,dt)}
    angle=follow(angle,yaw,15,dt)
    p.orbitPitch=tilt
    switchMode(false,!!h('KeyB')||!!val(5),angle)
    if(mode==='walk'){
      if(gamepad)person.look((gamepad.axes[2]||0)*dt*990,(gamepad.axes[3]||0)*dt*810)
      dist=person.update(dt,keys,keys.nitro)
      if(dist<=3.75)cue('F','ENTER MUSTANG')
      else cue('',(mobile?'HOLD WALK   ·   ':'WALK TO THE MUSTANG   ·   ')+Math.ceil(dist)+' M',true)
    }else if(mode==='seat')cue('E','START ENGINE')
  }


  function drive(dt){
    const passes=p.passes,hits=p.hits,events=p.wrecks,s=p.s
    move(dt)
    const kmh=Math.round(3.6*p.speed)
    const area=zone(Math.floor(p.s/48))
    const combo=clamp(1+Math.floor(p.streak/3),1,5)
    if(p.launching){
      if(p.speed<.35)cue('W','ACCELERATE TO MERGE')
      else cue('',mobile?'MERGING   /   HOLD GAS':'MERGING   /   HOLD THROTTLE',true)
    }else{
      action.hidden=true
      score+=Math.max(0,p.s-s)*.36
      if(p.hits>hits)message('CONTACT',.47)
      if(p.passes>passes){
        const points=100*combo*(p.passes-passes)
        message('OVERTAKE   +'+points);score+=points
      }
      if(p.wrecks>events){
        const points=1000*(p.wrecks-events)
        message('TAKEDOWN   +'+fmt(points),1.83);score+=points
      }
      const sliding=p.slip>.26&&Math.abs(p.yaw)>.128&&kmh>39
      if(sliding){
        drift+=dt*kmh*p.slip*combo
      }else if(drift>0){
        if(drift>15){score+=drift;message('DRIFT   +'+fmt(drift))}drift=0
      }
      while(p.s>=nextGate){
        if(kmh>=145){const bonus=kmh*3;score+=bonus;radars++;message('SPEED TRAP   '+kmh+' KM/H   +'+bonus,1.82)}
        else if(kmh>25)message('SPEED TRAP   '+kmh+' / 145 KM/H',1.05)
        nextGate+=nextGate%3072===38?1152:nextGate%3072===1190||nextGate%3072===1766?576:768
      }
      if(score>best){best=score;if(Math.floor(s/300)<Math.floor(p.s/300))save()}
    }
    if(hidden)return
    help.hidden=p.speed>12||mobile||innerWidth/innerHeight<1.45
    text($('place'),p.launching?'West parking':area.name)
    text($('score'),fmt(score));text($('multi'),combo>1?' ×'+combo:'')
    text($('stats'),(Math.max(0,p.s)/1000).toFixed(2)+' KM   /   '+p.wrecks+' TAKEDOWNS   /   '+radars+' TRAPS')
    text($('notice'),drift>=15?'DRIFT  +'+fmt(drift):p.time<until?notice:'')
    text($('radar'),!p.launching&&nextGate-p.s<250?'◉  SPEED TRAP   ·   '+Math.ceil(nextGate-p.s)+' M   /   145 KM/H':'')
    const str=kmh+'<span><i>'+p.gear+'</i>KM/H</span>'
    if(speed.innerHTML!==str)speed.innerHTML=str
    $('rpm').firstChild.style.transform='scaleX('+clamp(p.rpm/9250)+')'
    $('bar').firstChild.style.transform='scaleX('+p.nitro+')'
  }
  let valid=true
  function frame(now){
    const dt=prev?Math.min(.1,(now-prev)/1000):1/60
    prev=now
    if(paused)return
    count++;elapsed+=dt
    if(elapsed>=.55){fps=Math.round(count/elapsed);elapsed=count=0;text($('fps'),mode==='home'?'':fps+' FPS')}
    if(mode==='home'){
      p.time+=dt;paint(dt)
    }else{
      inputs(dt)
      if(mode==='drive')drive(dt)
      else move(dt)
    }
    if(settings.quality==='Auto'&&mode!=='home'){
      const change=budget.sample(dt)
      if(change)resize(change)
    }
  }
  function loop(t){
    if(!valid)return
    if(t-spent>=(mode==='home'?32:15.9)){
      const rate=mode==='home'?1000/30:1000/60
      spent=Math.max(t-rate*.3,Math.min(t,spent+rate))
      frame(t)
    }
    requestAnimationFrame(loop)
  }
  updateSettings();resize(1);paint(1/60);state();post('ready')
  if(!qa)requestAnimationFrame(loop)
  return {frame,park,seat,ignite,drive,act,mode:()=>mode,score:()=>score,dist:()=>dist,stop:()=>{valid=false}}
}


