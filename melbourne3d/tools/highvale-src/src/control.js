import * as T from 'three'
import {configureDrive,resetDrive,shiftDrive,stepDrive} from './drive.js'
import {drivingView} from './drivingView.js'
import {stepRotorHeat} from './rotorHeat.js'
import {driftScore,placement} from './drivingRules.js'
import {PI,sin,cos,abs,hypot,max,min,clamp,drift,angle,city} from './atlas.js'

export function controller({world:W,bmw,traffic,camera,audio,settings,notice}){
 const walk={x:10.75,z:1103.8,yaw:Math.atan2(-5.25,3.8),pitch:-.14,speed:0,bob:0}
 const car={x:16,z:1100,yaw:PI/2,speed:0,type:bmw.type,name:bmw.name,engine:false,racingLine:false,indicator:0}
 configureDrive(car,bmw.spec)
 resetDrive(car)
 const cam=drivingView(W,camera,car,bmw)
 const points=driftScore(notice),space=placement(W,traffic,car)
 const keys=new Set(),position=new T.Vector3()
 const down=(a,b)=>keys.has(a)||keys.has(b)
 const distance=()=>hypot(car.x-walk.x,car.z-walk.z)
 let lastWeather=null,driving=false,lights=null,lastImpact=-2,waiting=null
 let pad=null,buttons=0,padsAvailable=true
 const pressed=i=>!!(buttons&(1<<i))
 const axis=i=>{
   const v=pad?.axes[i]||0
   if(!Number.isFinite(v))return 0
   if(i>1)return abs(v)>.15?clamp(v,-1,1):0
   return Math.sign(v)*clamp((abs(v)-.09)/.91)
 }
 const rear=()=>driving&&(keys.has('KeyB')||pressed(2))
 const inside=()=>driving&&cam.id==='cockpit'&&!rear()
 function clear(x,z){
   if(W.blocked(x,z,.307)||traffic.blocked(x,z,.307))return false
   const a=x-car.x,b=z-car.z,s=sin(car.yaw),c=cos(car.yaw)
   return abs(a*c-b*s)>=car.width*.5+.305||abs(a*s+b*c)>=car.length*.5+.305
 }
 function target(){
   if(driving)return null
   const own=distance(),v=traffic.near?.(walk.x,walk.z)
   if(v){
     const d=hypot(walk.x-v.x,walk.z-v.z)
     if(d<=4.05&&(d<own||v.hailed)&&accessible(v,d))return {name:v.name,own:false,distance:d,vehicle:v}
   }
   return own<=4.05&&accessible(car,own)?{name:car.name,own:true,distance:own}:null
 }
 function accessible(v,d){
   // Prevent boarding a parked car from behind a wall.
   for(let i=.35;i<d-.45;i+=.35){
     if(W.blocked(walk.x+(v.x-walk.x)*i/d,walk.z+(v.z-walk.z)*i/d,.09,.85))return false
   }
   return true
 }
 function placeWalker(x,z){
   if(!clear(x,z)||abs(W.floor(x,z)-W.floor(car.x,car.z))>.85)return false
   Object.assign(walk,{x,z,yaw:Math.atan2(x-car.x,z-car.z),pitch:-.235,speed:0,bob:0})
   return true
 }
 function dismount(){
   const side=car.width*.5+.73,end=car.length*.5+.77
   const c=cos(car.yaw),s=sin(car.yaw)
   for(const [a,b] of [[-side,.12],[side,.12],[-side,1.14],[side,1.14],[0,end],[0,-end]]){
     if(placeWalker(car.x+a*c+b*s,car.z-a*s+b*c))return true
   }
   return false
 }
 function halt(engine){
   car.engine=engine;car.speed=0;car.indicator=0
   resetDrive(car);lights=null;lastImpact=-2
 }
 function seat(){
   if(!driving){
     const option=target()
     if(!option){notice('Move closer to a parked car or press G to stop traffic');return}
     if(!option.own){
       const v=option.vehicle
       if(traffic.take(v)===false){notice('That car is moving. Press G to stop it.');return}
       traffic.park({x:car.x,z:car.z,yaw:car.yaw,type:bmw.type,paint:bmw.paint,nitro:car.nitro,rotors:car.rotors})
       bmw.select(v.type,v.paint)
       Object.assign(car,{x:v.x,z:v.z,yaw:v.yaw,type:bmw.type,name:bmw.name,nitro:v.nitro??1,rotors:v.rotors})
       configureDrive(car,bmw.spec)
       if(waiting===v)waiting=null
     }
     driving=true;audio.cue('enter')
     notice(car.name+'   ·   E to start')
   }else{
     if(abs(car.speed)>1.8){notice('Stop the car before getting out');return}
     if(!dismount()){notice('No room to get out here');return}
     points.finish();driving=false;audio.cue('exit')
   }
   halt(false);cam.reset();keys.clear()
 }
 function ignition(){
   if(!driving||car.starting>0)return
   if(car.engine){
     if(abs(car.speed)>1.8){notice('Stop the car first');return}
     points.finish();halt(false);audio.cue('stop')
   }else{
     car.starting=.48;audio.cue('start')
   }
 }
 // Before first entry the departure bay can exchange places with a display
 // car. Reuse the actual lot object so no vehicle is duplicated or lost.
 function chooseCar(type){
   if(driving||car.engine||car.x!==16||car.z!==1100)return false
   if(type!==car.type){
     const slot=traffic.all.find(v=>v.lot&&v.parked&&v.type===type)
     if(!slot)return false
     const old={type:car.type,name:car.name,paint:bmw.paint,nitro:car.nitro,rotors:car.rotors}
     bmw.select(type,slot.paint)
     Object.assign(car,{type,name:bmw.name,nitro:slot.nitro??1,rotors:slot.rotors})
     Object.assign(slot,old)
     configureDrive(car,bmw.spec)
   }
   halt(false);driving=true;cam.reset();keys.clear()
   audio.cue('enter')
   ignition()
   return true
 }
 function hail(){
   const {x,z}=driving?car:walk
   const v=traffic.hail?.(x,z)
   if(!v){notice('No moving traffic close by');return}
   waiting=v
   notice(v.name+'   ·   Stopping nearby')
 }
 function locate(){
   walk.yaw=Math.atan2(walk.x-car.x,walk.z-car.z)
   walk.pitch=-Math.atan2(.87,max(2,distance()))
   notice(car.name+'   ·   '+Math.round(distance())+' m ahead')
 }
 function recover(){
   const p=space.recover()
   if(!p){notice('Road occupied. Try again in a moment.');return}
   const running=car.engine
   points.finish();Object.assign(car,p);halt(running);cam.reset()
   notice('Back on the road')
 }
 function key(code,held){
   if(!held){keys.delete(code);return}
   if(keys.has(code))return
   keys.add(code)
   if(code==='KeyF')return seat()
   if(code==='KeyG'&&!driving)return hail()
   if(code==='KeyR')return driving?recover():locate()
   if(!driving)return
   switch(code){
     case 'KeyC':notice(cam.cycle());break
     case 'KeyJ':notice(cam.cycle(true));break
     case 'KeyZ':car.racingLine=!car.racingLine;notice(car.racingLine?'Driving line on   ·   M to set a route':'Driving line off');break
     case 'KeyI':ignition();break
     case 'KeyE':case 'KeyQ':
       if(!car.engine){if(code==='KeyE')ignition();break}
       if(car.automatic){car.automatic=false;notice('Manual gearbox   ·   Q / E')}
       shiftDrive(car,code==='KeyE'?1:-1);break
     case 'KeyG':case 'KeyV':car.automatic=!car.automatic;notice(car.automatic?'Automatic gearbox':'Manual gearbox   ·   Q / E');break
     case 'Comma':case 'Period':{
       const side=code==='Comma'?-1:1
       car.indicator=car.indicator===side?0:side
       notice(!car.indicator?'Indicators off':side<0?'Left indicator':'Right indicator')
       break
     }
     case 'KeyL':lights=!(lights??car.lights);break
     case 'KeyT':car.assists=!car.assists;notice(car.assists?'Steering assist on':'Steering assist off');break
     case 'KeyK':audio.cue('horn');break
     case 'KeyW':case 'ArrowUp':if(!car.engine&&!car.starting)notice('Press E to start the engine');break
   }
 }
 function jump(index){
   if(!Number.isInteger(index))return false
   const p=space.arrival(index)
   if(!p){notice('No clear road. Try again in a moment.');return false}
   points.finish();Object.assign(car,p)
   driving=index!==0
   halt(driving);cam.reset();keys.clear()
   if(!driving){
     if(placeWalker(car.x-5.25,car.z+3.8))walk.pitch=-.14
     else if(!dismount()){driving=true;notice('No room to step outside')}
   }
   return true
 }
 function look(dx,dy,t){
   if(!Number.isFinite(dx+dy))return
   const k=.00162*(settings.sensitivity??1)
   if(driving)cam.look(k*dx,k*dy,t)
   else{
     walk.yaw=angle(0,walk.yaw-dx*k)
     walk.pitch=clamp(walk.pitch-dy*k,-.79,1.19)
   }
 }
 function samplePad(dt,t){
   if(!padsAvailable)return
   try{
     const devices=globalThis.navigator?.getGamepads?.()
     pad=null
     if(devices)for(const p of devices)if(p&&p.connected!==false&&p.mapping==='standard'){pad=p;break}
   }
   catch{padsAvailable=false;pad=null;buttons=0;return}
   const prev=buttons
   buttons=0
   if(!pad||pad.mapping!=='standard'){pad=null;return}
   for(let i=0;i<pad.buttons.length;i++)if(pad.buttons[i].pressed)buttons|=1<<i
   const edges=buttons&~prev
   if(edges)for(const [i,code] of [[1,'KeyF'],[3,'KeyC'],[4,'KeyQ'],[5,'KeyE'],[8,'KeyR'],[9,'KeyT'],[11,'KeyK'],[12,driving?'KeyL':'KeyG'],[13,'KeyI'],[14,'KeyZ'],[15,'KeyG']]){
     if((edges&(1<<i))&&!keys.has(code)){key(code,true);key(code,false)}
   }
   const x=axis(2),y=axis(3)
   if(x||y)look(x*1640*dt,y*895*dt,t)
 }
 function walkStep(dt){
   const f=clamp(+down('KeyW','ArrowUp')-down('KeyS','ArrowDown')-axis(1),-1,1)
   const s=clamp(+down('KeyD','ArrowRight')-down('KeyA','ArrowLeft')+axis(0),-1,1)
   const norm=hypot(s,f),speed=down('ShiftLeft','ShiftRight')||pressed(10)?5.64:2.45
   walk.speed=drift(walk.speed,min(1,norm)*speed,15,dt)
   if(!norm)return
   const stride=dt*walk.speed/norm,x=walk.x,z=walk.z
   const xx=x+(s*cos(walk.yaw)-f*sin(walk.yaw))*stride,zz=z-(s*sin(walk.yaw)+f*cos(walk.yaw))*stride
   if(clear(xx,z)&&abs(W.floor(xx,z)-W.floor(x,z))<.4)walk.x=xx
   if(clear(walk.x,zz)&&abs(W.floor(walk.x,zz)-W.floor(walk.x,z))<.4)walk.z=zz
   if(walk.x===x&&walk.z===z)walk.speed=0
   walk.bob+=hypot(walk.x-x,walk.z-z)*5.6
 }
 function slope(){
   const {x,z,yaw,base,zAxles}=car,s=sin(yaw),c=cos(yaw),[a,b]=zAxles
   return Math.atan2(W.floor(x+s*a,z+c*a)-W.floor(x+s*b,z+c*b),base)
 }
 function drive(dt,time){
   if(car.starting>0){
     car.starting=max(0,car.starting-dt)
     car.rpm=car.tune.idle*.47*(1-car.starting/.48)
     if(!car.starting){car.engine=true;car.rpm=car.tune.idle;lights??=true}
   }
   if(!car.engine)return
   const hand=keys.has('Space')||pressed(0)
   const back=max(+down('KeyS','ArrowDown'),pad?.buttons[6]?.value||0)
   const nitro=down('ShiftLeft','ShiftRight')||pressed(10)
   const gas=max(+down('KeyW','ArrowUp'),pad?.buttons[7]?.value||0,+(nitro&&!back&&!hand))
   const turn=+down('KeyA','ArrowLeft')-down('KeyD','ArrowRight')
   const stick=axis(0)
   const analog=!!(pad&&!turn&&(stick||pressed(10)||pad.buttons[6]?.value>.02||pad.buttons[7]?.value>.02))
   const before=car.speed
   stepDrive(car,dt,turn||-stick,gas,back,hand,W.land(car.x,car.z),lastWeather?.wet??0,nitro,slope(),analog)
   stepRotorHeat(car,dt,before,lastWeather?.rain)
   move(dt,time);points.step(dt,car)
 }
 function move(dt,time){
   const u=abs(car.speed)
   const yaw=angle(0,car.yaw+car.yawRate*dt*clamp(u*3))
   const vx=-sin(yaw-car.slip)*car.speed,vz=-cos(yaw-car.slip)*car.speed
   const X=car.x+vx*dt,Z=car.z+vz*dt
   if(space.free(X,Z,yaw)){
     car.x=X;car.z=Z;car.yaw=yaw
   }else if(traffic.impact&&u>.7&&space.free(X,Z,yaw,true)&&hitTraffic(X,Z,yaw,vx,vz,time)){
     if(space.free(X,Z,yaw)){car.x=X;car.z=Z;car.yaw=yaw}
   }else if(space.free(X,Z,car.yaw)){
     car.x=X;car.z=Z
   }else{
     if(u>3&&time-lastImpact>.6){
       audio.cue('bump');lastImpact=time;cam.impact(u/30);points.finish(true)
     }
     car.speed=u>6?-car.speed*.078:0
     car.slip=car.yawRate=car.nitroActive=0;car.drifting=car.boosting=false
   }
 }
 function hitTraffic(x,z,yaw,vx,vz,time){
   const hit=traffic.impact(x,z,yaw,vx,vz,car.width*.5,(car.length-car.width)*.5)
   if(!hit)return false
   if(hit.impulse>.1&&time-lastImpact>.18){
     const side=hit.nx*cos(yaw)-hit.nz*sin(yaw)
     const kick=clamp(hit.impulse/18)
     car.speed*=1-.27*kick
     car.yawRate+=side*kick*.57*Math.sign(car.speed)
     cam.impact(kick);lastImpact=time
     if(hit.speed>2)audio.cue('bump')
     if(hit.speed>5)points.finish(true)
   }
   return true
 }
 function tick(dt,t){
   samplePad(dt,t)
   for(let elapsed=0;elapsed<dt-1e-10;elapsed+=1/120){
     const h=dt-elapsed>=1/120-1e-10?1/120:dt-elapsed
     if(driving)drive(h,t);else walkStep(h)
     if(!car.engine)stepRotorHeat(car,h,car.speed,lastWeather?.rain)
   }
 }
 function pose(dt,time,sky,intro=false){
   const {x,z,yaw,speed}=car
   const y=W.floor(x,z),incline=slope()
   const half=car.track[1],c=cos(yaw)*half,s=sin(yaw)*half
   const lean=Math.atan2(W.floor(x+c,z-s)-W.floor(x-c,z+s),2*half)
   if(lastWeather&&lastWeather!==sky)lights=null
   lastWeather=sky
   car.inside=inside();car.lights=lights??(car.engine&&(sky.night>.15||sky.rain>0||sky.density>.004))
   bmw.root.position.set(x,y+.003,z)
   bmw.root.rotation.set(incline,yaw,lean,'YXZ')
   Object.assign(car,{time,reverse:car.gear<0,night:sky.night,distance:driving?5.8:distance(),horn:driving&&(keys.has('KeyK')||pressed(11))})
   bmw.update(dt,car)
   const who=driving?car:walk
   position.set(who.x,W.floor(who.x,who.z),who.z)
   let lens=62
   if(intro){
     camera.position.set(x-6.31,y+1.32,z+5.17)
     camera.lookAt(x-.99,y+.98,z-2.08);lens=37
   }else if(!driving){
     const lift=.021*sin(walk.bob)*clamp(walk.speed/1.87)
     camera.position.copy(position);camera.position.y+=1.623+lift
     camera.rotation.set(walk.pitch,walk.yaw,0,'YXZ')
     lens=51.6
   }else lens=cam.update(dt,time,rear(),incline)
   const near=car.inside?.041:.155
   if(camera.fov!==lens||camera.near!==near){camera.near=near;camera.fov=lens;camera.updateProjectionMatrix()}
   camera.updateMatrixWorld(true)
   const surf=W.land(who.x,who.z)
   audio.update(dt,{...car,speed:who.speed,driving,grass:surf==='grass',gravel:surf==='gravel',city:city(who.x,who.z),wind:sky.wind,rain:sky.rain})
 }
 return {walk,car,keys,position,distance,target,tick,pose,jump,look,key,chooseCar,wheel:cam.wheel,score:points.score,
   get driving(){return driving},get inside(){return inside()},get view(){return cam.id},
   get hailed(){return waiting?.hailed?waiting:null}}
}
