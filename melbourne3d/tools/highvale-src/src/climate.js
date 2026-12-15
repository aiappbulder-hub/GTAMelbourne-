import {isMobile} from './mobileQuality.js'
import * as T from 'three'
import {HDRLoader} from 'three/addons/loaders/HDRLoader.js'
import {makeSky} from './sky.js'
import {publishHistory} from './probeHistory.js'
import {E} from './ground.js'
import {PI,rand} from './atlas.js'

export const skies=[
 {name:'After rain',file:0,wind:1.04,rain:0,wet:.84,night:.055,sun:2.,sky:.376,env:.511,fill:1.71,tone:1.047,light:0xfff0dc,fog:0xaab8c6,density:.00070,angle:2.53},
 {name:'Alpine sun',file:1,wind:.48,rain:0,wet:.08,night:0,sun:4.37,sky:.558,env:.53,fill:1.52,tone:1.025,light:0xffe7c3,fog:0xb4c9df,density:.00054,angle:-1.74},
 {name:'Golden hour',file:2,wind:.62,rain:0,wet:.39,night:.23,sun:3.2,sky:.573,env:.41,fill:1.18,tone:1.13,light:0xffb264,fog:0xe7b098,density:.00092,angle:2.47},
 {name:'Storm',file:0,wind:1.54,rain:1,wet:1,night:.265,sun:.9,sky:.18,env:.33,fill:1.12,tone:1.05,light:0xc8d0e0,fog:0x758493,density:.00167,angle:1.92},
 {name:'Valley mist',file:0,wind:.39,rain:0,wet:.71,night:.08,sun:.73,sky:.32,env:.38,fill:1.73,tone:1,light:0xffecda,fog:0xc7cac9,density:.0094,angle:1},
 {name:'Blue hour',file:2,wind:.7,rain:0,wet:.88,night:1,sun:.36,sky:.135,env:.19,fill:.52,tone:1.04,light:0xb5caff,fog:0x435571,density:.00188,angle:3.16}
]
function rainfall(scene){
 const r=rand(2273),n=3100,p=new Float32Array(n*6)
 for(let i=0;i<n;i++){
   let x=r()*52-26,y=r()*22-9,z=r()*52-26
   p.set([x,y,z,x,y,z],i*6)
 }
 const geo=new T.BufferGeometry()
 geo.setAttribute('position',new T.BufferAttribute(p,3))
 const mat=new T.LineBasicMaterial({color:0xbacedd,transparent:true,opacity:.31,depthWrite:false})
 const clock={value:0}
 mat.onBeforeCompile=s=>{
   s.uniforms.tRain=clock
   s.vertexShader='uniform float tRain; varying float dropFade;\n'+s.vertexShader.replace('#include <begin_vertex>',`
    vec3 transformed=position;
    float seed=float(gl_VertexID/2);
    float size=fract(seed*.7371);
    transformed+=vec3(1.8,-20.-6.*size,.7)*tRain;
    vec3 base=vec3(52.,22.,52.);
    vec3 wrap=mod(transformed-cameraPosition+base*.5,base)-base*.5;
    float radius=length(wrap.xz);
    dropFade=smoothstep(1.42,4.35,radius)*(1.-smoothstep(19.,26.,radius))*(.62+.38*size);
    // Use the drop position rather than the camera, so the road outside
    // both tunnel portals still shows moving rain. Same centre as outer(z,1).
    vec3 drop=wrap+cameraPosition;
    if(drop.z>=779.9&&drop.z<=835.1){
      float axis=780.+40.*sin(drop.z*.005)+23.*sin(drop.z*.009+.47);
      if(abs(drop.x-axis)<5.94)dropFade=0.;
    }
    wrap+=float(gl_VertexID%2)*vec3(.036,-.4-.12*size,.014);
    transformed=wrap+cameraPosition;
   `)
   s.fragmentShader='varying float dropFade;\n'+s.fragmentShader.replace('#include <color_fragment>',`
    #include <color_fragment>
    diffuseColor.a*=dropFade;
   `)
 }
 const rain=new T.LineSegments(geo,mat)
 rain.name='Rain';rain.frustumCulled=false
 scene.add(rain)
 return {rain,clock}
}
export async function climate(scene,renderer){
 const load=new HDRLoader()
 const maps=await Promise.all(['kloofendal_overcast_puresky','sky','qwantani_dusk_2_puresky'].map(async file=>{
   const t=await load.loadAsync(E(file+'.hdr'));t.mapping=T.EquirectangularReflectionMapping;return t
 }))
 const sun=new T.DirectionalLight(),fill=new T.HemisphereLight(0xe5f0ff,0x918779)
 const fog=new T.FogExp2(),dome=makeSky(scene,maps)
 const {rain,clock}=rainfall(scene)
 scene.add(sun,sun.target,fill);scene.fog=fog
 sun.castShadow=true
 sun.shadow.mapSize.setScalar(isMobile?1024:3072)
 Object.assign(sun.shadow.camera,{left:-51,right:51,top:51,bottom:-51,near:.2,far:349})
 sun.shadow.camera.updateProjectionMatrix()
 sun.shadow.normalBias=.03;sun.shadow.bias=-.00009;sun.shadow.radius=2
 const vector=new T.Vector3(-52,84,37)
 const weatherSeed=rand(57516)
 let nextFlash=0,flashAt=-100
 let current=-1,params=skies[0]
 function select(i){
   if(i===current)return
   current=i
   params=skies[i]
   const p=params
   scene.environment=maps[p.file]
   scene.environmentRotation.y=p.angle
   scene.backgroundIntensity=p.sky;scene.environmentIntensity=p.env
   fog.color.set(p.fog);fog.density=p.density
   sun.color.setHex(p.light);sun.intensity=p.sun;fill.intensity=p.fill
   fill.color.setHex(i===5?0x96c2ff:i===2?0xe8dbf9:i===3?0xb4c3de:i===1?0xdcecff:i===0?0xd9e5f8:0xe5f0ff)
   fill.groundColor.setHex(i===5?0x8194bc:i===0||i===3?0x80878c:0x928777)
   vector.copy(dome.select(p,i)).multiplyScalar(193)
   rain.visible=p.rain>0
   nextFlash=0;flashAt=-100
   return p
 }
 select(0)
 const right=new T.Vector3(),up=new T.Vector3(),focus=new T.Vector3()
 return {select,sun,get index(){return current},update(pos,t,ev,camera){
  // Riverbend's thunderstorm cadence. A single soft light pulse affects
  // the cloud deck, the sun map and the wet road at the same frame time.
  let flash=0
  if(current===3){
    if(!nextFlash)nextFlash=t+16+19*weatherSeed()
    if(t>=nextFlash){
      flashAt=t
      nextFlash=t+19+15*weatherSeed()
    }
    const age=t-flashAt
    flash=T.MathUtils.smoothstep(age,0,.083)*Math.max(0,1-(age-.083)*3.7)
    sun.intensity=params.sun+flash*1.1
    fill.intensity=params.fill+flash*.35
  }
  dome.update(t,flash)
  // Stabilise the shadow map in light space. Subpixel camera motion
  // should not drag shadow edges across the asphalt or canopy.
  const unit=102/sun.shadow.mapSize.x
  camera.getWorldDirection(focus)
  focus.y=0;focus.multiplyScalar(14).add(pos)
  right.set(vector.z,0,-vector.x).normalize()
  up.crossVectors(vector,right).normalize()
  for(const axis of [right,up]){
    const d=focus.dot(axis)
    focus.addScaledVector(axis,Math.round(d/unit)*unit-d)
  }
  sun.position.copy(focus).add(vector);sun.target.position.copy(focus)
  clock.value=t
  renderer.toneMappingExposure=params.tone*ev
 }}
}
export function makeProbe(renderer,scene,bmw,arch,ground,traffic){
 const cube=()=>({
   target:new T.WebGLCubeRenderTarget(isMobile?256:512,{type:T.HalfFloatType,generateMipmaps:true,minFilter:T.LinearMipmapLinearFilter}),
   origin:new T.Vector3()
 })
 let prior=cube(),current=cube(),pending=cube()
 const probe=new T.CubeCamera(.27,1800,pending.target)
 probe.coordinateSystem=renderer.coordinateSystem;probe.updateCoordinateSystem()
 const anchor=new T.Vector3(),desired=new T.Vector3(),published=new T.Vector3()
 const observed=new T.Vector3(),lastPosition=new T.Vector3(),ahead=new T.Vector3()
 const omitted=scene.children.filter(o=>/Meadow|ambient occlusion|street detail|^Rain$|\/ leaves|\/ trunk/.test(o.name))
 const hidden=[]
 let face=0,last=-99,lastFace=-99,blending=1,exclude,showCar
 function publish(){
   const t=blending*blending*(3-2*blending)
   publishHistory(t===1?current.target.texture:prior.target.texture,t)
   published.lerpVectors(prior.origin,current.origin,t)
   const texture=current.target.texture
   bmw.setReflection(texture)
   arch.setProbe(texture,published)
   traffic.setReflection(texture,published)
 }
 function capture(count){
   const saved=renderer.getRenderTarget(),visible=bmw.root.visible
   const target=pending.target
   probe.position.copy(pending.origin)
   probe.updateMatrixWorld(true)
   bmw.setReflection(null)
   arch.setProbe(null,probe.position)
   traffic.setReflection(null,probe.position)
   traffic.detail.setCapture(true,exclude)
   bmw.root.visible=showCar&&visible
   ground.mirrorOn.value=0
   for(const o of omitted)if(o.visible){hidden.push(o);o.visible=false}
   try{
     for(let i=0;i<count;i++){
       target.texture.generateMipmaps=face===5
       renderer.setRenderTarget(target,face)
       renderer.render(scene,probe.children[face++])
     }
   }finally{
     renderer.setRenderTarget(saved)
     for(const o of hidden)o.visible=true
     hidden.length=0
     bmw.root.visible=visible
     traffic.detail.setCapture(false)
   }
 }
 function sample(reset,time,quality,walker,congested=false){
   const focus=walker&&traffic.detail.focus
   const pt=focus?traffic.detail.centre:bmw.root.position
   const observer=walker||bmw.root.position
   const elapsed=time-last
   const cut=reset||last<0||lastPosition.distanceToSquared(observer)>28*28
   const dt=Math.min(.1,Math.max(0,elapsed))
   desired.copy(pt);desired.y+=1.05
   // Ease the capture point out of the inspected car into walking space.
   // A change of nearest car no longer forces six scene passes or a snap.
   if(walker){
     observed.copy(walker);observed.y-=.48
     const d=Math.hypot(pt.x-walker.x,pt.z-walker.z)
     desired.lerp(observed,T.MathUtils.smoothstep(d,5.6,11.4))
   }else if(!cut&&dt>.001){
     // Limit travel lag at speed, without extrapolating a change of view.
     ahead.subVectors(observer,lastPosition).multiplyScalar(.068/dt).clampLength(0,4.5)
     ahead.y=0;desired.add(ahead)
   }
   lastPosition.copy(observer);last=time
   if(cut||!walker)anchor.copy(desired)
   else anchor.lerp(desired,1-Math.exp(-dt*10.5))
   const moving=anchor.distanceToSquared(current.origin)>.012
   const interval=moving?((quality===0||congested)?.027:0):(quality===2?.023:.038)
   blending=Math.min(1,blending+dt*9)
   const captureNow=cut||time-lastFace>=interval
   if(captureNow){
     if(cut)face=0
     if(face===0){
       pending.origin.copy(anchor)
       exclude=focus||null
       showCar=!!walker&&bmw.root.position.distanceToSquared(anchor)>3.2**2
     }
     capture(cut?6:1)
     blending=Math.max(blending,face/6)
     lastFace=time
     if(face===6){
       const recycle=prior
       prior=current;current=pending;pending=recycle
       blending=cut?1:0
       face=0
     }
   }
   publish()
   return captureNow
 }
 return {sample}
}
