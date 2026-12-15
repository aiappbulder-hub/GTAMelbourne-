// SI units. s measures forward progress in the road frame, +x is right.
export const STEP = 1/120
export const clamp = (v, lo=0, hi=1) => Math.max(lo,Math.min(hi,v))
export const follow = (value,target,hz,dt) => value+(target-value)*(-Math.expm1(-hz*dt))
const a=Math.PI/1536
export const road=s=>47*Math.sin(2*a*s-.54)+13*Math.sin(4*a*s+.78)+2.7*Math.cos(7*a*s+.25)
export const slope=s=>a*(94*Math.cos(2*a*s-.54)+52*Math.cos(4*a*s+.78)-18.9*Math.sin(7*a*s+.25))
export const curve=s=>a*a*(-188*Math.sin(2*a*s-.54)-208*Math.sin(4*a*s+.78)-132.3*Math.cos(7*a*s+.25))
export const playerLimit=yaw=>8.05-2.2*Math.abs(Math.sin(yaw))
export const districts=[
 ['park','West Garden'],['city','Akari Central'],['port','East Docks'],['park','Cedar Heights'],
 ['bridge','Moon Gate'],['city','Kita Loop'],['park','Maple Hill'],['city','Minato Plaza'],
 ['port','Breakwater'],['bridge','South Crossing'],['park','Ogawa Park'],['city','Cosmo District'],
 ['city','Shinmachi'],['park','South Garden'],['bridge','Skyway'],['park','West Approach']]
export function zone(n){
 let i=Math.floor(n/4+.5),id=(i%16+16)%16,index=n-i*4+2
 return {id,kind:districts[id][0],name:districts[id][1],index,left:4-index,span:4}
}
export function player(){
  return {s:0,x:-1.85,vx:0,speed:0,rpm:950,gear:1,shift:0,steer:0,steerInput:0,time:0,
    accel:0,lateralAcc:0,slip:0,brake:0,throttle:0,heat:0,impact:0,joint:0,
    exhaustTime:10,exhaustPower:0,
    wrecks:0,lastWreckTime:-10,launching:false,engineOff:false,eye:null,nitro:1,nitroActive:false,boost:0,biome:'park',district:0,lights:true,yaw:0,yawV:0,hand:0,clean:0,passes:0,
    streak:0,cooldown:0,hits:0,peak:0,abs:0,record:0,shoulder:0}
}
const gearLimit=[0,86,125,166,207,251,301,367] // at 9250 rpm
const tractiveScale=[0,1100,1180,1240,1310,1530,1610,1360]
function impact(p,force){
  if(p.cooldown<=0){
    p.cooldown=.48;p.hits++;p.streak=0;p.clean=0
    p.impact=clamp(force,.18,1)
    p.yawV+=-Math.sign(p.vx)*p.impact*.6
  }
}
const wheelbase=2.72, gravity=9.81, degree=Math.PI/180, lock=34*degree
// The simulation follows a curved road frame. The rack also follows its
// tangent and progressively countersteers once the rear axle breaks loose.
export function rackAngle(p){
  if(p.speed<=2)return p.steer
  const along=Math.sqrt(Math.max(0,p.speed*p.speed-p.vx*p.vx))
  const lateral=p.vx*Math.cos(p.yaw)-along*Math.sin(p.yaw)
  const forward=Math.max(.5,along*Math.cos(p.yaw)+p.vx*Math.sin(p.yaw))
  const rearSlip=Math.atan2(lateral-p.yawV*1.42,forward)
  const frontSlip=Math.atan2(lateral+p.yawV*(wheelbase-1.42),forward)
  const correction=.8*frontSlip*clamp((Math.abs(rearSlip)-.06)/.18)
  const roadAngle=Math.atan(wheelbase*curve(p.s)/(1+slope(p.s)**2)**1.5)
  return clamp(p.steer+(roadAngle+correction)*clamp((p.speed-2)/4),-lock,lock)
}
function steer(p,keys,oldV,tyre,h){
  // Digital input builds more slowly at speed. On reversal the spring return
  // adds to the driver's rate only until the rack passes through centre.
  const v=p.speed,command=clamp(keys.steer,-1,1),speedBlend=clamp(oldV/38)
  const press=4.6-1.8*speedBlend,release=6.5-1.5*speedBlend
  const rate=keys.analog?9:command===0?release:command*p.steerInput<0?press+release:press
  const delta=command-p.steerInput
  const u=p.steerInput=Math.abs(delta)<=rate*h?command:p.steerInput+Math.sign(delta)*rate*h
  const allowance=(5.5-4.7*clamp((v-20)/25))*degree
  const cap=Math.min(lock,.9*gravity*wheelbase/Math.max(v*v,1)+allowance)
  p.steer=cap*u
  if(!v){
    p.vx=p.yaw=p.yawV=p.lateralAcc=p.slip=0
    return
  }

  const assist=clamp((v-8)/12)*(1-p.hand)
  const targetRate=u*Math.min(v*Math.tan(lock)/wheelbase,2.3*gravity/v)
  const yawAccel=assist*clamp(7*(targetRate-p.yawV),-6,6)
  const speedAlong=Math.sqrt(Math.max(0,v*v-p.vx*p.vx))
  const sideSpeed=p.vx*Math.cos(p.yaw)-speedAlong*Math.sin(p.yaw)
  const sideCorrection=assist*clamp(-4.5*sideSpeed,-1.3*gravity,1.3*gravity)

  // Only the tyre force turns the car. The slip allowance in the rack cap
  // lets the wheels turn farther without saturating a small steering input.
  const grip=tyre*(1-.66*p.hand)*Math.sqrt(1-.75*clamp((v-oldV)/h/tyre,-1,1)**2)
  const bend=clamp(v*v*curve(p.s),-grip,grip)
  const demand=u*Math.min(v*v*Math.tan(cap)/wheelbase,1.36*gravity)
  const damping=(1.58+4.35*(1-Math.abs(u))**3)*(1-.77*p.hand)
  const request=demand+sideCorrection-damping*p.vx
  const lat=clamp(bend+request,-grip,grip)
  const limit=Math.min(v*.54,8.2)
  p.vx=clamp(p.vx+h*(lat-bend),-limit,limit)
  p.lateralAcc=follow(p.lateralAcc,lat,13,h)
  p.slip=follow(p.slip,clamp(Math.abs(bend+request-lat)/7+.9*p.hand+.16*p.abs)*clamp(v/10),8,h)

  // The camera and body yaw are relative to the road tangent. Align the body
  // with its path between inputs without pulling the car to a lane centre.
  const heading=Math.atan2(p.vx,Math.max(v,7))
  const yawGoal=heading*.87+(.11*(p.slip>.16?rackAngle(p):p.steer)+.47*p.hand*u)*clamp(v/6)
  p.yawV+=h*(110*(yawGoal-p.yaw)-17*p.yawV+yawAccel)
  p.yaw+=h*p.yawV
}
export function step(p,keys,traffic,density,h=STEP){
  const oldS=p.s, oldV=p.speed
  const oldGear=p.gear, lifted=p.throttle>.75&&keys.throttle<.15&&p.rpm>4800
  p.time+=h;p.cooldown-=h;p.impact*=Math.exp(-7*h);p.joint*=Math.exp(-21*h)
  p.brake=follow(p.brake,keys.brake,keys.brake>0?19:13,h)
  p.hand=follow(p.hand,keys.hand,11,h)
  p.throttle=follow(p.throttle,keys.throttle*(1-clamp((p.brake+p.hand)*1.4)),14,h)
  p.nitroActive=!!keys.nitro && p.nitro>(p.nitroActive?.001:.09) && p.throttle>.55 && p.hand<.05 && p.impact<.3 && oldV>2
  p.nitro=clamp(p.nitro+(p.nitroActive?-.185:keys.nitro?0:.019+.022*clamp(oldV/43)+.042*p.slip)*h)
  p.boost=follow(p.boost,Number(p.nitroActive),6,h)
  const kmh=oldV*3.6
  p.shift=Math.max(0,p.shift-h)
  const revs=kmh/gearLimit[p.gear]
  if(!p.shift){
    if(p.gear<7 && revs>.73+.242*p.throttle && p.throttle>.08){
      p.gear++;p.shift=.103
    }else if(p.gear>1 && kmh/gearLimit[p.gear-1]<.59+p.throttle*.285+p.brake*.13){
      p.gear--;p.shift=.128
    }
  }
  p.exhaustTime=Math.min(10,p.exhaustTime+h)
  if(p.exhaustTime>=.35&&kmh>12){
    const up=p.gear>oldGear, down=p.gear<oldGear&&kmh>25
    if(up||down||lifted){
      p.exhaustTime=0
      p.exhaustPower=up?clamp((p.rpm-2500)/4500,.2,1):down?.5:.45
    }
  }
  p.rpm=follow(p.rpm,clamp(Math.max(940+2250*p.throttle,kmh*9250/gearLimit[p.gear]),940,9350),p.shift?20:32,h)
  const band=p.rpm/9250
  const torque=.73+.32*Math.sin(Math.PI*clamp((band-.22)*1.03))
  const drive=torque*tractiveScale[p.gear]/gearLimit[p.gear]*p.throttle*(p.shift>.045?.13:1)*(p.rpm>9270?.05:1)
  const drag=.145+.000345*oldV*oldV+.8*band*(1-p.throttle)
  const rain=(p.rain||0)*(p.biome==='tunnel'?.25:1)
  const tyre=(12.4+.00049*oldV*oldV)*(1-.18*rain)
  const brakeForce=tyre*clamp(p.brake*1.075+p.hand*.55)
  const newV=clamp(oldV+(Math.min(tyre+3*p.boost,drive+5.9*p.boost*p.throttle)-drag-brakeForce)*h,0,102)
  p.accel=follow(p.accel,(newV-oldV)/h,17,h)
  p.speed=newV
  p.abs=clamp((p.brake-.89)*10)*clamp((p.speed-5)/6)
  // Brake energy proportional to work. Forced convection rises with air speed.
  p.heat=clamp(p.heat+h*(oldV*brakeForce*.00053-p.heat*(.039+oldV*.00072)))
  steer(p,keys,oldV,tyre,h)
  p.x+=p.vx*h
  p.s+=Math.sqrt(Math.max(0,newV*newV-p.vx*p.vx))*h
  p.peak=Math.max(p.peak,newV)
  if(Math.floor(oldS/48)!==Math.floor(p.s/48)){
    const z=zone(Math.floor(p.s/48))
    p.biome=z.kind;p.district=z.id
    p.joint=z.kind==='bridge'||z.kind==='tunnel'?1:.12
  }
  let touching=false
  if(traffic){
    const collision=traffic.step(h,p,density)
    if(collision){
      // Continuing bumper contact breaks the clean run even when the impact
      // sound, jolt and hit counter are on cooldown.
      touching=true
      p.clean=0;p.streak=0
      p.speed=clamp(collision.speed,0,102)
      p.vx=clamp(collision.vx,-8,8)
      p.x=collision.x??p.x
      p.s=collision.s??p.s
      if(collision.intensity>0)impact(p,collision.intensity)
    }
    for(const c of traffic.cars){
      if(c.active===false) continue
      const gap=c.s-p.s
      if(c.impact>0){c._ahead=false;continue}
      if(gap>6)c._ahead=true
      if(c._ahead && gap< -4.9){
        if(!touching && gap> -6 && p.cooldown<=0 && p.speed>c.speed+1 && Math.abs(p.x)<=6.9){
          p.passes++;p.streak++;p.nitro=clamp(p.nitro+.036)
        }
        c._ahead=false
      }
    }
  }
  const bound=playerLimit(p.yaw)
  if(!p.launching&&Math.abs(p.x)>bound){
    const sign=Math.sign(p.x)
    p.x=sign*bound
    if(sign*p.vx>0){
      const severity=clamp(Math.abs(p.vx)/7+oldV/220)
      if(p.cooldown<=0)p.speed=Math.max(0,p.speed*(1-.15*severity)-Math.abs(p.vx)*.7)
      impact(p,severity)
      p.vx=-sign*Math.min(4,Math.abs(p.vx)*.52+.65)
      p.yawV=-sign*.22
    }
  }
  // The outer tyres cross the solid line at 7.7 m. Brief corrections are OK.
  p.shoulder=Math.abs(p.x)>6.9?p.shoulder+h:0
  if(p.shoulder>=.5){p.clean=0;p.streak=0}
  if(!touching && p.cooldown<=0 && p.shoulder===0)p.clean+=Math.max(0,p.s-oldS)
  p.record=Math.max(p.record,p.clean)
  return p
}


