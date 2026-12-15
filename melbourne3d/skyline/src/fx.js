import * as T from 'three'
import {road,slope,playerLimit,clamp} from './drive.js'

// Periodic multiscale noise. The second channel is independent and advects
// the first so each cloud curls as it rises rather than scaling a fixed sprite.
function eddies(){
  let seed=85163
  const W=128,field=new Float32Array(W*W*2),ease=t=>t*t*(3-2*t)
  for(let ch=0;ch<2;ch++)for(let n=4;n<=64;n*=2){
    const weight=.479*Math.pow(n/4,-.87)
    const grid=Float32Array.from({length:n*n},()=>((seed=Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
    for(let j=0;j<W;j++)for(let i=0;i<W;i++){
      const a=i*n/W,b=j*n/W,x=Math.floor(a),y=Math.floor(b),u=ease(a-x),v=ease(b-y)
      const x1=(x+1)%n,j0=y*n,j1=((y+1)%n)*n
      const k=grid[j0+x]*(1-u)+grid[j0+x1]*u,l=grid[j1+x]*(1-u)+grid[j1+x1]*u
      field[2*(i+j*W)+ch]+=((1-v)*k+v*l)*weight
    }
  }
  const t=new T.DataTexture(Uint8Array.from(field,v=>255*clamp(v)),W,W,T.RGFormat)
  t.wrapS=t.wrapT=T.RepeatWrapping
  t.minFilter=T.LinearMipmapLinearFilter;t.magFilter=T.LinearFilter
  t.generateMipmaps=true;t.needsUpdate=true
  return t
}

const smokeVertex=`
  attribute vec4 anchor,shape,dye;
  varying vec3 local;
  varying vec4 mist;
  varying vec3 tone;
  void main(){
    vec4 eye=viewMatrix*vec4(anchor.xyz,1.);
    float size=anchor.w;
    vec2 q=position.xy;
    float angle=shape.x;
    vec2 swirl=mat2(cos(angle),sin(angle),-sin(angle),cos(angle))*q;
    local=vec3(swirl,anchor.y/size+q.y);
    mist=vec4(shape.yz,shape.w*smoothstep(.68,1.83,-eye.z),dye.w);
    tone=dye.rgb;
    eye.xy+=size*q;
    gl_Position=projectionMatrix*eye;
  }`

const smokeFragment=`
  uniform sampler2D curls;
  varying vec3 local;
  varying vec4 mist;
  varying vec3 tone;
  void main(){
    float fire=mist.w;
    float age=mist.x;
    vec2 q=local.xy;
    vec2 st=q*vec2(.35,.28)+vec2(mist.y,-age*.28);
    vec2 n=texture2D(curls,st).rg-.5;
    vec2 fine=texture2D(curls,2.65*st+n*.18+vec2(.43,age*.52)).rg-.5;
    vec2 turbulent=n+.43*fine;
    float rr=dot(q,q);
    float strength=1.-rr+.99*turbulent.x+.33*turbulent.y;
    float density=smoothstep(.055,.92,strength)*(1.-smoothstep(.49,1.,rr));
    density*=smoothstep(-.08,.19,local.z)*mist.z;
    float light=clamp(.62-.34*rr+1.24*turbulent.y+.33*turbulent.x,0.,1.);
    vec3 color=tone*(.47+.82*light);
    if(fire>0.){
      float T=clamp(fire*(.77+.58*turbulent.x+.78*turbulent.y+.36*fine.x-.39*rr),0.,1.);
      vec3 hot=mix(vec3(.34,.028,.006),vec3(3.36,.423,.018),smoothstep(.10,.53,T));
      hot=mix(hot,vec3(6.6,3.35,.68),smoothstep(.44,.81,T));
      hot+=vec3(1.45,2.98,2.29)*smoothstep(.74,1.,T);
      color=mix(color,hot,smoothstep(.015,.34,T));
    }
    gl_FragColor=vec4(color,density);
  }`

// Radiance uses the same pool for tumbling incandescent chips, a soft
// billboard flash and a pool of orange light laid flat across the pavement.
const sparkVertex=`
  attribute vec4 anchor,shape,dye;
  varying vec4 energy;
  varying vec3 local;
  void main(){
    vec2 q=position.xy;
    vec4 eye=viewMatrix*vec4(anchor.xyz,1.);
    energy=vec4(dye.rgb,dye.a*smoothstep(.54,1.54,-eye.z));
    local=vec3(q,shape.w);
    if(shape.w<.5){
      vec3 v=mat3(viewMatrix)*shape.xyz;
      vec2 d=v.xy-v.z*eye.xy/min(-.1,eye.z);
      vec2 along=d/max(.00001,length(d));
      vec2 across=vec2(-along.y,along.x);
      float radius=anchor.w+.00051*max(0.,-eye.z);
      eye.xy+=q.x*radius*across+q.y*along*(length(d)+radius);
    }else if(shape.w<1.5){
      eye.xy+=q*anchor.w;
    }else{
      eye+=viewMatrix*vec4(q.x*anchor.w,0.,q.y*anchor.w*1.31,0.);
    }
    gl_Position=projectionMatrix*eye;
  }`
const sparkFragment=`
  varying vec4 energy;
  varying vec3 local;
  void main(){
    float r=dot(local.xy,local.xy);
    float fade=1.-smoothstep(.0,1.,r);
    if(local.z<.5)fade*=.76+.24*local.y;
    else fade*=.23*exp(-2.*r)+.77*exp(-11.*r);
    gl_FragColor=vec4(energy.rgb,energy.a*fade);
  }`

function batch(scene,name,max,fire){
  const g=new T.InstancedBufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0,1,-1,0,-1,1,0,1,1,0],3))
  g.setIndex([0,1,2,2,1,3])
  for(const key of ['anchor','shape','dye']){
    g.setAttribute(key,new T.InstancedBufferAttribute(new Float32Array(4*max),4).setUsage(T.DynamicDrawUsage))
  }
  const material=new T.ShaderMaterial({
    uniforms:fire?{}:{curls:{value:eddies()}},
    transparent:true,depthWrite:false,side:T.DoubleSide,
    blending:fire?T.AdditiveBlending:T.NormalBlending,
    vertexShader:fire?sparkVertex:smokeVertex,fragmentShader:fire?sparkFragment:smokeFragment
  })
  material.forceSinglePass=true
  const mesh=new T.Mesh(g,material)
  mesh.frustumCulled=false;mesh.name=name
  mesh.layers.set(1);mesh.renderOrder=fire?6:5
  mesh.visible=false;scene.add(mesh)
  const {anchor,shape,dye}=g.attributes
  let n=0
  return {
    put(x,y,z,r,a,b,c,d,e,f,h,j){
      if(n>=max)return
      anchor.setXYZW(n,x,y,z,r);shape.setXYZW(n,a,b,c,d);dye.setXYZW(n,e,f,h,j)
      n++
    },
    finish(){
      mesh.visible=n>0
      g.instanceCount=n
      if(n)anchor.needsUpdate=shape.needsUpdate=dye.needsUpdate=true
      n=0
    }
  }
}


// The simulation advances in road coordinates. Store smoke and sparks there,
// too, so recentering the highway never pulls a plume along with the player.
const fifo=n=>Array.from({length:n},()=>({end:-1}))
const lerp=(a,b,t)=>a+(b-a)*t
export function createFX(scene){
  const smoke=batch(scene,'Tyre haze and ignition plumes',156,false)
  const glow=batch(scene,'Contact flashes, hot chips and embers',488,true)
  const clouds=fifo(156),chips=fifo(448),fires=fifo(8)
  let seed,cp,sp,fp,lastId,driftCarry,wallCarry
  let time,lastS,lastX,lastYaw
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223)>>>0)/4294967296
  const signed=()=>rand()*2-1
  function reset(){
    for(const array of [clouds,chips,fires])for(const particle of array)particle.end=-1
    cp=sp=fp=driftCarry=wallCarry=0
    seed=7187;time=lastId=-1
    smoke.finish();glow.finish()
  }
  function puff(t,x,y,s,vx,vy,v,life,radius,strength,flame){
    const m=clouds[cp++%clouds.length]
    m.t=t;m.end=t+life;m.x=x;m.y=y;m.s=s;m.vx=vx;m.vy=vy;m.v=v
    m.radius=radius;m.strength=strength;m.flame=flame
    m.seed=rand()*3.14;m.spin=signed()*1.56
  }
  function chip(t,x,y,s,vx,vy,v,life,size){
    const m=chips[sp++%chips.length]
    m.t=t;m.end=t+life;m.x=x;m.y=y;m.s=s;m.vx=vx;m.vy=vy;m.v=v
    m.radius=size;m.seed=rand()
  }

  function collision(event){
    const {s,x,time:t}=event
    const e=clamp(event.energy??1),blast=event.type==='blast'
    const v=event.speed||0,vx=event.vx||0
    const count=blast?108:Math.round(9+35*e)
    for(let i=0;i<count;i++){
      const a=rand()*6.2832,r=(blast?14:9)*(.35+e*.65)*rand()
      const speed=v*(.45+rand()*.55)+r*Math.sin(a)
      chip(t+.046*rand(),x+signed()*.22,.47+rand()*.22,s+signed()*.25,
        vx*.62+r*Math.cos(a),signed()*2+(blast?rand()*10:rand()*3),speed,
        .23+rand()*(blast?1.27:.59),.009+.024*rand())
    }
    if(!blast)return
    const f=fires[fp++%fires.length]
    f.t=t;f.end=t+1.36;f.emit=t;f.x=x;f.s=s;f.v=v;f.vx=vx;f.e=.75+e*.25
    f.side=event.side||1
    f.car=event.car
    f.spawnId=event.spawnId
    // Stagger the breakout into a central flash and rolling outer lobes.
    for(let i=0;i<12;i++){
      const a=i*2.4,r=i<4?1.3:3.8
      puff(t+rand()*.053,x+.61*Math.cos(a),.79+rand()*.51,s+.76*Math.sin(a),
        vx*.72+r*Math.cos(a),.8+rand()*4.3,v*.93+r*Math.sin(a),
        1.07+.89*rand(),1.05+rand()*.71,.92,1.27+rand()*.3)
    }
  }

  function wake(p,dt){
    const link=clamp((p.speed-3)/8)
    const slip=Math.abs((p.vx||0)*Math.cos(p.yaw)-p.speed*Math.sin(p.yaw)-1.284*(p.yawV||0))
    const slide=clamp((p.slip-.27)*1.49)*clamp((slip-.36)*.76)
    const strength=Math.max(slide,clamp((p.hand-.1)*1.21))*link*(1-.64*(p.rain||0))
    if(strength>.04){
      const rate=26+.62*p.speed
      driftCarry+=dt*rate
      while(driftCarry>=1){
        driftCarry--
        const age=driftCarry/rate,u=1-age/dt
        const s=lerp(lastS,p.s,u),x=lerp(lastX,p.x,u)
        const a=lerp(lastYaw,p.yaw,u)+Math.atan(slope(s))
        const co=Math.cos(a),si=Math.sin(a)
        for(let side=-1;side<=1;side+=2){
          const wheelS=s-side*.919*si-1.284*co
          const wheelX=x+side*.919*co-1.284*si+road(s)-road(wheelS)
          puff(p.time-age,wheelX,.119,wheelS,side*(.7+rand()*.66)+.37*(p.vx||0),
            .48+.79*rand(),p.speed*(.41+.13*rand()),.77+rand()*.59,
            .69+.48*rand(),strength*(.36+.21*rand()),0)
        }
      }
    }else driftCarry=0
    const gap=playerLimit(p.yaw)-Math.abs(p.x)
    if(!p.launching&&gap<.113&&p.speed>5){
      const side=Math.sign(p.x),rate=37+p.speed*1.48
      wallCarry+=dt*rate
      while(wallCarry>=1){
        wallCarry--
        const age=wallCarry/rate
        const s=lerp(lastS,p.s,1-age/dt)+(side*p.yaw<-.035?-1.72:1.9)
        chip(p.time-age,side*9.118,.31+rand()*.365,s,-side*(rand()*5.8+.18),signed()*3.76,
          p.speed*(.31+.53*rand()),.18+rand()*.54,.008+.021*rand())
      }
    }else wallCarry=0
  }

  function trail(f,p,alpha,origin){
    const age=p.time-f.t,c=f.car
    if(c&&(!c.active||c.spawnId!==f.spawnId)){f.end=-1;return}
    const pinned=!!c
    let x=pinned?lerp(c.lastX??c.x,c.x,alpha):clamp(f.x+f.vx*age,-8.74,8.74)
    let s=pinned?lerp(c.lastS??c.s,c.s,alpha):f.s+f.v*age
    let y=.77
    if(pinned){
      // Keep the hottest patch attached to the same quarter panel through
      // the spin. Detached smoke above it falls back independently.
      const yaw=c.yaw??c.angle??0,delta=(c.lastYaw??yaw)-yaw
      const a=Math.atan(slope(s))+yaw+(1-alpha)*Math.atan2(Math.sin(delta),Math.cos(delta))
      const side=(c.spec?.w??1.86)*.29*f.side,rear=(c.spec?.l??4.6)*.27
      const axleS=s-rear*Math.cos(a)-side*Math.sin(a)
      x+=road(s)-road(axleS)+side*Math.cos(a)-rear*Math.sin(a)
      s=axleS
      y=(c.lift||0)+(c.spec?.h??1.45)*.61
    }
    const a=clamp(age/1.29),heat=1-a*a
    const strength=f.e*heat*(.85+.097*Math.cos(age*73)+.053*Math.sin(age*97))
    const xx=x+road(s)-origin,z=p.s-s
    const hot=Math.exp(-age*11)
    glow.put(xx,y+.46,z,3.56+2.4*hot,0,0,0,1,2.1+hot*2.6,.384+hot*.53,.047+hot*.15,.65*strength)
    const groundX=clamp(x,-7.2,7.2)
    glow.put(xx+groundX-x,.021,z,Math.min(5.17,9.14-Math.abs(groundX)),0,0,0,2,3.18+hot*4,.644+.94*hot,.091+.16*hot,strength)
    while(f.emit<=p.time){
      const t=f.emit
      f.emit+=.028+.03*a
      const v=pinned?c.speed??f.v:f.v
      const vx=pinned?c.vx||0:f.vx
      const x0=x+.87*signed(),s0=s+1.48*signed()-v*(p.time-t)
      puff(t,x0,y+.33*rand(),s0,.71*vx+signed()*.84,1.61+rand()*2.71,
        v*(.68+.31*rand()),1.03+rand()*.96,.596+rand()*.81,.8*heat,1.17*(1-a*.65))
      for(let i=0;i<3;i++)chip(t,x0,y,s0,vx*.55+signed()*4.27,rand()*5.91,
        v*(.48+rand()*.53),.31+rand()*.88,.009+rand()*.014)
    }
  }

  function cloudsAt(p,origin){
    const t=p.time
    for(let i=0;i<clouds.length;i++){
      // Oldest layers first, so ring wrap does not change the compositing.
      const m=clouds[(cp+i)%clouds.length]
      if(t>=m.end||m.t>t)continue
      const age=t-m.t,u=age/(m.end-m.t),fire=m.flame>0
      const drag=fire?1.93:3.2,d=(1-Math.exp(-drag*age))/drag
      const s=m.s+m.v*d,z=p.s-s
      if(Math.abs(z)>128)continue
      const x=m.x+road(s)-origin+m.vx*d+.19*age*Math.sin(m.seed+4.91*age)
      const y=m.y+m.vy*age*(1-.25*u)
      const radius=m.radius*(fire?.51+.83*(1-Math.exp(-age*8)):.27+1.37*Math.sqrt(u))
      const density=m.strength*(1-u*u)*clamp((1-u)*3)*clamp(age*(fire?36:64))
      const spin=m.seed*2+age*m.spin
      if(fire){
        const heat=m.flame*clamp(1.33-age*2.19)
        smoke.put(x,y,z,radius,spin,age*1.3,m.seed,density,.093,.071,.059,heat)
      }else{
        // Cool material off the road, with red spill near the brake lamps.
        const brake=clamp(p.hand+p.brake)*Math.exp(-age*7)
        smoke.put(x,y,z,radius,spin,age,m.seed,density,.497+brake*.68,.485,.489,0)
      }
    }
  }
  function sparksAt(p,origin){
    for(const m of chips){
      if(m.end<=p.time||p.time<m.t)continue
      const a=p.time-m.t,u=a/(m.end-m.t)
      const drag=Math.exp(-1.67*a),d=(1-drag)/1.67
      const s=m.s+m.v*d,z=p.s-s
      if(Math.abs(z)>96)continue
      const x=m.x+m.vx*d
      if(Math.abs(x)>9.13)continue
      let y=m.y+a*(m.vy-5.21*a),vy=m.vy-10.42*a
      if(y<0){
        // One damped rebound; the last few glowing particles then go dark.
        const bounce=(m.vy+Math.sqrt(m.vy*m.vy+20.84*m.y))/10.42
        const q=a-bounce,up=.318*(10.42*bounce-m.vy)
        y=q*(up-5.21*q);vy=up-10.42*q
        if(y<0)continue
      }
      const h=.0047+.004*m.seed
      const hot=1-u
      const brightness=hot*(.79+.21*Math.cos(65*a+6*m.seed))
      glow.put(x+road(s)-origin,y,z,m.radius,
        (m.vx+m.v*slope(s))*drag*h,vy*h,-m.v*drag*h,0,
        5.61,.29+1.94*hot,.061+.59*hot*hot,brightness)
    }
  }

  function update(p,dt,cars,alpha=1,events=cars?.events){
    if(p.time<time||time>=0&&(p.time-time>.48||Math.abs(lastS-p.s)>52))reset()
    const elapsed=time<0?0:Math.min(.1,p.time-time)
    if(events){
      let id=lastId
      for(const e of events){
        if(!e||e.id<=lastId||e.time>p.time)continue
        id=Math.max(id,e.id)
        if(p.time-e.time<.35)collision(e)
      }
      lastId=id
    }
    if(elapsed>0)wake(p,elapsed)
    const origin=road(p.s)
    for(const f of fires)if(f.end>p.time)trail(f,p,alpha,origin)
    cloudsAt(p,origin)
    sparksAt(p,origin)
    smoke.finish();glow.finish()
    time=p.time;lastS=p.s;lastX=p.x;lastYaw=p.yaw
  }
  reset()
  return {reset,update}
}

