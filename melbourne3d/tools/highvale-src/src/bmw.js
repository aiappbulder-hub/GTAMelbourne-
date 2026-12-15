import {fleet,loadFleet,loadWheels,loadCabin} from './fleet.js'
import {nativeRig,originalFleet} from './nativeFleet.js'
import {indicators} from './indicators.js'
import {sprungBody} from './bodyMotion.js'
import {tintRotor} from './rotorHeat.js'
import {bindHistory} from './probeHistory.js'
import {driverInterior} from './driverInterior.js'
import * as T from 'three'
import {headlights} from './headlights.js'
import {loadM8} from './loadM8.js'
import {loadVehicleAsset,prepareVehicleMaps} from './mobileTextures.js'

const V=(...args)=>new T.Vector3(...args)
const {clamp}=T.MathUtils
function at(parent,o,x=0,y=0,z=0){
  o.position.set(x,y,z);parent.add(o)
  return o
}
function mesh(p,g,m,...args){return at(p,new T.Mesh(g,m),...args)}
function paint(color,roughness=.36,metalness=.24,properties={}){
  return new T.MeshStandardMaterial({color,roughness,metalness,...properties})
}
function canvas(w,h){
  const c=document.createElement('canvas')
  c.width=w;c.height=h
  const map=new T.CanvasTexture(c)
  map.colorSpace=T.SRGBColorSpace;map.anisotropy=4
  return [map,c.getContext('2d')]
}

// Tiny irregularities in the metallic base. Use the original panel UVs and
// filter to a flat normal at distance so the pigment never sparkles in motion.
function metallicGrain(){
  const size=128,pixels=new Uint8Array(size*size*4)
  let seed=9237149
  for(let i=0;i<pixels.length;i+=4){
    seed=Math.imul(seed,1664525)+1013904223|0
    pixels[i]=seed>>>24;pixels[i+1]=seed>>>16&255
    pixels[i+2]=pixels[i+3]=255
  }
  const map=new T.DataTexture(pixels,size,size)
  map.wrapS=map.wrapT=T.RepeatWrapping;map.repeat.set(23,23)
  map.magFilter=T.LinearFilter;map.minFilter=T.LinearMipmapLinearFilter
  map.generateMipmaps=true;map.anisotropy=4;map.needsUpdate=true
  return map
}

// A broad, coloured reflection in the metallic base and a sharper neutral one
// in the lacquer. Preserve direct highlights but avoid counting the global HDR
// sky a second time where the road probe already contains the surroundings.
function surface(material,kind,probe){
  const atlas=kind==='classic'
  const lacquer=kind==='coat'||atlas
  const layer={
    paint:`
      vec3 baseRay=inverseTransformDirection(reflect(-eyeDir,normal),viewMatrix);
      vec3 broad=textureLod(roadEnv,baseRay,max(mip,log2(side/27.))).rgb;
      broad/=1.+.28*dot(broad,vec3(.213,.715,.072));
      float skyward=smoothstep(-.21,.37,opticalRay.y);
      float ground=.49+.51*smoothstep(.005,.43,panelHeight);
      vec3 pigment=totalDiffuse+reflectedLight.directSpecular+
        reflectedLight.indirectSpecular*mix(.32,.51,skyward);
      pigment*=mix(.88,1.03,skyward);
      // Preserve the paint swatch (or the original classic vehicle UV map)
      // under the neutral specular layer, even after switching cars.
      pigment+=broad*diffuseColor.rgb*${atlas?'.52':'.94'}*mix(.77,1.12,skyward);
      float fresnel=${atlas?'.046+.70*pow(grazing,4.2)':'.071+.835*pow(grazing,4.15)'};
      outgoingLight=ground*(mix(pigment,sky,fresnel)+clearcoatSpecularDirect);
    `,
    glass:`
      float edge=pow(grazing,4.);
      float tint=.085+.79*edge;
      outgoingLight=mix(outgoingLight*.24,sky*vec3(.86,.949,.981),tint);
      diffuseColor.a=mix(diffuseColor.a,.98,edge);
    `,
    optics:`
      // The lens has a separate surface reflection over the LED or bulb.
      float lens=.119+.52*pow(grazing,3.7);
      outgoingLight=mix(outgoingLight-totalEmissiveRadiance,sky,lens)
        +totalEmissiveRadiance*(1.-.37*lens);
    `,
    chrome:`
      // Polished chromium with a slightly darker barrel. Retain the M8
      // rim texture and a filtered moving highlight on the spoke bevels.
      float polished=.77+.17*pow(grazing,3.);
      vec3 alloy=sky*vec3(.896,.924,.949);
      #ifdef USE_MAP
        alloy*=.67+.33*sqrt(diffuseColor.rgb);
      #endif
      outgoingLight=mix(outgoingLight,alloy,polished)+.69*reflectedLight.directSpecular;
    `,
    trim:'outgoingLight=mix(outgoingLight*.68,sky,.024+.115*pow(grazing,4.));',
    metal:'outgoingLight=mix(outgoingLight*.71,sky,.076+.35*pow(grazing,3.1));',
    mirror:'outgoingLight=mix(outgoingLight,sky,.97);'
  }[lacquer?'paint':kind]
  const radius=kind==='paint'||lacquer?1.42:kind==='trim'?1.73:kind==='chrome'?.84:.92
  material.customProgramCacheKey=()=> 'Meridian.'+kind
  material.onBeforeCompile=shader=>{
    bindHistory(shader)
    shader.uniforms.roadEnv=probe.map
    shader.uniforms.roadOn=probe.active
    let ray='inverseTransformDirection(reflect(-eyeDir,normal),viewMatrix)'
    if(kind==='paint'||lacquer){
      ray='inverseTransformDirection(reflect(-eyeDir,normalize(mix(geometryClearcoatNormal,normal,.105))),viewMatrix)'
      shader.vertexShader='varying float panelHeight;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
        #include <begin_vertex>
        panelHeight=${lacquer?'(modelMatrix*vec4(transformed,1.)).y-modelMatrix[3].y':'position.z'};
      `)
      shader.fragmentShader='varying float panelHeight;\n'+shader.fragmentShader
    }
    if(kind==='mirror'){
      ray='normalize(opticalAxis)'
      shader.vertexShader='varying vec3 opticalAxis;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
        #include <begin_vertex>
        float wing=abs(position.x)>.5?sign(position.x):0.;
        vec2 p=position.xz-(wing==0.?vec2(-.006,1.032):vec2(wing*.967,.848));
        vec2 direction=p*vec2(4.20,4.5)+vec2(wing*.33,wing==0.?-.049:-.121);
        opticalAxis=mat3(modelMatrix)*vec3(direction.x,-1.,direction.y);
      `)
      shader.fragmentShader='varying vec3 opticalAxis;\n'+shader.fragmentShader
    }
    shader.fragmentShader='uniform samplerCube roadEnv;\nuniform float roadOn;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`
      if(roadOn>.5){
        vec3 eyeDir=normalize(vViewPosition);
        float grazing=1.-clamp(dot(eyeDir,normal),0.,1.);
        vec3 opticalRay=${ray};
        float side=float(textureSize(roadEnv,0).x);
        vec3 dx=dFdx(opticalRay),dy=dFdy(opticalRay);
        vec3 mag=abs(opticalRay);
        float width=.49*side/max(max(mag.x,mag.y),mag.z);
        float footprint=max(dot(dx,dx),dot(dy,dy))*width*width;
        float radius=side*${radius.toFixed(3)}/256.;
        float mip=.5*log2(max(1.,radius*radius+min(footprint,150.)));
        vec3 sky=probeRadiance(roadEnv,opticalRay,mip);
        sky/=1.+dot(sky,vec3(.213,.715,.072))*${kind==='trim'||kind==='metal'?'.53':kind==='mirror'?'.09':kind==='chrome'?'.128':'.164'};
        ${layer}
      }
      #include <opaque_fragment>
    `)
  }
  return material
}

function roundel(a,x,y,r){
  const disk=(radius,color)=>{
    a.beginPath();a.arc(x,y,radius,0,Math.PI*2);a.fillStyle=color;a.fill()
  }
  disk(r,'#a9bac9');disk(r*.96,'#101214');disk(r*.663,'white')
  for(let j=0;j<4;j+=2){
    a.fillStyle='#1f94d5'
    a.beginPath();a.moveTo(x,y);a.arc(x,y,r*.633,(j+1)*Math.PI/2,(j+2)*Math.PI/2);a.fill()
  }
  a.textAlign='center';a.font='bold '+(r*.234)+'px Arial';a.fillStyle='white'
  for(let j=0;j<3;j++){
    a.save();a.translate(x,y);a.rotate((j-1)*.58);a.fillText('BMW'[j],0,-r*.71);a.restore()
  }
}
function speedPanel(m8=true){
  const [map,a]=canvas(768,256)
  map.generateMipmaps=false;map.minFilter=T.LinearFilter
  const bottom=a.createLinearGradient(0,0,0,256)
  bottom.addColorStop(0,'#020306');bottom.addColorStop(.75,'#101823');bottom.addColorStop(1,'#070a10')
  function dial(x,y,speed,rpm){
    const first=Math.PI*.72,last=Math.PI*2.28
    function arc(r,c1,c2,w,color){
      a.beginPath();a.arc(x,y,r,c1,c2);a.strokeStyle=color;a.lineWidth=w;a.stroke()
    }
    arc(106,first,last,3,'#445065')
    arc(95,first,last,14,'#212d3d')
    arc(95,first,first+(last-first)*Math.min(1,speed),14,rpm?'#fb1834':'#459ce1')
    if(rpm)arc(105,first+(last-first)*.806,last,7,'#d10023')
    for(let n=0;n<=40;n++){
      let angle=first+(last-first)*n/40
      const x1=Math.cos(angle),y1=Math.sin(angle)
      a.beginPath();a.moveTo(x+110*x1,y+110*y1);a.lineTo(x+(n%5?106:100)*x1,y+(n%5?106:100)*y1)
      a.lineWidth=n%5?1:3;a.strokeStyle='#d5dee8';a.stroke()
      if(!(n%5)){
        a.font='600 14px Arial';a.fillStyle='#e3edff'
        a.fillText(n*(rpm?.2:8),x+77*x1,y+77*y1+5)
      }
    }
    a.font='600 14px Arial';a.fillStyle='#9cabbf'
    a.fillText(rpm?'1/min × 1000':'km/h',x,y+35)
  }
  let last='',next=0
  function refresh(state){
    const kph=Math.round(Math.abs(state.speed||0)*3.6)
    const gear=state.gear<0||state.reverse?'R':!state.engine?'P':state.gear||1
    const rpm=Math.min(8,(state.rpm||900)/1000)
    const id=state.type+':'+kph+':'+gear+':'+state.lights+':'+Math.round(rpm*20)
    if(last===id||state.time<next&&next-state.time<.1)return
    last=id;next=state.time+.045
    a.fillStyle=bottom;a.fillRect(0,0,768,256);a.textAlign='center'
    dial(150,129,kph/320,false);dial(618,129,rpm/8,true)
    a.fillStyle='white';a.font='600 55px Arial'
    a.fillText(kph,150,145);a.fillText(gear,618,145)
    a.font='bold italic 32px Arial'
    a.fillText(m8?'M8':state.name||'HIGHVALE',m8?406:384,78,212)
    if(m8)for(const [i,c] of ['#71d5f4','#194aaa','#f21638'].entries()){
      const x=341+i*12
      a.fillStyle=c;a.beginPath();a.moveTo(x,77);a.lineTo(x+11,55);a.lineTo(x+21,55);a.lineTo(x+10,77);a.fill()
    }
    a.strokeStyle='#5d8bcb';a.lineWidth=3
    for(const s of [-1,1]){
      a.beginPath();a.moveTo(384+s*21,126);a.lineTo(384+s*81,210);a.stroke()
    }
    a.font='600 17px Arial';a.fillStyle='#e4eaf3';a.fillText('SPORT',384,226)
    if(state.lights){a.fillStyle='#33f6bc';a.font='bold 16px Arial';a.fillText('◖≡',329,126)}
    map.needsUpdate=true
  }
  refresh({speed:0,time:0})
  return {refresh,map}
}

// Keep the downloaded GLB intact. These views share the original vertex
// buffers, splitting only the draw ranges that move with each steering axis.
function section(source,start=0,end=source.geometry.index.count/3){
  const g=source.geometry
  const clip=new T.BufferGeometry()
  for(const [key,attr] of Object.entries(g.attributes))clip.setAttribute(key,attr)
  clip.setIndex(new T.BufferAttribute(g.index.array.subarray(start*3,end*3),1))
  const o=new T.Mesh(clip,source.material)
  o.rotation.x=-Math.PI/2
  o.name=source.name+'.rig'
  o.receiveShadow=true
  return o
}
function pivotAt(group,pos,x,z){
  const upright=at(group,new T.Group(),pos.x,pos.y,pos.z)
  const axis=at(upright,new T.Group())
  axis.rotation.set(x,0,z)
  const spin=at(axis,new T.Group())
  const cancel=at(spin,new T.Group())
  cancel.quaternion.copy(axis.quaternion).invert()
  const parts=at(cancel,new T.Group(),-pos.x,-pos.y,-pos.z)
  return {upright,spin,parts}
}
// The source has over 700k triangles in the four rims alone. Switch draw
// indices at distance while keeping full geometry when inspecting on foot.
// The far pass borrows vertices, normals and UVs from the original surface.
function alloyLOD(source,center){
  const near=section(source),far=section(source)
  const {position:p,uv}=source.geometry.attributes
  const cells=new Map(),remap=new Uint32Array(p.count)
  for(let i=0;i<p.count;i++){
    const key=Math.round(p.getX(i)*171)*1048576+Math.round(p.getY(i)*171)*1024+Math.round(p.getZ(i)*171)
    let j=cells.get(key)
    if(j===undefined)cells.set(key,j=i)
    else if(Math.abs(uv.getX(i)-uv.getX(j))>.08||Math.abs(uv.getY(i)-uv.getY(j))>.08)j=i
    remap[i]=j
  }
  const index=source.geometry.index.array
  const draw=new Uint32Array(index.length)
  let count=0
  for(let i=0;i<index.length;i+=3){
    const a=remap[index[i]],b=remap[index[i+1]],c=remap[index[i+2]]
    if(a===b||b===c||a===c)continue
    draw[count++]=a;draw[count++]=b;draw[count++]=c
  }
  far.geometry.setIndex(new T.BufferAttribute(draw.slice(0,count),1))
  const lod=new T.LOD()
  // Measure from the hub, not the model origin orbiting with each rotation.
  lod.position.copy(center)
  near.position.copy(center).negate();far.position.copy(near.position)
  lod.addLevel(near,0);lod.addLevel(far,2.3,.13)
  return lod
}
function wheels(mount,get){
  const rigs=[]
  // Factory negative camber is already in the vertices. Spin around the
  // tilted bearing rather than the car's X axis to keep the rims running true.
  for(let k=0;k<4;k++){
    const side=k<2?1:-1,rear=k%2
    const center=V(side*(rear?.905917:.891328),rear?.294425:.29366,rear?1.33484:-1.486594)
    const wheel=pivotAt(mount,center,0,side*Math.PI/60)
    wheel.upright.name=(rear?'Rear':'Front')+(side===1?'R':'L')
    for(const id of [46,56,57]){
      const o=get(id),n=o.geometry.index.count/12
      wheel.parts.add(section(o,k*n,(k+1)*n))
    }
    for(let j=0;j<2;j++){
      const rim=get(48+k*2+j)
      wheel.parts.add(alloyLOD(rim,center))
      rim.visible=false
    }
    const caliper=mesh(wheel.upright,new T.BoxGeometry(.056,.158,.076),paint(0xac2117,.34,.34),
       .039*side,.007,rear?-.143:.143)
    caliper.rotation.x=rear?.12:-.12
    rigs.push({...wheel,rear,side})
  }
  for(const i of [46,56,57])get(i).visible=false
  return (dt,s)=>{
    const bend=Math.tan(clamp(s.steer||0,-.64,.64))/2.82143
    for(const {upright,spin,side,rear} of rigs){
      upright.visible=!s.inside
      const widthFactor=1+side*.897*bend
      const yaw=rear?0:Math.atan2(2.82143*bend,widthFactor)
      upright.rotation.y=yaw
      const roll=rear&&s.handbrake?0:1+clamp((rear?s.rearAxle:s.frontAxle)?.kappa||0,-.1,.1)*Math.sign(s.speed||0)
      spin.rotation.x=(spin.rotation.x-roll*dt*(s.speed||0)*widthFactor/((rear?.332:.331)*Math.cos(yaw)))%(Math.PI*2)
    }
  }
}

function rearPlate(mount){
  const [map,a]=canvas(640,312)
  a.fillStyle='#e2e5e2';a.fillRect(0,0,640,312)
  a.strokeStyle='#9eacab';a.lineWidth=5;a.strokeRect(8,8,624,296)
  a.fillStyle='#173029';a.textAlign='center'
  a.font='600 55px "Yu Gothic",Arial';a.fillText('品川 ３０１',320,73)
  a.font='bold 139px Arial';a.fillText('MORAX',323,240,551)
  for(const x of [138,502])for(const y of [28,278]){
    a.beginPath();a.fillStyle='#4a5052';a.arc(x,y,9,0,Math.PI*2);a.fill()
    a.fillStyle='#938e80';a.fillRect(x-5,y-1,10,2)
  }
  const plate=mesh(mount,new T.PlaneGeometry(.3,.145),paint(0xffffff,.29,.11,{map,emissiveMap:map,emissive:0x1f252a}),0,.477,2.3187)
  plate.rotation.x=-.244;plate.receiveShadow=true
  return plate.material
}

function cockpit(mount,get,probe){
  const rig=pivotAt(mount,V(-.395,.739,-.256),-.333,0)
  const trim=(id,start,end)=>{
    const o=get(id)
    rig.parts.add(section(o,start,end))
    o.geometry.setDrawRange(0,start*3)
    if(end)mount.add(section(o,end))
  }
  trim(36,41531)
  trim(2,500)
  trim(26,14347,14887)
  const {map,refresh}=speedPanel()
  const basic=texture=>new T.MeshBasicMaterial({map:texture,toneMapped:false})
  const dash=mesh(mount,new T.PlaneGeometry(.308,.106),basic(map),-.395,.759,-.525)
  dash.rotation.x=-.303
  const [nav,a]=canvas(768,256)
  a.fillStyle='#05070a';a.fillRect(0,0,768,256)
  roundel(a,384,125,63)
  const screen=mesh(mount,new T.PlaneGeometry(.299,.096),basic(nav),.007,.789,-.437)
  screen.rotation.set(-.24,-.133,0,'YXZ')
  // Each original mirror surface gets an optical axis into the rearward
  // sector of the probe; the frames and all other trim keep their UV maps.
  const mirror=surface(paint(0xa4afb2,.082,.97),'mirror',probe)
  for(const [id,cuts] of [[26,[5790,5814]],[27,[1976,2006,3392,3422]]]){
    const o=get(id),g=o.geometry
    o.material=[o.material,mirror]
    let start=0
    cuts.push(g.index.count/3)
    cuts.forEach((end,i)=>{
      g.addGroup(start*3,(end-start)*3,i%2)
      start=end
    })
  }
  return state=>{
    rig.spin.rotation.z=(state.steer||0)*13.3
    if(state.inside)refresh(state)
  }
}
function contact(mount){
  const w=128,h=256,b=new Uint8Array(w*h*4),span=4.9,depth=7.8
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const side=Math.abs((x+.5)/w-.5)*span,z=(.5-(y+.5)/h)*depth
    const patch=Math.exp(-((side-.907)**2)*35)*(Math.exp(-21*(z+1.49)**2)+Math.exp(-21*(z-1.335)**2))
    const core=Math.exp(-((side/1.066)**8)-(z/2.506)**12)
    const soft=Math.exp(-((side/1.49)**4)-(z/2.96)**6)
    b.set([0,0,0,Math.min(251,core*205+soft*51+patch*201)],(y*w+x)*4)
  }
  const map=new T.DataTexture(b,w,h);map.magFilter=T.LinearFilter;map.minFilter=T.LinearFilter;map.needsUpdate=true
  const shadow=mesh(mount,new T.PlaneGeometry(span,depth),new T.MeshBasicMaterial({map,depthWrite:false,transparent:true,polygonOffset:true,polygonOffsetFactor:-1}),0,.012,0)
  shadow.rotation.x=-Math.PI/2;shadow.renderOrder=-2
  return shadow
}

function tailWash(mount){
  const n=128,data=new Uint8Array(n*n*4),width=4.6,length=3.5
  const fade=x=>T.MathUtils.smoothstep(x,0,1)
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    const d=(n-y-.5)*length/n
    const side=Math.abs((x+.5)/n-.5)*width
    const a=side-.647
    const wash=Math.exp(-((a/.66)**2)-((d-1.06)/1.32)**2)
    const streak=Math.exp(-((a/(.124+.042*d))**2)-((d-1.27)/1.1)**2)
    const alpha=(.45*wash+.55*streak)*fade(d/.69)*fade((length-d)/1.17)
    data.set([255,255,255,Math.round(255*clamp(alpha,0,1))],4*(y*n+x))
  }
  const map=new T.DataTexture(data,n,n)
  map.magFilter=T.LinearFilter;map.minFilter=T.LinearFilter;map.needsUpdate=true
  const m=new T.MeshBasicMaterial({map,color:0xff2719,transparent:true,
    toneMapped:false,depthWrite:false,blending:T.AdditiveBlending,polygonOffset:true,polygonOffsetFactor:-1})
  const patch=mesh(mount,new T.PlaneGeometry(width,length),m,0,.014,length*.5+2)
  patch.rotation.x=-Math.PI/2;patch.renderOrder=-1
  return m
}

function lamps(mount,get,probe){
  const plate=rearPlate(mount),tailPool=tailWash(mount)
  const white=get(16).material,tail=get(15).material
  const optic=get(13),clear=optic.material
  const smoked=surface(paint(0x58030b,.126,.14,{transparent:true,opacity:.32,emissive:0xff0704,
    depthWrite:false,side:T.DoubleSide,forceSinglePass:true}),'optics',probe)
  optic.material=[clear,smoked]
  for(const [lo,hi,index] of [[0,358,0],[358,1654,1],[1654,2370,0],[2370,3420,1]])
    optic.geometry.addGroup(lo*3,(hi-lo)*3,index)
  const reverse=new T.MeshStandardMaterial({color:0x262428,roughness:.26,emissive:0xe0edff})
  // Retain a sharp LED core after the smoked lens pass, following the exact
  // emitter contours. Depth testing still masks the far side of the vehicle.
  const core=section(get(15))
  core.material=new T.MeshBasicMaterial({color:0xff341d,transparent:true,blending:T.AdditiveBlending,
    depthWrite:false,side:T.DoubleSide,forceSinglePass:true,toneMapped:false})
  core.renderOrder=5;mount.add(core)
  for(const side of [-1,1]){
    mesh(mount,new T.BoxGeometry(.077,.011,.015),reverse,side*.417,.659,2.31).rotation.y=side*.31
  }
  return state=>{
    const night=state.night||0
    const lit=state.lights?1:0,stop=state.braking?1:0
    white.emissive.setHex(0xd9eeff);white.emissiveIntensity=lit?4.45:state.engine?.52:.035
    reverse.emissiveIntensity=state.reverse?3.4:0
    plate.emissiveIntensity=1+lit*night*6
    tail.emissive.setRGB(1.9,.02,.009);tail.emissiveIntensity=.065+lit*.89+stop*3.08
    smoked.emissiveIntensity=lit*.074+stop*.245
    core.material.opacity=lit*.65+stop*.35
    core.visible=lit+stop>0
    tailPool.opacity=(.18+.82*night)*(.315*lit+.49*stop)
    tailPool.visible=tailPool.opacity>.01
  }
}

function configure(model,probe){
  const mats=new Map()
  const lacquer=surface(new T.MeshPhysicalMaterial({
    color:0x235988,metalness:.58,roughness:.235,clearcoat:1,clearcoatRoughness:.058,ior:1.48,
    normalMap:metallicGrain(),normalScale:new T.Vector2(.014,.014)
  }),'paint',probe)
  model.traverse(o=>{
    // The OBJ converter also emitted loose modelling edges inside the dash.
    if(o.isLineSegments)o.visible=false
    if(!o.isMesh)return
    const source=o.material
    const id=+o.name.split('_')[1]
    o.receiveShadow=true
    o.castShadow=(id>=39&&id<=44)||id===57||id===5||id===18||id===24
    if(mats.has(source)){o.material=mats.get(source);return}
    const k=source.name.replace('BMW_M8RewardRecycled_2020','').replace('_Material','')
    let m=source
    if(m.map)m.map.anisotropy=4
    if(m.normalMap)m.normalScale.setScalar(.68)
    m.side=T.DoubleSide
    if(m.transparent){
      m.transparent=false;m.opacity=1;m.depthWrite=true
      if(m.map)m.alphaTest=.26
    }
    switch(k){
      case 'Paint':lacquer.map=m.map;m=lacquer;m.side=T.DoubleSide;break
      case 'Window':
        // Both faces of each pane already exist in the source mesh.
        m=surface(paint(0x122329,.078,.14,{transparent:true,opacity:.54,depthWrite:false,side:T.FrontSide}),'glass',probe)
        o.renderOrder=3;break
      case 'WindowInside':
        m=surface(paint(0x152028,.096,.21,{transparent:true,opacity:.195,depthWrite:false,side:T.DoubleSide,forceSinglePass:true}),'optics',probe)
        o.renderOrder=2;break
      case 'Carbon1':
        m.roughness=.344;m.metalness=.38;m.color.setScalar(.93)
        surface(m,'trim',probe);break
      case 'Coloured':
        m.roughness=.31;m.metalness=.53;m.color.setScalar(.83);break
      case 'BadgeB':case 'badge.001':
        m.roughness=.25;m.metalness=.31;break
      case 'Base':m.color.setHex(0x131516);m.roughness=.53;m.metalness=.18;break
      case 'SeatBelt':m.color.setHex(0x1f2325);m.roughness=.87;break
      case 'LightA':m.roughness=.105;m.metalness=.42;surface(m,'optics',probe);break
      case 'InteriorA':
        m.roughness=.59;m.metalness=.037;m.envMapIntensity=.37;break
      case 'InteriorColourZoneA':case 'InteriorTillingColourZoneA':
        m.color.setHex(k==='InteriorColourZoneA'?0x272a2f:0x33373c)
        m.roughness=.57;m.metalness=.09;m.envMapIntensity=.37;break
      case 'tire.001':m.metalness=.036;m.roughness=.724;m.envMapIntensity=.5;break
      case 'rim.001':
        m.color.setScalar(.96);m.metalness=.99;m.roughness=.091
        surface(m,'chrome',probe);break
      case 'rotor':m.metalness=.59;m.roughness=.33;break
      case 'redlight':case 'whitelight':
        m.emissiveIntensity=.3;m.roughness=.25;break
      default:m.roughness=Math.max(.25,m.roughness)
    }
    m.name=k;o.material=m
    mats.set(source,m)
  })
  return lacquer
}

async function makeM8(scene){
  const gltf=await loadM8()
  await prepareVehicleMaps(gltf.scene)
  const root=at(scene,new T.Group())
  const shell=at(root,new T.Group())
  const mount=at(shell,new T.Group(),0,.0373,0)
  const wheelRoot=at(root,new T.Group(),0,.0373,0)
  root.name='M8 Competition Widebody'
  mount.add(gltf.scene)
  const probe={map:{value:null},active:{value:0}}
  const get=id=>gltf.scene.getObjectByName('Object_'+id)
  const coat=configure(gltf.scene,probe)
  coat.color.setHex(fleet[6].paint).multiplyScalar(coat.map?8.75:1)
  const roll=wheels(wheelRoot,get),dash=cockpit(mount,get,probe),light=lamps(mount,get,probe)
  contact(root)
  const glass=get(45)
  const eye=V(-.395,1.044,.205)
  function update(dt,state){
    glass.visible=!state.inside
    roll(dt,state);dash(state);light(state)
  }
  function setReflection(texture){
    probe.map.value=texture
    probe.active.value=texture?1:0
  }
  update(0,{speed:0,steer:0,time:0})
  return {root,eye,update,setReflection,coat,shell,wheelRoot}
}

// Share vertex buffers with traffic. Only the index order differs, so the
// driver model can use real optical coatings and independent lamp materials.
function byFinish(g){
  const out=new T.BufferGeometry()
  for(const name of ['position','normal','uv'])out.setAttribute(name,g.getAttribute(name))
  const roles=g.attributes.panel.array,src=g.index.array,groups=new Map()
  for(let i=0;i<src.length;i+=3){
    const k=roles[src[i]]
    if(!groups.has(k))groups.set(k,[])
    groups.get(k).push(src[i],src[i+1],src[i+2])
  }
  const indices=new src.constructor(src.length)
  let start=0
  for(const [role,ids] of groups){
    out.addGroup(start,ids.length,role)
    indices.set(ids,start);start+=ids.length
  }
  out.setIndex(new T.BufferAttribute(indices,1))
  return out
}

function clubsport(parent,mats){
  const group=at(parent,new T.Group())
  group.name='911 / club sport'
  const [map,a]=canvas(768,360)
  a.fillStyle='#13151a';a.fillRect(0,0,768,360)
  a.strokeStyle='#c6c8bf';a.lineWidth=7;a.strokeRect(10,10,748,340)
  a.textAlign='center';a.fillStyle='#e4e5dd'
  a.font='bold 43px Arial';a.fillText('M O N T A N A',384,67)
  a.font='bold 226px Arial';a.fillText('MORAX',382,284,614)
  for(const x of [65,696])for(const y of [36,315]){
    a.fillStyle='#71736d';a.beginPath();a.arc(x,y,10,0,2*Math.PI);a.fill()
  }
  const plate=mesh(group,new T.BoxGeometry(.355,.169,.019),mats[3],0,.524,2.243)
  mesh(plate,new T.PlaneGeometry(.345,.16),paint(0xffffff,.41,.15,{map,emissiveMap:map,emissive:0x454446}),0,0,.01)
  const ring=new T.TorusGeometry(.066,.004,9,40),tube=new T.CylinderGeometry(.065,.063,.161,48,1,true)
  const shadow=new T.MeshBasicMaterial({color:0x050608})
  const burnt=paint(0x52504e,.24,.66)
  for(const side of [-1,1]){
    const x=.081*side
    mesh(group,tube,mats[19],x,.248,2.216).rotation.x=Math.PI/2
    mesh(group,ring,burnt,x,.248,2.295)
    mesh(group,new T.CircleGeometry(.062,36),shadow,x,.248,2.284)
  }
  // The plate and its frame share an anchor. The Mustang carrier faces
  // outwards on the right side, while the GT-R and Supra use central recesses.
  return {group,plate}
}

const carriers={
  turbo:[0,.524,2.243],escalade:[0,1.121,2.527],supra:[0,.626,2.246],
  gtr:[0,.79,2.246,-.21,0,.93],skyline:[0,.529,2.279,-.18,0,.87],
  mustang:[.584,.44,2.317,-.05,.365,.8],mclaren:[0,.49,2.111,-.07],
  raijin:[0,.663,2.503,-.315]
}

function playerFleet(root,data,hardware,probe,originals,cabinGeometry){
  const grain=metallicGrain()
  // UltraDrive coated() base values. Keep paint and decal samplers on the
  // individual car, while reusing the same shader and the same reflection cube.
  function enamel(color,map=null,metalness=.58){
    return surface(new T.MeshPhysicalMaterial({color,map,metalness,roughness:.235,clearcoat:1,
      clearcoatRoughness:.058,ior:1.48,envMapIntensity:1.05,side:T.DoubleSide,
      normalMap:grain,normalScale:new T.Vector2(.012,.012)}),'coat',probe)
  }
  const dark=paint(0x191b1e,.583,.054)
  const metal=surface(paint(0xb6b5af,.238,.89),'metal',probe)
  const cabin=surface(paint(0x10212d,.084,.38),'glass',probe)
  const front=surface(paint(0xa3adb1,.16,.51,{emissive:0xd9f1ff}),'optics',probe)
  const tail=surface(paint(0x980315,.14,.26,{emissive:0xff0016}),'optics',probe)
  const clearLens=surface(paint(0x304151,.089,.31,{transparent:true,depthWrite:false,opacity:.136,
    forceSinglePass:true}),'optics',probe)
  const redLens=surface(paint(0x680815,.132,.34,{transparent:true,depthWrite:false,opacity:.252,
    forceSinglePass:true}),'optics',probe)
  const signal=surface(paint(0xce5713,.152,.28),'optics',probe)
  const lamp=surface(paint(0x6c0810,.139,.23,{emissive:0xff0415}),'optics',probe)
  const stop=surface(paint(0x59040a,.123,.26,{emissive:0xff0013}),'optics',probe)
  const black=surface(paint(0x121619,.171,.45),'trim',probe)
  const mats=[dark,dark,cabin,dark,metal,front,tail,signal,signal,metal,black,lamp,dark,stop,
    paint(0xe7dfcd,.38,.1),paint(0x09358c,.36,.16),paint(0xd8dcde,.48,.14),signal,paint(0x72767a),black,clearLens,redLens]
  for(const m of mats)m.side=T.DoubleSide
  const models=data.map(({hero,near,texture,trim=[]},i)=>{
    if(originals[i])return null
    const finish=mats.slice()
    const spec=fleet[i]
    finish[1]=enamel(spec.paint)
    if(spec.map)finish[12]=surface(new T.MeshPhysicalMaterial({
      map:texture,side:T.DoubleSide,metalness:.28,roughness:.248,clearcoat:1,
      clearcoatRoughness:.062,ior:1.51
    }),'classic',probe)
    else if(texture){
      if(i===6)finish[24]=enamel(new T.Color(spec.paint).multiplyScalar(8.75),texture)
      else finish[22]=enamel(0xffffff,texture,.49)
    }
    if(i===4)finish[23]=enamel(0xffbd07,null,.43)
    for(const {slot,role,name,map} of trim){
      const lit=role===5||role===6||role===13
      const kind=lit?'optics':role===4?'metal':'trim'
      const m=surface(paint(0xffffff,lit?.18:role===4?.265:.39,lit?.18:role===4?.54:.16,
        {map,side:T.DoubleSide,alphaTest:.1}),kind,probe)
      m.userData.role=role;m.name=name
      if(lit){m.emissive.copy(mats[role].emissive);m.emissiveMap=map}
      finish[slot]=m
    }
    if(i===7)finish[2]=surface(paint(0x152129,.084,.08,{transparent:true,
      opacity:.57,depthWrite:false,side:T.DoubleSide,forceSinglePass:true}),'glass',probe)
    const body=new T.Mesh(byFinish(hero||near),finish)
    if(i===7){
      const cabinFinish=finish.slice()
      cabinFinish[4]=paint(0x63676b,.36,.49,{side:T.DoubleSide})
      body.add(new T.Mesh(byFinish(cabinGeometry),cabinFinish))
    }
    body.userData.optics=finish.filter(m=>m?.emissiveMap&&m.userData.role)
    body.castShadow=true;body.receiveShadow=true
    return body
  })
  const mount=at(root,new T.Group())
  const shell=at(mount,new T.Group())
  const {group:special,plate}=clubsport(shell,mats)
  shell.add(plate)
  const shadow=contact(mount),tailPool=tailWash(mount)
  const rigs=[],hot=[],caliper=paint(0xc04218,.27,.31)
  const rubber=paint(0x171719,.658,.035,{side:T.DoubleSide})
  const alloy=surface(paint(0xd7dbde,.091,.99,{side:T.DoubleSide}),'chrome',probe)
  for(let axle=0;axle<2;axle++){
    const disk=paint(0x535457,.35,.65,{side:T.DoubleSide})
    // The packed discs are centred on the local X axis. Fade the swept
    // band towards the hub and outer lip without lighting the wheel rim.
    disk.customProgramCacheKey=()=> 'highvale-swept-ring'
    disk.onBeforeCompile=s=>{
      s.vertexShader='varying vec2 hubPoint;\n'+s.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\nhubPoint=position.yz;')
      s.fragmentShader='varying vec2 hubPoint;\n'+s.fragmentShader.replace('#include <emissivemap_fragment>',`
        #include <emissivemap_fragment>
        float radiusM=length(hubPoint);
        float band=smoothstep(.103,.133,radiusM)*(1.-smoothstep(.182,.211,radiusM));
        totalEmissiveRadiance*=band*(.90+.10*cos(radiusM*515.));
      `)
    }
    hot.push(disk)
    const finish=mats.slice(),rim=byFinish(hardware[axle])
    finish[3]=rubber;finish[4]=alloy;finish[9]=disk;finish[19]=alloy
    for(const side of [-1,1]){
      const upright=at(mount,new T.Group())
      const spin=mesh(upright,rim,finish)
      spin.castShadow=spin.receiveShadow=true
      spin.scale.x=side
      mesh(upright,new T.BoxGeometry(.049,.165,.062),caliper,.074*side,0,axle?-.163:.167)
      rigs.push({upright,spin,side,axle})
    }
  }
  const native=originals.map((original,i)=>original&&nativeRig(original,fleet[i]))
  // Parked instances must retain their own glass when the driver is inside.
  const driverModels=models.map(m=>m?.clone())
  const interior=driverInterior(shell,driverModels,native,speedPanel(false))
  let spec,body,selected
  function select(id,color,eye){
    if(body)shell.remove(body)
    if(selected)for(const p of selected.pivots)mount.remove(p.upright)
    spec=fleet[id]
    selected=native[id]
    body=selected?.body||driverModels[id];body.name=spec.label
    interior.select(spec,id,eye)
    shell.add(body)
    if(selected)for(const p of selected.pivots)mount.add(p.upright)
    else body.material[1].color.copy(color)
    special.visible=id===7
    const location=carriers[spec.name]
    plate.visible=!!location&&!selected
    if(location){
      const [x,y,z,pitch=0,yaw=0,size=1,width=size]=location
      plate.position.set(x,y,z)
      plate.rotation.set(pitch,yaw,0)
      plate.scale.set(width,size,1)
    }
    shadow.scale.set(spec.w/2.16,spec.l/5,1)
    tailPool.visible=false
    caliper.color.setHex(id===7?0xa47b3f:0xb42112)
    for(const {upright,axle,side,spin} of rigs){
      upright.visible=!selected
      const r=spec.radius[axle],t=spec.track[axle]
      const scale=r/(axle?.355:.339)
      upright.scale.set(Math.min(scale,(spec.w*.5-t)/(axle?.144:.123)),scale,scale)
      upright.position.set(side*t,r,spec.z[axle])
      spin.rotation.x=0
    }
    if(selected)for(const p of selected.pivots)p.spin.rotation.x=0
  }
  function update(dt,s,blink){
    interior.update(s)
    const bend=Math.tan(clamp(s.steer||0,-.64,.64))/spec.wb
    for(const rig of selected?.pivots||rigs){
      const {upright,spin,side}=rig,axle=rig.axis??rig.axle
      const widthFactor=1+side*spec.track[axle]*bend
      const yaw=axle?0:Math.atan2(spec.wb*bend,widthFactor)
      upright.rotation.y=yaw
      const slip=axle&&s.handbrake?0:1+clamp((axle?s.rearAxle:s.frontAxle)?.kappa||0,-.1,.1)*Math.sign(s.speed||0)
      spin.rotation.x=(spin.rotation.x-slip*dt*(s.speed||0)*widthFactor/(spec.radius[axle]*Math.cos(yaw)))%(Math.PI*2)
    }
    const lit=s.lights?1:0,brake=s.braking||s.handbrake?1:0,night=s.night||0
    front.emissiveIntensity=lit?4.1:s.engine?.57:.02
    tail.emissiveIntensity=spec.name==='turbo'?.136+(s.engine?.38:0)+.37*lit+1.32*brake:.066+(s.engine?.138:0)+.226*lit+1.21*brake
    lamp.emissiveIntensity=.05+.09*lit+.19*brake
    stop.emissiveIntensity=.07+3.09*brake
    if(selected)selected.illuminate(lit,brake,+!!s.engine,+!!s.reverse,blink)
    else for(const m of body.userData.optics)m.emissiveIntensity=mats[m.userData.role].emissiveIntensity
    tailPool.opacity=(.18+.82*night)*(.315*lit+.49*brake)
    tailPool.visible=tailPool.opacity>.01
  }
  function heat(front,rear){
    if(selected)return selected.heat(front,rear)
    tintRotor(hot[0].emissive,front)
    tintRotor(hot[1].emissive,rear)
  }
  return {mount,select,update,heat,shell,models,rigs,special,plate}
}

export async function createBMW(scene){
  const root=at(scene,new T.Group()),eye=V()
  const probe={map:{value:null},active:{value:0}}
  const [m8,data,wheels,originals,cabin]=await Promise.all([loadVehicleAsset(()=>makeM8(root)),loadFleet(),loadWheels(),originalFleet(surface,probe),loadCabin()])
  const garage=playerFleet(root,data,wheels,probe,originals,cabin)
  const illuminateRoad=headlights(scene,root)
  const turn=indicators(root)
  const springs=sprungBody()
  const api={root,eye,select,update,setReflection,heat:garage.heat,
    showroom:{m8,originals,models:garage.models,rigs:garage.rigs,special:garage.special,plate:garage.plate}}
  function select(type,color){
    const spec=fleet[type]
    if(!spec)throw new RangeError('Unknown vehicle '+type)
    springs.reset()
    const paint=new T.Color(color??spec.paint)
    Object.assign(api,{type,spec,paint,name:spec.label})
    root.name=spec.label
    m8.root.visible=spec.cockpit;garage.mount.visible=!spec.cockpit
    if(spec.cockpit){
      m8.coat.color.copy(paint)
      if(m8.coat.map)m8.coat.color.multiplyScalar(8.75)
      eye.copy(m8.eye)
    }else{
      garage.select(type,paint,eye)
    }
  }
  function update(dt,state){
    springs.update(dt,state,api.spec.cockpit?m8.shell:garage.shell)
    const blink=turn(api.spec,state)
    if(api.spec.cockpit)m8.update(dt,state)
    else garage.update(dt,state,blink)
    illuminateRoad(api.spec,state)
  }
  function setReflection(texture){
    m8.setReflection(texture)
    probe.map.value=texture;probe.active.value=texture?1:0
  }
  select(7)
  update(0,{speed:0,time:0})
  return api
}

