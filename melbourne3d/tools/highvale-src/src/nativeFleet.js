import * as T from 'three'
import {fleet,originalBody} from './fleet.js'
import {tintRotor} from './rotorHeat.js'
import {loadExotic} from './nativeExotics.js'
import {loadUltra} from './nativeUltra.js'
import {loadMustang} from './nativeMustang.js'
import {loadVehicleAsset,prepareVehicleMaps} from './mobileTextures.js'

const exotic=new Set(['centenario','katana','rosso','escalade'])
const lamps=new Set(['head','tail','stop','signal','reverse'])
const intensity={head:0xd7ecff,tail:0xff0712,stop:0xff0811,signal:0xff6703,reverse:0xf3f8ff}

// Each source material keeps its own UV transform, PBR maps and alpha mask.
// Only the reflection and light response are common across the collection.
function opticalFinish(source,role,surface,probe){
  let m=source.clone()
  if(!m.isMeshStandardMaterial)return m
  if(m.map&&m.map.image?.height>16)m.map.anisotropy=Math.max(m.map.anisotropy,4)
  if(role==='paint'){
    if(!m.isMeshPhysicalMaterial){
      m=new T.MeshPhysicalMaterial()
      T.MeshStandardMaterial.prototype.copy.call(m,source)
      m.defines={STANDARD:'',PHYSICAL:''}
    }
    m.clearcoat=1;m.clearcoatRoughness=.074
    if(!m.metalnessMap)m.metalness=T.MathUtils.clamp(m.metalness,.4,.69)
    if(!m.roughnessMap)m.roughness=T.MathUtils.clamp(m.roughness,.21,.29)
    return surface(m,'coat',probe)
  }
  if(role==='glass'){
    m.roughness=.083;m.metalness=.07
    if(m.transparent){m.depthWrite=false;m.forceSinglePass=true}
    return surface(m,'glass',probe)
  }
  if(role==='lens'){
    m.roughness=.09;m.metalness=.065
    m.transparent=true;m.depthWrite=false;m.forceSinglePass=true
    m.opacity=T.MathUtils.clamp(m.opacity,.1,.235)
    return surface(m,'optics',probe)
  }
  if(lamps.has(role)){
    if(m.emissive.getHex()===0)m.emissive.setHex(intensity[role])
    if(m.map&&!m.emissiveMap)m.emissiveMap=m.map
    m.emissiveIntensity=0
    return surface(m,'optics',probe)
  }
  if(role==='chrome'||role==='metal'){
    if(!m.roughnessMap)m.roughness=role==='chrome'?.104:.256
    m.metalness=role==='chrome'?.96:.74
    return surface(m,role,probe)
  }
  return m
}

function restore(source,surface,probe){
  const materials=new Map()
  source.traverse(o=>{
    if(!o.isMesh)return
    o.receiveShadow=true
    const prepare=m=>{
      const role=o.userData.role||m.userData.role
      if(!materials.has(m))materials.set(m,new Map())
      const variants=materials.get(m)
      if(!variants.has(role)){
        const result=opticalFinish(m,role,surface,probe)
        result.userData.role=role
        result.userData.signal=o.userData.signal??m.userData.signal
        variants.set(role,result)
      }
      return variants.get(role)
    }
    o.material=Array.isArray(o.material)?o.material.map(prepare):prepare(o.material)
    o.castShadow=!(o.material.transparent||o.userData.role==='glass')
    if(o.material.transparent)o.renderOrder=o.userData.role==='glass'?3:2
  })
}

export async function originalFleet(surface,probe){
  return Promise.all(fleet.map(async(spec,i)=>{
    if(!originalBody(i))return null
    const load=exotic.has(spec.name)?loadExotic:spec.name==='mustang'?loadMustang:loadUltra
    const parts=await loadVehicleAsset(async()=>{
      const rig=await load(spec)
      await prepareVehicleMaps(rig.body,...rig.wheels,...(rig.brakes||[]))
      return rig
    })
    if(parts.wheels.length!==4)throw Error('Wheel assembly: '+spec.label)
    for(const part of [parts.body,...parts.wheels,...(parts.brakes||[])])if(part)restore(part,surface,probe)
    parts.body.name=spec.label
    return parts
  }))
}

// Cloning a Three.js material normally omits its shader hooks. Keep the probes
// shared but allow each vehicle to control its own lamp and brake intensities.
export function localMaterial(m){
  const copy=m.clone()
  copy.onBeforeCompile=m.onBeforeCompile
  copy.customProgramCacheKey=m.customProgramCacheKey
  return copy
}

// [outboard X, hub radius, swept radius], in metres from each centred hub.
// These models combine the braking surface and other hardware in one mesh.
// A depth-tested annulus leaves the UVs, spokes, calipers and tyre untouched.
const swept={
  centenario:[[-.006,.115,.198],[-.008,.121,.211]],
  katana:[[-.005,.100,.155],[-.005,.106,.166]],
  escalade:[[.012,.131,.170],[.009,.131,.164]],
  rosso:[[.029,.098,.191],[.007,.098,.186]],
  supra:[[-.033,.105,.174]],gtr:[[-.029,.112,.183]],
  skyline:[[-.022,.106,.163]],furai:[[-.053,.125,.198]],
  veneno:[[-.005,.113,.167],[.008,.119,.184]],
  velora:[[.035,.095,.18],[.035,.095,.196]],tachyon:[[.04,.095,.18]]
}
const rings=new Map()
function brakeBand(name,axis,side){
  const pair=swept[name],key=name+axis
  const [x,inner,outer]=pair[axis]||pair[0]
  if(!rings.has(key)){
    const g=new T.RingGeometry(inner,outer,72,12)
    const colors=[]
    for(let row=0;row<=12;row++){
      const fade=Math.min(1,row*.54,(12-row)*.58)*(.93+.07*Math.cos(row*2.65))
      for(let i=0;i<=72;i++)colors.push(fade,fade,fade)
    }
    g.setAttribute('color',new T.Float32BufferAttribute(colors,3))
    rings.set(key,g)
  }
  const ring=new T.Mesh(rings.get(key),new T.MeshBasicMaterial({vertexColors:true,
    transparent:true,depthWrite:false,blending:T.AdditiveBlending,side:T.DoubleSide,forceSinglePass:true}))
  ring.rotation.y=side*Math.PI/2
  ring.position.x=x*side
  ring.name='Swept rotor'
  ring.visible=false
  return ring
}

export function nativeRig(original,spec){
  const body=original.body.clone(),lights=new Map(),hot=[[],[]]
  const pivots=original.wheels.map((wheel,i)=>{
    const side=i%2?1:-1,axis=i>>1
    const upright=new T.Group(),spin=new T.Group()
    upright.position.set(spec.track[axis]*side,spec.radius[axis],spec.z[axis])
    spin.add(wheel.clone());upright.add(spin)
    if(original.brakes?.[i])upright.add(original.brakes[i].clone())
    if(swept[spec.name]){
      const band=brakeBand(spec.name,axis,side)
      upright.add(band);hot[axis].push(band)
    }else upright.traverse(o=>{
      if(o.isMesh&&/rotor|disc/i.test(o.material?.name)&&o.material?.emissive){
        o.material=localMaterial(o.material);hot[axis].push(o)
      }
    })
    return {upright,spin,side,axis}
  })
  body.traverse(o=>{
    if(!o.isMesh)return
    const separate=m=>{
      if(!lamps.has(m.userData.role)&&m.userData.role!=='lens')return m
      if(!lights.has(m))lights.set(m,localMaterial(m))
      return lights.get(m)
    }
    o.material=Array.isArray(o.material)?o.material.map(separate):separate(o.material)
  })
  function illuminate(head,brake,engine,reverse=0,blink=0){
    for(const m of lights.values()){
      const {role,signal}=m.userData
      if(role==='head')m.emissiveIntensity=3.75*head+.28*engine
      if(role==='tail')m.emissiveIntensity=.03+.12*engine+.45*head+1.55*brake
      if(role==='stop')m.emissiveIntensity=.018+3.1*brake
      if(role==='reverse')m.emissiveIntensity=2.6*reverse
      if(role==='signal')m.emissiveIntensity=blink&&(!signal||signal===blink)?2.5:0
    }
  }
  function heat(front,rear){
    for(let axle=0;axle<2;axle++){
      for(const mesh of hot[axle]){
        const m=mesh.material
        const visible=tintRotor(m.emissive||m.color,axle?rear:front)
        if(m.isMeshBasicMaterial)mesh.visible=visible
      }
    }
  }
  return {body,pivots,illuminate,heat}
}
