import * as T from 'three'
import {clamp,road,slope} from './drive.js'

// Rear hub coordinates in rosso.glb, before the root's yaw transform.
const track=.919, axle=1.284, halfWidth=.17
const budget=256, spacing=.36, reach=84, life=16

// A mipmapped strip of rubber deposits. The shoulders and three water
// channels carry less rubber. The fine streaks follow the tyre as it slides.
function tread(){
  const w=128,h=512,mask=new Uint8Array(w*h)
  let seed=7223
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223)>>>0)/4294967296
  for(let x=0;x<w;x++){
    const u=(x+.5)/w-.5,groove=Math.min(Math.abs(u),Math.abs(Math.abs(u)-.237))
    const pressure=(.87+.13*random())*(.51+.49*clamp((groove-.013)*76))
    const phase=6.283*random()
    for(let y=0;y<h;y++){
      const t=y*2*Math.PI/h
      const edge=clamp((.492-Math.abs(u)+.012*Math.sin(13*t)+.021*(random()-.5))*13)
      const grain=.76+.34*random()+.075*Math.sin(4*t+phase)+.043*Math.cos(11*t+u*17)
      mask[y*w+x]=255*clamp(pressure*edge*grain)
    }
  }
  const tex=new T.DataTexture(mask,w,h,T.RedFormat)
  tex.wrapT=T.RepeatWrapping
  tex.generateMipmaps=true
  tex.minFilter=T.LinearMipmapLinearFilter
  tex.magFilter=T.LinearFilter
  tex.anisotropy=4
  tex.needsUpdate=true
  return tex
}

export function createSkids(scene){
  // One bounded mesh. Each slot owns both of its end sections so reusing a
  // slot never bridges two separate brake applications, even on ring wrap.
  const geometry=new T.BufferGeometry(),indices=[]
  const xyz=new T.BufferAttribute(new Float32Array(budget*8*3),3).setUsage(T.DynamicDrawUsage)
  const marks=new T.BufferAttribute(new Float32Array(budget*8*4),4).setUsage(T.DynamicDrawUsage)
  geometry.setAttribute('position',xyz)
  geometry.setAttribute('rubber',marks)
  for(let i=0;i<budget*8;i+=4)indices.push(i,i+1,i+2,i+2,i+1,i+3)
  geometry.setIndex(indices)
  const uniforms={mask:{value:tread()},age:{value:0},range:{value:reach},duration:{value:life}}
  const material=new T.ShaderMaterial({
    uniforms,transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-2,
    vertexShader:`
      attribute vec4 rubber;
      uniform float age,range,duration;
      varying vec3 deposit;
      void main(){
        vec4 point=modelMatrix*vec4(position,1.);
        float fade=1.-smoothstep(range*.63,range,point.z);
        fade*=1.-smoothstep(2.,duration,age-rubber.w);
        deposit=vec3(rubber.xy,fade*rubber.z);
        gl_Position=projectionMatrix*viewMatrix*point;
      }`,
    fragmentShader:`
      uniform sampler2D mask;
      varying vec3 deposit;
      void main(){
        float alpha=texture2D(mask,deposit.xy).r*deposit.z;
        gl_FragColor=vec4(.005,.0045,.004,alpha);
      }`
  })
  const mesh=new T.Mesh(geometry,material)
  mesh.name='Rear tyre marks'
  mesh.layers.set(1) // Only the driving camera sees this layer.
  mesh.frustumCulled=false
  mesh.renderOrder=-1
  scene.add(mesh)

  let slot,count,origin,age,time,lastS,lastX,active
  const a={},b={}
  function reset(){
    slot=count=origin=age=0
    active=mesh.visible=false
    lastS=time=lastX=undefined
    geometry.setDrawRange(0,0)
  }
  function edge(i,p,side){
    for(let k=0;k<2;k++){
      const x=side*track+(k*2-1)*halfWidth
      xyz.setXYZ(i+k,p.x+x*p.cos-axle*p.sin,0,origin-p.s+x*p.sin+axle*p.cos)
      marks.setXYZW(i+k,side<0?k:1-k,(p.s-origin)/4+side*.181,p.alpha,p.age)
    }
  }
  function update(p,quality){
    const dt=time===undefined?0:p.time-time
    const rain=(p.rain||0)*(1-.89*(p.cover||0))
    if(dt<0||p.s<lastS-.1||p.s-lastS>18)reset()
    if(lastS!==undefined){
      age+=Math.max(0,dt)*(1+rain*4)
      if(dt>.22||Math.abs(p.x-lastX)>10*dt+.25||p.s-lastS>dt*110+.25)active=false
    }
    time=p.time;lastS=p.s;lastX=p.x
    if(count&&(age-a.age>=life||p.s-a.s>reach))reset()
    uniforms.age.value=age
    uniforms.range.value=quality==='Eco'?62:reach
    mesh.position.set(-road(p.s),.002,p.s-origin)

    const lock=clamp((p.hand-.06)/.89)
    const pedal=clamp((p.brake-.77)/.21)*(.19+.14*p.abs)
    const strength=Math.max(lock*(.67+.14*p.slip),pedal)*clamp((p.speed-.6)/5)*(1-.53*rain)
    if(!active&&strength<=0)return
    if(active&&p.s-a.s<spacing){
      if(strength<=0)active=false
      return
    }
    if(!count&&!active)origin=p.s
    const angle=Math.atan(slope(p.s))+p.yaw
    b.s=p.s;b.x=road(p.s)+p.x;b.sin=Math.sin(angle);b.cos=Math.cos(angle)
    b.age=age;b.alpha=strength
    if(active){
      // Keep both coordinate precision and texture phase on very long runs.
      if(p.s-origin>=512){
        origin+=512
        for(let i=0;i<count*8;i++){
          xyz.setZ(i,xyz.getZ(i)+512)
          marks.setY(i,marks.getY(i)-128)
        }
      }
      const i=slot*8
      edge(i,a,-1);edge(i+2,b,-1)
      edge(i+4,a,1);edge(i+6,b,1)
      slot=(slot+1)%budget
      count=Math.min(count+1,budget)
      geometry.setDrawRange(0,count*12)
      mesh.position.z=p.s-origin
      mesh.visible=true
      xyz.needsUpdate=marks.needsUpdate=true
    }
    Object.assign(a,b)
    active=strength>0
  }
  reset()
  return {reset,update}
}

