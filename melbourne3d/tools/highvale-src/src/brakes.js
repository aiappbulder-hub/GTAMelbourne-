// Meridian's world-space version of the local Hanami brake-work, tyre
// smoke and rubber deposit effects. The two axles can heat independently.
import * as T from 'three'
import {tintRotor} from './rotorHeat.js'
import {clamp,smooth,rand,roadInfo} from './atlas.js'

const isRoad=(world,x,z)=>world?world.land(x,z)==='road':roadInfo(x,z)<0

export function rotors(root){
  const surfaces=[[],[]]
  for(const [k,name] of ['FrontR','FrontL','RearR','RearL'].entries()){
    const wheel=root.getObjectByName(name)
    wheel?.traverse(node=>{
      if(node.material?.name!=='rotor')return
      const material=node.material=node.material.clone()
      // Respect the source mesh holes, hub and spokes. Only the annulus
      // in contact with the pads runs hot. Source vertex coordinates are Z-up.
      material.customProgramCacheKey=()=> 'meridian-brake-ring'
      material.onBeforeCompile=s=>{
        s.vertexShader='varying vec2 rotorUV;\n'+s.vertexShader.replace('#include <begin_vertex>',`
          #include <begin_vertex>
          rotorUV=position.yz-(position.y>0.?vec2(1.486594,.29366):vec2(-1.33484,.294425));
        `)
        s.fragmentShader='varying vec2 rotorUV;\n'+s.fragmentShader.replace('#include <emissivemap_fragment>',`
          #include <emissivemap_fragment>
          float ringDistance=length(rotorUV);
          float annulus=smoothstep(.073,.105,ringDistance)*(1.-smoothstep(.166,.18,ringDistance));
          totalEmissiveRadiance*=annulus*(.91+.09*cos(ringDistance*471.));
        `)
      }
      surfaces[k>>1].push(material)
    })
  }
  return (front,rear)=>{
    for(let i=0;i<2;i++){
      for(const m of surfaces[i])tintRotor(m.emissive,i?rear:front)
    }
  }
}

// Segments do not share vertices with the previous ring slot. An interrupted
// slide, respawn or ring wrap cannot leave a line diagonally across the map.
function rubber(scene,world,car){
  const capacity=384,geometry=new T.BufferGeometry()
  const points=new T.BufferAttribute(new Float32Array(capacity*8*3),3).setUsage(T.DynamicDrawUsage)
  const details=new T.BufferAttribute(new Float32Array(capacity*8*4),4).setUsage(T.DynamicDrawUsage)
  geometry.setAttribute('position',points);geometry.setAttribute('deposit',details)
  const indices=[]
  for(let i=0;i<capacity*8;i+=4)indices.push(i,i+1,i+2,i+1,i+3,i+2)
  geometry.setIndex(indices)
  const age={value:0}
  const material=new T.ShaderMaterial({
    uniforms:{age},transparent:true,depthWrite:false,side:T.DoubleSide,
    forceSinglePass:true,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-2,
    vertexShader:`
      attribute vec4 deposit;
      uniform float age;
      varying vec3 tread;
      void main(){
        tread=vec3(deposit.xy,deposit.z*(1.-smoothstep(2.,16.,age-deposit.w)));
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec3 tread;
      void main(){
        float across=abs(tread.x);
        float channels=min(across,abs(across-.47));
        float water=.47+.53*smoothstep(.014,.074,channels);
        float grain=.83+.085*sin(546.*tread.x+1.6*cos(tread.y))+.08*sin(tread.y*42.);
        float edge=1.-smoothstep(.72,.98,across+.031*sin(tread.y*22.));
        gl_FragColor=vec4(.009,.008,.007,tread.z*grain*edge*water);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  })
  const m=new T.Mesh(geometry,material)
  m.name='street detail / tyre tracks';m.frustumCulled=false;m.renderOrder=-1
  m.visible=false;scene.add(m)
  const a={},b={}
  let active=false,n=0,slot=0,phase=0
  function section(i,p,side){
    for(let j=0;j<2;j++){
      const t=2*j-1,w=side*car.spec.track[1]+t*car.spec.radius[1]*.372
      const x=p.x+w*p.c,z=p.z-w*p.s
      points.setXYZ(i+j,x,(world?.height(x,z)||0)+.005,z)
      details.setXYZW(i+j,t,p.v,p.pressure,p.born)
    }
  }
  return (dt,c,pressure,rain,jump)=>{
    age.value+=dt*(1+4*rain)
    if(jump||n&&age.value-a.born>16){
      m.visible=active=false;n=slot=phase=age.value=0
      geometry.setDrawRange(0,0)
    }
    const track=car.spec.track[1],axle=car.spec.z[1]
    const s=Math.sin(c.yaw),co=Math.cos(c.yaw)
    const x=c.x+s*axle,z=c.z+co*axle
    if(pressure<.005||!isRoad(world,x+track*co,z-track*s)||!isRoad(world,x-track*co,z+track*s)){
      active=false;return n
    }
    const d=active?Math.hypot(x-a.x,z-a.z):0
    if(active&&d<.28)return n
    phase+=d
    Object.assign(b,{x,z,s,c:co,v:phase,born:age.value,pressure})
    if(active&&d<11){
      const k=slot*8
      section(k,a,-1);section(k+2,b,-1);section(k+4,a,1);section(k+6,b,1)
      n=Math.min(n+1,capacity);slot=(slot+1)%capacity
      geometry.setDrawRange(0,n*12)
      for(const attr of [points,details]){
        // Upload a single ring slot per rendered frame.
        attr.clearUpdateRanges()
        attr.addUpdateRange(k*attr.itemSize,8*attr.itemSize);attr.needsUpdate=true
      }
      m.visible=true
    }
    active=true;Object.assign(a,b)
    return n
  }
}

function tyreSmoke(scene,car){
  const cap=160,r=rand(98412)
  const g=new T.InstancedBufferGeometry().copy(new T.PlaneGeometry(2,2))
  const field=new T.InstancedBufferAttribute(new Float32Array(4*cap),4).setUsage(T.DynamicDrawUsage)
  const detail=new T.InstancedBufferAttribute(new Float32Array(4*cap),4).setUsage(T.DynamicDrawUsage)
  g.setAttribute('centre',field);g.setAttribute('life',detail)
  const material=new T.ShaderMaterial({
    transparent:true,depthWrite:false,
    vertexShader:`
      attribute vec4 centre,life;
      varying vec2 at;
      varying vec4 puff;
      void main(){
        vec4 eye=modelViewMatrix*vec4(centre.xyz,1.);
        vec2 shift=position.xy*centre.w*vec2(1.,.87);
        at=position.xy;
        puff=vec4(life.xyz,life.w+dot(viewMatrix[1].xy,shift));
        puff.x*=smoothstep(.53,1.67,-eye.z);
        eye.xy+=shift;
        gl_Position=projectionMatrix*eye;
      }`,
    fragmentShader:`
      varying vec2 at;
      varying vec4 puff;
      void main(){
        float d=dot(at,at);
        if(d>=1.)discard;
        vec2 uv=at*5.3+vec2(puff.y,puff.z*2.);
        float wisps=.77+.23*sin(uv.y+sin(uv.x*1.74))*cos(uv.x+sin(uv.y*2.4));
        float alpha=pow(1.-d,1.72)*wisps*smoothstep(.01,.15,puff.w)*puff.x;
        gl_FragColor=vec4(.59,.61,.64,alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  })
  const mesh=new T.Mesh(g,material)
  mesh.name='street detail / brake smoke';mesh.renderOrder=8;mesh.visible=false
  mesh.frustumCulled=false;scene.add(mesh)
  const pool=Array.from({length:cap},()=>({life:0,t:0}))
  let cursor=0,phase=0,vapor=0
  function emit(x,y,z,side,s,c,strength,skid,age){
    const o=pool[cursor]
    cursor=(cursor+1)%cap
    const spread=(r()*.65+.32)*(skid?1:.44)
    o.x=x;o.y=y;o.z=z;o.dx=side*c*spread;o.dz=-side*s*spread
    o.dy=(skid?.36:.24)+r()*.29
    o.t=age;o.life=.73+.39*r();o.seed=r()*12
    o.alpha=strength*(skid?.248:.075);o.growth=skid?.87:.34
  }
  return (dt,c,p,rootY,strength,front,rear,dx,dz,jump)=>{
    if(jump){phase=vapor=0;for(const o of pool)o.life=0}
    const track=car.spec.track[1],axle=car.spec.z[1]
    const s=Math.sin(c.yaw),co=Math.cos(c.yaw)
    const speed=Math.abs(c.speed)
    if(strength>.03&&!jump){
      const hz=Math.min(72,speed/.36)
      phase+=dt*hz
      while(phase>=1){
        const lag=--phase/hz
        for(const side of [-1,1])emit(c.x-dx*lag/dt+axle*s+side*track*co,rootY+.103,
          c.z-dz*lag/dt+axle*co-side*track*s,side,s,co,strength,true,lag)
      }
    }
    if(Math.max(front,rear)>.6){
      vapor+=dt*9
      while(vapor>=1){
        vapor--
        for(const back of [false,true]){
          const amount=smooth(.6,.93,back?rear:front)*(1-.83*smooth(1.,26.,speed))
          if(amount<.02)continue
          const z=car.spec.z[+back],offset=car.spec.track[+back]
          for(const side of [-1,1])emit(c.x+z*s+side*offset*co,rootY+car.spec.radius[+back],c.z+z*co-side*offset*s,side,s,co,amount,false,0)
        }
      }
    }
    let count=0
    for(const o of pool){
      if(!o.life||o.t>=o.life)continue
      const a=o.t/o.life,h=o.y+o.dy*o.t
      const x=o.x+(o.dx+.21*(p.wind||0))*o.t
      field.setXYZW(count,x,h,o.z+o.dz*o.t,.109+o.growth*Math.sqrt(a))
      detail.setXYZW(count++,o.alpha*(1-a)**1.4*(1-.66*(p.night||0)),o.seed,a,h-rootY)
      o.t+=dt
    }
    g.instanceCount=count;mesh.visible=count>0
    if(count)field.needsUpdate=detail.needsUpdate=true
    return count
  }
}

export function makeBrakes(scene,car,world){
  const illuminate=rotors(car.root),marks=rubber(scene,world,car),smoke=tyreSmoke(scene,car)
  const stats={front:0,rear:0,smoke:0,tracks:0}
  let x,z,currentCar
  function update(dt,c,p={}){
    const speed=Math.abs(c.speed),dx=c.x-x,dz=c.z-z
    const jump=currentCar!==car.type||!Number.isFinite(dx+dz)||Math.hypot(dx,dz)>2+dt*105||dt>.22
    x=c.x;z=c.z;currentCar=car.type
    if(!jump&&dt<=0)return
    const rain=p.rain||0,pedal=c.braking?clamp(c.pedal||0):0
    const hand=c.handbrake
    stats.front=c.rotors?.f||0
    stats.rear=c.rotors?.r||0
    c.heat=Math.max(stats.front,stats.rear)
    if(car.spec.cockpit)illuminate(stats.front,stats.rear)
    else car.heat(stats.front,stats.rear)
    const slip=c.drifting?.62+.38*clamp(Math.abs(c.slip)*2.65):0
    const lock=hand?.71:0
    const pressure=Math.max(.72*slip,lock,.30*smooth(.77,1,pedal))*smooth(.6,5,speed)*(1-.53*rain)
    stats.tracks=marks(dt,c,pressure,rain,jump)
    const strength=Math.max(slip,lock)*smooth(2,10,speed)*clamp(1-2.28*rain)
    stats.smoke=smoke(dt,c,p,car.root.position.y,strength,stats.front,stats.rear,dx,dz,jump)
  }
  return {update,stats}
}
