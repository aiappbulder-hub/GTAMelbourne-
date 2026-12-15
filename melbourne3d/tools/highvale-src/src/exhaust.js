// Adapted from the local UltraDrive exhaust event timings. The Meridian rig
// faces -Z. These are the centres of the four Object_18 rims in root space,
// including the 37.3 mm body mount offset.
import * as T from 'three'
const up=new T.Vector3(0,1,0)
const {smoothstep,clamp}=T.MathUtils
const rng=Math.random

// A bounded set of velocity-oriented puffs. Position is world space for
// condensate and sparks, and vehicle space for the pressurised gas jets.
function sprites(parent,name,count,smoke=false){
  const g=new T.InstancedBufferGeometry().copy(new T.PlaneGeometry())
  const data=new T.InstancedInterleavedBuffer(new Float32Array(count*12),12)
  data.setUsage(T.DynamicDrawUsage)
  for(const [i,key] of ['particle','motion','heat'].entries()){
    g.setAttribute(key,new T.InterleavedBufferAttribute(data,4,i*4))
  }
  const material=new T.ShaderMaterial({
    transparent:true,depthWrite:false,blending:smoke?T.NormalBlending:T.AdditiveBlending,
    vertexShader:`
      attribute vec4 particle,motion,heat;
      varying vec2 offset;
      varying vec4 tone;
      void main(){
        vec4 centre=modelViewMatrix*vec4(particle.xyz,1.);
        vec2 v=(modelViewMatrix*vec4(motion.xyz,0.)).xy;
        vec2 f=normalize(v+vec2(0.,.0001));
        offset=uv*2.-1.;
        vec2 scale=particle.w*vec2(1.,1.+min(length(v)*.26,1.18));
        if(heat.a<0.)scale.y+=clamp(length(v)*.016,.015,.236);
        centre.xy+=mat2(f.y,-f.x,f.x,f.y)*(offset*scale);
        gl_Position=projectionMatrix*centre;
        tone=heat;
      }`,
    fragmentShader:`
      varying vec2 offset;
      varying vec4 tone;
      void main(){
        float q=dot(offset,offset);
        if(q>=1.)discard;
        float age=tone.x, strength=tone.y;
        vec2 uv=offset*3.6;
        float noise=sin(uv.x*1.75+sin(uv.y+tone.z)+age*6.)*sin(uv.y*2.4+tone.z);
        ${smoke?`
          float alpha=pow(1.-q,2.2)*(.84+noise*.16)*strength;
          gl_FragColor=vec4(vec3(.61,.648,.674),alpha);
        `:`
          vec3 rgb;
          float alpha;
          if(tone.w<0.){
            rgb=mix(vec3(4.2,2.81,1.12),vec3(3.,.58,.04),age);
            alpha=(1.-age)*(1.-q)*strength;
          }else{
            float density=max(0.,1.-q*(1.+.29*noise));
            vec3 blue=vec3(.072,.34,2.72);
            vec3 orange=mix(vec3(2.24,.118,.009),vec3(3.7,1.43,.117),density*density);
            rgb=tone.w>1.5?mix(vec3(.43,1.1,3.4),vec3(.018,.18,2.73),age):mix(blue,orange,smoothstep(.087,.42,age));
            rgb+=vec3(.56,.39,.27)*pow(density,5.);
            alpha=density*density*strength*(1.-age*age);
          }
          gl_FragColor=vec4(rgb,alpha);
        `}
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  })
  const mesh=new T.Mesh(g,material)
  mesh.name='Exhaust / '+name;mesh.frustumCulled=false
  mesh.visible=false;mesh.renderOrder=smoke?11:14
  g.instanceCount=0;parent.add(mesh)
  const pool=Array.from({length:count},()=>({p:new T.Vector3(),v:new T.Vector3()}))
  let cursor=0
  return {
    spawn([x,z,h,yaw=0],life,size,level){
      const o=pool[cursor]
      cursor=(cursor+1)%count
      o.p.set(x+.024*Math.sin(yaw),h,z+.024*Math.cos(yaw))
      o.size=size;o.level=level;o.seed=rng()*12;o.t=0;o.life=life
      return o
    },
    reset(){for(const o of pool)o.life=0;mesh.visible=false;g.instanceCount=0},
    advance(dt,step){
      let i=0
      for(const o of pool){
        if(!o.life||(o.t+=dt)>=o.life)continue
        const age=o.t/o.life
        step(o,age,Math.min(o.t,dt))
        o.p.toArray(data.array,i);data.array[i+3]=o.radius
        o.v.toArray(data.array,i+4)
        data.array[i+8]=age;data.array[i+9]=o.gain;data.array[i+10]=o.seed
        data.array[i+11]=o.spark?-1:o.nitro?2:1
        i+=12
      }
      if(i){data.clearUpdateRanges();data.addUpdateRange(0,i);data.needsUpdate=true}
      mesh.visible=i>0
      return g.instanceCount=i/12
    }
  }
}

function glows(root,car){
  const m=new T.ShaderMaterial({
    transparent:true,blending:T.AdditiveBlending,depthWrite:false,
    uniforms:{flash:{value:0},boost:{value:0}},
    vertexShader:`varying vec2 coord;
      void main(){
        coord=uv*2.-1.;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`varying vec2 coord;
      uniform float flash,boost;
      void main(){
        vec2 p=coord*vec2(1.,.79);
        float light=pow(max(0.,1.-dot(p,p)),3.)*(1.-smoothstep(.77,1.,abs(coord.y)));
        gl_FragColor=vec4(mix(vec3(1.,.264,.056),vec3(.08,.33,1.),boost),light*flash);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  })
  const geo=new T.PlaneGeometry(1.14,2.06)
  const group=new T.Group()
  group.name='Exhaust / reflected flash';group.visible=false
  for(const s of [-1,1]){
    const glow=new T.Mesh(geo,m)
    glow.rotation.x=-Math.PI/2;glow.position.set(.465*s,.022,2.88)
    glow.renderOrder=9;group.add(glow)
  }
  root.add(group)
  return (energy,boost=0)=>{
    m.uniforms.flash.value=energy
    m.uniforms.boost.value=boost
    group.visible=energy>.008
    if(group.visible){
      const pipes=car.spec.pipes
      for(let i=0;i<2;i++){
        const [x,z,h,yaw=0]=pipes[i%pipes.length],glow=group.children[i]
        glow.visible=i<pipes.length
        glow.position.set(x+.439*Math.sin(yaw),.022,z+.439*Math.cos(yaw))
        glow.rotation.set(-Math.PI/2,yaw,0,'YXZ')
      }
    }
  }
}

export function makeExhaust(scene,car,audio){
  const root=car.root,smoke=sprites(scene,'vapour',112,true)
  const jets=sprites(root,'flame',320),sparks=sprites(scene,'sparks',92)
  const illuminate=glows(root,car)
  const stats={bursts:0,pops:0,flame:0,smoke:0,sparks:0,flash:0}
  const queue=[],last=new T.Vector3()
  let currentCar=car.type,active=false,gear=1,peak=0,throttle=0,cooldown=0,fade=0,vent=0,flash=0,boost=0,jetClock=0
  function burst(power,pops){
    const level=clamp(power,.2,1)
    queue.length=0
    queue.push({t:0,level,duration:.12+.2*level,main:true,phase:0})
    if(pops){
      let delay=.06
      const count=2+Math.floor(rng()*3)
      for(let i=0;i<count;i++){
        delay+=.05+rng()*.09
        queue.push({t:-delay,level:level*.6,duration:.035+rng()*.04,main:false,phase:0})
      }
    }
    throttle=0;cooldown=.35;stats.bursts++
  }
  function fire(event,dt,state){
    const {level,duration,main}=event
    event.t+=dt
    if(event.t<0)return
    if(!event.started){
      event.started=true
      if(!main)stats.pops++
      audio?.exhaust?.(level,main,state.inside)
      flash=Math.max(flash,level)
      if(main||rng()<.5)for(const pipe of car.spec.pipes){
        const n=Math.round((3+7*level)*.4)
        for(let j=0;j<n;j++){
          const a=sparks.spawn(pipe,.18+.29*rng(),.005+rng()*.004,level)
          a.spark=true;a.p.applyMatrix4(root.matrixWorld)
          a.v.set((rng()-.5)*4,rng()*2.61-.33,5+7*rng()-.92*state.speed).applyAxisAngle(up,pipe[3]||0).applyQuaternion(root.quaternion)
        }
      }
    }
    const progress=Math.min(.97,event.t*.88/duration)
    event.phase+=Math.min(dt,duration)*145
    while(event.phase>=1){
      event.phase--
      for(const pipe of car.spec.pipes){
        const strength=level*(1-smoothstep(progress,.49,1))
        const a=jets.spawn(pipe,.098+.061*rng(),(.054+.028*rng())*(.63+.56*strength),strength)
        a.nitro=false
        a.v.set((rng()-.5)*.81,.08+.22*rng(),(5+3*level)*(.85+.27*rng())).applyAxisAngle(up,pipe[3]||0)
        a.p.x+=(rng()-.5)*.029;a.p.y+=(rng()-.5)*.022
        // Sub-frame birth times keep the newest pulse at the pipe rim
        // even if a low frame rate emits many puffs in one update.
        a.t=Math.min(dt,Math.floor(event.phase)/145+.001)-dt
      }
    }
  }
  function update(dt,state,p={}){
    const speed=Math.abs(state.speed),kmh=speed*3.6
    const jump=currentCar!==car.type||last.distanceToSquared(root.position)>(2+speed*dt*1.5)**2
    currentCar=car.type
    last.copy(root.position)
    if(!state.engine||!active||jump){
      if(active||state.engine){
        smoke.reset();jets.reset();sparks.reset();queue.length=0;illuminate(0)
        stats.flame=stats.smoke=stats.sparks=stats.flash=0
        gear=state.gear;peak=throttle=flash=cooldown=vent=boost=jetClock=0
        fade=1-smoothstep(kmh,3,35)
      }
      active=!!state.engine
    }
    if(!active||dt<=0)return
    dt=Math.min(.1,dt)
    root.updateWorldMatrix(true,false)
    peak=Math.max(state.rpm||0,peak-5000*dt)
    const gas=state.gas||0
    throttle=Math.max(gas,throttle-2*dt)
    cooldown-=dt
    if(gear!==state.gear){
      if(cooldown<=0&&gear>=1&&state.gear>gear&&kmh>12&&peak>2500)burst((peak-2500)/4500,false)
      else if(cooldown<=0&&state.gear>=1&&state.gear<gear&&kmh>25)burst(.5,true)
      gear=state.gear
    }else if(cooldown<=0&&gear>0&&throttle>.75&&gas<.15&&state.rpm>4800)burst(.45,true)
    const target=1-smoothstep(kmh,3,35)
    fade+=(target-fade)*Math.min(1,dt*(target<fade?4:1.5))
    vent+=dt*18*fade
    while(vent>=1){
      vent--
      for(const pipe of car.spec.pipes){
        const a=smoke.spawn(pipe,.76+rng()*.51,.085+.064*rng(),fade*(.065+.026*(p.rain||0)))
        a.p.applyMatrix4(root.matrixWorld)
        a.v.set((rng()-.5)*.34,.12+.18*rng(),.93+.58*rng()-.68*state.speed).applyAxisAngle(up,pipe[3]||0).applyQuaternion(root.quaternion)
      }
    }
    flash*=Math.exp(-14*dt)
    boost+=(clamp(state.nitroActive||0,0,1)-boost)*Math.min(1,dt*(state.nitroActive?17:7))
    if(boost>.035){
      jetClock+=dt*159
      while(jetClock>=1){
        jetClock--
        for(const pipe of car.spec.pipes){
          const a=jets.spawn(pipe,.112+.047*rng(),.061+.024*rng(),boost*(.58+rng()*.37))
          a.nitro=true
          a.v.set((rng()-.5)*.32,(rng()-.38)*.29,8.1+3.7*boost+1.05*rng()).applyAxisAngle(up,pipe[3]||0)
          a.t=Math.min(dt,Math.floor(jetClock)/159+.001)-dt
        }
      }
    }
    for(let i=queue.length-1;i>=0;i--){
      const event=queue[i]
      fire(event,dt,state)
      if(event.t>=event.duration)queue.splice(i,1)
    }
    stats.smoke=smoke.advance(dt,(o,a,h)=>{
      o.v.multiplyScalar(Math.exp(-2*h))
      o.v.y+=h*.69;o.v.x+=h*(p.wind||0)*.38
      o.p.addScaledVector(o.v,h)
      o.gain=o.level*(1-a)**2;o.radius=o.size*(.55+3.8*a)
    })
    stats.flame=jets.advance(dt,(o,a,h)=>{
      o.v.z*=Math.exp(-5*h);o.v.y+=h*1.78
      o.p.addScaledVector(o.v,h)
      o.radius=o.size*(.73+.54*Math.sin(a*Math.PI))
      o.gain=.69*o.level*(1-.68*a)
    })
    stats.sparks=sparks.advance(dt,(o,a,h)=>{
      o.v.multiplyScalar(Math.exp(-.72*h));o.v.y-=9.8*h
      o.p.addScaledVector(o.v,h)
      if(o.p.y<root.position.y+.013){
        o.p.y=root.position.y+.013
        o.v.y=Math.abs(o.v.y)*.31
      }
      o.gain=.95*o.level;o.radius=o.size
    })
    stats.flash=Math.max(flash,.78*boost)*(.33+.29*(p.night||0)+.16*(p.wet||0))
    illuminate(stats.flash,boost)
  }
  return {update,stats}
}
