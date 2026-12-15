import * as T from 'three'
import {PI,sin,cos,abs,max,min,clamp,smooth,drift,angle,mix} from './atlas.js'

// UltraDrive's three chase lenses. Highvale uses -Z forward.
const presets=[
 {id:'chase',label:'Chase',distance:5.8,height:1.85,look:.95,fovBoost:9,breathe:.6},
 {id:'chaseClose',label:'Close chase',distance:4.2,height:1.43,look:.8,fovBoost:10,breathe:.5},
 {id:'chaseFar',label:'Far chase',distance:9.5,height:2.7,look:1.1,fovBoost:10,breathe:1.2},
 {id:'cockpit',label:'Cockpit',fovBoost:7}
]
export function drivingView(world,camera,car,model){
 const aim=new T.Vector3(),up=new T.Vector3(),turn=new T.Quaternion(),forward=new T.Vector3()
 let distance,lift,armYaw,armY,armLength,aimX,aimY,aimZ,lag,yaw,clearance,rise,boost,shake,lens,zoom
 let mode=0,chaseMode=0,orbit=0,tilt=0,lastLook=-100,snap=true,backward=false
 function reset(){
   snap=true;orbit=tilt=zoom=shake=boost=0;lastLook=-100;backward=false
 }
 reset()
 function cycle(direct=false){
   if(mode!==3)chaseMode=mode
   mode=direct?(mode===3?chaseMode:3):(mode+1)%presets.length
   reset()
   return presets[mode].label
 }
 function look(dx,dy,t){
   if(backward||!Number.isFinite(dx+dy+t))return
   orbit=mode===3?clamp(orbit-dx,-1.38,1.38):angle(0,orbit-dx)
   tilt=clamp(tilt-dy,mode===3?-.47:-.9,mode===3?.56:.15)
   lastLook=t
 }
 function obstructed(distance,s,c,start,slope){
   const x=car.x+distance*s,z=car.z+distance*c
   const clearance=start+distance*slope-world.floor(x,z)
   return clearance<.27||world.blocked(x,z,.176,clearance)
 }
 // Sweep a 17.6 cm radius through the static world only. A car passing
 // behind the player must not yank the camera in towards the windscreen.
 function clearFraction(reach,s,c,start,slope){
   for(let n=.22;n<reach+.22;n+=.22){
     if(!obstructed(min(reach,n),s,c,start,slope))continue
     let lo=n-.22,hi=min(reach,n)
     for(let j=0;j<4;j++){
       const mid=(lo+hi)*.5
       if(obstructed(mid,s,c,start,slope))hi=mid
       else lo=mid
     }
     return max(0,lo-.1)/reach
   }
   return 1
 }
 function placeArm(dt,speed,offset){
   const start=model.root.position.y+offset,s=sin(armYaw),c=cos(armYaw)
   const slope=(armY-offset)/armLength
   let safe=clearFraction(armLength,s,c,start,slope),extra=0
   // UltraDrive road-camera-build: try looking over a low wall before
   // pulling in. Test the actual filtered arm so it cannot swing through it.
   if(safe<.9&&speed>10){
     const raised=min(1.2,.15*armLength)
     const better=clearFraction(armLength,s,c,start,slope+raised/armLength)
     if(better>safe+.15){safe=better;extra=raised}
   }
   rise=snap?extra:max(extra,drift(rise,0,8,dt))
   clearance=snap?safe:min(safe,drift(clearance,1,4,dt))
   const reach=armLength*clearance
   const high=max(0,1-reach/(car.length*.5+1))*1.95
   camera.position.set(car.x+reach*s,start+(armY+rise-offset)*clearance+high,car.z+reach*c)
   camera.position.y=max(camera.position.y,world.floor(camera.position.x,camera.position.z)+.27)
 }
 function followHeading(dt,rear,u,fast){
   // The signed motion axis in control.js is yaw - slip. Use the URP
   // velocity blend while manoeuvring and the web rig's damping at speed.
   const moving=clamp((car.speed-3)/21)
   const slip=clamp(-car.slip,-.9,.9)
   const weight=mix(.28*moving,.55*(1-.7*fast),smooth(3,24,car.speed))
   const heading=car.yaw+slip*weight+(rear?PI:0)
   const rate=rear?22:mix(9,4.5+2.5*smooth(5,30,u)-3.8*fast,smooth(3,24,u))
   yaw=snap?heading:yaw+angle(yaw,heading)*(1-Math.exp(-rate*dt))
   // Lead the bend by a fraction of a second. During a slide the path
   // matters more than the direction the bonnet is pointing.
   const motion=car.yaw+slip
   const lead=clamp(angle(yaw,motion)+.14*car.yawRate,-.32,.32)
   return rear?yaw:yaw+moving*lead
 }
 function chase(dt,rear,v,u,k,fast,slope){
   const targetYaw=followHeading(dt,rear,u,fast)
   const body=max(0,car.height-1.4)
   const dist=v.distance+body*1.4+zoom+k*v.breathe
   const height=v.height+body*.9+k*.15
   if(snap){distance=dist;lift=height;lag=0}
   distance=drift(distance,dist,3,dt)
   lift=drift(lift,height,3,dt)
   lag=drift(lag,clamp(car.longitudinalG*.55,-.6,.8)*smooth(.05,1.5,u),3.5,dt)
   const a=yaw+(rear?0:orbit)
   // Damping around the pivot preserves the radius during a rapid 180°
   // orbit. Relative heights inherit the car's full vertical travel.
   armYaw=snap?a:armYaw+angle(armYaw,a)*(1-Math.exp(-18*dt))
   armLength=snap?distance+lag:drift(armLength,distance+lag,18,dt)
   const y=lift-(rear?0:tilt)*distance*.8-slope*armLength*cos(armYaw-car.yaw)
   armY=snap?y:drift(armY,y,10-5*fast,dt)
   placeArm(dt,u,1.3+.7*body)
   const look=(2.2+k*3)*(rear?1:1-smooth(0,.62,abs(orbit)))
   const tx=-sin(targetYaw)*look,tz=-cos(targetYaw)*look
   const ty=v.look+body*.5+slope*look*cos(targetYaw-car.yaw)
   aimX=snap?tx:drift(aimX,tx,14,dt);aimZ=snap?tz:drift(aimZ,tz,14,dt)
   aimY=snap?ty:drift(aimY,ty,8-4*fast,dt)
   aim.set(car.x+aimX,model.root.position.y+aimY,car.z+aimZ)
   camera.up.set(0,1,0);camera.lookAt(aim)
 }
 function fixed(dt,fast){
   if(snap)turn.copy(model.root.quaternion)
   else turn.slerp(model.root.quaternion,1-Math.exp(-(26-12*fast)*dt))
   camera.position.copy(model.eye).applyQuaternion(model.root.quaternion).add(model.root.position)
   up.set(0,1,0).applyQuaternion(turn)
   forward.set(0,-.083,-1).applyQuaternion(turn)
   camera.up.copy(up)
   camera.lookAt(aim.copy(camera.position).add(forward))
   camera.rotateY(orbit);camera.rotateX(tilt)
   camera.up.set(0,1,0)
 }
 function update(dt,time,rear,incline){
   dt=min(dt,1/30)
   if(backward!==rear){backward=rear;snap=true}
   const v=presets[rear?0:mode],u=abs(car.speed),k=clamp(u/55),fast=smooth(20,70,u)
   if(time-lastLook>1.4&&u>1.5&&!rear){
     orbit=drift(orbit,0,3,dt);tilt=drift(tilt,0,3,dt)
   }
   if(v.id==='cockpit')fixed(dt,fast)
   else chase(dt,rear,v,u,k,fast,clamp(Math.tan(incline),-.42,.42))
   const moving=smooth(.1,3,u)
   boost=drift(boost,car.boosting?moving:0,car.boosting?6:2.5,dt)
   shake=drift(shake,0,5,dt)
   const m=shake*.06+boost*.0035*moving
   if(m>.0001){
     camera.rotateX((sin(time*37.1)+sin(time*23.7))*m*.5)
     camera.rotateY((sin(time*31.3)+sin(time*17.9))*m*.35)
     camera.rotateZ(sin(time*29.3)*m*.4)
   }
   const fov=62+v.fovBoost*k*k+boost*(v.id==='cockpit'?4:9)
   lens=snap?fov:drift(lens,fov,2.5,dt)
   snap=false
   return lens
 }
 return {look,reset,cycle,update,
   impact(v){shake=min(1.5,shake+clamp(v))},
   wheel(v){if(mode!==3&&Number.isFinite(v))zoom=clamp(zoom+clamp(v/100,-1,1)*.33,-1.14,3.8)},
   get id(){return presets[mode].id}
 }
}
