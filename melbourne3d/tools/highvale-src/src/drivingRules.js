import {PI,sin,cos,abs,hypot,max,min,clamp,depots,bend,outer} from './atlas.js'

// UltraDrive: the active chain accumulates fractional points. Round once,
// when banking it, so score does not depend on the presentation frame rate.
export function driftScore(notice){
 const score={total:0,combo:0,multiplier:1,inChain:false,best:0}
 let chainTime=0,graceLeft=0
 function finish(crash=false){
   if(!score.inChain)return
   const value=Math.round(score.combo)
   if(!crash){
     score.total+=value;score.best=max(score.best,value)
     if(value>0)notice('Drift banked   +'+value.toLocaleString('en-US'))
   }else if(value>0)notice('Drift interrupted')
   score.combo=chainTime=graceLeft=0
   score.inChain=false;score.multiplier=1
 }
 function step(h,car){
   const speed=abs(car.speed)*3.6,degrees=abs(car.slip)*180/PI
   if(speed>30&&degrees>12){
     score.inChain=true;graceLeft=2;chainTime+=h
     score.multiplier=min(5,1+Math.floor((chainTime+1e-9)/2))
     score.combo+=h*speed*degrees*.05*score.multiplier
   }else if(score.inChain&&(graceLeft-=h)<=1e-9)finish()
 }
 return {score,step,finish}
}

// Helpers shared by recovery, fast travel and the physical collision response.
export function placement(W,traffic,car){
 function free(x,z,yaw,staticOnly=false){
   const c=cos(yaw),s=sin(yaw),radius=car.width*.5,end=car.length*.5-radius
   for(let i=-1;i<=1;i++){
     const X=x+i*end*s,Z=z+i*end*c
     if(W.blocked(X,Z,radius)||!staticOnly&&traffic.blocked(X,Z,radius))return false
   }
   return true
 }
 function roadSpace(x,z,yaw,gap){
   if(W.land(x,z)!=='road'||!free(x,z,yaw))return false
   for(let d=car.length*.5;d<gap;d+=1.5){
     const dx=d*sin(yaw),dz=d*cos(yaw),width=car.width*.5+.1
     if(traffic.blocked(x+dx,z+dz,width)||traffic.blocked(x-dx,z-dz,width))return false
   }
   return true
 }
 function arrival(index){
   if(!Object.hasOwn(depots,index))return
   const [,x,z,yaw]=depots[index]
   if(index===0){
     for(const dx of [0,7,14,21,28])if(free(x+dx,z,yaw))return {x:x+dx,z,yaw}
     return
   }
   const across=abs(sin(yaw))>.7
   const road=abs(x)>622?t=>outer(t,Math.sign(x)):bend
   for(const gap of [16,5]){
     for(const offset of [0,8,-8,16,-16,24,-24]){
       const Z=across?z:z+offset,X=across?x+offset:x+(road(Z)-road(z))
       if(roadSpace(X,Z,yaw,gap))return {x:X,z:Z,yaw}
     }
   }
 }
 function recover(){
   let nearest=Infinity,result=null
   for(const road of W.roads){
     const {pts}=road
     for(let i=1;i<pts.length;i++){
       const [a,b,w]=pts[i-1],dx=pts[i][0]-a,dz=pts[i][1]-b,length=hypot(dx,dz)
       if(!length)continue
       const t=clamp(((car.x-a)*dx+(car.z-b)*dz)/(length*length))
       const centerX=a+dx*t,centerZ=b+dz*t
       const distance=hypot(car.x-centerX,car.z-centerZ)
       if(distance>=nearest)continue
       const yaw=Math.atan2(dx,dz)+(sin(car.yaw)*dx+cos(car.yaw)*dz<0?PI:0)
       const lane=min(w*.5,2.48)
       const x=centerX-lane*cos(yaw),z=centerZ+lane*sin(yaw)
       if(roadSpace(x,z,yaw,9)){nearest=distance;result={x,z,yaw}}
     }
   }
   return result
 }
 return {free,arrival,recover}
}
