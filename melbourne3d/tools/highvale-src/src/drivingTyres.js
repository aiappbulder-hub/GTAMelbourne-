// UltraDrive, index-DDXprIza.js: K4 / j4 / qwe / kE, steering and tyre contact
// in X4. Highvale resolves each pair of tyres as one axle on the road plane.
import {PI,abs,sin,cos,min,max,clamp,mix,drift,smooth} from './atlas.js'

const G=9.81,deg=PI/180
// CoM height, longitudinal offset, yaw inertia, front/rear mu, peak angles,
// front brake bias and front downforce area from the factory overrides.
const factory={
  mclaren:[.43,-.19,2000,1.45,1.5,6.5,7,.60,.60],
  strix:[.45,-.29,1900,1.30,1.38,6.5,7.5,.62,.34],
  velora:[.45,-.06,1930,1.24,1.20,7,7.5,.62,.18],
  raijin:[.52,0,2150,1.28,1.30,7,7.5,.62,.26],
  tachyon:[.47,-.19,2150,1.30,1.32,7,7.5,.62,.28]
}

function tyreCurve(stiffness,falloff){
  const C=2-2/PI*Math.asin(clamp(falloff,.3,.99)),B=stiffness/C
  const E=min(.97,(B-Math.tan(PI/(2*C)))/(B-Math.atan(B)))
  return slip=>{
    const x=B*slip
    return sin(C*Math.atan(x-E*(x-Math.atan(x))))
  }
}
const longCurve=tyreCurve(3,.72)
const frontCurve=tyreCurve(2.6,.84),rearCurve=tyreCurve(2.8,.80)

// Highvale supplies an axle torque request instead of individual wheel RPM.
// Invert the rising branch once to find the rolling slip for a given demand.
const inverse=new Float32Array(257)
for(let i=1;i<256;i++){
  let a=0,b=1
  for(let j=0;j<16;j++){
    const m=(a+b)*.5
    if(longCurve(m)<i/256)a=m
    else b=m
  }
  inverse[i]=(a+b)*.5
}
inverse[256]=1

function axle(mu,peak,front,radius){
  return {mu,peak:Math.tan(peak*deg),radius,curve:front?frontCurve:rearCurve,
    relaxation:front?.28:.30,kappa:0,tanAlpha:0,combined:0,fx:0,fy:0,load:0}
}
export function configureTyres(c,spec,id){
  const t=c.tune
  const [height,offset,inertia,muF,muR,peakF,peakR,bias,area]=factory[id]||factory.mclaren
  const commuter=!id
  c.cgHeight=commuter?clamp(c.height*.34,.46,.96):height
  c.yawInertia=commuter?t.mass*(c.length*c.length+c.width*c.width)/12:inertia
  c.toRear=clamp(c.zAxles[1]-(commuter?0:offset),.36*c.base,.65*c.base)
  c.toFront=c.base-c.toRear
  c.brakeBias=commuter?.62:bias
  c.frontArea=commuter?t.wing*.4:area
  c.frontAxle=axle(commuter?t.grip:muF,peakF,true,spec.radius?.[0]||spec.r||c.radius)
  c.rearAxle=axle(commuter?t.grip:muR,peakR,false,c.radius)
}
export function resetTyres(c){
  for(const tyre of [c.frontAxle,c.rearAxle]){
    tyre.kappa=tyre.tanAlpha=tyre.combined=tyre.fx=tyre.fy=tyre.load=0
  }
  c.steeringCommand=0
  c.escActive=false
}

function steer(c,u,side,forward){
  const lock=c.tune.lock,input=c.steeringCommand
  if(c.drifting)return clamp(-.85*c.slip+input*lock*.2,-lock,lock)
  if(!c.assists||u<=1)return input*lock
  const allowance=mix(5.5,.8,clamp((u-20)/25))*deg
  const limit=min(lock,.9*G*c.base/(u*u)+allowance)
  const v=max(.5,abs(forward))
  const rearSlip=Math.atan2(side-c.yawRate*c.toRear,v)
  const frontSlip=Math.atan2(side+c.yawRate*c.toFront,v)
  const counter=u>2?.8*frontSlip*clamp((abs(rearSlip)-.06)/.18):0
  return clamp(input*limit+counter,-lock,lock)
}

// kE: longitudinal and side forces share the same friction budget. Loads
// are per tyre for the sensitivity curve, per axle for the applied forces.
function contact(a,h,load,surface,forward,side,request,lateralScale,locked){
  a.load=load
  const mu=a.mu*surface*clamp(1-.16*(load*.5-3800)/3800,.65,1.25)
  const limit=mu*load
  const demand=clamp(abs(request)/max(1,limit*1.04))*256
  const i=min(255,demand|0)
  const target=locked?-Math.sign(forward):.10*Math.sign(request)*mix(inverse[i],inverse[i+1],demand-i)
  const v=max(abs(forward),1),relax=v/clamp(1-a.combined*a.combined,.06,1)
  a.kappa=drift(a.kappa,target,relax/.12,h)
  a.tanAlpha=drift(a.tanAlpha,clamp(-side/v,-6,6),relax/a.relaxation,h)
  const x=a.kappa/.1,y=a.tanAlpha*lateralScale/a.peak
  const combined=a.combined=Math.sqrt(x*x+y*y)
  if(combined<1e-7){a.fx=a.fy=0;return}
  const px=x/combined,py=y/combined
  const force=limit*(longCurve(combined)*px*px+a.curve(combined)*py*py)
  a.fx=force*px*1.04
  a.fy=force*py*lateralScale
}

// X4 steering stability control. Reduce rear brake bias and apply the
// corrective yaw moment of the outside front brake on excess rotation.
function stability(c,forward){
  if(!c.assists||c.drifting||c.grip<.95||forward<5)return 0
  const t=c.tune
  const turn=c.steeringCommand*min(forward*Math.tan(t.lock)/c.base,t.turnG*G/forward)
  const limit=.9*c.rearAxle.mu*G/forward
  let target=clamp(forward*Math.tan(c.steer)/c.base/(1+(forward/24)**2),-limit,limit)
  if(forward>8&&abs(turn)>abs(target))target=turn
  let excess=abs(c.yawRate)
  if(c.yawRate*target>0&&abs(target)>.02)excess-=abs(target)
  if(c.slip*c.yawRate>0)excess+=max(0,abs(c.slip)-3.5*deg)*2.5
  return max(0,excess-.14*clamp(20/forward,.4,1))
}

export function tyreForces(c,h,surface,wet,air,traction){
  const t=c.tune,u=abs(c.speed),front=c.frontAxle,rear=c.rearAxle
  const forward=c.speed*cos(c.slip),side=-c.speed*sin(c.slip)
  const angle=c.steer=steer(c,u,side,forward)
  const cs=cos(angle),sn=sin(angle),frontSide=side+c.yawRate*c.toFront
  const rearSide=side-c.yawRate*c.toRear
  const grip=(surface==='road'?1:surface==='gravel'?.52:surface==='city'?.92:.60)*(1-.10*clamp(wet))
  const normal=t.mass*G*cos(c.gradeAngle)
  const frontWeight=normal*clamp((c.toRear-c.longitudinalG*c.cgHeight)/c.base,.12,.88)
  const frontLoad=frontWeight+air*t.mass*c.frontArea
  const rearLoad=normal-frontWeight+air*t.mass*(t.wing-c.frontArea)
  const brake=c.pedal*t.maxTorque*Math.sign(c.speed)
  const excess=stability(c,forward)
  const correction=min(2400,excess*4500*.8)/front.radius
  c.escActive=excess>0
  const locked=c.handbrake&&!c.drifting
  contact(front,h,frontLoad,grip,forward*cs+frontSide*sn,frontSide*cs-forward*sn,
    -brake*c.brakeBias/front.radius-correction,c.grip,false)
  contact(rear,h,rearLoad,grip,forward,rearSide,
    traction*t.mass-brake*(1-c.brakeBias)*(1-.8*clamp(excess/.3,0,.75))/rear.radius,c.grip,locked)
  c.sideForce=(front.fy*cs+front.fx*sn+rear.fy)/t.mass
  const moment=correction*c.track[0]*Math.sign(c.yawRate)
  c.yawAccel=((front.fy*cs+front.fx*sn)*c.toFront-rear.fy*c.toRear-moment)/c.yawInertia
  // Blend to static grip at walking pace so a locked wheel cannot reverse a car.
  const fx=(rear.fx+front.fx*cs-front.fy*sn)/t.mass
  const staticForce=traction-Math.sign(c.speed)*(locked?6.4:c.pedal*min(t.maxTorque/(c.radius*t.mass),G*t.grip*grip))
  return mix(staticForce,fx,smooth(1,5,u))
}
