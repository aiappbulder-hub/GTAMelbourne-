// Highvale uses metres, seconds, forward -Z and positive yaw to the left.
// UltraDrive tuning, resolved on a road surface with two contact axles.
import {abs,max,min,clamp,drift,sin,cos,PI,mix,smooth} from './atlas.js'
import {tuning} from './drivingProfiles.js'
import {configureTyres,resetTyres,tyreForces} from './drivingTyres.js'
const deg=PI/180,G=9.81
const approach=(a,b,rate,h)=>a+clamp(b-a,-rate*h,rate*h)
const shared={turbo:'strix',centenario:'veneno',katana:'veneno',rosso:'mclaren',m8:'raijin',
  skyline:'raijin',supra:'raijin',mustang:'gtr'}
// Non-UltraDrive commuter vehicles use the same controls with appropriate gearing.
const commuter={
  delivery:[4030,162,380],suv:[2010,206,320],mpv:[1730,189,245],escalade:[2650,233,625],
  altezza:[1350,224,245],zhiguli:[1080,164,125]
}
function profile(id){
  if(tuning[id])return tuning[id]
  if(shared[id])return tuning[shared[id]]
  const commuterId=id?.startsWith('zhiguli')?'zhiguli':id
  const spec=commuter[commuterId]
  if(!spec)return tuning.strix
  const [mass,top,nm]=spec,src=tuning.raijin
  return {...src,mass,top,forwardLimit:(top-18)/3.6,accel:1.3+nm/550,boost:2+nm/160,
    turnG:id==='delivery'?1.15:1.63,grip:1.08,drag:id==='delivery'?2.8:.84,
    torque:src.torque.map(([rpm,n])=>[rpm,n*nm/660])}
}
export function configureDrive(c,spec={}){
  c.model=spec.name||'turbo'
  c.tune=profile(c.model)
  c.width=spec.w||2.04;c.length=spec.l||4.56;c.height=spec.h||1.31
  c.zAxles=spec.z||[-1.26,1.19];c.track=spec.track||[.795,.806]
  c.base=abs(c.zAxles[1]-c.zAxles[0])
  c.radius=spec.radius?.[1]||spec.r||.359
  configureTyres(c,spec,tuning[c.model]?c.model:shared[c.model])
  // Garage launch target: 14 / accel is the UltraDrive 0–100 time.
  // Compensate for pedal rise, clutch travel, mean rolling and aero losses.
  const t=c.tune,goal=100/3.6,meanArcade=t.accel*(1-goal*.5/t.forwardLimit)
  const losses=.012*G+1.225*goal*goal*t.drag/(6*t.mass)
  c.wheelLimit=goal/(14/t.accel-.1-.55*t.shift)-meanArcade+losses
}
export function resetDrive(c){
  if(!c.tune)configureDrive(c)
  resetTyres(c)
  Object.assign(c,{input:0,gas:0,throttleInput:0,brakeInput:0,pedal:0,brakeLoad:0,handbrake:false,
    steer:0,braking:false,rpm:c.engine===false?0:c.tune.idle,gear:1,shift:0,
    slip:0,yawRate:0,drifting:false,driftDir:0,slideTime:0,flip:0,closed:0,grip:1,
    nitro:c.nitro??1,nitroActive:0,boosting:false,lateralG:0,longitudinalG:0,
    reverseTimer:0,automatic:c.automatic??true,assists:c.assists??true,starting:0,
    launch:'off',needle:0,sweep:1,grade:'',launchTime:0,releaseHand:false,
    horn:false,gradeAngle:0,heat:0,push:0})
}
export function shiftDrive(c,dir){
  if(c.automatic||c.shift>0||!c.engine)return false
  const next=c.gear+dir
  if(next<1||next>c.tune.ratios.length)return false
  const future=abs(c.speed)*30/(PI*c.radius)*c.tune.final*c.tune.ratios[next-1]
  if(future>c.tune.limit)return false
  c.gear=next;c.shift=1
  return true
}
function transmission(c,h){
  const t=c.tune
  c.shift=max(0,c.shift-h/t.shift)
  if(c.shift<1e-9)c.shift=0
  if(!c.shift){
    const request=c.gear>0?c.speed<.35&&c.brakeInput>.1&&c.throttleInput<.05:
      c.speed>-.6&&c.throttleInput>.1&&c.brakeInput<.05
    c.reverseTimer=request?c.reverseTimer+h:0
    if(c.reverseTimer>(c.gear>0?.3:.18)){
      c.gear=c.gear>0?-1:1;c.reverseTimer=0;c.shift=1
    }
  }
  c.gas=c.gear>0?c.throttleInput:c.brakeInput
  c.pedal=c.gear>0?c.brakeInput:c.throttleInput
  if(!c.automatic||c.gear<1||c.shift)return
  const shaft=abs(c.speed)*30/(PI*c.radius)*t.final
  const rev=min(c.rpm,shaft*t.ratios[c.gear-1]*1.06+200)
  const up=c.gas<.05?t.up:mix(3600,t.up,clamp(c.gas*1.25))
  const down=c.gas<.05?3300:mix(t.down,t.kick,clamp((c.gas-.6)/.4))
  if(c.gear<t.ratios.length&&rev>up&&c.speed>1){c.gear++;c.shift=1}
  else if(c.gear>1&&rev<down&&shaft*t.ratios[c.gear-2]<t.up*.93){c.gear--;c.shift=1}
}
function engine(c,h,u){
  const t=c.tune,reverse=c.gear<0
  const ratio=(reverse?t.reverse:t.ratios[c.gear-1])*t.final
  const shaft=u*ratio*30/(PI*c.radius)
  const launchRpm=c.launch==='timing'?2600+4800*c.needle:c.launch==='armed'?3800:0
  const coupling=clamp(1-shaft/5000)
  const rev=launchRpm||max(t.idle,shaft+(c.push?5200:3300)*coupling*c.gas)
  c.rpm=drift(c.rpm,clamp(rev,t.idle,t.limit),c.shift?22:13,h)
  const curve=t.torque
  let i=1
  while(i<curve.length-1&&curve[i][0]<c.rpm)i++
  const [a,lo]=curve[i-1],[b,hi]=curve[i]
  const torque=mix(lo,hi,clamp((c.rpm-a)/(b-a)))
  const thrust=torque*ratio*.9/(c.radius*t.mass)
  const clutch=clamp((.5-c.shift)*2.4)
  if(reverse)return -7*clamp((17-u)/5)*clutch
  // Match each garage car's launch performance, allowing torque to taper
  // naturally higher in the rev range. The native arcade force is separate.
  return min(c.wheelLimit,thrust)*clutch
}
function launch(c,h,hand,nitro){
  if(!hand)c.releaseHand=false
  const ready=abs(c.speed)<1&&c.gear>0&&c.pedal<.1&&c.gas>.5&&hand&&!c.releaseHand
  if(c.launch==='off'||c.launch==='blocked'){
    c.launch=ready?(c.nitro>=.999?'armed':'blocked'):'off'
  }else if(c.launch==='armed'){
    if(!ready)c.launch='off'
    else if(nitro){c.launch='timing';c.needle=0;c.sweep=1}
  }else if(c.launch==='timing'){
    if(c.gas<=.5||c.pedal>.1||c.gear<1)c.launch='off'
    else if(!hand||!nitro){
      const n=c.needle
      c.grade=n>=.7&&n<=.84?'rocket':n>=.62&&n<=.92?'good':n<.7?'bog':'spin'
      c.launch='launch';c.launchTime=0;c.releaseHand=hand
    }else{
      c.needle+=c.sweep*h/.75
      if(c.needle>=1){c.needle=2-c.needle;c.sweep=-1}
      else if(c.needle<=0){c.needle=-c.needle;c.sweep=1}
    }
  }else{
    c.launchTime+=h
    const miss=c.grade==='spin'||c.grade==='bog'
    if(c.launchTime>(miss?1.2:3.5)||c.speed>45||c.pedal>.1||c.gas<.3)c.launch='off'
  }
  c.push=c.launch==='launch'?(c.grade==='rocket'?5:c.grade==='good'?2:0)*clamp((45-c.speed)/10):0
}
function driftState(c,h,hand,u){
  const input=c.steeringCommand
  if(!c.drifting){
    if(hand&&c.speed>12&&(abs(input)>.15||abs(c.slip)>.1)){
      c.drifting=true;c.driftDir=Math.sign(abs(input)>.15?input:c.slip)
      c.slideTime=c.closed=c.flip=0;c.yawRate+=c.driftDir*c.tune.kickYaw
    }
  }else{
    c.slideTime+=h
    c.flip=-input*c.driftDir>.85&&c.gas>.5?c.flip+h:0
    if(c.flip>=.22){c.driftDir*=-1;c.slideTime=c.closed=c.flip=0}
    c.closed=!hand&&c.slideTime>.5&&abs(c.slip)<10*deg?c.closed+h:0
    if(u<6||c.speed<=0||c.closed>=.15){c.drifting=false;c.driftDir=0}
  }
  const hold=hand?1:max(0,input*c.driftDir)
  c.grip+=((c.drifting?.2+.4*(1-hold):1)-c.grip)*min(1,h*(c.drifting?25:3/.55))
}
function handling(c,h,u,hand,thrust){
  const t=c.tune,input=c.steeringCommand,forward=u*cos(c.slip)
  const path=(c.sideForce*cos(c.slip)+thrust*sin(c.slip))/max(u,1)
  let pathRate=path
  if(c.drifting){
    const into=max(0,input*c.driftDir),counter=max(0,-input*c.driftDir)
    const held=hand?1:into,drive=hand?1:c.gas*into
    const target=((mix(6*deg,t.drift,drive)*held+(t.maxDrift-t.drift)*into)*(1-counter)+(hand?8*deg:0))
    const g=mix(.4,mix(mix(.9,t.driftG,c.gas),t.maxDriftG,into),held*(1-counter))
    const curve=c.driftDir*g*G/max(10,u)
    pathRate+=curve
    c.yawRate+=h*(c.yawAccel+clamp(26*(c.driftDir*target-c.slip)+8*(curve-c.yawRate),-12,12))
  }else{
    const recovery=clamp((c.grip-.2)/.8)
    const assist=c.assists?clamp((forward-8)/12)*recovery:0
    const geometric=c.speed*Math.tan(c.steer)/c.base
    // Below full assist speed the tyre solver supplies most of the turn.
    // Demanding the full arcade G target here spins a coasting car as load
    // transfers off the rear axle. Blend in the extra yaw with the side force.
    const cornerG=mix(t.grip*.88,t.turnG,assist)
    const aim=input*min(forward*Math.tan(t.lock)/c.base,cornerG*G/max(1,forward))
    const torque=clamp((aim-c.yawRate)*t.yawGain,-6,6)
    const align=clamp(sin(c.slip)*4.5,-1.3*G/max(u,1),1.3*G/max(u,1))
    const dynamic=smooth(3,8,c.speed)
    const oversteer=c.assists?smooth(.06,.24,abs(c.slip))*recovery:0
    const restore=clamp((path-c.yawRate)*8-12*c.slip,-6,6)*oversteer
    c.yawRate+=h*mix((geometric-c.yawRate)*12,c.yawAccel+torque*assist+restore,dynamic)
    pathRate=mix(c.yawRate+c.slip*9,path+align*assist+c.slip*(1-recovery)/.35,dynamic)
  }
  c.slip=clamp(c.slip+h*(c.yawRate-pathRate),-1.2,1.2)
  c.lateralG=drift(c.lateralG,pathRate*c.speed/G,8,h)
}
function nitrous(c,h,held,onRoad){
  const speed=c.speed,t=c.tune
  const canBoost=onRoad&&c.gear>0&&!c.braking&&speed>=0&&speed<t.top/3.6&&c.gas>.05&&c.nitro>0
  c.boosting=canBoost&&(held&&c.launch==='off'||c.push>0)
  c.nitroActive=drift(c.nitroActive,+c.boosting,c.boosting?10:7,h)
  if(c.nitroActive<.001)c.nitroActive=0
  if(!c.boosting)return 0
  const burn=min(c.nitro,.22*h)
  c.nitro=max(0,c.nitro-burn)
  return t.boost*(burn/(.22*h))*clamp((t.top/3.6-speed*cos(c.slip))/15)
}
function recharge(c,h,held,acceleration){
  if(c.boosting||held||c.pedal>.1||c.gear<1||c.nitro>=1)return
  const kmh=c.speed*3.6
  const driftGain=c.drifting&&abs(c.slip)>=.1&&abs(c.slip)<=.95&&kmh>=30?1.4:0
  const driveGain=c.gas>.2&&acceleration>.35&&c.speed>0?c.gas*.85:0
  c.nitro=min(1,c.nitro+.07*h*max(driftGain,driveGain,.7*clamp((kmh-90)/75)))
}
export function stepDrive(c,h,turn,gas,back,hand,surface,wet,nitro=false,grade=0,analog=false){
  if(!(h>0)||c.engine===false)return
  const u=abs(c.speed),fast=clamp(u/38),rough=surface!=='road',t=c.tune
  const rise=4.6-1.8*fast,release=6.5-1.5*fast
  c.input=approach(c.input,turn,analog?9:!turn?release:turn*c.input<0?release+rise:rise,h)
  const target=analog?Math.sign(turn)*abs(turn)**1.6:turn
  c.steeringCommand=approach(c.steeringCommand,target,
    analog?9:!turn?release:turn*c.steeringCommand<0?release+rise:rise,h)
  c.throttleInput=approach(c.throttleInput,+gas,analog?12:gas?5:9,h)
  c.brakeInput=approach(c.brakeInput,+back,analog?14:12,h)
  transmission(c,h)
  launch(c,h,hand,nitro)
  hand=hand&&!c.releaseHand
  c.braking=!!(hand||c.pedal>.05)
  c.handbrake=!!hand;c.brakeLoad=hand?0:c.pedal
  driftState(c,h,hand,u)
  const power=engine(c,h,u)
  const air=.5*1.225*u*u/t.mass
  const rolling=surface==='gravel'?4:surface==='grass'?2.2:1
  const drag=air*t.drag+.012*G*rolling
  const coast=(c.gas<.05&&c.pedal<.05&&u>.3?1:0)*clamp(u/4)
  const surfaceLoss=rough&&surface!=='city'?(.38+.045*u)*clamp(u/5):0
  const slide=c.drifting?6*abs(sin(c.slip))+(hand?1.5:0):0
  const brake=c.pedal*t.brakeAssist*clamp(u/4)
  const extra=nitrous(c,h,nitro,!rough)
  const terminal=c.model==='gtr'?smooth(45,57,c.speed)*c.gas*(air*t.drag+.24+min(2.1,max(0,t.top/3.6-c.speed)*.21)):0
  const before=c.speed
  c.gradeAngle=grade
  const hill=-G*sin(grade)*(c.gas>0?1:clamp(u))
  const limiter=c.gear>0&&c.gear<t.ratios.length&&c.rpm>t.limit-1
  const driving=c.pedal<=.05&&(!hand||c.drifting)&&!limiter
  const tyres=tyreForces(c,h,surface,wet,air,driving?power*c.gas:0)
  const assist=c.gear>0?t.accel*c.gas*clamp(1-before*cos(c.slip)/t.forwardLimit):0
  const thrust=tyres+(driving?assist+extra+terminal+c.push:0)
  const speed=before+(thrust*cos(c.slip)-c.sideForce*sin(c.slip)+hill)*h
  const crossing=c.braking&&speed*before<=0
  c.speed=crossing?0:Math.sign(speed)*min(t.top/3.6,max(0,abs(speed)-(drag+coast+surfaceLoss+slide+brake)*h))
  const acceleration=(c.speed-before)/h
  c.longitudinalG=drift(c.longitudinalG,clamp(acceleration/G,-2,1.3),9,h)
  handling(c,h,u,hand,thrust)
  recharge(c,h,nitro,acceleration)
}

