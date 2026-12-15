import * as T from 'three'
import {rand,smooth} from './atlas.js'

// One camera-facing draw for the two tyre tracks. Bake a faint irregular edge
// once, then rotate it in the vertex shader instead of evaluating noise per pixel.
function veil(){
  const size=64,texels=new Uint8Array(size*size)
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const u=(x+.5)/32-1,v=(y+.5)/32-1
    const ripple=.14*Math.sin(u*11+v*4)*Math.sin(v*9)+.09*Math.cos(v*22-u*14)
    texels[y*size+x]=Math.round(202*(1+ripple)*Math.max(0,1-u*u-v*v)**2)
  }
  const map=new T.DataTexture(texels,size,size,T.RedFormat)
  map.magFilter=T.LinearFilter;map.minFilter=T.LinearFilter;map.needsUpdate=true
  return map
}

export function makeWake(scene){
  const count=176,r=rand(152013)
  const pool=Array.from({length:count},()=>({age:0,life:0}))
  const geometry=new T.InstancedBufferGeometry()
  const quad=new T.PlaneGeometry(1,1)
  geometry.setIndex(quad.index)
  geometry.setAttribute('position',quad.attributes.position)
  function channel(name){
    const a=new T.InstancedBufferAttribute(new Float32Array(count*4),4)
    a.setUsage(T.DynamicDrawUsage);geometry.setAttribute(name,a)
    return a
  }
  const center=channel('centerSize'),tint=channel('tintAlpha'),shape=channel('turnScale')
  const material=new T.ShaderMaterial({
    uniforms:{mask:{value:veil()}},transparent:true,depthWrite:false,
    vertexShader:`
      attribute vec4 centerSize,tintAlpha,turnScale;
      varying vec4 colour;
      varying vec2 coord;
      void main(){
        vec4 eye=modelViewMatrix*vec4(centerSize.xyz,1.);
        coord=position.xy+.5;
        colour=tintAlpha;
        colour.a*=smoothstep(.65,2.1,-eye.z);
        vec2 d=position.xy*centerSize.w*turnScale.zw;
        eye.xy+=mat2(turnScale.x,turnScale.y,-turnScale.y,turnScale.x)*d;
        gl_Position=projectionMatrix*eye;
      }`,
    fragmentShader:`
      uniform sampler2D mask;
      varying vec4 colour;
      varying vec2 coord;
      void main(){
        gl_FragColor=vec4(colour.rgb,colour.a*texture2D(mask,coord).r);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  })
  const wake=new T.Mesh(geometry,material)
  // Both the road mirror and the environment probe skip the street detail pass.
  wake.name='street detail / tyre wake'
  wake.frustumCulled=false;wake.visible=false;wake.renderOrder=7
  scene.add(wake)
  let lastX,lastZ,phase=0,cursor=0
  function emit(x,z,side,s,c,age,speed,world,weather,braking){
    const surface=world.land(x,z)
    const dust=surface==='gravel'
    if(!dust&&surface!=='road')return
    const power=dust?smooth(2,12,speed)*(1-smooth(.18,.76,weather.wet)):
      smooth(5,23,speed)*smooth(.34,.94,weather.wet)
    if(power<.01)return
    const p=pool[cursor]
    cursor=(cursor+1)%count
    const bead=!dust&&r()<.4
    const spread=side*(.52+1.86*r())*(.6+.4*power)
    const drag=Math.min(speed*.22,9)*(.32+r()*.76)
    const tilt=(r()-.5)*(bead?.55:1.54)
    const shade=(1-.72*weather.night)*(.74+.36*r())
    p.x=x+(r()-.5)*.19;p.z=z+(r()-.5)*.13;p.y=world.floor(x,z)+.055
    p.dx=spread*c-drag*s+.29*weather.wind;p.dz=-spread*s-drag*c
    p.dy=(bead?1.3:dust?.46:.74)+r()*(dust?.71:1.34)
    p.fall=bead?4.9:dust?.41:1.67
    p.age=age;p.life=bead?.16+r()*.18:dust?.41+r()*.25:.23+r()*.18
    p.size=bead?.009+.012*r():.272+.258*r()
    p.growth=bead?.004:dust?1.14:.76
    p.s=Math.sin(tilt);p.c=Math.cos(tilt);p.aspect=bead?1.73:.72
    p.alpha=power*(bead?.36:dust?.163:.141)*(.63+.37*r())
    p.red=shade*(dust?.48:.38)+(braking?.064:0)
    p.green=shade*(dust?.315:.44);p.blue=shade*(dust?.19:.5)
  }
  function update(dt,car,world,weather){
    const {x,z,yaw,speed}=car,u=Math.abs(speed)
    const dx=x-lastX,dz=z-lastZ
    lastX=x;lastZ=z
    if(!Number.isFinite(dx+dz)||dt>.18||Math.hypot(dx,dz)>.55+(u+4)*dt){
      for(const p of pool)p.life=0
      phase=0;geometry.instanceCount=0;wake.visible=false
      return
    }
    if(dt<=0)return
    for(const p of pool)if(p.age<p.life)p.age+=dt
    // Sample along the travelled path, including time since each wheel passed.
    // A low frame rate must not turn the two trails into pairs of clumps.
    if(u>2&&dx*dx+dz*dz>1e-8){
      const sign=Math.sign(speed),s=sign*Math.sin(yaw),c=sign*Math.cos(yaw)
      const index=sign>0?1:0
      const axle=Math.abs(car.zAxles[index])+.19,track=car.track[index]
      const rate=Math.min(155,u*6.2)
      phase+=rate*dt
      while(phase>=1){
        const age=--phase/rate
        const px=x-dx*(age/dt)+axle*s,pz=z-dz*(age/dt)+axle*c
        for(let side=-1;side<=1;side+=2)
          emit(px+side*track*c,pz-side*track*s,side,s,c,age,u,world,weather,car.braking)
      }
    }else phase=0
    let n=0
    for(const p of pool){
      const a=p.age
      if(a>=p.life)continue
      const t=a/p.life,y=a*(p.dy-a*p.fall)
      if(y<-.04)continue
      const drift=a/(1+a*1.3)
      center.setXYZW(n,p.x+p.dx*drift,p.y+y,p.z+p.dz*drift,p.size+p.growth*t)
      tint.setXYZW(n,p.red,p.green,p.blue,p.alpha*smooth(0,.069,t)*(1-smooth(.10,1,t)))
      shape.setXYZW(n++,p.c,p.s,1,p.aspect)
    }
    wake.visible=n>0;geometry.instanceCount=n
    if(n)center.needsUpdate=tint.needsUpdate=shape.needsUpdate=true
  }
  return {update}
}
