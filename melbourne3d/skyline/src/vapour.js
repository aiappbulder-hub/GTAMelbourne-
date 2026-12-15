import * as T from 'three'

// Seamless, deterministic turbulence for the soft borders of the condensate.
function turbulence(){
  const size=128,values=new Float32Array(size*size)
  let seed=61713,weight=.48
  const ease=t=>t*t*(3-2*t)
  for(let n=4;n<=64;n*=2){
    const grid=Float32Array.from({length:n*n},()=>((seed=Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
    const at=(x,y)=>grid[(y%n)*n+x%n]
    for(let i=0;i<values.length;i++){
      const u=(i%size)*n/size,v=Math.floor(i/size)*n/size
      const x=Math.floor(u),y=Math.floor(v),dx=ease(u-x),dy=ease(v-y)
      const a=at(x,y)*(1-dx)+at(x+1,y)*dx
      const b=at(x,y+1)*(1-dx)+at(x+1,y+1)*dx
      values[i]+=weight*(a*(1-dy)+b*dy)
    }
    weight*=.55
  }
  const data=Uint8Array.from(values,v=>Math.min(255,255*v))
  const texture=new T.DataTexture(data,size,size,T.RedFormat)
  texture.wrapS=texture.wrapT=T.RepeatWrapping
  texture.generateMipmaps=true
  texture.magFilter=T.LinearFilter
  texture.minFilter=T.LinearMipmapLinearFilter
  texture.needsUpdate=true
  return texture
}

const vertexShader=`
  attribute vec4 outlet;
  attribute vec3 seed;
  uniform float clock, air, density;
  varying vec2 local, cloudUV;
  varying float weight;
  void main(){
    float bank=sign(outlet.x);
    float t=fract(clock*outlet.w+seed.x);
    float curl=clock*3.4+bank*1.7-5.3*t;
    // Each puff starts on the pipe axis, slows, spreads and rises.
    float travel=t*(1.13+.24*seed.y+.42*air-.54*t);
    vec3 centre=outlet.xyz+vec3(0.,.014*travel,travel);
    centre.y+=t*t*(.24+.15*seed.z-.12*air)+.035*t*sin(curl);
    centre.x+=t*(.14*(seed.y-.5)+.045*sin(curl)+.061*t*sin(clock*1.76));
    vec4 eye=modelViewMatrix*vec4(centre,1.);
    float radius=.045+t*(.224+.097*seed.z);
    float angle=6.2831853*seed.y+t*(seed.z-.5)*2.7;
    vec2 corner=position.xy;
    local=mat2(cos(angle),sin(angle),-sin(angle),cos(angle))*corner;
    cloudUV=local*vec2(.39,.29)+seed.yz+vec2(.13*t,-.22*t);
    weight=density*smoothstep(.0,.105,t)*(1.-smoothstep(.25,1.,t));
    weight*=smoothstep(.66,1.42,-eye.z)*(.084+.04*seed.y);
    eye.xy+=corner*radius*vec2(.93,1.09);
    gl_Position=projectionMatrix*eye;
  }`

const fragmentShader=`
  uniform sampler2D turbulenceMap;
  uniform float light;
  varying vec2 local,cloudUV;
  varying float weight;
  void main(){
    float broad=texture2D(turbulenceMap,cloudUV).r-.5;
    float fine=texture2D(turbulenceMap,cloudUV*2.8+vec2(.12,-.17)*broad).r-.5;
    float r2=dot(local,local);
    float falloff=1.-smoothstep(.0,.97,r2);
    float wisps=smoothstep(.06,1.,.56+1.83*broad+.92*fine-.3*r2);
    gl_FragColor=vec4(vec3(.49,.508,.518)*light,weight*falloff*wisps);
  }`

export function createVapour(body){
  const geometry=new T.InstancedBufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0,1,-1,0,-1,1,0,1,1,0],3))
  geometry.setIndex([0,1,2,2,1,3])
  const tips=[],seeds=[]
  // Coachwork-local centres follow the suspension movement of the tailpipes.
  for(const side of [-1,1])for(const outer of [0]){
    const bank=(side>0?2:0)+outer
    for(let j=0;j<9;j++){
      const i=9*bank+j+1
      tips.push(side*.056,.443,2.372,1.13+.047*bank)
      seeds.push((j+.23*bank)/9,i*.618034%1,i*.414214%1)
    }
  }
  geometry.setAttribute('outlet',new T.InstancedBufferAttribute(Float32Array.from(tips),4))
  geometry.setAttribute('seed',new T.InstancedBufferAttribute(Float32Array.from(seeds),3))
  geometry.instanceCount=tips.length/4
  const u={clock:{value:0},air:{value:0},light:{value:1},density:{value:0},turbulenceMap:{value:turbulence()}}
  const mesh=new T.Mesh(geometry,new T.ShaderMaterial({
    uniforms:u,vertexShader,fragmentShader,transparent:true,depthWrite:false,toneMapped:false
  }))
  mesh.name='Exhaust condensation'
  mesh.layers.set(1)
  mesh.frustumCulled=false
  mesh.renderOrder=4
  mesh.visible=false
  body.add(mesh)
  return function update(p,home){
    const speed=p.speed*3.6
    mesh.visible=!home&&speed<35
    if(!mesh.visible)return
    const flame=(p.exhaustPower||0)*(1-T.MathUtils.smoothstep(p.exhaustTime??10,.03,.24))
    u.clock.value=p.time
    u.air.value=T.MathUtils.clamp(speed/35,0,1)
    u.light.value=1-.41*(p.rain||0)-.31*(p.cover||0)
    u.density.value=(1-T.MathUtils.smoothstep(speed,3,35))*(1-.83*flame)
  }
}

