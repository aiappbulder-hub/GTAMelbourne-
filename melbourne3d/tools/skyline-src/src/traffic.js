// All traffic dimensions in metres. Front = -Z. Positive s runs down the motorway.
import * as T from 'three';
import {road as centerline,slope,playerLimit} from './drive.js';
import {probeFaces,probeHeight} from './probe.js';
import {extraFleet} from './extraFleet.js';

const lanes = [-5.55, -1.85, 1.85, 5.55];
const cruise = [35, 30.8, 26.5, 22];
const limit = 36;
const frontRange = 455, rearRange = 155;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const mix = (a,b,t) => a+(b-a)*t;
const smooth = t => t*t*(3-2*t);
const P = Math.PI;
// Meridian and Slipstream mesh adaptations. See assets/traffic/CREDITS.txt.
// track and z give the actual wheel centres for each axle, front first.
// tail = lateral inset from the centre, height and longitudinal lamp position.
const fleet = [
  {name:'altezza',l:4.70,w:1.92,h:1.38,wb:2.67,r:.314,track:[.774,.732],z:[-1.441,1.229],tail:[.65,.707,2.18]},
  {name:'mpv',l:4.36,w:1.98,h:1.7,wb:2.693,r:.319,track:[.68,.68],z:[-1.484,1.209],tail:[.74,.894,2.11]},
  {name:'suv',l:4.79,w:1.98,h:1.83,wb:2.704,r:.347,track:[.742,.742],z:[-1.478,1.226],tail:[.74,.98,2.12]},
  {name:'delivery',l:7.20,w:2.46,h:3.62,wb:4.2,r:.438,track:[.915,.977],z:[-2.38,1.82],tail:[.9,.737,3.60]},
  ...extraFleet
];
const beamHeights=[.535,.677,.715,.846];
const paints = [0xd6000d,0xc6c8cf,0x181b22,0x532229,0x343d53,0xe5e1d7,0x323637,
  0x930a15,0xbab3a4,0x364253,0x596069,0x202323,0xeeeadf,0x666966].map(v=>new T.Color(v));
// Stagger the initial neighbours and leave a merge gap in the departure lane.
const start=[
  [0,10,4,0], [2,7.8,6,1], [3,19,7,2], [1,47,0,2],
  [0,53,2,1], [2,64,0,7], [3,91,3,12], [2,142,3,5]
];

// A world-space swept separating-axis test, using the same heading and road
// offset as the renderer. Rotation over one fixed step is resolved by testing
// the new orientation and the least penetration when a corner has swung in.
function contact(ps,px,yaw,oldS,oldX,c,staticOnly=false,other=null){
  const ds=ps-c.s,dx=px-c.x;
  if(Math.abs(ds)>(other?8:7) || Math.abs(dx)>(other?9:c.spin?7:4.65))return null;
  const la=other?other.l*.5:2.395,wa=other?other.w*.5:1.005;
  const gradient=slope(ps);
  const a=Math.atan(gradient)+yaw,b=Math.atan((centerline(c.s+1)-centerline(c.s-1))*.5)+c.yaw;
  const ax=Math.sin(a),az=Math.cos(a),bx=Math.sin(b),bz=Math.cos(b);
  const wsx=dx+centerline(ps)-centerline(c.s);
  const wasX=staticOnly?wsx:oldX-c.lastX+centerline(oldS)-centerline(c.lastS);
  const wasS=staticOnly?ds:oldS-c.lastS;
  let entry=-Infinity,exit=1,shallow=Infinity,along=false,shift=0;
  for(let k=0;k<4;k++){
    const nx=k===0?az:k===1?ax:k===2?bz:bx;
    const ns=k===0?-ax:k===1?az:k===2?-bx:bz;
    const radius=la*Math.abs(ax*nx+az*ns)+wa*Math.abs(az*nx-ax*ns)
      +.5*(c.spec.l*Math.abs(bx*nx+bz*ns)+c.spec.w*Math.abs(bz*nx-bx*ns));
    const d=wsx*nx+ds*ns,old=wasX*nx+wasS*ns,v=d-old;
    const near=radius-Math.abs(d);
    if(Math.abs(v)<1e-10 && near<=0)return null;
    const t0=Math.abs(v)<1e-10?-Infinity:(-Math.sign(v)*radius-old)/v;
    const t1=Math.abs(v)<1e-10?Infinity:(Math.sign(v)*radius-old)/v;
    exit=Math.min(exit,t1);
    const entering=t0>=0&&t0>entry;
    if(entering||(entry<0&&near<shallow)){
      along=Math.abs(ns+gradient*nx)>Math.abs(nx);
      const sign=entering?-Math.sign(v):Math.sign(d)||1;
      const denom=along?ns+gradient*nx:nx;
      shift=(sign*(radius+(along?.075:.026))-d)/denom;
    }
    shallow=Math.min(near,shallow);
    entry=Math.max(entry,t0);
    if(Math.max(0,entry)>exit)return null;
  }
  return {along,shift};
}

// Car following with two-lane reservations. A merger occupies both lanes until
// the rear axle has cleared the markings. No random teleports in front of the player.
export function simulation() {
  const cars = Array.from({length:limit}, (_,id)=>({id,active:false,s:0,x:0,speed:0}));
  const events=[];
  Object.defineProperty(cars,'events',{value:events});
  let seed,previousS,previousX,first,elapsed,eventId=0,generation=0;
  const ordered=[];
  function rand(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;}
  function reset(){
    seed=0xc02025; previousS=previousX=null; first=true; elapsed=0;
    events.length=0;
    for(const c of cars)c.active=false;
  }
  reset();
  function spawn(c,p,n,total,initial){
    let lane=(3*n+2+Math.floor(n/4))%4, pos=0;
    for(let attempt=0; attempt<64; attempt++){
      if(attempt) lane=Math.floor(4*rand());
      if(initial && start[n] && attempt===0){
        [lane,pos]=start[n];
      }else if(initial){
        const queue=Math.max(1,Math.ceil(total*.82));
        pos=(n<queue ? 54+n*(frontRange-70)/queue+rand()*10 :
          -32-(n-queue)*(rearRange-46)/Math.max(1,total-queue)-rand()*9);
        if(attempt)pos=(rand()<.84?33+rand()*(frontRange-38):-32-rand()*(rearRange-36));
      }else{
        // Advancing players consume traffic ahead, slow players let vehicles enter behind.
        const behind=p.speed<cruise[lane]-1 || (p.speed<cruise[lane]+2 && rand()<.45);
        pos=behind?-rearRange+rand()*24:frontRange-rand()*31;
      }
      pos+=p.s;
      let ok=true;
      for(const a of cars){
        if(a.active && (a.lane===lane||a.to===lane) && Math.abs(a.s-pos)<(initial?34:25)) {ok=false;break;}
      }
      if(!ok) continue;
      const staged=initial && attempt===0?start[n]:null;
      // The last four classics are occasional sightings across all lanes.
      let type;
      if(staged)type=staged[2];
      else if(extraFleet.length>11 && rand()<.04)type=15+Math.floor(rand()*(extraFleet.length-11));
      else if(lane>=2 && rand()<.16)type=3;
      else if(rand()<.68)type=4+Math.floor(rand()*Math.min(11,extraFleet.length));
      else type=rand()<.54?0:rand()<.57?1:2;
      const spec=fleet[type],offset=rand()*5.6-2.8-(type===3?2.5:0);
      // A rear entrant must already have been slowing for a parked player.
      const closingDistance=pos<p.s&&Math.abs(lanes[lane]-p.x)<2.1?p.s-pos:Infinity;
      const speed=Math.min(cruise[lane]+offset,p.speed+Math.sqrt(10*Math.max(0,closingDistance-9)));
      Object.assign(c,{active:true,_ahead:false,s:pos,lastS:pos,x:lanes[lane],lastX:lanes[lane],lane,to:lane,
        type,spec,speed,vx:0,offset,accel:0,brake:0,heat:0,indicator:0,angle:0,steer:0,
        spawnId:++generation,spin:0,yaw:0,lastYaw:0,lift:0,bank:0,pitch:0,blasted:false,
        paint:type>=4&&rand()<.6?new T.Color(spec.paint):paints[staged?staged[3]:type===3?12:Math.floor(rand()*paints.length)],
        change:0,cool:rand()*4+.8,roll:0,impact:0,kick:0,offsetX:0,phase:rand()*6.28});
      return true;
    }
    return false;
  }
  function occupies(a,lane){
    if(a.spin)return Math.abs(a.x-lanes[lane])<3.18;
    return a.lane===lane || a.to===lane;
  }
  function emit(c,p,type,energy,side,s=c.s,x=c.x){
    if(events.length>=32)events.shift();
    events.push({id:++eventId,type,time:p.time,s,x,speed:c.speed,vx:c.vx,
      energy,side,car:c,spawnId:c.spawnId});
  }
  // Release the lane controller and integrate the struck vehicle in road
  // coordinates. Roll and pitch are independent of the rotating wheel phase.
  function throwCar(c,side,spinDir,energy,tail){
    const heavy=c.type===3;
    if(heavy)energy*=.8;
    c.spin=.00001;
    c.energy=energy;
    c.turn=spinDir*2*P;
    c.duration=(heavy?1.64:1.39)-.52*energy;
    c.yawStart=c.yaw;
    c.vx=side*(3.5+6.8*energy)*(heavy?.78:1);
    c.vy=energy*(tail?2.64:3.17);
    c.pitchDir=tail?1:-1;
    c.side=side;
    c.brake=1;c.indicator=0;c.steer=0;c.accel=0;
    c.impact=c.duration+1.08;
    c._ahead=false;
  }
  function spinCar(c,p,dt){
    const e=c.energy;
    c.spin+=dt;
    // Decelerating angular velocity, one continuous 360 degree turn. Keep
    // yaw unwrapped for interpolation, even at the +/- pi boundary.
    const u=Math.min(1,c.spin/c.duration);
    c.yaw=c.yawStart+(c.turn-c.yawStart)*u*(1.72-.72*u);
    c.vy-=9.81*dt;
    c.lift+=c.vy*dt;
    if(c.lift<0){c.lift=0;c.vy=c.vy<-.8?-c.vy*.28:0;}
    const rebound=Math.sin(u*P*3)*e*(1-u);
    c.pitch=c.pitchDir*.112*rebound;
    c.bank=-c.side*.174*rebound;
    // A rotating footprint is widest halfway broadside. Deflect off the
    // barrier before the corners extend beyond the deck.
    const half=.5*(Math.abs(Math.sin(c.yaw))*c.spec.l+Math.abs(Math.cos(c.yaw))*c.spec.w);
    const bound=8.94-half;
    c.x+=c.vx*dt;
    if(Math.abs(c.x)>bound){
      c.x=Math.sign(c.x)*bound;
      if(c.x*c.vx>0)c.vx*=-.43;
    }
    c.vx*=Math.exp(-1.68*dt);
    c.speed=Math.max(0,c.speed-(3+6*Math.abs(Math.sin(c.yaw))+(c.blasted?17:0))*dt);
    c.s+=c.speed*dt;c.roll-=dt*c.speed*Math.cos(c.yaw)/c.spec.r;
    if(u<1)return;
    if(e>=.685){
      if(!c.blasted){
        c.blasted=true;
        emit(c,p,'blast',e,c.side);
        p.wrecks=(p.wrecks||0)+1;p.lastWreckTime=p.time;
      }
      if(c.spin>c.duration+.54)c.active=false;
      return;
    }
    // A lighter sideswipe recovers under power on the closest lane. Shift
    // the previous angle too, otherwise interpolation adds a spurious turn.
    c.lastYaw-=c.turn;c.yaw=c.angle=c.spin=c.lift=c.bank=c.pitch=0;
    c.to=c.lane=clamp(Math.round((c.x+5.55)/3.7),0,3);
    c.offsetX=c.x-lanes[c.lane];c.kick=c.vx;c.change=0;c.cool=2;
    c.impact=.73;
  }
  // A spinning vehicle can enter a neighbouring lane before its driver can
  // react. Resolve these pairs with the actual rotated body dimensions,
  // independent of the straight-lane following controller.
  function clearQueue(c,a,p){
    // An outer lane squeeze may have no lateral room left. Project both
    // bodies along the local road tangent and advance the outside end.
    const heading=Math.atan(slope(a.s));
    const span=b=>{
      const angle=Math.atan(slope(b.s))+b.yaw-heading;
      return (Math.abs(Math.cos(angle))*b.spec.l+Math.abs(Math.sin(angle))*b.spec.w)*.5;
    };
    const dx=c.x-a.x+centerline(c.s)-centerline(a.s);
    const distance=dx*Math.sin(heading)+(c.s-a.s)*Math.cos(heading);
    const correction=(Math.sign(distance)||1)*(span(c)+span(a)+.038-Math.abs(distance));
    if(Math.abs(c.s-p.s)>Math.abs(a.s-p.s))c.s+=correction;
    else a.s-=correction;
  }
  function secondary(c,p,separateOnly=false) {
    let moved=false;
    for(const a of cars){
      if(!a.active||a===c||(a.spin&&a.id<c.id)||Math.abs(c.s-a.s)>8)continue;
      const hit=contact(c.s,c.x,c.yaw,c.s,c.x,a,true,c.spec);
      if(!hit)continue;
      moved=true;
      const sign=Math.sign(hit.shift);
      if(hit.along){
        const dv=sign*Math.max(0,sign*(a.speed-c.speed));
        const share=separateOnly?(Math.abs(c.s-p.s)>Math.abs(a.s-p.s)?1:0):.57;
        c.s+=hit.shift*share;a.s-=hit.shift*(1-share);
        c.speed+=dv*.62;a.speed-=dv*.49;
      }else{
        const bound=b=>8.94-.5*(Math.abs(Math.sin(b.yaw))*b.spec.l+Math.abs(Math.cos(b.yaw))*b.spec.w);
        const bc=bound(c),ba=bound(a);
        // If closest in x, a long diagonal body can be much farther down
        // the road. Keep that car free to move instead of pinching the player.
        const far=Math.abs(c.x-a.x)<.45?Math.abs(c.s-p.s)>Math.abs(a.s-p.s):Math.abs(c.x-p.x)>Math.abs(a.x-p.x);
        const share=separateOnly?(far?1:0):.52;
        const x=clamp(c.x+hit.shift*share,-bc,bc);
        const other=clamp(a.x+x-c.x-hit.shift,-ba,ba);
        if(separateOnly&&Math.abs(other-a.x-x+c.x+hit.shift)>.02){
          clearQueue(c,a,p);
          continue;
        }
        const pushed=other-a.x;
        c.x=clamp(c.x+hit.shift+pushed,-bc,bc);
        a.x=other;
        const dv=sign*Math.max(0,sign*(a.vx-c.vx));
        c.vx+=.71*dv;
        if(a.spin)a.vx-=.46*dv;
        else{
          a.offsetX+=pushed;
          a.kick=clamp(a.kick-.46*dv,-6,6);
          a.vx-=.46*dv;
        }
      }
      if(!a.impact){
        emit(a,p,'impact',c.energy*.49,Math.sign(a.x-c.x)||1,(c.s+a.s)*.5,(c.x+a.x)*.5);
        a.impact=.55;
        a.brake=1;
      }
    }
    return moved;
  }
  function clear(c,lane,p) {
    if(lane<0 || lane>3) return false;
    for(const a of cars) {
      if(a===c||!a.active||!occupies(a,lane))continue;
      const gap=a.s-c.s, closing=(a.speed-c.speed)*3.3;
      if(gap<17+Math.max(0,-closing) && gap> -14-Math.max(0,closing))return false;
    }
    const gap=p.s-c.s, closing=(p.speed-c.speed)*3.3;
    if(gap<20+Math.max(0,-closing)&&gap> -18-Math.max(0,closing)
        && Math.abs(p.x-lanes[lane])<2.8) return false;
    // A fast player on a converging lane must not be cut off from just ahead.
    if(gap<=0 && gap> -24-Math.max(0,closing) && Math.abs(c.x-p.x)<2.55 && c.impact===0)return false;
    return true;
  }
  function follow(c,p,dt){
    const wanted=cruise[c.to]+c.offset;
    let gap=Infinity,lead=0;
    for(const a of cars){
      if(!a.active || a===c || a.s<=c.s || (!occupies(a,c.to)&&!occupies(a,c.lane)))continue;
      const g=a.s-c.s-(c.spec.l+a.spec.l)*.5;
      if(g<gap){gap=g;lead=a.speed;}
    }
    if(p.s>c.s && (Math.abs(p.x-c.x)<2.14||Math.abs(p.x-lanes[c.to])<1.96)){
      const g=p.s-c.s-(c.spec.l+4.79)*.5;
      if(g<gap){gap=g;lead=p.speed;}
    }
    c.cool-=dt;
    if(c.to===c.lane && c.cool<=0){
      if(c.impact>0 && gap>25 && clear(c,c.lane+1,p))c.to++;
      else if(c.impact>0 && gap>25 && clear(c,c.lane-1,p))c.to--;
      else if(gap<Math.max(44,c.speed*2.35) && lead<wanted-1.25 && clear(c,c.lane-1,p))c.to--;
      else if(gap<42 && lead<8 && clear(c,c.lane+1,p))c.to++;
      else if(c.lane<3 && gap>90 && c.offset<.8 && rand()<.13 && clear(c,c.lane+1,p))c.to++;
      if(c.to!==c.lane){
        c.change=-.62;
        c.duration=2.75+rand()*.72;
        c.indicator=c.to-c.lane;
      }
      c.cool=.54+rand()*.34;
    }
    if(c.to!==c.lane){
      c.change+=dt;
      if(c.change>=c.duration){
        c.lane=c.to;c.cool=4+rand()*4;c.indicator=0;
      }
    }
    // A collision induces a short lateral skid. Settle the car towards its
    // reserved lane using an exponentially damped spring.
    c.kick*=Math.exp(-dt*2.7);
    c.offsetX=(c.offsetX+c.kick*dt)*Math.exp(-dt*1.62);
    const laneCenter=c.to===c.lane?lanes[c.lane]:mix(lanes[c.lane],lanes[c.to],smooth(clamp(c.change/c.duration,0,1)));
    c.x=clamp(laneCenter+c.offsetX,-7.57,7.57);
    c.offsetX=c.x-laneCenter;
    c.vx=(c.x-c.lastX)/dt;
    const heading=Math.atan2(c.vx,Math.max(7,c.speed));
    const command=Math.atan((heading-c.angle)*c.spec.wb/(dt*Math.max(4,c.speed)));
    c.steer+=(clamp(command,-.34,.34)-c.steer)*(1-Math.exp(-dt*9));
    c.angle=clamp(heading,-.19,.19);
    c.yaw=c.angle;
    const safe=3.25+Math.max(0,c.speed*1.17+c.speed*(c.speed-lead)/5.7);
    const targetAcc=clamp(2.35*(1-Math.pow(c.speed/wanted,4)-Math.pow(safe/Math.max(gap,.55),2)),-9,2.35);
    c.accel+=(targetAcc-c.accel)*(1-Math.exp(-dt*(targetAcc< -4?18:4)));
    c.speed=Math.max(0,c.speed+c.accel*dt);
    c.brake=clamp((-c.accel-.55)/4,0,1);
    c.heat=clamp(c.heat+dt*(c.brake*c.speed*.008-.08*c.heat),0,1);
    c.impact=Math.max(0,c.impact-dt);
    c.s+=c.speed*dt;
    c.roll=(c.roll-c.speed*dt/c.spec.r)%(2*P);
  }
  function step(dt,p,density=.5){
    if(!(dt>0)) return null;
    if(previousS!==null && Math.abs(p.s-previousS)>40)reset();
    while(events.length && p.time-events[0].time>4)events.shift();
    elapsed+=dt;
    const total=Math.round(clamp(density,0,1)*limit);
    let count=0;
    for(const c of cars){
      if(c.s-p.s>frontRange+6 || p.s-c.s>rearRange+6)c.active=false;
      if(c.active)count++;
    }
    while(count>total){
      let far=null;
      for(const c of cars) if(c.active&&(!far||Math.abs(c.s-p.s)>Math.abs(far.s-p.s)))far=c;
      far.active=false;count--;
    }
    const initial=first;
    if(count<total && (initial || elapsed>.24)){
      for(const c of cars){
        if(count>=total)break;
        if(!c.active && spawn(c,p,count,total,initial))count++;
        else if(!c.active)break;
      }
      elapsed=0;
    }
    first=false;
    for(const c of cars)if(c.active){c.lastS=c.s;c.lastX=c.x;c.lastYaw=c.yaw;}
    for(const c of cars)if(c.active){
      if(c.spin)spinCar(c,p,dt);
      else follow(c,p,dt);
    }
    // Resolve fronts before followers, so one hard stop propagates down a queue.
    ordered.length=0;
    for(const c of cars)if(c.active&&!c.spin)ordered.push(c);
    ordered.sort((a,b)=>b.lastS-a.lastS);
    for(let i=0;i<ordered.length;i++){
      const c=ordered[i];
      if(c.lastS<(previousS??p.s)-3 && p.speed<.8 && Math.abs(c.x-p.x)<.5*c.spec.w+1.2){
        const stop=p.s-(c.spec.l+4.79)*.5-1.95;
        if(c.s>stop && c.lastS<stop+.02){c.s=stop;c.speed=0;c.brake=1;}
      }
      for(let j=0;j<i;j++){
        const a=ordered[j];
        const clearance=.5*(a.spec.w+c.spec.w+Math.abs(a.angle)*a.spec.l+Math.abs(c.angle)*c.spec.l)+.16;
        if(Math.abs(c.x-a.x)>clearance)continue;
        const end=a.s-.5*(a.spec.l+c.spec.l)-.5;
        if(c.s<=end)continue;
        if(c.lastS>end+.02){
          // A merging car is already alongside the prior one. Resolve just
          // the lateral incursion instead of jumping it back a whole car length.
          const side=Math.sign(c.lastX-a.lastX)||1;
          const nextX=clamp(a.x+side*clearance,-7.57,7.57);
          c.offsetX+=nextX-c.x;
          c.x=nextX;
          c.kick=side*Math.max(0,c.kick*side);
          c.speed=Math.min(c.speed,a.speed);
          c.brake=1;
          continue;
        }
        c.s=end;
        c.speed=Math.min(c.speed,a.speed);
        c.brake=1;
      }
    }
    // drive.step resolves the guardrail after traffic. Test the same final
    // position so clamping a wall impact cannot push the player into an NPC.
    for(const c of cars)if(c.active&&c.spin)secondary(c,p);
    const limitX=p.launching||p.engineOff?Infinity:playerLimit(p.yaw||0);
    let event=null,px=clamp(p.x,-limitX,limitX),ps=p.s,vel=p.speed,vx=p.vx||0;
    let minX=-limitX,maxX=limitX;
    for(const c of cars)if(c.active){
      const hit=contact(ps,px,p.yaw||0,previousS??p.s,previousX??p.x,c);
      if(!hit)continue;
      c._ahead=false;
      if(c.spin){
        // On a second touch only the loose car is deflected. Don't let
        // a swinging rear quarter drag the player backwards on every tick.
        if(hit.along){
          c.s-=hit.shift;
          if(hit.shift<0)c.speed=Math.max(vel,c.speed);
          else c.speed=Math.min(vel,c.speed);
        }else{
          const half=.5*(Math.abs(Math.sin(c.yaw))*c.spec.l+Math.abs(Math.cos(c.yaw))*c.spec.w);
          c.x=clamp(c.x-hit.shift,half-8.94,8.94-half);
          if(c.vx*hit.shift>0)c.vx*=-.31;
        }
        continue;
      }
      const ahead=c.s-ps,dx=c.x-px;
      const side=hit.along?(Math.abs(dx)>.12?Math.sign(dx):c.x>0?-1:1):(-Math.sign(hit.shift)||1);
      const relative=vel-c.speed;
      const yaw=p.yaw||0;
      // Lateral contact speed at the actual rear axle. During a slide the
      // centre of mass may be stationary while the rear wheel sweeps out.
      const rearX=px-1.47*Math.sin(yaw);
      const rearS=ps-1.47*Math.cos(yaw);
      const tail=!hit.along&&Math.abs(c.s-rearS)<c.spec.l*.5+.18&&
        Math.abs(c.x-rearX)<1.32+c.spec.w*.5;
      const slip=clamp(Math.max(p.slip||0,p.hand||0,Math.abs(yaw)*3),0,1);
      const swing=tail?-1.47*Math.cos(yaw)*(p.yawV||0):0;
      const lateral=Math.max(0,side*(vx+swing-c.vx));
      const corner=hit.along?clamp(Math.abs(dx)/1.7,0,1):clamp(Math.abs(ahead)*.42,0,1);
      const striking=hit.along?Math.max(0,relative)*(1+.24*corner):
        lateral*(3.1+.85*corner)+(tail?slip*Math.min(16,vel*.58):0)+Math.max(0,relative)*.32;
      const energy=clamp((striking+(p.nitroActive?3:0))/33,0,1);
      const punch=c.impact<=0 && vel>9 && energy>.38 && (hit.along?hit.shift<0:lateral>.61||tail&&slip>.51);
      if(punch){
        const heavy=c.type===3;
        const launchSide=hit.along&&side*c.x>5?-side:side;
        const rot=hit.along?side:(ahead>0?-side:side);
        if(hit.along){
          ps+=hit.shift;
          vel-=Math.max(0,relative)*(p.nitroActive?.048:heavy?.14:.086);
          c.speed=Math.max(c.speed,vel+1.05+6.2*energy);
        }else{
          const corrected=clamp(px+hit.shift*.25,minX,maxX);
          c.x+=corrected-px-hit.shift;
          px=corrected;
          vx-=side*Math.min(3.6,lateral*.37+.5);
          vel*=1-energy*.038;
          c.speed+=Math.max(0,relative)*.44;
        }
        throwCar(c,launchSide,rot,energy,tail);
        emit(c,p,'impact',energy,side,hit.along?ps+2.32:tail?rearS:ps,
          hit.along?px+clamp(dx*.5,-.94,.94):tail?rearX+side*.92:px+side*.98);
        event={speed:vel,vx,x:px,s:ps,intensity:Math.max(event?.intensity||0,energy)};
        continue;
      }
      let intensity=0;
      if(hit.along){
        ps+=hit.shift;
        if(hit.shift<0){
          const delta=Math.max(0,vel-c.speed);
          if(delta>0){
            const truck=c.type===3;
            vel-=delta*(p.nitroActive?.09:truck?.23:.16);
            c.speed=vel+Math.min(6,delta*.13);
            let dir=Math.abs(c.x-px)>.15?Math.sign(c.x-px):c.lane<2?-1:1;
            if(!c.impact && c.to===c.lane){
              if(!clear(c,c.lane+dir,p))dir=-dir;
              if(clear(c,c.lane+dir,p)){
                c.to+=dir;
                c.indicator=dir;
                c.change=0;
                c.duration=truck?1.76:1.31;
              }else if(Math.abs(c.x-px)>.25)dir=Math.sign(c.x-px);
            }
            if(c.to!==c.lane)dir=Math.sign(c.to-c.lane);
            c.kick=dir*Math.min(truck?5:7.8,delta*.285);
          }
          if(c.impact<=0)c.cool=0;
          intensity=delta/30;
        }else{
          const delta=Math.max(0,c.speed-vel);
          c.speed=Math.max(0,vel-1);c.brake=1;
          vel+=Math.min(3,delta*.15);intensity=delta/22;
        }
      }else{
        const sign=Math.sign(hit.shift);
        // Never resolve a second contact back into the first vehicle, nor past
        // the guardrail. The adjacent car takes the remaining lateral impulse
        // and eases back into its lane once clear.
        const corrected=clamp(px+hit.shift,minX,maxX);
        const displaced=corrected-px-hit.shift;
        c.offsetX+=displaced;
        c.x+=displaced;
        px=corrected;
        if(sign>0)minX=px;else maxX=px;
        const rel=Math.max(0,sign*(c.vx-vx));
        intensity=(rel+Math.abs(vel-c.speed)*.07)/11;
        vx=sign*(Math.min(4,rel*.36)+.75)+c.vx;
        if(c.impact<=0){
          vel*=.961;
          c.kick=-sign*Math.min(5,rel*.54+1);
        }
      }
      if(!c.impact && intensity>.11)emit(c,p,'impact',clamp(intensity,0,1),side,ps+clamp(ahead,-2.3,2.3),px+clamp(dx,-1,1));
      event={speed:vel,vx,x:px,s:ps,intensity:Math.max(event?.intensity||0,c.impact>0||intensity<.064?0:clamp(intensity,0,1))};
      c.impact=1.28;
    }
    // A displacement can close a gap to an earlier car that was just clear
    // in the sweep. Separate that car without a second impulse to the player.
    if(event)for(const c of ordered){
      if(c.spin)continue;
      const residual=contact(ps,px,p.yaw||0,ps,px,c,true);
      if(!residual)continue;
      if(residual.along)c.s-=residual.shift;
      else {c.x-=residual.shift;c.offsetX-=residual.shift;}
      c._ahead=false;c.impact=1.28;
    }
    // A turning body can be squeezed between the player and the barrier.
    // Resolve only the remaining distance after side travel is exhausted,
    // keeping the player's longitudinal speed and steering fully responsive.
    for(let pass=0;pass<4;pass++){
      let repair=false;
      if(pass<3)for(const c of cars)if(c.active&&c.spin&&secondary(c,p,true))repair=true;
      for(const c of cars)if(c.active&&Math.abs(c.s-ps)<7){
        const h=contact(ps,px,p.yaw||0,ps,px,c,true);
        if(!h)continue;
        repair=true;
        if(h.along)c.s-=h.shift;
        else{
          const bound=8.94-.5*(Math.abs(Math.sin(c.yaw))*c.spec.l+Math.abs(Math.cos(c.yaw))*c.spec.w);
          const x=c.x;
          c.x=clamp(x-h.shift,-bound,bound);
          if(!c.spin)c.offsetX+=c.x-x;
          const rest=h.shift+c.x-x;
          if(Math.abs(rest)>1e-5){
            px=clamp(px+rest,-limitX,limitX);
            if(vx*rest<0)vx*=.43;
            event={speed:vel,vx,x:px,s:ps,intensity:event?.intensity||0};
          }
        }
      }
      if(!repair)break;
    }
    previousS=ps;previousX=px;
    return event;
  }
  return {cars,events,step,reset};
}

// One indexed body per silhouette. panel encodes PBR/lighting roles rather than
// incurring a separate draw for every window, spoke, brake disc and lamp.
class Shell {
  constructor(){this.p=[];this.n=[];this.r=[];this.uv=[];this.idx=[];}
  vertex(x,y,z,role,nx,ny,nz,u=0,v=0){
    this.p.push(x,y,z);this.n.push(nx,ny,nz);this.uv.push(u,v);this.r.push(role);
  }
  quad(a,b,c,d,role){
    const i=this.r.length;
    const u=new T.Vector3(b[0]-a[0],b[1]-a[1],b[2]-a[2]);
    const v=new T.Vector3(d[0]-a[0],d[1]-a[1],d[2]-a[2]);
    u.cross(v).normalize();
    for(const t of [a,b,c,d])this.vertex(...t,role,u.x,u.y,u.z);
    this.idx.push(i,i+1,i+2,i,i+2,i+3);
  }
  box(x,y,z,w,h,l,role){
    const a=x-w*.5,b=x+w*.5,c=y-h*.5,d=y+h*.5,e=z-l*.5,f=z+l*.5;
    this.quad([a,c,f],[b,c,f],[b,d,f],[a,d,f],role);
    this.quad([b,c,e],[a,c,e],[a,d,e],[b,d,e],role);
    this.quad([a,d,f],[b,d,f],[b,d,e],[a,d,e],role);
    this.quad([b,c,f],[a,c,f],[a,c,e],[b,c,e],role);
    this.quad([b,c,f],[b,c,e],[b,d,e],[b,d,f],role);
    this.quad([a,c,e],[a,c,f],[a,d,f],[a,d,e],role);
  }
  geometry(){
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(this.p,3));
    g.setAttribute('normal',new T.Float32BufferAttribute(this.n,3));
    g.setAttribute('uv',new T.Float32BufferAttribute(this.uv,2));
    g.setAttribute('panel',new T.Float32BufferAttribute(this.r,1));
    g.setIndex(this.idx);
    return g;
  }
  read(data){
    const view=new DataView(data),n=view.getUint32(0,true);
    for(let i=0;i<n;i++){
      const o=i*14+4;
      this.vertex(view.getInt16(o,true)*.0001,view.getInt16(o+2,true)*.0001,view.getInt16(o+4,true)*.0001,
        view.getUint8(o+9),view.getInt8(o+6)/127,view.getInt8(o+7)/127,view.getInt8(o+8)/127,
        view.getInt16(o+10,true)*.0001,view.getInt16(o+12,true)*.0001);
    }
    this.idx.push(...new Uint16Array(data,n*14+4));
    return this;
  }
}
function plate(s,x,y,z,w,type,far){
  s.box(x,y,z,w,.126,.018,14);
  if(far)return;
  s.box(x-w*.44,y,z+.011,w*.102,.121,.005,15);
  const serial=['TE 8874','UA 9173','AJ 2260','CT 4926'][type];
  const bars={' ':0,0:119,1:36,2:93,3:109,4:46,5:107,6:123,7:37,8:127,9:111,
    A:63,C:83,E:91,H:62,J:116,K:58,L:82,R:26,T:90,U:118};
  for(let i=0;i<7;i++){
    const dx=x+w*(-.325+i*.122);
    const size=w*.065;
    const bits=bars[(serial||('TK '+(2814+type*103)))[i]];
    for(let j=0;j<7;j++) if(bits&(1<<j)){
      const vertical=j%3!==0;
      const px=vertical?dx+((j%3)-1.5)*size:dx;
      const py=y+[.033,.016,.016,0,-.016,-.016,-.033][j];
      const hw=vertical?.0035:size*.5,hh=vertical?.016:.0035;
      s.quad([px-hw,py-hh,z+.010],[px+hw,py-hh,z+.010],[px+hw,py+hh,z+.010],[px-hw,py+hh,z+.010],3);
    }
  }
}
function classicBody(data,type){
  const s=new Shell().read(data),spec=fleet[type],blue=type===16;
  plate(s,...spec.plate,.492,type,false);
  for(const side of [-1,1]){
    const [x,y,z]=spec.tail;
    s.box(side*x,y,z,blue?.141:.217,.109,.021,6);
    s.box(side*(blue?.75:.608),y,z+.012,.041,.092,.011,side<0?7:8);
    const [hx,hy,hz]=spec.head;
    if(type===18){
      const base=s.r.length;
      for(let j=0;j<16;j++){
        const a=j*P/8;
        s.vertex(side*hx+.079*Math.cos(a),hy+.079*Math.sin(a),hz,5,0,0,-1);
        if(j>=2)s.idx.push(base,base+j,base+j-1);
      }
    }else s.box(side*hx,hy,hz,.218,.121,.067,5);
  }
  return s.geometry();
}
function sportBody(data,type,far){
  const s=new Shell().read(data),spec=fleet[type];
  if(spec.plate)plate(s,...spec.plate,.344,type,far);
  const [x,y,z]=spec.tail;
  if(type!==5){
    for(const side of [-1,1])s.box(side*x,y-.063,z+.007,.065,.026,.016,side<0?7:8);
  }
  return s.geometry();
}
function importedBody(data,type,far){
  const s=new Shell().read(data);
  for(let i=0;i<s.r.length;i++)if(s.r[i]===7&&s.p[i*3]>0)s.r[i]=8;
  plate(s,type===2?-.42:0,[.67,.76,.63][type],[2.186,2.16,2.164][type],.335,type,far);
  s.box(0,.31,-[2.281,2.16,2.166][type],.321,.156,.018,14);
  if(type===0){
    s.box(0,1.007,1.743,.326,.018,.027,13);
    for(const side of [-1,1]){
      s.box(side*.539,.611,2.162,.125,.028,.015,side<0?7:8);
      s.box(side*.631,.673,2.134,.115,.027,.022,13);
    }
  }
  return s.geometry();
}
// Cab-over delivery van with a roll-up loading door and a recessed chassis.
// Only the closer mesh receives hardware and door slats.
function delivery(far){
  const s=new Shell(),box=s.box.bind(s);
  box(0,.59,.15,1.54,.47,6.43,3);
  box(0,2.267,1.018,2.338,2.594,4.88,16);
  box(0,.925,1.024,2.4,.12,4.94,4);
  box(0,3.582,1.017,2.39,.064,4.938,4);
  box(0,2.272,3.466,2.345,2.574,.054,3);
  box(0,2.28,3.493,2.14,2.409,.042,16);
  box(0,.729,3.407,2.3,.23,.231,3);
  box(0,.366,3.361,2.148,.1,.172,4);
  box(0,.746,3.535,.517,.183,.045,4);
  plate(s,0,.746,3.56,.446,3,far);
  box(0,1.275,-2.525,2.138,.678,1.928,1);
  box(0,.674,-3.247,2.136,.568,.539,1);
  box(0,.846,-3.529,1.07,.76,.048,3);
  box(0,.42,-3.458,2.104,.138,.199,4);
  box(0,.418,-3.561,.462,.126,.014,14);
  box(0,1.981,-2.423,2.068,.797,1.727,2);
  s.quad([1.027,1.578,-3.49],[-1.027,1.578,-3.49],[-1.014,2.384,-3.28],[1.014,2.384,-3.28],2);
  box(0,2.45,-2.404,2.128,.176,1.83,1);
  box(0,1.977,-1.663,2.112,.93,.205,1);
  box(0,3.486,3.521,.368,.043,.021,13);
  for(const side of [-1,1]){
    const x=side*1.12;
    box(x,2.27,3.48,.094,2.49,.095,4);
    box(x,3.512,3.528,.089,.055,.018,6);
    box(side*.923,.735,3.531,.249,.117,.044,6);
    box(side*.747,.735,3.531,.084,.117,.042,side<0?7:8);
    box(side*.797,.847,-3.534,.394,.181,.047,5);
    box(side*1.047,.831,-3.526,.072,.151,.048,side<0?7:8);
    box(side*.793,.539,3.36,.085,.304,.113,3);
    box(side*1.094,1.817,-3.118,.193,.041,.057,3);
    box(side*1.183,1.959,-3.109,.094,.289,.108,3);
    box(side*1.028,1.979,-3.256,.064,.872,.077,1);
    box(side*.94,.46,2.392,.414,.664,.05,3);
    box(side*.922,.615,-.411,.367,.456,1.99,4);
    if(far)continue;
    box(side*1.024,2.248,3.525,.027,2.297,.035,4);
    box(side*.981,1.102,3.549,.178,.053,.07,3);
    box(side*1.058,1.912,-2.262,.037,.682,.088,3);
    box(side*1.074,1.412,-1.799,.022,.077,.174,3);
    box(side*1.097,.591,-.357,.043,.251,1.741,3);
    for(let i=0;i<5;i++){
      box(side*1.174,1.077,-1.249+1.121*i,.027,.089,.131,17);
      box(side*1.093,1.317+.46*i,3.542,.141,.091,.044,4);
      box(side*1.104,1.317+.46*i,3.567,.028,.028,.016,3);
    }
    for(let i=0;i<11;i++)box(side*1.172,2.293,-1.287+i*.46,.008,2.312,.014,18);
    for(let i=0;i<9;i++)box(side*(.138+i*.122),.937,3.503,.09,.059,.031,i%2?11:14);
  }
  if(!far){
    for(let i=0;i<13;i++)box(0,1.219+i*.173,3.515,2.034,.009,.01,18);
    for(let i=0;i<6;i++)box(0,.53+i*.127,-3.557,.962,.022,.026,4);
    box(0,1.188,3.527,.41,.062,.041,4);
    box(0,1.145,3.555,.309,.04,.024,3);
  }
  return s.geometry();
}
// Beyond 130 metres use a silhouette derived from each car's wheelbase,
// beltline, roof section and exact lamp centres. At this point a sedan is
// typically under 12 pixels tall. Preserve signals and the roof highlight.
function distantBody(type){
  const s=new Shell(),spec=fleet[type],sport=type>=4,boxy=type===8;
  const w=sport?spec.w*.44:[.864,.842,.885][type],l=sport?spec.l*.5:[2.27,2.141,2.16][type];
  const belt=sport?spec.h*(boxy?.64:.691):[.861,1.086,1.167][type];
  const rear=sport?l-(boxy?.21:.68):type?l-.13:l-.61;
  const ring=(y,x,a,b)=>[[-x,y,b],[x,y,b],[x,y,a],[-x,y,a]];
  const skirt=ring(.117,w*.95,-l+.12,l-.12),base=ring(.306,w,-l,l);
  const hood=ring(belt,w*.98,-l+.174,spec.tail[2]-.13);
  const glass=ring(belt,w*.953,-l+(sport?(boxy?1.2:1.467):type?.88:1.24),rear);
  const roof=ring(spec.h-.035,w*.802,glass[2][2]+.66,rear-(type?.2:.63));
  const band=(a,b,k)=>{
    for(let i=0;i<4;i++)s.quad(a[i],a[(i+1)%4],b[(i+1)%4],b[i],k);
  };
  band(skirt,base,3);band(base,hood,1);s.quad(...hood,1);
  band(glass,roof,2);s.quad(...roof,1);
  for(const side of [-1,1]){
    const x=spec.tail[0]*side,y=spec.tail[1],z=sport?Math.max(l-.03,spec.tail[2]+.014):spec.tail[2]+.014;
    s.box(x,y,z,boxy?.074:sport?.237:type?.147:.288,boxy?.63:sport?.086:.142,.054,6);
    s.box(x,y-.108,z,.105,.059,.042,side<0?7:8);
    s.box(side*(spec.head?.[0]??.628),spec.head?.[1]??(type?.744:.526),-l+.03,.296,.135,.112,5);
  }
  return s.geometry();
}
// One local unit radius, +X is the outboard side. Disc sits behind the spokes.
function wheelGeometry(far){
  const s=new Shell(),segments=far?10:24;
  const ring=(x0,r0,x1,r1,role,n=segments)=>{
    const xy=(x,r,j)=>[x,r*Math.cos(j*P*2/n),r*Math.sin(j*P*2/n)];
    for(let i=0;i<n;i++)s.quad(xy(x0,r0,i),xy(x1,r1,i),xy(x1,r1,i+1),xy(x0,r0,i+1),role);
  };
  if(far===2){
    ring(-.33,1,.33,1,3,7);
    ring(.33,1,.33,.56,3,7);
    ring(.33,.56,.33,.001,4,7);
    return s.geometry();
  }
  ring(-.33,.965,.252,1,3);
  ring(.252,1,.33,.901,3);
  ring(.33,.901,.33,.698,3);
  ring(.33,.698,.317,.631,4);
  ring(.317,.631,.174,.631,3);
  ring(.16,.632,.16,.01,9);
  ring(.317,.185,.317,.001,4,far?8:16);
  const spokes=far?5:10;
  for(let i=0;i<spokes;i++){
    const a=i*2*P/spokes, v=(r,b)=>[.309,r*Math.cos(a+b),r*Math.sin(a+b)];
    s.quad(v(.14,-.261),v(.673,-.102),v(.673,.041),v(.14,.249),4);
  }
  return s.geometry();
}
function surface(street,map=null){
  const material=new T.MeshStandardMaterial({
    map,roughness:.33,metalness:.32,side:T.DoubleSide,envMapIntensity:.91
  });
  material.customProgramCacheKey=()=>map?'fleet:classic-1':'fleet:city-paint-2';
  material.onBeforeCompile=shader=>{
    shader.uniforms.liveStreet=street;
    shader.vertexShader=`
      attribute float panel;
      attribute vec4 pigment;
      attribute vec2 roadPosition;
      attribute vec4 lighting;
      varying vec3 vBase;
      varying float mappedPanel;
      varying vec3 vFlux;
      varying vec2 vFinish;
      varying vec3 vCarRoad;
      `+shader.vertexShader.replace('#include <begin_vertex>',`
        #include <begin_vertex>
        // Surface roughness and metalness are independent for every painted part.
        int k=int(panel+0.5);
        mappedPanel=k==12?1.:0.;
        vBase=k==12?vec3(1.):pigment.rgb;
        vFinish=vec2(.207,.4);
        vec3 localRoad=mat3(instanceMatrix)*transformed;
        vCarRoad=vec3(roadPosition.x+localRoad.x,localRoad.y,roadPosition.y-localRoad.z);
        vFlux=vec3(0.);
        if(k==2){vBase=vec3(.013,.023,.031);vFinish=vec2(.126,.48);}
        if(k==3){vBase=vec3(.010,.011,.013);vFinish=vec2(.66,0.);}
        if(k==4){vBase=vec3(.53,.525,.51);vFinish=vec2(.265,.79);}
        if(k==5){vBase=vec3(.45,.5,.54);vFlux=vec3(1.88,2.04,2.29)*min(lighting.x,1.);vFinish=vec2(.118,.42);}
        if(k==6||k==11||k==13){
          vBase=vec3(.205,.003,.006);vFinish=vec2(.16,.34);
          float dim=k==13?0.:k==11?.25:1.8;
          vFlux=vec3(1.,.011,.003)*(dim*(.63+.37*min(1.,lighting.x)+2.1*max(.0,lighting.x-1.))+(k==11?.12:3.6)*lighting.y);
        }
        if(k==7||k==8){
          vBase=vec3(.193,.061,.004);
          vFlux=vec3(2.9,.723,.018)*(k==7?max(-lighting.z,0.):max(lighting.z,0.));
        }
        if(k==9){
          vBase=vec3(.054,.048,.045);vFinish=vec2(.46,.54);
          vFlux=vec3(2.8,lighting.w*1.06,.033)*smoothstep(.22,1.,lighting.w);
        }
        if(k==16){vBase=vec3(.728,.742,.758);vFinish=vec2(.347,.25);}
        if(k==17){vBase=vec3(.9,.32,.003);vFlux=vec3(1.,.17,.004);}
        if(k==18){vBase=vec3(.36,.364,.372);vFinish=vec2(.4,.2);}
        if(k==14){vBase=vec3(.764,.738,.66);vFinish=vec2(.385,.115);}
        if(k==15){vBase=vec3(.002,.049,.217);vFinish=vec2(.41,.14);}
        // Contact occlusion along rocker panels and undersides.
        if(k!=9)vBase*=mix(.58,1.,smoothstep(.12,.65,position.y));
      `);
    shader.fragmentShader=`
      uniform samplerCube liveStreet;
      varying vec3 vBase;
      varying float mappedPanel;
      varying vec3 vFlux;
      varying vec2 vFinish;
      varying vec3 vCarRoad;
      `+shader.fragmentShader
        .replace('#include <color_fragment>',`
          #include <color_fragment>
          diffuseColor.rgb = vBase*mix(vec3(1.),diffuseColor.rgb,mappedPanel);
        `)
        .replace('#include <metalnessmap_fragment>',`
          #include <metalnessmap_fragment>
          metalnessFactor = vFinish.y;
          roughnessFactor = vFinish.x;
          totalEmissiveRadiance += vFlux;
        `)
        .replace('#include <opaque_fragment>',`
          // Reuse the moving street probe on nearby glossy panels. Its
          // sampler is detached during the six capture views.
          if(textureSize(liveStreet,0).x>1 && vFinish.x<.4 && dot(vFlux,vFlux)<.001){
            float distanceFade=1.-smoothstep(10.,42.,length(vViewPosition));
            float glass=1.-smoothstep(.126,.21,vFinish.x);
            float paint=1.-smoothstep(.25,.29,vFinish.x);
            float mask=paint*distanceFade;
            if(mask>.005){
              vec3 view=normalize(vViewPosition);
              vec3 ray=inverseTransformDirection(reflect(-view,normal),viewMatrix);
              vec3 streetLight=textureLod(liveStreet,ray,mix(2.1,1.1,glass)+1.8*(1.-distanceFade)).rgb;
              float rim=pow(1.-clamp(dot(normal,view),0.,1.),4.);
              float coat=mix(.216,.42,glass)+.55*rim;
              outgoingLight=mix(outgoingLight,1.14*streetLight,mask*coat);
            }
          }
          // Glints move with the road rather than the camera. Use the same
          // amber lights as the columns at s=16+32*n on both sides.
          if(dot(vFlux,vFlux)<.05){
            vec3 N=inverseTransformDirection(normal,viewMatrix);
            vec3 V=inverseTransformDirection(normalize(vViewPosition),viewMatrix);
            float dz=mod(vCarRoad.z,32.)-16.;
            float falloff=1.-smoothstep(10.,16.,abs(dz));
            vec3 warm=vec3(1.,.54,.23);
            for(int j=0;j<2;j++){
              vec3 L=normalize(vec3(float(j)*13.-6.5-vCarRoad.x,8.12-vCarRoad.y,dz));
              float spec=max(0.,dot(normalize(V+L),N));
              float glint=pow(spec,mix(182.,22.,vFinish.x));
              outgoingLight+=warm*falloff*(diffuseColor.rgb*.48*max(dot(L,N),0.)+
                glint*(1.-smoothstep(.24,.65,vFinish.x))*1.42);
            }
            // A pale wash of the player's headlights across the rear bumper.
            float beam=smoothstep(.87,.965,V.z)*(1.-smoothstep(9.,36.,length(vViewPosition)));
            outgoingLight+=diffuseColor.rgb*vec3(.6,.55,.46)*beam*max(N.z,0.);
          }
          #include <opaque_fragment>
        `);
  };
  return material;
}
function batch(scene,geometry,material,max,name){
  const mesh=new T.InstancedMesh(geometry,material,max);
  geometry.computeBoundingBox();
  const bounds=new T.Box3();
  let faces=0,probeX=0;
  mesh.name=name;
  const pigment=new T.InstancedBufferAttribute(new Float32Array(4*max),4);
  const lighting=new T.InstancedBufferAttribute(new Float32Array(4*max),4);
  const highway=new T.InstancedBufferAttribute(new Float32Array(2*max),2);
  geometry.setAttribute('roadPosition',highway);
  geometry.setAttribute('pigment',pigment);
  geometry.setAttribute('lighting',lighting);
  for(const attr of [mesh.instanceMatrix,pigment,lighting,highway])attr.setUsage(T.DynamicDrawUsage);
  mesh.frustumCulled=false;
  mesh.count=0;
  mesh.receiveShadow=true;
  mesh.castShadow=false;
  scene.add(mesh);
  return {mesh, begin(x){
    mesh.count=0;
    probeX=x;
    faces=0;
  },add(matrix,c,lights){
    bounds.copy(geometry.boundingBox).applyMatrix4(matrix);
    faces|=probeFaces(bounds,-probeX,-probeHeight,0);
    const i=mesh.count++;
    mesh.setMatrixAt(i,matrix);
    highway.setXY(i,c.lateral,c.arc%32);
    pigment.setXYZW(i,c.paint.r,c.paint.g,c.paint.b,1);
    lighting.setXYZW(i,lights,c.brake,c.blink,c.heat);
  },finish(){
    // Main and wet-road cameras still see the full original batch.
    mesh.layers.mask=1|faces;
    mesh.visible=!!mesh.count;
    if(mesh.count>0)mesh.instanceMatrix.needsUpdate=pigment.needsUpdate=lighting.needsUpdate=highway.needsUpdate=true;
  }};
}
function contactShadow(scene){
  const geometry=new T.PlaneGeometry(1,1);geometry.rotateX(-P*.5);
  const n=64,bytes=new Uint8Array(n*n*4);
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    const u=(x+.5)*2/n-1,v=(y+.5)*2/n-1;
    const dist=(Math.abs(u)**4+Math.abs(v)**4)**.25;
    const i=(y*n+x)*4;
    bytes[i]=bytes[i+1]=bytes[i+2]=255;
    bytes[i+3]=Math.round(221*smooth(clamp((1-dist)/.474,0,1)));
  }
  const map=new T.DataTexture(bytes,n,n,T.RGBAFormat);
  map.magFilter=map.minFilter=T.LinearFilter;
  map.needsUpdate=true;
  const mesh=new T.InstancedMesh(geometry,new T.MeshBasicMaterial({
    map,color:0x100f13,transparent:true,opacity:.9,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2
  }),limit);
  mesh.name='Traffic / contact';
  mesh.count=0;
  mesh.frustumCulled=false;
  scene.add(mesh);return mesh;
}
// A shared cookie drawn in one instanced pass for both axles. No per-car point
// lights or shadow atlas updates. Intensity is connected to brake pressure.
function spillLight(scene){
  const geometry=new T.PlaneGeometry(1,1);geometry.rotateX(-P*.5);
  const n=96,data=new Uint8Array(n*n*4);
  for(let i=0;i<n;i++)for(let j=0;j<n;j++){
    const t=i/(n-1),x=Math.abs(j*2/(n-1)-1),o=(i*n+j)*4;
    const spot=(x-.364-.12*t)/(.17+.46*t);
    const alpha=Math.exp(-spot*spot*1.35)*smooth(clamp(t/.163,0,1))*
      smooth(1-t)*smooth(clamp((1-x)/.17,0,1));
    data[o]=data[o+1]=data[o+2]=255;data[o+3]=Math.round(255*alpha);
  }
  const map=new T.DataTexture(data,n,n,T.RGBAFormat);
  map.magFilter=map.minFilter=T.LinearFilter;
  map.needsUpdate=true;
  const mesh=new T.InstancedMesh(geometry,new T.MeshBasicMaterial({
    map,transparent:true,blending:T.AdditiveBlending,depthWrite:false,
    polygonOffset:true,polygonOffsetFactor:-1
  }),limit*2);
  mesh.name='Traffic / lights';
  // Two narrow broken reflection lobes under each pair of rear lamps.
  // World distance, rather than vehicle UV, anchors highlights to the pavement.
  mesh.wetness={value:0}
  mesh.distanceMark={value:0}
  mesh.material.onBeforeCompile=shader=>{
    shader.uniforms.surfaceWet=mesh.wetness
    shader.uniforms.distanceMark=mesh.distanceMark
    shader.vertexShader='varying vec2 vRoadMark; uniform float distanceMark;\n'+shader.vertexShader
      .replace('#include <project_vertex>',`
        #include <project_vertex>
        vec3 pt=(instanceMatrix*vec4(transformed,1.)).xyz;
        vRoadMark=vec2(pt.x,distanceMark-pt.z);`)
    shader.fragmentShader='varying vec2 vRoadMark; uniform float surfaceWet;\n'+shader.fragmentShader
      .replace('#include <map_fragment>',`
        #include <map_fragment>
        if(vColor.r>vColor.b*3.&&surfaceWet>.01){
          float t=vMapUv.y;
          float stretch=1.-smoothstep(.12,1.,t);
          float grain=sin(13.7*vRoadMark.y+6.4*vRoadMark.x)+.55*sin(22.3*vRoadMark.x-33.1*vRoadMark.y);
          float variance=1.-smoothstep(.05,.32,fwidth(vRoadMark.y));
          float x=abs(vMapUv.x*2.-1.)-.353+.018*grain*variance;
          float width=.068+.06*t;
          float streak=exp(-x*x/(width*width))*smoothstep(.0,.096,t)*stretch;
          streak*=.73+.26*variance*grain;
          diffuseColor.a=mix(diffuseColor.a,streak+.10*diffuseColor.a,surfaceWet);
        }`)
  }
  mesh.frustumCulled=false;mesh.count=0;
  mesh.setColorAt(0,new T.Color(1,1,1));
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  mesh.instanceColor.setUsage(T.DynamicDrawUsage);
  scene.add(mesh);
  return mesh;
}
// A single small additive draw for the optical glow around the lamp lenses.
function coronas(scene){
  const n=64,rgba=new Uint8Array(n*n*4);
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    const u=(x+.5)*2/n-1,v=(y+.5)*2/n-1;
    const r2=u*u+v*v;
    const a=.54*Math.exp(-r2*64)+.24*Math.exp(-r2*5)+.22*Math.exp(-u*u*6-v*v*230);
    const i=4*(y*n+x);
    rgba[i]=rgba[i+1]=rgba[i+2]=255;
    rgba[i+3]=Math.round(255*a);
  }
  const map=new T.DataTexture(rgba,n,n,T.RGBAFormat);
  map.minFilter=map.magFilter=T.LinearFilter;
  map.needsUpdate=true;
  const mat=new T.MeshBasicMaterial({map,transparent:true,blending:T.AdditiveBlending,depthWrite:false,fog:false});
  const flare=new T.InstancedMesh(new T.PlaneGeometry(1,1),mat,limit*4);
  flare.name='Traffic / lamp glow';
  flare.count=0;
  flare.frustumCulled=false;
  flare.setColorAt(0,new T.Color(1,1,1));
  flare.instanceMatrix.setUsage(T.DynamicDrawUsage);
  flare.instanceColor.setUsage(T.DynamicDrawUsage);
  scene.add(flare);
  return flare;
}
function view(scene,cars,loaded){
  const street=scene.userData.trafficReflection={value:null};
  const material=surface(street);
  const batches=[],shadow=contactShadow(scene),spill=spillLight(scene),glow=coronas(scene);
  const light=new T.Color();
  const add=(geometry,mat,count,name)=>{
    const b=batch(scene,geometry,mat,count,'Traffic / '+name);
    batches.push(b);return b;
  };
  const bodies=fleet.map(({name},i)=>{
    if(i===0)return [0,1].map(lod=>add(importedBody(loaded[lod],i,lod),material,limit,name+lod));
    if(fleet[i].map){
      const {mesh,texture}=loaded[4+2*(i-4)];
      const classic=add(classicBody(mesh,i),surface(street,texture),limit,name);
      return [classic,classic,classic];
    }
    if(i>=4){
      const close=[0,1].map(lod=>add(sportBody(loaded[4+2*(i-4)+lod],i,lod),material,limit,name+lod));
      return [...close,add(distantBody(i),material,limit,name+'-distance')];
    }
    if(i===3)return [0,1].map(lod=>add(delivery(lod),material,limit,name+lod));
    const m=add(importedBody(loaded[i+1],i,false),material,limit,name);
    return [m,m];
  });
  for(let i=0;i<3;i++)bodies[i].push(add(distantBody(i),material,limit,fleet[i].name+'-distance'));
  bodies[3].push(bodies[3][1]);
  const wheels=[0,1,2].map(lod=>add(wheelGeometry(lod),material,limit*4,'wheels'+lod));
  const root=new T.Matrix4(),m=new T.Matrix4(),local=new T.Matrix4(),rot=new T.Matrix4(),chassis=new T.Matrix4();
  function render(p,road,lights=true,rear=false,alpha=1){
    shadow.count=0;
    spill.count=0;glow.count=0;
    const wet=.14+.86*(p.rain||0)*(1-.76*(p.cover||0));
    spill.wetness.value=wet;spill.distanceMark.value=p.s%4096;
    for(const b of batches)b.begin(p.x);
    const base=road(p.s);
    for(const c of cars)if(c.active){
      const smoothS=mix(c.lastS,c.s,alpha);
      const z=p.s-smoothS;
      if(z>(rear?rearRange:22) || z< -frontRange)continue;
      const {l,w,wb,r}=c.spec;
      c.arc=smoothS;
      c.lateral=mix(c.lastX,c.x,alpha);
      const x=c.lateral+road(smoothS)-base;
      const bearing=c.yaw??c.angle,delta=(c.lastYaw??bearing)-bearing;
      const yaw=-Math.atan(slope(smoothS))-bearing-(1-alpha)*Math.atan2(Math.sin(delta),Math.cos(delta));
      const dist=Math.abs(z);
      const lod=dist>130?2:dist>(c.type===0?19:c.type>=4?28:45)?1:0;
      const tunnel=p.biome==='tunnel';
      const shade=tunnel?1:typeof lights==='boolean'?(lights?1:0):Number(lights)||0;
      c.blink=c.indicator && ((p.time+c.phase)% .72)<.374?c.indicator:0;
      root.makeRotationY(yaw).setPosition(x,0,z);
      // Tilt the complete rig during an impact. Only suspension dive is
      // applied independently of the hubs. Keep road decals horizontal.
      chassis.copy(root);
      if(c.lift||c.pitch||c.bank){
        const pivot=.44*c.spec.h;
        chassis.multiply(local.makeTranslation(0,pivot+(c.lift||0),0));
        chassis.multiply(local.makeRotationX(c.pitch||0));
        chassis.multiply(local.makeRotationZ(c.bank||0));
        chassis.multiply(local.makeTranslation(0,-pivot,0));
      }
      m.multiplyMatrices(chassis,local.makeRotationX(c.accel*.00188));
      bodies[c.type][lod].add(m,c,shade);
      m.multiplyMatrices(root,local.makeScale(w*1.483,1,l*1.232));
      m.elements[13]=.015;
      shadow.setMatrixAt(shadow.count++,m);
      if(dist<245 && shade>0){
        const fade=smooth(clamp((245-dist)/108,0,1));
        const [tx,ty,tz]=c.spec.tail;
        const f=shade*fade*(.52+c.brake*.68);
        const size=1+c.brake*.4+Math.min(.83,dist*.006);
        for(const side of [-1,1]){
          local.makeScale(size,size*.853,1).setPosition(side*tx,ty,tz+.04);
          m.multiplyMatrices(chassis,local);
          glow.setMatrixAt(glow.count,m);
          glow.setColorAt(glow.count++,light.setRGB(f,f*.0045,f*.002));
          if(rear || z>0 || c.spin || Math.cos(bearing)<.3){
            const front=c.type===3?-3.59:c.type===0?-2.17:-2.14;
            const lamp=c.spec.head;
            local.makeScale(-size,size*.85,-1).setPosition(side*(lamp?.[0]??tx),lamp?.[1]??beamHeights[c.type],lamp?.[2]??front);
            m.multiplyMatrices(chassis,local);
            glow.setMatrixAt(glow.count,m);
            glow.setColorAt(glow.count++,light.setRGB(.55*fade,.55*fade,.54*fade));
          }
        }
      }
      if(dist<67){
        const near=smooth(clamp((67-dist)/18,0,1));
        if(shade>0){
          const f=(tunnel?.095:.063)*near*shade;
          local.makeScale(4.17,1,11.2).setPosition(0,.017,-l*.5-5.25);
          m.multiplyMatrices(root,local);
          spill.setMatrixAt(spill.count,m);
          spill.setColorAt(spill.count++,light.setRGB(f*.915,f*.947,f));
        }
        if(c.brake>.04 || tunnel || wet>.01){
          const f=((tunnel?.042:.033)+c.brake*.128+wet*(.17+.33*c.brake))*near;
          const trail=2.81+wet*Math.min(10,dist*.39);
          local.makeScale(-3.7,1,-trail).setPosition(0,.019,l*.5+trail*.5-.13);
          m.multiplyMatrices(root,local);
          spill.setMatrixAt(spill.count,m);
          spill.setColorAt(spill.count++,light.setRGB(f,f*.03,f*.01));
        }
      }
      const steer=c.steer+(road(c.s+2)+road(c.s-2)-2*road(c.s))*.25*wb;
      for(const axle of [-1,1])for(const side of [-1,1]){
        const axis=axle<0?0:1,track=c.spec.track[axis],radius=c.spec.radius?.[axis]??r;
        local.makeRotationY((side<0?P:0)-(axle<0?steer:0));
        local.multiply(rot.makeRotationX(side*c.roll));
        local.multiply(rot.makeScale(radius,radius,radius));
        local.setPosition(side*track,radius,c.spec.z[axis]);
        m.multiplyMatrices(chassis,local);
        wheels[lod].add(m,c,shade);
      }
    }
    shadow.visible=!!shadow.count;
    shadow.instanceMatrix.needsUpdate=true;
    glow.visible=!!glow.count;
    glow.instanceMatrix.needsUpdate=glow.instanceColor.needsUpdate=true;
    spill.visible=!!spill.count;
    spill.instanceMatrix.needsUpdate=spill.instanceColor.needsUpdate=true;
    for(const b of batches)b.finish();
  }
  return render;
}
export async function createTraffic(scene){
  const sim=simulation();
  const base=new URL('../assets/traffic/',import.meta.url);
  const load=async path=>{
    const response=await fetch(new URL(path,base));
    if(!response.ok)throw Error(path+' '+response.status);
    return response.arrayBuffer();
  };
  const loader=new T.TextureLoader();
  async function classic({name,map}){
    const [mesh,texture]=await Promise.all([load(name+'.bin'),loader.loadAsync(new URL(map,base).href)]);
    texture.colorSpace=T.SRGBColorSpace;
    texture.flipY=false;
    texture.anisotropy=4;
    return {mesh,texture};
  }
  const models=fleet.slice(4).flatMap(spec=>spec.map?[classic(spec),null]:
    [load(spec.name+'.bin'),load(spec.name+'-far.bin')]);
  const loaded=await Promise.all([...['altezza.bin','altezza-far.bin','mpv.bin','suv.bin'].map(load),...models]);
  return {...sim,render:view(scene,sim.cars,loaded)};
}
