import * as T from 'three'
import {nativeRig,localMaterial} from './nativeFleet.js'
import {fleet} from './fleet.js'
import {rotors} from './brakes.js'
import {tintRotor} from './rotorHeat.js'

// The M8 has a steering column, a separate shell and cambered hubs. Share its
// loaded buffers and textures, without cloning the driver's spot or flares.
function meridian(source){
  const body=source.shell.clone()
  const wheels=source.wheelRoot.clone()
  body.add(wheels)
  // Changing the light count invalidates every lit shader in the world.
  // The parked model only needs its LED surfaces, never a headlight beam.
  const lights=[]
  body.traverse(node=>{if(node.isLight)lights.push(node)})
  for(const light of lights)light.removeFromParent()
  const white=body.getObjectByName('Object_16'),red=body.getObjectByName('Object_15')
  const lens=body.getObjectByName('Object_13')
  white.material=localMaterial(white.material)
  red.material=localMaterial(red.material)
  lens.material=lens.material.map(localMaterial)
  body.getObjectByName('Object_45').visible=true
  const pivots=['FrontL','FrontR','RearL','RearR'].map((name,i)=>{
    const upright=wheels.getObjectByName(name)
    upright.visible=true
    return {upright,spin:upright.children[0].children[0],axis:i>>1}
  })
  return {body,pivots,heat:rotors(body),illuminate(head,stop){
    white.material.emissiveIntensity=.035+head*4.45
    red.material.emissiveIntensity=.036+head*.89+stop*3.08
    lens.material[1].emissiveIntensity=head*.074+stop*.245
  }}
}

function packedCar(showroom,type){
  const body=showroom.models[type].clone(),spec=fleet[type]
  if(type===7){
    const pipes=showroom.special.clone(),plate=showroom.plate.clone()
    pipes.visible=plate.visible=true
    plate.position.set(0,.524,2.243)
    plate.rotation.set(0,0,0)
    plate.scale.setScalar(1)
    body.add(pipes,plate)
  }
  body.material=body.material.map(m=>m&&localMaterial(m))
  const pivots=showroom.rigs.map(({upright:src,axle:axis,side})=>{
    const upright=src.clone(),r=spec.radius[axis],track=spec.track[axis]
    const rim=upright.children[0]
    rim.material=rim.material.slice()
    rim.material[9]=localMaterial(rim.material[9])
    upright.visible=true
    upright.position.set(side*track,r,spec.z[axis])
    const scale=r/(axis?.355:.339)
    for(const mesh of upright.children)if(mesh!==rim){
      mesh.material=localMaterial(mesh.material)
      mesh.material.color.setHex(type===7?0xa47b3f:0xb42112)
    }
    upright.scale.set(Math.min(scale,(spec.w*.5-track)/(axis?.144:.123)),scale,scale)
    body.add(upright)
    return {upright,axis,spin:upright.children[0]}
  })
  return {body,pivots,heat(front,rear){
    for(const {axis,spin} of pivots){
      tintRotor(spin.material[9].emissive,axis?rear:front)
    }
  },illuminate(head,stop){
    body.material[5].emissiveIntensity=.02+head*4
    body.material[6].emissiveIntensity=.05+.42*head+1.4*stop
    body.material[11].emissiveIntensity=.03+.16*head+.19*stop
    body.material[13].emissiveIntensity=.03+3*stop
  }}
}

// Keep the same interleaved gradient pattern as the instanced proxy.
// It covers the complementary pixels, even for glass, spokes and lamps.
// Each rig owns the fade uniform; no changes leak into the player material.
function fadeMaterials(root,coverage,native){
  const variants=new Map(),lit=[]
  function variant(source){
    if(!source)return source
    if(variants.has(source))return variants.get(source)
    const copy=localMaterial(source)
    variants.set(source,copy)
    // The original rig animates these objects, including the swept brake band.
    copy.color=source.color
    if(source.emissive){
      copy.emissive=source.emissive
      // Native rigs retain their own lamp map. The M8 and 911 instead
      // update the current mesh materials directly through illuminate().
      if(native)lit.push([copy,source])
    }
    const key=source.customProgramCacheKey()+'|vehicle-coverage'
    copy.customProgramCacheKey=()=>key
    copy.onBeforeCompile=(shader,renderer)=>{
      source.onBeforeCompile(shader,renderer)
      shader.uniforms.vehicleCoverage=coverage
      shader.fragmentShader='uniform float vehicleCoverage;\n'+shader.fragmentShader.replace(
        '#include <clipping_planes_fragment>',`
          #include <clipping_planes_fragment>
          if(vehicleCoverage<1.){
            float ditherCar=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
            if(ditherCar>=vehicleCoverage)discard;
          }
        `)
    }
    return copy
  }
  root.traverse(node=>{
    if(!node.isMesh)return
    // A single proxy casts the shadow on both sides of the transition.
    node.castShadow=false
    node.material=Array.isArray(node.material)?node.material.map(variant):variant(node.material)
  })
  return ()=>{
    for(let i=0;i<lit.length;i++)lit[i][0].emissiveIntensity=lit[i][1].emissiveIntensity
  }
}

function makeDetail(showroom,type){
  const spec=fleet[type]
  const source=showroom.originals[type]
  const rig=type===6?meridian(showroom.m8):source?nativeRig(source,spec):packedCar(showroom,type)
  const root=new T.Group()
  root.name='Close traffic / '+spec.label
  root.matrixAutoUpdate=false
  root.add(rig.body)
  if(source)for(const p of rig.pivots)root.add(p.upright)
  const coverage={value:0},syncLight=fadeMaterials(root,coverage,!!source)
  root.visible=false
  return {root,coverage,type,place(v,matrix,light){
    root.matrix.copy(matrix)
    root.matrixWorldNeedsUpdate=true
    root.visible=true
    for(const {upright,spin,axis} of rig.pivots){
      upright.rotation.y=axis?0:v.steer
      spin.rotation.x=v.roll*spec.r/spec.radius[axis]
    }
    rig.illuminate(light,v.brake,+!v.parked,0,v.blink)
    rig.heat(v.rotors?.f||0,v.rotors?.r||0)
    syncLight()
  }}
}

// Full driver meshes for the whole inspection radius, including duplicate
// models. Share geometry and maps. Only the outer 25 m band uses a proxy.
const fullRadius=100,endRadius=125
export function closeCars(scene,showroom,capture){
  const active=new Map(),samples=[],centre=new T.Vector3()
  const layer=new T.Group()
  layer.name='Detailed traffic'
  scene.add(layer)
  const pools=fleet.map((_,type)=>{
    const first=makeDetail(showroom,type)
    samples.push(first.root)
    return [first,makeDetail(showroom,type)]
  })
  const frustum=new T.Frustum(),viewProjection=new T.Matrix4(),bounds=new T.Sphere()
  let focus=null,hasView=false,epoch=0
  function plan(list,camera,walker,player,eye){
    hasView=!!eye
    if(eye)frustum.setFromProjectionMatrix(viewProjection.multiplyMatrices(eye.projectionMatrix,eye.matrixWorldInverse))
    epoch++
    let winner=null,best=Infinity,distance=Infinity
    for(const v of list){
      const d=(v.x-camera.x)**2+(v.z-camera.z)**2
      const r2=Math.min(d,(v.x-player.x)**2+(v.z-player.z)**2)
      if(r2>=endRadius*endRadius)continue
      let item=active.get(v)
      if(!item||item.type!==v.type){
        if(item)release(v,item)
        item=pools[v.type].pop()??makeDetail(showroom,v.type)
        active.set(v,item)
        layer.add(item.root)
      }
      item.epoch=epoch
      item.coverage.value=r2<=fullRadius*fullRadius?1:1-T.MathUtils.smoothstep(Math.sqrt(r2),fullRadius,endRadius)
      // A little hysteresis only for the reflection anchor. Its rank has
      // no influence on which cars receive their full geometry.
      const score=d*(item===focus?.82:1)
      if(score<best){best=score;distance=d;winner=item}
    }
    for(const [v,item] of active)if(item.epoch!==epoch)release(v,item)
    const playerDistance=(player.x-camera.x)**2+(player.z-camera.z)**2
    const held=focus&&focus===winner
    focus=walker&&winner&&distance<(held?110:81)&&distance<playerDistance*(held?1.15:.88)
      ?winner:null
  }
  function release(v,item){
    active.delete(v)
    if(focus===item)focus=null
    layer.remove(item.root)
    item.root.visible=false
    pools[item.type].push(item)
  }
  function place(v,matrix,light){
    const item=active.get(v)
    if(!item)return null
    bounds.center.setFromMatrixPosition(matrix)
    if(focus===item)centre.copy(bounds.center)
    const spec=fleet[v.type]
    bounds.center.y+=spec.h*.5
    bounds.radius=.5*Math.hypot(spec.w,spec.h,spec.l)+.85
    // Only skip a rig completely outside the main view. Reflection and
    // shadow passes always have the corresponding instanced car available.
    if(hasView&&!frustum.intersectsSphere(bounds))item.root.visible=false
    else item.place(v,matrix,light)
    return item
  }
  function setCapture(enabled,excludeRoot){
    capture.value=enabled?(excludeRoot?.id??0):-1
    layer.visible=!enabled
  }
  return {plan,place,setCapture,samples,get focus(){return focus?.root},centre,
    coverageOf:v=>active.get(v)?.coverage.value??0}
}
