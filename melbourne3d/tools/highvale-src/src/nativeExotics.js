import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'

const corners=['FL','FR','RL','RR']
const finishes={
  paint:'paint',pearl:'paint','rosso corsa':'paint',glass:'glass',canopy:'glass',
  lens:'lens',tailglass:'lens','red lens':'lens','optical lens':'lens',
  lamp:'head',headl:'head',headr:'head',headlight:'head',projector:'head',daylight:'head',
  rear:'tail',tail:'tail','tail lamp':'tail',chmsl:'stop',mirror:'chrome',chrome:'chrome',
  signall:'signal',signalr:'signal',reverse:'reverse',
  chromium:'chrome',alloy:'chrome',rim:'chrome','forged alloy':'chrome',
  tire:'rubber',tyre:'rubber',rubber:'rubber',sidewall:'rubber',
  steel:'metal',aluminum:'metal',titanium:'metal',insignia:'metal',badge:'metal',script:'metal',
  wordmark:'metal','brake hardware':'metal'
}

// Graveline carries these colours outside its GLB. Without them even the
// steering wheel, grille, tyre rubber and interior leather render white.
const escalade={
  ceramic:0x0b0d10,chrome:0xc8c7c2,black:0x1a1b1c,mirror:0xbfc1c2,rubber:0x17191c,
  details:0xf6f6f5,steel:0x85898c,dark:0x1a1c20,tyre:0x212122,blue:0x1a388a,
  yellow:0xfeb755,red:0xb7081e,strip:0xadada5,badge:0xe5e5e5,lens:0x414a52,
  daylight:0xd0deea,amber:0xcc671f,tail:0xb64633,tailglass:0x262834,chmsl:0x780d14,
  etched:0x636568,defrost:0x191817,plate:0x1c1c1b,leather:0x363636,wood:0x8c7774,
  screen:0x6c757b,radio:0x5a6168,console:0x6c7279,meter:0x7c8996,hvac:0x677789
}
function finishMaterial(m,spec){
  const key=m.name.toLowerCase(),role=finishes[key]||'trim'
  m.userData.role=role
  if(role==='signal'){
    m.userData.signal=key==='signall'?1:-1
    m.color.setRGB(.12,.027,.001)
  }
  if(m.map)m.map.anisotropy=4
  if(spec.name==='escalade'){
    if(escalade[key]!=null)m.color.setHex(escalade[key])
    if(['etched','badge','defrost','hvac'].includes(key))m.alphaTest=.25
    if(key==='daylight'||key==='tail')m.alphaTest=.035
    if(m.normalMap)m.normalScale.setScalar(.63)
    if(!['glass','lens','tailglass'].includes(key))m.side=T.DoubleSide
  }
  if(role==='paint'){
    if(m.map)m.color.setScalar(.71) // Intercept's original illustrated wrap
    else m.color.setHex(spec.paint)
  }
  if(role==='glass'||role==='lens'){
    // Intercept has no cockpit behind its factory privacy glazing.
    m.transparent=role==='lens'||spec.name!=='katana'
    m.depthWrite=!m.transparent
    m.forceSinglePass=true
    m.side=T.FrontSide
    if(role==='glass')m.opacity=m.transparent?(spec.name==='rosso'?.52:m.opacity):1
    else if(spec.name!=='rosso')m.opacity=key==='tailglass'?.22:.15
    m.roughness=role==='glass'?.085:.11
    m.metalness=.12
  }
  if(role==='rubber'){
    m.roughness=.79;m.metalness=.015;m.side=T.DoubleSide
    if(key==='tire')m.color.setRGB(.009,.0095,.011)
  }
  if(role==='head'||role==='tail'||role==='stop'){
    if(!m.emissiveMap&&m.map)m.emissiveMap=m.map
    m.emissive.setHex(role==='head'?0xdff1ff:0xff0703)
    m.emissiveIntensity=0
  }
  if(key==='carbon'&&spec.name!=='rosso'){
    m.color.setScalar(.66);m.metalness=.27;m.roughness=.29
    m.map.wrapS=m.map.wrapT=T.RepeatWrapping
    if(spec.name==='centenario')m.map.repeat.set(3,3)
  }
  if(spec.name==='centenario'){
    if(key==='accent'||key==='sidewall')m.color.setRGB(1,.55,.006)
    if(key==='steel')m.color.setRGB(.044,.048,.053)
    if(key==='mirror')m.color.setScalar(.62)
  }
  if(spec.name==='katana'){
    if(key==='accent'||key==='caliper')m.color.setRGB(.06,.33,.083)
    if(key==='sidewall')m.color.setScalar(.63)
    if(key==='trim')m.color.setRGB(.011,.013,.016)
    if(key==='glass')m.color.setRGB(.027,.044,.055)
    if(key==='rear')m.color.setRGB(.24,.001,.0003)
    if(key==='badge')m.color.setRGB(.58,.34,.082)
    if(key==='mirror')m.color.setScalar(.66)
  }
  if(key==='leather'||key==='fabric'||key==='cockpit'){
    m.roughness=.69;m.metalness=.01
  }
}

// Slipstream packs the alloy and tyre into one indexed mesh and one UV
// atlas. Split just the index buffers so the tread never gets a chrome coat.
function splitRossoTyre(wheel,rear){
  const src=wheel.geometry,index=src.index.array,pos=src.attributes.position
  const lip=rear?.278:.264,metal=[],rubber=[]
  for(let i=0;i<index.length;i+=3){
    let max=0
    for(let j=i;j<i+3;j++)max=Math.max(max,Math.hypot(pos.getY(index[j]),pos.getZ(index[j])))
    const target=max>lip?rubber:metal
    target.push(index[i],index[i+1],index[i+2])
  }
  const section=ids=>{
    const g=new T.BufferGeometry()
    for(const [key,a] of Object.entries(src.attributes))g.setAttribute(key,a)
    g.setIndex(ids)
    return g
  }
  const tyre=wheel.clone(false)
  wheel.geometry=section(metal)
  tyre.geometry=section(rubber)
  tyre.name=wheel.name+'_rubber'
  tyre.material=wheel.material.clone()
  tyre.material.userData.role='rubber';tyre.userData.role='rubber'
  tyre.material.roughness=.79;tyre.material.metalness=.015
  wheel.parent.add(tyre)
}

function separateCorners(model,name){
  const wheels=[],brakes=[]
  const shared=name==='escalade'?model.getObjectByName('Wheel').removeFromParent():null
  corners.forEach((end,i)=>{
    const side=i%2?1:-1,front=i<2
    const wheel=new T.Group(),brake=new T.Group()
    if(name==='rosso'){
      const hub=model.getObjectByName('Hub_'+end)
      const axle=hub.getObjectByName('Axle_'+end)
      splitRossoTyre(axle.getObjectByName('Wheel_'+end),!front)
      wheel.add(axle)
      brake.add(hub.getObjectByName('Caliper_'+end))
      hub.removeFromParent()
    }else if(shared){
      const rim=shared.clone()
      rim.scale.x=side
      wheel.add(rim)
      const caliper=model.getObjectByName('Brake'+end)
      caliper.position.set(-side*.8617183,-.4185,front?1.70164:-1.36504)
      brake.add(caliper)
    }else{
      const pod=model.getObjectByName('Wheel'+end)
      const centre=new T.Vector3()
      if(name==='katana'){
        centre.set(side*(front?.84886:.86688),front?.29354384:.3174232,front?-1.2968172:1.2747081)
        // Intercept's camber is baked into every vertex. Align the bead
        // axis to X once before Highvale spins the outside group.
        const axis=new T.Vector3(1,side*.030371,side*.00039033).normalize()
        const align=new T.Quaternion().setFromUnitVectors(axis,new T.Vector3(1,0,0))
        const caliper=model.getObjectByName('Brake'+end)
        caliper.quaternion.copy(align)
        caliper.position.copy(centre).negate().applyQuaternion(align)
        brake.add(caliper)
        pod.quaternion.copy(align)
      }else{
        const tyre=pod.getObjectByName('Wheel'+end+'_tire')
        tyre.geometry.computeBoundingBox()
        tyre.geometry.boundingBox.getCenter(centre)
      }
      pod.position.copy(centre).negate().applyQuaternion(pod.quaternion)
      wheel.add(pod)
    }
    wheels.push(wheel);brakes.push(brake)
  })
  return {wheels,brakes}
}

export async function loadExotic(spec){
  const url=new URL('../assets/traffic/originals/'+spec.name+'.glb',import.meta.url)
  const {scene:model}=await new GLTFLoader().loadAsync(url.href)
  const done=new Set()
  model.traverse(mesh=>{
    if(!mesh.isMesh)return
    const m=mesh.material
    if(!done.has(m)){finishMaterial(m,spec);done.add(m)}
    mesh.userData.role=m.userData.role
    mesh.castShadow=mesh.receiveShadow=!m.transparent
    if(m.transparent)mesh.renderOrder=4
  })
  if(spec.name==='escalade'){
    const yoke=model.getObjectByName('Yoke')
    yoke.position.set(-.455,1.3335,-.626)
    model.getObjectByName('Cockpit').add(yoke)
  }
  const body=new T.Group()
  if(spec.name==='katana')model.position.z=.084
  body.add(model)
  return {body,...separateCorners(model,spec.name)}
}
