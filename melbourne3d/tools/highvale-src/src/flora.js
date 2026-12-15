import * as T from 'three'
import {fieldCover} from './meadow-cover.js'
import {field,roadInfo,bend,river,riverWidth} from './atlas.js'
import {shadeCrown,windSource} from './canopy.js'
import {sapling,ridgeModel} from './stand.js'
import {kestrelSpruces} from './kestrel.js'
import {verge,onBridge} from './verge.js'
import {isMobile} from './mobileQuality.js'

// CPU batch margins and GLSL cross-fades use the same distances. Keep
// the full forest and stagger the hand-off per tree, including on phones.
const tiers=isMobile
  ? {near:18,nearEnd:32,far:62,farEnd:91,horizon:720,limit:970}
  : {near:45,nearEnd:68,far:137,farEnd:183,horizon:1440,limit:1760}

// Heights are metres. Crown radius, clear bole and density vary independently.
// Detailed branches, reduced shoots and solid ridge crowns share one transform.
const species=[
  {name:'Douglas fir',h:23,r:.36,radius:3.4,bare:.30,layers:16,angle:.035,tint:[.46,.56,.42],width:10},
  {name:'Sitka spruce',h:18,r:.31,radius:3.5,bare:.16,layers:18,angle:-.04,tint:[.36,.46,.41],width:11.2},
  {name:'Young fir',h:6,r:.112,radius:1.58,bare:.09,layers:11,angle:.07,tint:[.39,.56,.50],width:4.8},
  {name:'Silver fir',h:15,r:.25,radius:2.84,bare:.18,layers:15,angle:.18,tint:[.63,.71,.49],width:8.3},
  {name:'Mountain pine',h:26,r:.412,radius:3.25,bare:.38,layers:16,angle:.14,tint:[.65,.72,.47],width:10.5},
  {name:'Forest maple',h:11,r:.24,width:11.35},
  {name:'Japanese zelkova',h:11,r:.225,width:12.8},
  {name:'Mountain beech',h:11,r:.235,width:13.5}
]
const asset=name=>new URL('../assets/flora/'+name,import.meta.url).href
const V=T.Vector3, tau=Math.PI*2
function random(seed){
  return ()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
}
const axis=a=>new V(Math.cos(a),0,Math.sin(a))

async function readTree(name){
  const res=await fetch(asset(name+'.tree'))
  if(!res.ok)throw new Error('Forest asset unavailable: '+name)
  const raw=await res.arrayBuffer()
  const [tag,n,k]=new Uint32Array(raw,0,3)
  if(tag!==827605586||12+n*48+k*2!==raw.byteLength)throw new Error('Invalid tree: '+name)
  const data=new Float32Array(raw,12,n*12)
  return {data,indices:new Uint16Array(raw,12+n*48,k),v:i=>new V().fromArray(data,i*12)}
}

async function loadTextures(){
  const loader=new T.TextureLoader()
  async function load(name,repeat=false){
    const t=await loader.loadAsync(asset(name+'.webp'))
    if(repeat)t.wrapS=t.wrapT=T.RepeatWrapping
    t.colorSpace=T.SRGBColorSpace
    t.anisotropy=repeat?4:2
    return t
  }
  const [fir,wood,needles,leaves,grass,fern,broad]=await Promise.all([
    load('pine-bark',true),load('bark',true),load('boughs'),load('leaves'),load('grass'),load('fern'),load('broad')
  ])
  return {fir,wood,needles,leaves,grass,fern,broad}
}

function buildSet(){
  const pos=[],norm=[],uv=[],color=[],index=[]
  return {
    add(p,n,s,t,k,rgb){
      pos.push(p.x,p.y,p.z);norm.push(n.x,n.y,n.z);uv.push(s,t)
      if(rgb)color.push(rgb[0]*k,rgb[1]*k,rgb[2]*k)
      else color.push(k,k,k)
      return pos.length/3-1
    },
    triangle(a,b,c){index.push(a,b,c)},
    quad(a,b,c,d){index.push(a,b,c,c,b,d)},
    mesh(){
      const g=new T.BufferGeometry()
      for(const [name,a,size] of [['position',pos,3],['normal',norm,3],['uv',uv,2],['color',color,3]])
        g.setAttribute(name,new T.Float32BufferAttribute(a,size))
      g.setIndex(index)
      return g
    }
  }
}

// The user's native trees have an curved trunk line. Keep the bends
// and the bark seam of each source ring, extend the base below sloping ground.
function growBole(source,spec,steps,wood){
  const {h,r}=spec,n=steps+1,rings=[]
  for(let j=0;j<9;j++){
    const c=new V()
    for(let k=0;k<steps;k++)c.add(source.v(j*n+k))
    rings.push(c.divideScalar(steps))
  }
  const scale=h/rings.at(-1).y
  const radius=r/source.v(n*2).sub(rings[2]).length()
  for(let j=-1;j<9;j++){
    const i=Math.max(0,j),c=rings[i]
    for(let k=0;k<=steps;k++){
      const id=i*n+k,off=source.v(id).sub(c)
      const p=c.clone().multiplyScalar(scale).addScaledVector(off,radius*(j<1?.98+.124*Math.sin(3*tau*k/steps):1))
      if(j<0)p.y=-1.94
      const normal=off.setY(.008/scale).normalize()
      const glow=(j<=0?.85:j===1?1.24:j>=4?.84:1.48)*source.data[id*12+8]
      const ix=wood.add(p,normal,k/steps,p.y/(tau*r*1.04),glow,[1.10,1.08,1.14])
      if(j>=0&&k>0)wood.quad(ix-n-1,ix-1,ix-n,ix)
    }
  }
  for(const ring of rings)ring.multiplyScalar(scale)
  return f=>{
    const height=f*h
    let j=1
    while(j<8&&rings[j].y<height)j++
    return rings[j-1].clone().lerp(rings[j],(height-rings[j-1].y)/(rings[j].y-rings[j-1].y))
  }
}

function branch(wood,o,d,r,taper=.12){
  const side=new V(-d.z,0,d.x).normalize()
  const up=new V().crossVectors(side,d).normalize()
  for(let j=0;j<3;j++){
    const theta=tau*j/3
    const n=side.clone().multiplyScalar(Math.cos(theta)).addScaledVector(up,Math.sin(theta))
    const i=wood.add(o.clone().addScaledVector(n,r),n,0,j*.21,.52)
    wood.add(o.clone().add(d).addScaledVector(n,taper*r),n,.8,j*.21,.64)
    if(j>0)wood.quad(i-2,i-1,i,i+1)
    if(j===2)wood.quad(i,i+1,i-4,i-3)
  }
}

// One anchored spray, with separately coloured shaded interior and lit tips.
// Two folded planes on different axes stay volumetric when seen from below.
function spray(crown,rng,spec,o,d,width,roll,shade,root){
  const tile=Math.floor(rng()*4)
  const u=(tile%2)*.5,v=tile>=2?.5:0
  const t=new V(-d.z,0,d.x).normalize()
  const b=new V().crossVectors(t,d).normalize()
  t.multiplyScalar(Math.cos(roll)).addScaledVector(b,Math.sin(roll))
  const bend=(rng()-.5)*width*.3
  for(let j=0;j<3;j++){
    const f=j*.5
    const q=o.clone().addScaledVector(d,f)
    if(j===1)q.y-=width*.14
    if(j===2)q.addScaledVector(t,bend)
    for(const s of [-.5,.5]){
      const p=q.clone().addScaledVector(t,width*s*(j===2?.82:1))
      p.y=Math.max(p.y,spec.h*.035+q.y*.035)
      const normal=p.clone().sub(root).setY(0).normalize()
      normal.y=.44+.65*f+.24*s*Math.sin(roll);normal.normalize()
      const k=shade*(.43+f*.61+s*.3*Math.sin(roll))
      const ix=crown.add(p,normal,u+(s+.5)*.474+.013,v+f*.466+.017,k,spec.tint)
      if(j>0&&s>0)crown.quad(ix-3,ix-2,ix-1,ix)
    }
  }
}

function conifer(source,index){
  const spec=species[index],{r,h,layers,bare,radius}=spec
  const rng=random(633+index*197)
  const wood=buildSet(), crown=buildSet()
  const centre=growBole(source,spec,index%2?6:8,wood)
  let heading=rng()*tau
  for(let j=0;j<layers;j++){
    const whorl=(j+rng()*.46)/layers
    const level=bare+whorl*(.975-bare)
    const arms=Math.floor(5+2.4*rng()-1.9*whorl)
    const len=radius*(1.08-.33*whorl-.69*whorl**2)*(.81+rng()*.24)
    heading+=tau*(.10+.39*rng())
    for(let i=0;i<arms;i++){
      const a=heading+(i+rng()*.39)*tau/arms
      const base=centre(level+(rng()-.5)*.027)
      const pitch=spec.angle+(rng()-.49)*.74+whorl*.41-.20
      const d=axis(a).setY(pitch).multiplyScalar(len*(.76+rng()*.49))
      const light=(.85+.42*whorl)*(.69+.56*rng())
      const diameter=r*(.067+rng()*.052)
      branch(wood,base,d.clone().multiplyScalar(.88),diameter*(1-.61*whorl))
      const start=base.clone().addScaledVector(d,.031)
      const width=len*(.55+rng()*.39)
      spray(crown,rng,spec,start,d,width,(rng()-.5)*.86,light,base)
      const raised=d.clone().multiplyScalar(.85+rng()*.23)
      raised.y+=len*(.053+rng()*.18)
      spray(crown,rng,spec,start,raised,width*.76,1.15+rng()*.63,light*1.08,base)
      if(j%3!==0){
        const twig=axis(a+(i%2?-.67:.67)).setY(pitch+.34).multiplyScalar(len*.72)
        const fork=base.clone().addScaledVector(d,.32)
        if(j<layers*.61)branch(wood,fork,twig.clone().multiplyScalar(.83),diameter*.43)
        spray(crown,rng,spec,fork,twig,width*.54,.8+rng(),light,base)
      }
      // Sparse pendulous shoots at the outer tips break up the silhouette.
      const outer=axis(a+(rng()-.5)*1.33).setY(.17-1.4*rng()).multiplyScalar(.49*len)
      const o=base.clone().addScaledVector(d,.59)
      spray(crown,rng,spec,o,outer,len*(.22+rng()*.25),rng()*2.51,light*1.2,base)
    }
  }
  // Broad upper whorls taper gradually into one central leader.
  for(let i=0;i<13;i++){
    const tier=i/13,base=centre(.885+.106*tier)
    const d=axis(i*2.4).multiplyScalar(radius*(.32-.25*tier)*(.68+rng()*.45)).setY(h*(.045+.027*rng())*(1-.40*tier))
    spray(crown,rng,spec,base,d,radius*(.34-.20*tier),.52+rng()*1.33,1.12,base)
  }
  // Small broken stubs below the live crown.
  for(let i=0;i<Math.floor(bare*h*2.8);i++){
    const root=centre(.064+bare*rng())
    branch(wood,root,axis(i*2.38+rng()*.41).setY(.48-rng()*.75).multiplyScalar(r*(1.22+rng()**3*2.14)),r*.113)
  }
  return [wood.mesh(),crown.mesh()]
}

function broadleaf(source){
  const {data,indices}=source,wood=buildSet(),crown=buildSet(),ids=[]
  for(let i=0;i<data.length/12;i++){
    const j=i*12,leaf=data[j+11]===1
    const p=source.v(i).multiplyScalar(.575)
    if(i<9)p.y-=1.16
    // Spread and drop the tips of the lower limbs without moving their roots.
    const r=Math.hypot(p.x,p.z)
    if(r>1){
      p.y-=(r-1)*.21
      p.x*=1+.047*Math.sin(p.z*1.12+p.y*.85)
      p.z*=1+.063*Math.sin(p.x*1.23-p.y*.7)
    }
    const n=new V().fromArray(data,j+3)
    if(leaf)n.setY(n.y+.7).normalize()
    ids[i]=(leaf?crown:wood).add(p,n,data[j+6],data[j+7],data[j+8]*(.68+.03*p.y),leaf?[.64,.74,.81]:[.72,.76,.84])
  }
  for(let i=0;i<indices.length;i+=3){
    const a=indices[i],b=indices[i+1],c=indices[i+2]
    ;(data[a*12+11]?crown:wood).triangle(ids[a],ids[b],ids[c])
  }
  return [wood.mesh(),crown.mesh()]
}

// A vase-shaped street tree and spreading beech. Growing each fork first
// keeps the foliage attached even on the near side of a turning camera.
function hardwood(id){
  const beech=id===7,rng=random(384715+id*1517)
  const wood=buildSet(),crown=buildSet()
  const base=beech?2.15:3.44
  const spine=t=>new V(Math.sin(t*.54)*t*.061,t,Math.sin(t*.73)*t*.037)
  const bark=species[id].r
  const rings=[-1.7,0,.23,1.18,base,base+1.68,base+3.25,8.68,9.65]
  for(let j=0;j<rings.length;j++){
    const y=rings[j],origin=spine(Math.max(y,0)).setY(y)
    const r=bark*(j<2?1.48:j===2?1.16:Math.max(.13,1.1-.1*y))
    for(let k=0;k<=8;k++){
      const outward=axis(k*tau/8)
      const radius=r*(1+Math.sin(3*k*tau/8)*(j<3?.18:.074))
      const ix=wood.add(origin.clone().addScaledVector(outward,radius),outward,k/8,y*.676,j<2?.52:j<6?1.42:.88)
      if(k&&j)wood.quad(ix-10,ix-1,ix-9,ix)
    }
  }
  function fan(start,direction,span,pitch,lit){
    // Fold each spray around a midrib. Each tile is a photographed shoot.
    const tile=rng()<.71?(rng()<.5?1:2):(rng()<.5?0:3)
    const dir=axis(direction),side=axis(direction+Math.PI*.5)
    const drift=.25*(rng()-.5),curl=.07+rng()*.17
    const tint=beech?[.82,.84,.92]:[.83,.87,.85]
    for(let i=0;i<=2;i++){
      const t=i*.5
      const p=start.clone().addScaledVector(dir,t*span*Math.cos(pitch))
      p.y+=span*(t*Math.sin(pitch)+(i===1?curl:0))
      for(const s of [-1,1]){
        const v=p.clone().addScaledVector(side,span*(s*.56+t*drift))
        v.y+=s*drift*span
        const n=v.clone().setY(.64+.98*t).normalize()
        n.y+=.5;n.normalize()
        const light=lit*(.58+.61*t+.16*s*drift)*(.65+.044*v.y)
        const ix=crown.add(v,n,(tile%2)*.5+.25+s*.246,Math.floor(tile/2)*.5+.006+.49*t,light,tint)
        if(i&&s===1)crown.quad(ix-3,ix-2,ix-1,ix)
      }
    }
  }
  const count=beech?17:15
  for(let j=0;j<count;j++){
    const f=j/(count-1),angle=j*2.399+rng()*.43
    const y=base+f*(8.61-base)
    const reach=(beech?3.91:3.38)*(.72+.29*rng())*(1-.64*f*f)
    const o=spine(y),elbow=axis(angle).multiplyScalar(reach*.44).setY(.62+.55*rng())
    branch(wood,o,elbow,bark*(.56-.33*f),.53)
    const hub=o.clone().add(elbow)
    const bright=.86+rng()*.45
    for(const sign of [-1,1]){
      const a=angle+sign*(.45+rng()*.51)
      const twig=axis(a).multiplyScalar(reach*(.52+.18*rng())).setY(.17+.66*rng()-.21*f)
      const end=hub.clone().add(twig)
      branch(wood,hub,twig,bark*(.25-.105*f),.48)
      const span=1.35+.53*rng()-.49*f
      fan(hub,a,span*1.21,.45+.89*rng(),bright)
      fan(end.clone().addScaledVector(twig,-.29),a+sign*.6,span,.24+.71*rng(),bright)
      fan(end,a,span*.89,-.54+.9*rng()+.32*f,bright)
      if(j%3===0)fan(end,a-1.17*sign,span*.9,1.18,bright)
    }
    fan(o,angle,2.13-f*.55,1.05+.47*rng(),bright*.87)
  }
  // Fill the forks of the highest whorls. At a grazing angle, an outer
  // leaf spray can otherwise be separated from the fine twig by its mask.
  for(let j=count-6;j<count;j++){
    const fork=spine(base+j/(count-1)*(8.61-base)),angle=j*2.399+.2
    const d=axis(angle).multiplyScalar(1.19).setY(.76)
    branch(wood,fork,d,bark*.18,.39)
    fan(fork,angle,1.88,.49,.91)
    fan(fork.clone().addScaledVector(d,.55),angle+.74,1.43,.81,1.03)
  }
  return [wood.mesh(),crown.mesh()]
}

async function makeModels(){
  const [pine,spruce,maple]=await Promise.all(['NativePineA','NativeSpruceA','Rounded'].map(readTree))
  return species.map((spec,i)=>{
    const [wood,crown]=i>5?hardwood(i):i===5?broadleaf(maple):conifer(i%2?spruce:pine,i)
    shadeCrown(wood,crown)
    return [wood,crown,sapling(crown,spec,i)]
  })
}

// The same deformation runs in the sun depth pass. Branches bend with their
// parent trunk, and their flexible outer ends flutter at a higher frequency.
function animate(material,mode,uniforms,depth=false){
  const far=mode==='ridge',mid=mode==='stand',tree=far||mid||mode==='branch'||mode==='bole'
  const card=mode!=='bole'&&mode!=='bloom'
  material.customProgramCacheKey=()=> 'highvale-'+mode+depth
  material.onBeforeCompile=s=>{
    Object.assign(s.uniforms,uniforms)
    const common=`
      uniform float floraTime,windPressure;
      uniform vec3 chaseCar;
      uniform vec2 floraEye;
      varying float treeMix;
      ${far?'uniform float floraCapture;':''}
      ${windSource}
    `
    s.vertexShader=common+s.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      vec3 root=instanceMatrix[3].xyz;
      vec2 rel=root.xz-floraEye;
      float radius=length(rel);
      // All instances share the same travelling wave, including the depth
      // pass and reflection probe. Apply it in world space, independent of yaw.
      vec2 xAxis=instanceMatrix[0].xz, zAxis=instanceMatrix[2].xz;
      vec2 limb=xAxis*position.x+zAxis*position.z;
      float nodeHeight=max(0.,position.y*instanceMatrix[1].y);
      float phase=dot(root.xz,vec2(.203,.094));
      vec2 breeze=windAt(root.xz);
      vec2 drift;
      ${tree?`
      // Stagger the hand-off in world space. The same tree has the same
      // offset in all three tiers, regardless of its yaw or scale.
      float stagger=fract(dot(root.xz,vec2(.1347,.2931)));
      float nearMix=smoothstep(${tiers.near}.+stagger*9.,${tiers.nearEnd}.+stagger*9.,radius);
      float farMix=smoothstep(${tiers.far}.+stagger*21.,${tiers.farEnd}.+stagger*21.,radius);
      treeMix=${far?'max(farMix,floraCapture)':mid?'nearMix-farMix':'1.-nearMix'};
      float sway=max(0.,nodeHeight-.42);
      drift=breeze*(sway*.024*smoothstep(0.,10.,sway));
      transformed.y-=sway*.003*length(breeze)/instanceMatrix[1].y;
      ${!far?`
        float branchFlex=smoothstep(.31,3.83,length(limb))*smoothstep(.25,1.7,nodeHeight);
        float flutter=floraTime*3.89-phase*1.18-dot(limb,vec2(.78,.36))+.31*nodeHeight;
        drift+=branchFlex*windPressure*vec2(.084*sin(flutter),.036*cos(flutter*.76));
        transformed.y+=.068*branchFlex*windPressure*sin(flutter-.8)/instanceMatrix[1].y;
        ${mode==='branch'||mid?`
          float ripple=sin(floraTime*8.24+nodeHeight*2.35+dot(limb,vec2(2.42,2.23))-phase);
          drift+=vec2(.037,-.019)*branchFlex*windPressure*ripple;
        `:''}
      `:''}
      ${far?`
        float fogHorizon=smoothstep(${tiers.horizon}.+stagger*140.,${tiers.limit}.+stagger*140.,radius);
        treeMix*=1.-fogHorizon;
        transformed.y-=1.38*fogHorizon;
        if(treeMix<=0.)transformed=vec3(0.);
      `:''}
      `:`
      treeMix=${depth&&mode==='grass'?'1.-smoothstep(10.,16.,radius)':'0.'};
      float bending=max(position.y,0.);
      float flutter=sin(floraTime*5.52-phase*3.7+3.*nodeHeight+dot(limb,vec2(3.41,.85)));
      float flex=nodeHeight*min(1.,bending*1.2)*${mode==='hedge'?'.068':mode==='scrub'||mode==='thicket'?'.128':'.235'};
      drift=(breeze+windPressure*flutter*vec2(.29,.13))*flex;
      transformed.y-=(.18+bending)*smoothstep(${mode==='grass'?(isMobile?'24.,39.':'32.,51.'):mode==='bloom'?'24.,37.':mode==='scrub'?'30.,48.':mode==='hedge'?'393.,477.':'224.,340.'},radius);
      `}
      transformed.x+=dot(drift,xAxis)/dot(xAxis,xAxis);
      transformed.z+=dot(drift,zAxis)/dot(zAxis,zAxis);
      // Only fade obstructing trees. Ground cover stays rooted behind the car.
      ${depth||far||!tree?'':`
      if(radius<16.&&chaseCar.y>-999.){
        vec2 segment=chaseCar.xz-floraEye;
        float t=dot(segment,rel)/max(.1,dot(segment,segment));
        vec3 p=(instanceMatrix*vec4(transformed,1.)).xyz;
        float side=length(rel-t*segment);
        float band=1.-smoothstep(.57,1.38,side);
        if(t>-.18&&t<.89&&band>.0){
          float overCar=1.-smoothstep(1.8,3.35,p.y-chaseCar.y);
          treeMix*=1.-overCar*band;
        }
      }
      `}
    `)
    s.fragmentShader='varying float treeMix;\n'+s.fragmentShader
    if(depth&&mode==='grass')s.fragmentShader=s.fragmentShader.replace('#include <alphatest_fragment>',`
      #include <alphatest_fragment>
      if(treeMix<=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))))discard;
    `)
    if(!depth&&card){
      s.fragmentShader=s.fragmentShader.replace('#include <normal_fragment_begin>',T.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;',''))
      s.fragmentShader=s.fragmentShader.replace('#include <map_fragment>',`
        ${mode==='grass'? 'diffuseColor *= texture2D(map,vMapUv,-.86);'
            :mid||far?'diffuseColor *= vMapUv.x<0.?vec4(1.):texture2D(map,vMapUv,-.45);'
            : '#include <map_fragment>'}
        vec3 n=cross(dFdx(vViewPosition),dFdy(vViewPosition));
        float face=abs(dot(normalize(n),normalize(vViewPosition)));
        diffuseColor.a*=smoothstep(.013,.085,face);
        float lum=dot(vec3(.23,.62,.15),diffuseColor.rgb);
        diffuseColor.rgb=mix(vec3(lum),diffuseColor.rgb,.67);
        diffuseColor.rgb=diffuseColor.rgb/(1.+lum*.54)+vec3(.003,.004,.002);
      `)
      if(mode==='grass')s.fragmentShader=s.fragmentShader.replace('#include <alphatest_fragment>',`
        // Preserve the narrow scanned blades when viewed from the roadside.
        // Partial MSAA coverage avoids turning each bunch into a solid fan.
        diffuseColor.a=smoothstep(.069,.78,diffuseColor.a);
        if(diffuseColor.a<.10)discard;
      `)
    }
    if(tree)s.fragmentShader=s.fragmentShader.replace('#include <alphatest_fragment>',`
      float visibility=treeMix*${depth?'1.':'1.64'};
      ${depth?`
        #include <alphatest_fragment>
        if(visibility<1.&&visibility<=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))))discard;
      `:`
        if(visibility<1.){
          float threshold=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
          if(visibility<=${mid?'1.-threshold':'threshold'})discard;
        }
        ${card?`
          float cutoff=${far?'.30':mid?'.24':'.31'};
          float feather=clamp(.46*fwidth(diffuseColor.a),.046,.21);
          diffuseColor.a=smoothstep(cutoff-feather,cutoff+feather,diffuseColor.a);
          if(diffuseColor.a<.17)discard;
        `:''}
      `}
    `)
  }
  return material
}
function paint(map,mode,uniforms){
  const alphaTest=mode==='bole'||mode==='bloom'||mode==='ridge'?0:mode==='grass'?.265:.42
  const props={map,alphaTest,side:T.DoubleSide,vertexColors:true}
  const mat=new T.MeshLambertMaterial(props)
  if(['grass','branch','stand','ridge'].includes(mode))mat.alphaToCoverage=true
  const depth=new T.MeshDepthMaterial({map,alphaTest,side:T.DoubleSide,depthPacking:T.RGBADepthPacking})
  return [animate(mat,mode,uniforms),animate(depth,mode,uniforms,true)]
}
function instances(scene,geometry,materials,count,name,dynamic=true,cast=false){
  const m=new T.InstancedMesh(geometry,materials[0],count)
  m.customDepthMaterial=materials[1]
  m.name=name
  m.frustumCulled=!dynamic
  m.castShadow=cast;m.receiveShadow=dynamic
  m.setColorAt(0,new T.Color())
  if(dynamic){
    m.instanceMatrix.setUsage(T.DynamicDrawUsage)
    m.instanceColor.setUsage(T.DynamicDrawUsage)
  }
  m.count=0;m.visible=false
  scene.add(m)
  return m
}
function upload(m){
  m.visible=!!m.count
  if(m.visible)for(const a of [m.instanceMatrix,m.instanceColor]){
    a.clearUpdateRanges();a.addUpdateRange(0,m.count*a.itemSize);a.needsUpdate=true
  }
}
const matrix=new T.Matrix4(),tint=new T.Color(),scl=new V()
function stamp(m){
  if(m.count>=m.instanceMatrix.count)return
  m.setMatrixAt(m.count,matrix)
  m.setColorAt(m.count++,tint)
}
const key=(x,z)=>x*4096+z
const area=(x,z,size)=>key(Math.floor(x/size),Math.floor(z/size))
function put(collection,id,value){
  let list=collection.get(id)
  if(!list){list=[];collection.set(id,list)}
  list.push(value)
}
// FogExp2 operates on camera depth, not radius. Using the actual view matrix
// keeps the edges of wide views and every face of a reflection cube intact.
// Ridge meshes never cast shadows. Restore only groups hidden by this pass.
function hideFoggedRidges(scene,groups){
  const before=scene.onBeforeRender,after=scene.onAfterRender,hidden=[]
  scene.onBeforeRender=function(renderer,world,camera,target){
    before.call(this,renderer,world,camera,target)
    if(!world.fog?.isFogExp2||target?.width<=16)return
    const limit=2.84/world.fog.density
    if(limit>2100)return
    const v=camera.matrixWorldInverse.elements
    for(const m of groups){
      if(!m.visible||!m.frustumCulled)continue
      const {center:c,radius:r}=m.boundingSphere
      const depth=-(c.x*v[2]+c.y*v[6]+c.z*v[10]+v[14])
      // Extra room for wind and foliage extending beyond the surveyed box.
      // At the nearest vertex the unfogged contribution is below 0.04%.
      if(depth-r>limit+14){
        m.visible=false
        hidden.push(m)
      }
    }
  }
  scene.onAfterRender=function(renderer,world,camera){
    for(const m of hidden)m.visible=true
    hidden.length=0
    after.call(this,renderer,world,camera)
  }
}
function grove(scene,world,maps,models,uniforms){
  const rng=random(98374),cells=new Map(),horizon=new Map()
  const range=tiers.farEnd+29,stepLimit=6
  const batches=[]
  const sets=species.map(({name},id)=>{
    const [wood,crown,mid]=models[id]
    const bark=paint(id%2?maps.wood:maps.fir,'bole',uniforms)
    const leaves=paint(id>=5?maps.leaves:maps.needles,'branch',uniforms)
    const reduced=paint(id>=5?maps.leaves:maps.needles,'stand',uniforms)
    const trunk=instances(scene,wood,bark,650,name+' / trunk',true,true)
    const tips=instances(scene,crown,leaves,650,name+' / leaves',true,true)
    const stands=Array.from({length:4},()=>{
      const m=instances(scene,mid,reduced,960,name+' / leaves • stand')
      m.frustumCulled=true;m.receiveShadow=false
      return m
    })
    batches.push(trunk,tips,...stands)
    return {trunk,tips,stands}
  })
  const shore=world.waterDistance??(()=>Infinity)
  function plant(x,z,id,h,w,ledgeY){
    const elevated=ledgeY!==undefined
    const spec=species[id],y=elevated?ledgeY:world.ground(x,z)
    if(!Number.isFinite(y)||shore(x,z)<.6||onBridge(x,z,2.6))return
    if(elevated?y-world.ground(x,z)<1.5:roadInfo(x,z)<.63)return
    const aspect=.83+.34*rng()
    const drift=.5+.5*Math.sin(.031*x+.014*z)
    const b=.81+.57*rng(),dry=rng()<.025
    const phase=x*.1347+z*.2931
    const t={x,z,y:y-.09,id,h,w,a:rng()*tau,aspect,stagger:phase-Math.floor(phase),
      r:b*(dry?1.65:.89+.32*rng()),g:b*(dry?.88:1.02),b:b*(dry?.55:.87+.29*drift)}
    // Test after drawing the random attributes, so a single rejected tree
    // never changes the growth pattern on the opposite side of the valley.
    if(elevated){
      t.ledge=true
      t.y-=.16
    }else if(world.noCrown?.(x,z,(spec.radius??4.14)*w*Math.max(1,aspect)))return
    if(id<5&&!dry){
      // The photographed needles are warm. Cool the shaded evergreens
      // independently from the dry snags and sunlit deciduous crowns.
      t.r*=.88+.07*drift
      t.g*=1.025
      t.b*=1.22
    }
    put(cells,area(x,z,28),t)
    put(horizon,area(x,z,224)*2+(id>=5?1:0),t)
    const d=spec.r*2*w
    if(!elevated)world.block(x,z,d,d*aspect,t.a)
  }
  // Hand placed street trees are allowed inside the town's no-scatter mask.
  // They still have to clear façades, rock faces, waterways and the asphalt.
  for(const [x,z,h,variant] of world.trees){
    const rural=z>930
    const phase=Math.sin(x*9.24+z*1.358)
    const id=variant??(rural?(phase<-.65?6:7):(phase<-.72?5:6))
    const scale=h/species[id].h
    if(world.blocked?.(x,z,.58))continue
    const grade=Math.hypot(world.height(x+1,z)-world.height(x-1,z),world.height(x,z+1)-world.height(x,z-1))
    if(grade>1.6)continue
    plant(x,z,id,scale,scale*(id<5?.95+.24*rng():rural?1.12+.3*rng():.99+.23*rng()))
  }
  // Dense cedar stands thin out on scree. Wetter margins support small
  // deciduous crowns, with a mix of tall and juvenile firs behind them.
  const step=6.47
  for(let x=-1336;x<1334;x+=step)for(let z=-1836;z<1834;z+=step){
    const u=x+step*(.14+.72*rng()),v=z+step*(.14+.72*rng())
    const lane=roadInfo(u,v),bank=shore(u,v)
    const biome=world.plant(u,v,lane,bank)
    if(!biome)continue
    const wet=bank<32
    if(biome===1&&(!wet||rng()>.27))continue
    const patch=Math.sin(u*.049+Math.sin(v*.09))+Math.cos(v*.081+u*.032)
    const y=world.height(u,v)
    const slope=.5*Math.hypot(world.height(u+1,v)-world.height(u-1,v),world.height(u,v+1)-world.height(u,v-1))
    if(slope>1.34||rng()>(biome===3?.91:.67)+.119*patch-.46*Math.max(0,slope-.57)-.16*Math.min(1,y/148))continue
    const hardwood=wet?.95:biome===3?.094:y>64?.135:.37+.115*Math.sin(v*.062+u*.012)
    const k=rng()
    const id=k<hardwood?(k<hardwood*.23?5:k<hardwood*.51?6:7)
      :Math.floor((rng()+.45*patch+1)%1*5)
    const young=rng()<(wet?.57:.14)
    const h=(young?.54:1)*(.84+.41*rng()+.06*patch)*(1-Math.max(0,Math.min(.39,(y-71)*.0023)))
    const width=h*(id>=5?1.10+.29*rng():.87+.38*rng())
    if(world.blocked?.(u,v,.72,0,lane)||lane<(id>=5?4.35:3.16))continue
    plant(u,v,id,h,width)
  }
  // Use the arch mesh, not the road elevation below the rock. Neither the
  // trunk colliders nor the contact patches belong on the tarmac beneath it.
  const ridgeSeed=random(37189)
  for(const {x,y,z,height} of [...kestrelSpruces(),...(world.canyonSpruces??[])]){
    const id=height<7?2:ridgeSeed()<.45?1:0
    const h=height/species[id].h
    plant(x,z,id,h,h*(.52+ridgeSeed()*.22),y)
  }
  // Keep the distant stands resident. Their clustered geometry also supplies
  // close tree silhouettes for the car's six probe faces at little cost.
  const ridge=[ridgeModel(false),ridgeModel(true)]
  const mats=[maps.needles,maps.leaves].map(map=>paint(map,'ridge',uniforms))
  for(const [mat] of mats)mat.onBeforeRender=(_renderer,scene,camera)=>{
    uniforms.floraCapture.value=+(camera.parent instanceof T.CubeCamera)
  }
  const groups=[]
  for(const forest of horizon.values()){
    const m=instances(scene,ridge[+(forest[0].id>=5)],mats[+(forest[0].id>=5)],forest.length,'Forest / ridge',false)
    for(const t of forest){
      const spec=species[t.id],size=t.w*(spec.radius??4.14)
      // Match the species' first live whorl while keeping the same treetop
      // at every distance. The buried stem extends past the largest offset.
      const height=spec.h*t.h
      const rise=spec.bare===undefined?0:height*(spec.bare-.225)/.775
      matrix.makeRotationY(t.a).scale(scl.set(size,height-rise,size*t.aspect)).setPosition(t.x,t.y+rise,t.z)
      const k=spec.tint
      if(k)tint.setRGB(t.r*k[0]/.47,t.g*k[1]/.57,t.b*k[2]/.47)
      else tint.setRGB(t.r*.93,t.g*.97,t.b*.93)
      stamp(m)
    }
    // Nonuniform scales give generic sphere transforms a large radius.
    // Measure each tree's height and crown spread for tighter cell culling.
    const box=new T.Box3(),p=new V()
    for(const t of forest){
      const r=(species[t.id].radius??4.14)*t.w*1.4
      box.expandByPoint(p.set(t.x-r,t.y-3,t.z-r))
      box.expandByPoint(p.set(t.x+r,t.y+t.h*species[t.id].h*1.09,t.z+r))
    }
    m.boundingSphere=box.getBoundingSphere(new T.Sphere())
    groups.push(m)
  }
  horizon.clear()
  hideFoggedRidges(scene,groups)
  const updateShade=contact(scene,world,cells,uniforms)
  let prevX=Infinity,prevZ=Infinity
  return (x,z)=>{
    if((prevX-x)**2+(prevZ-z)**2<stepLimit*stepLimit)return
    prevX=x;prevZ=z
    for(const m of groups){
      const b=m.boundingSphere
      m.visible=(x-b.center.x)**2+(z-b.center.z)**2<(tiers.limit+152+b.radius)**2
    }
    updateShade(x,z)
    for(const m of batches)m.count=0
    for(let i=Math.floor((x-range)/28);i<=Math.floor((x+range)/28);i++)
    for(let j=Math.floor((z-range)/28);j<=Math.floor((z+range)/28);j++){
      const entries=cells.get(key(i,j))
      if(!entries)continue
      for(const t of entries){
        const dx=t.x-x,dz=t.z-z,d2=dx*dx+dz*dz
        if(d2>(tiers.farEnd+1+stepLimit+t.stagger*21)**2)continue
        const {trunk,tips,stands}=sets[t.id]
        matrix.makeRotationY(t.a).scale(scl.set(t.w,t.h,t.w*t.aspect)).setPosition(t.x,t.y,t.z)
        if(d2<(tiers.nearEnd+1+stepLimit+t.stagger*9)**2){
          tint.setRGB(.82+.14*t.r,.87+.12*t.g,.87+.19*t.b);stamp(trunk)
          tint.setRGB(t.r,t.g,t.b);stamp(tips)
        }
        if(d2>(tiers.near-1-stepLimit+t.stagger*9)**2){
          const sector=(dx>0?1:0)+(dz>0?2:0)
          tint.setRGB(t.r,t.g,t.b);stamp(stands[sector])
        }
      }
    }
    for(const m of batches){
      upload(m)
      if(m.count&&m.frustumCulled){m.computeBoundingSphere();m.boundingSphere.radius+=2}
    }
  }
}
// Sample the terrain under each crown. Recycle out-of-range footprints
// instead of attaching a permanent grid to every visited tree on the map.
function contact(scene,world,cells,uniforms){
  const n=isMobile?4:6,row=n+1,verts=row*row,max=isMobile?970:1860,range=isMobile?88:135
  const slots=new Array(max*2),owners=new Array(slots.length)
  let cursor=0
  const g=new T.BufferGeometry()
  const pos=new T.BufferAttribute(new Float32Array(max*verts*3),3)
  const uv=new Float32Array(max*verts*2),ix=[]
  for(let i=0;i<max;i++)for(let j=0;j<=n;j++)for(let k=0;k<=n;k++){
    const p=i*verts+j*row+k
    uv[p*2]=k/n*2-1;uv[p*2+1]=j/n*2-1
    if(k&&j)ix.push(p,p-row,p-1,p-1,p-row,p-row-1)
  }
  g.setAttribute('position',pos.setUsage(T.DynamicDrawUsage))
  g.setAttribute('uv',new T.BufferAttribute(uv,2))
  g.setIndex(ix)
  const mat=new T.MeshBasicMaterial({color:0x090d04,transparent:true,opacity:.35,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1})
  mat.onBeforeCompile=s=>{
    s.uniforms.floraEye=uniforms.floraEye
    s.vertexShader='uniform vec2 floraEye;varying vec3 shadowUV;\n'+s.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      shadowUV=vec3(uv,1.-smoothstep(${isMobile?'52.,78.':'77.,116.'},length(position.xz-floraEye)));
    `)
    s.fragmentShader='varying vec3 shadowUV;\n'+s.fragmentShader.replace('#include <opaque_fragment>',`
      float d=dot(shadowUV.xy,shadowUV.xy);
      diffuseColor.a*=shadowUV.z*(.88*(1.-smoothstep(.0,1.,d))+.68*exp(-29.*d));
      #include <opaque_fragment>
    `)
  }
  const object=new T.Mesh(g,mat)
  object.frustumCulled=false;object.name='Canopy / ambient occlusion';object.renderOrder=-2
  scene.add(object)
  return (x,z)=>{
    let count=0
    for(let i=Math.floor((x-range)/28);i<=Math.floor((x+range)/28);i++)
    for(let j=Math.floor((z-range)/28);j<=Math.floor((z+range)/28);j++){
      const list=cells.get(key(i,j))
      if(!list)continue
      for(const t of list){
          if(t.ledge||(t.x-x)**2+(t.z-z)**2>range**2||count>=max)continue
        if(!t.shade){
          const r=t.w*(t.id>=5?4.6:species[t.id].radius*1.33)
          if(owners[cursor])owners[cursor].shade=null
          owners[cursor]=t
          const a=slots[cursor]??=new Float32Array(verts*3)
          cursor=(cursor+1)%slots.length
          let q=0
          for(let b=0;b<row;b++)for(let c=0;c<row;c++){
            const tx=t.x+(c/n*2-1)*r,tz=t.z+(b/n*2-1)*r
            a[q++]=tx;a[q++]=world.ground(tx,tz)+.026;a[q++]=tz
          }
          t.shade=a
        }
        pos.array.set(t.shade,count++*verts*3)
      }
    }
    pos.clearUpdateRanges()
    if(count)pos.addUpdateRange(0,count*verts*3)
    pos.needsUpdate=true
    object.visible=count>0
    g.setDrawRange(0,count*n*n*6)
  }
}

function clump(id,count){
  const g=buildSet(),rng=random(38412+id)
  const blades=count??[4,6,8,10,10][id],rings=[1,1,3,2,2][id]
  for(let j=0;j<blades;j++){
    const angle=j*2.4+rng()*.48,dir=axis(angle),side=axis(angle+Math.PI/2)
    const scale=.63+rng()*.57
    const width=[.327,.41,.16,.48,.61][id]*scale
    const lean=rng()*.13,dx=id===0?(rng()-.5)*.63:0
    for(let i=0;i<=rings;i++){
      const t=i/rings
      const reach=id===0?.042+.42*j/blades+t*.08:id===1?.04+.17*j/blades+t*.26:id===2?.92*t*t:id===3?.14+t*.41:.25+t*.21
      const lift=(id===2?1.78*t-1.08*t*t:t)*scale
      const normal=dir.clone().setY(id===0?2.1:.55+t).normalize()
      for(const sign of [-1,1]){
        const p=dir.clone().multiplyScalar(reach).setY(lift-.095)
        p.addScaledVector(side,sign*width+dx)
        p.y+=sign*lean*width
        const u=(sign+1)*.5
        const ix=id===0 ? g.add(p,normal,[u,.13+.87*u,u*.79,.12+u*.74,u][j],.037+t*(.91-.038*j),.41+.91*t)
          :id===1 ? g.add(p,normal,.012+.48*(u+j%2),t,.42+.67*t)
          :id===2 ? g.add(p,normal,u,t,.32+.72*t)
          :g.add(p,normal,.005+(j%2)*.5+u*.49,.005+(j%4<2?.5:0)+t*.49,.32+.72*t)
        if(sign===1&&i)g.quad(ix-3,ix-2,ix-1,ix)
      }
    }
  }
  return g.mesh()
}

// Narrow, arcing blades of susuki with a pale seed panicle. They stay
// readable next to the farm fence even at very low grazing angles.
function susuki(){
  const g=buildSet(),rng=random(62916)
  for(let j=0;j<12;j++){
    const angle=j*2.399+.61*rng(),dir=axis(angle),side=axis(angle+Math.PI/2)
    const plume=j===1||j===6
    const rise=plume?1+.19*rng():.45+.52*rng()
    const curvature=plume?.24:.31+.56*rng()
    const color=plume?[.31,.28,.11]:j%4?[.15,.21,.043]:[.32,.29,.082]
    const normal=dir.clone().setY(.96).normalize()
    const root=dir.clone().multiplyScalar(.18*rng()).setY(-.065)
    for(let i=0;i<=4;i++){
      const t=i/4
      const q=root.clone().addScaledVector(dir,curvature*t*t*.69)
      q.y+=rise*t-(plume?0:curvature*.48*t*t*t*t)
      const w=plume?.0028:.009*(1-t*t)+.0006
      for(const sign of [-1,1]){
        const v=q.clone().addScaledVector(side,w*sign)
        const ix=g.add(v,normal,0,t,.45+.61*t,plume&&i===4?[.64,.45,.19]:color)
        if(i&&sign===1)g.quad(ix-3,ix-2,ix-1,ix)
      }
      if(plume&&i===4){
        for(let k=0;k<14;k++){
          const f=axis(k*2.4),pale=[.65,.55,.28]
          const r=q.clone().addScaledVector(dir,-.046*k/14)
          r.y-=.009*k
          const tip=r.clone().addScaledVector(f,.008+k*.002).addScaledVector(dir,.019)
          tip.y+=.047+.033*rng()
          const ix=g.add(r.clone().addScaledVector(f,-.0025),normal,0,1,.87,pale)
          g.add(tip,normal,0,1,1.04,pale)
          g.add(r.clone().addScaledVector(f,.0035),normal,0,1,1,pale)
          g.triangle(ix,ix+1,ix+2)
        }
      }
    }
  }
  return g.mesh()
}

function goldenrod(){
  const g=buildSet(),rng=random(267)
  for(let j=0;j<6;j++){
    const a=j*2.4,side=axis(a),normal=axis(a+Math.PI/2)
    const stem=side.clone().multiplyScalar(.06+.2*rng()).setY(.52+.51*rng())
    const color=[.09,.19,.025]
    for(const t of [0,1])for(const s of [-1,1]){
      const p=stem.clone().multiplyScalar(t).addScaledVector(normal,s*.005)
      p.y-=.02
      const i=g.add(p,side,0,t,1,color)
      if(t&&s===1)g.quad(i-3,i-2,i-1,i)
    }
    for(let k=0;k<5;k++){
      const o=stem.clone().addScaledVector(axis(k*2.38),rng()*.073)
      o.y-=.033*k
      const n=axis(k*2.38).setY(.71).normalize()
      const center=g.add(o,n,0,1,1,[.65,.29,.016])
      for(let u=0;u<5;u++){
        const theta=tau*u/5
        const p=o.clone().addScaledVector(axis(theta),.021+rng()*.017)
        p.y+=.026*rng()
        g.add(p,n,0,1,.8+rng()*.5,[1.14,.59,.015])
        g.triangle(center,center+u+1,center+(u+1)%5+1)
      }
    }
  }
  return g.mesh()
}

function hedgerows(scene,world,maps,uniforms){
  const cells=new Map(),rng=random(132993),groups=[]
  for(const [x,z,w,d,a=0,h=1.2] of world.hedges||[]){
    const nx=Math.ceil(w/.78),nz=Math.ceil(d/.78)
    const c=Math.cos(a),s=Math.sin(a)
    for(let i=0;i<nx;i++)for(let j=0;j<nz;j++){
      const u=w*((i+.5)/nx-.5),v=d*((j+.5)/nz-.5)
      const px=x+c*u+s*v,pz=z-s*u+c*v
      if(world.waterDistance?.(px,pz)<.5)continue
      const length=h*(.98+.14*rng())
      put(cells,area(px,pz,152),{x:px,z:pz,y:world.floor?.(px,pz)??world.height(px,pz),h:length,a:a+.3*rng()-.15,sx:1.18*w/nx,sz:1.18*d/nz,b:.79+.34*rng()})
    }
  }
  // City hedges cover few cells. Upload once and cull whole cells against
  // the camera, eliminating both the old 212 m cutoff and repeat uploads.
  const hedge=clump(4),materials=paint(maps.leaves,'hedge',uniforms)
  for(const patch of cells.values()){
    const m=instances(scene,hedge,materials,patch.length,'Clipped privet',false,true)
    for(const o of patch){
      matrix.makeRotationY(o.a).scale(scl.set(o.sx,o.h,o.sz)).setPosition(o.x,o.y,o.z)
      tint.setRGB(o.b*.87,o.b*.89,o.b*.65)
      stamp(m)
    }
    m.visible=true;m.receiveShadow=true
    m.computeBoundingSphere()
    m.boundingSphere.radius+=.55
    groups.push(m)
  }
  return (x,z)=>{
    for(const m of groups){
      const b=m.boundingSphere
      m.visible=(x-b.center.x)**2+(z-b.center.z)**2<(483+b.radius)**2
    }
  }
}

// Small patches of willow in the wet margins and below the eastern crags.
// Plant whole families around each seed, leaving the meadows and the long
// views up the rock faces open. These patches are resident just like hedges.
function riparian(scene,world,maps,uniforms){
  const patches=new Map(),r=random(815631),groups=[]
  const mesh=clump(3,7),materials=paint(maps.leaves,'thicket',uniforms)
  function family(x,z,moisture){
    const n=3+Math.floor(r()*9),height=.62+.78*r()
    const leaf=.69+.28*r()
    for(let i=0;i<n;i++){
      const theta=r()*tau,spread=r()*5.8
      const u=x+Math.cos(theta)*spread,v=z+Math.sin(theta)*spread*.74
      const lane=roadInfo(u,v),bank=world.waterDistance(u,v)
      if(lane<4.7||bank<3.8||onBridge(u,v,4.4)||!world.plant(u,v,lane,bank))continue
      const y=world.ground(u,v)
      if(y>41||world.blocked(u,v,.59,0,lane))continue
      const slope=(world.ground(u+1,v)-y)**2+(world.ground(u,v+1)-y)**2
      if(slope>.57)continue
      const h=height*(.93+.62*r())*(1-.063*spread)
      const w=h*(.95+.88*r()),tint=leaf*(.76+.51*r())
      if(slope>.24)continue
      const rootY=y-.46*w*Math.sqrt(slope)
      put(patches,area(u,v,74),{x:u,z:v,y:rootY,h,w,a:theta,tint,moisture})
    }
  }
  for(let z=680;z<976;z+=4.3){
    for(let i=0;i<5;i++){
      const x=bend(z)+13+54*r()
      if(Math.cos(z*.135+.17*x)+Math.sin(z*.31)>r()-.85)family(x,z+4*r(),.22)
    }
  }
  for(let x=-983;x<984;x+=5.6){
    for(const side of [-1,1]){
      if(r()<.22)continue
      family(x+2*r(),river(x)+side*(riverWidth(x)+6+11*r()),1)
    }
  }
  for(const shrubs of patches.values()){
    const m=instances(scene,mesh,materials,shrubs.length,'Meadow / alpine willow',false,true)
    for(const {x,y,z,h,w,a,tint:b,moisture} of shrubs){
      matrix.makeRotationY(a).scale(scl.set(w,h,w*.85)).setPosition(x,y-.08,z)
      tint.setRGB(b*(.64-.19*moisture),b*.75,b*(.49+.14*moisture));stamp(m)
    }
    m.receiveShadow=true;m.computeBoundingSphere();m.boundingSphere.radius+=.8
    groups.push(m)
  }
  return (x,z)=>{
    for(const m of groups){
      const b=m.boundingSphere
      m.visible=(x-b.center.x)**2+(z-b.center.z)**2<(347+b.radius)**2
    }
  }
}

function meadows(scene,world,maps,uniforms){
  const grass=clump(0),blades=paint(maps.grass,'grass',uniforms)
  const permanent=fieldCover(scene,world,maps.grass,uniforms)
  const fine=verge(scene,world,uniforms)
  const fringe=riparian(scene,world,maps,uniforms)
  const sets=[
    instances(scene,grass,blades,isMobile?18000:49000,'Meadow / soft blades'),
    instances(scene,clump(1),paint(maps.broad,'scrub',uniforms),3900,'Meadow / dock',true,true),
    instances(scene,clump(2),paint(maps.fern,'scrub',uniforms),980,'Meadow / fern',true,true),
    instances(scene,clump(3),paint(maps.leaves,'scrub',uniforms),1100,'Meadow / bramble',true,true),
    instances(scene,goldenrod(),paint(null,'bloom',uniforms),600,'Meadow / wildflowers'),
    instances(scene,susuki(),paint(null,'bloom',uniforms),1270,'Meadow / susuki'),
    instances(scene,grass,blades,6400,'Meadow / near grass',true,true)
  ]
  const cells=new Map(),tile=12,plots=isMobile?13:17
  const range=[isMobile?45**2:57**2,54**2,54**2,54**2,43**2,43**2]
  function seed(i,j){
    const rng=random(128491+Math.imul(i,374761393)+Math.imul(j,668265263))
    const block=spare.pop()||{data:new Float32Array(isMobile?5120:10240)}
    block.i=i;block.j=j;block.count=0
    const inland=world.waterDistance((i+.5)*tile,(j+.5)*tile)>41
    let lane
    function write(type,x,z,y,h,w,a,r,g,b){
      let d=block.data
      const k=block.count
      if(k===d.length){block.data=new Float32Array(k*2);block.data.set(d);d=block.data}
      d[k]=x;d[k+1]=z;d[k+2]=y;d[k+3]=type;d[k+4]=h;d[k+5]=Math.sin(a)*w;d[k+6]=Math.cos(a)*w
      d[k+7]=r;d[k+8]=g;d[k+9]=b
      block.count=k+10
    }
    function emit(type,x,z,y,h,w,r,g,b,vergeDist=lane){
      const a=rng()*tau
      if(vergeDist<.33||onBridge(x,z,1.78))return
      if(vergeDist<.82)w*=Math.max(.35,vergeDist/.82)
      // Keep the gravel pull-off sight lines clear at both entry cameras.
      if(x>2&&x<13&&z>1102&&z<1111){
        if((x-9.64)**2+(z-1105.37)**2<2.28**2)return
        if((x-5.4)**2+(z-1106.35)**2<2.05**2||(x-4.75)**2+(z-1107.9)**2<1.95**2)return
        h*=.66
      }
      write(type,x,z,y-.039,h,isMobile&&type===0?w*1.19:w,a,r,g,b)
    }
    for(let row=0;row<plots;row++)for(let col=0;col<plots;col++){
      const x=tile*(i+(row+rng())/plots),z=tile*(j+(col+rng())/plots)
      lane=roadInfo(x,z)
      if(lane<.15)continue
      const bank=inland?100:world.waterDistance(x,z)
      const habitat=world.plant(x,z,lane,bank)
      if(!habitat)continue
      const stripe=.47+.23*Math.sin(.51*x+Math.cos(z*.46))+.25*Math.cos(z*.34-x*.38)
      const verge=x>5&&x<12&&Math.abs(z-1100)<9
      const fence=x>8&&x<58&&z>1093.74&&z<1096
      const wild=habitat>1||verge||fence
      const b=.79+.45*rng(),gold=.44+.28*Math.sin(.22*z+.17*x)+.38*rng()
      const y=world.ground(x,z)
      if(field(x,z)){
        const h=.47+.21*stripe+.115*rng(),t=.78+gold*.33
        for(let s=0;s<2;s++){
          const X=x+s*.34
          const margin=s?roadInfo(X,z):lane
          if(!s||world.plant(X,z,margin,inland?100:world.waterDistance(X,z)))
            emit(0,X,z,s?world.ground(X,z):y,h*(.86+.28*rng()),.96,b*.854*t,b*.77,b*.325,margin)
        }
        if(rng()<.057)emit(5,x,z,y,h*1.15,.73,1.17,1.08,.66)
        continue
      }
      const h=(verge||fence?.26+.78*rng():.19+rng()*.21+stripe*.24)*(.64+.62*rng())
      emit(0,x,z,y,h,.67+h*.71,b*(.49+gold*.46),b*(.56+.16*gold),b*(.36-.081*gold))
      if(rng()<.71+.3*stripe){
        const u=x+.88*(rng()-.5),v=z+.8*(rng()-.5)
        const margin=roadInfo(u,v)
        if(world.plant(u,v,margin,inland?100:world.waterDistance(u,v)))
          emit(0,u,v,world.ground(u,v),h*(.45+rng()*.62),.41+h*.52,b*(.52+.28*gold),b*.64,b*.38,margin)
      }
      if(rng()<(verge?.48:fence?.48:.016+.088*stripe))emit(1,x,z,y,.22+rng()*(verge||fence?.79:.37),.42+.44*rng(),b*.85,b*.78,b*.57)
      if(wild&&rng()<.028)emit(2,x,z,y,.23+.33*rng(),.36+.53*rng(),b*2.55,b*1.79,b*1.16)
      const moist=bank<17
      if((wild||moist)&&stripe>.35&&rng()<(moist?.14:.061))emit(3,x,z,y,.72+.86*rng(),.78+.79*rng(),b*.71,b*.78,b*.66)
      if(rng()<(verge||fence?.23:stripe>.65?.044:0))emit(4,x,z,y,.42+.58*rng(),.48+.89*rng(),b*1.42,b*1.58,b*.71)
      if(rng()<(verge?.42:fence?.2:stripe*.086+.012)){
        emit(5,x,z,y,(verge?.49:.3)+rng()**2*.71,.55+.45*rng(),b*.99,b,b*.81)
      }
    }
    if(i===0&&j===92){
      // The intro faces north-east. Grow the rail verge behind its lens,
      // cropping low next to the cones, then rising in irregular tussocks.
      for(let k=0;k<247;k++){
        const x=6.68+5.04*rng(),z=1105.38+.33*Math.sin(x*3.28)+3.41*rng()
        if(!world.plant(x,z))continue
        if((x-9.69)**2+(z-1105.17)**2<.78**2)continue
        const tall=x>7.88&&z>1105.92,rail=Math.max(0,1-Math.abs(x-9.128))
        const type=k%14===0?4:k%6===0?5:k%9===0?3:k%4===0?1:0
        const a=rng()*tau,w=.35+.54*rng(),gold=rng()**2
        let h=.155+.27*rng()
        if(tall)h+=.15+.39*rail+rng()**3*.39
        if(type===5&&tall)h+=.34*rng()
        if(x<7.42||z<1105.47)h*=.56
        write(type,x,z,world.height(x,z)-.041,h,w,a,.75+.43*gold,.73+.051*gold,.52-.14*gold)
      }
      for(let k=0;k<18;k++){
        const x=8.71+.81*rng(),z=1106.07+1.51*rng()
        if(!world.plant(x,z))continue
        const a=rng()*tau,w=.46+.39*rng(),h=.93+.54*rng()
        write(k%3?5:1,x,z,world.height(x,z)-.044,k%3?h:h*.65,w,a,1.12,1.13,.91)
      }
    }
    return block
  }
  // Prepare just beyond the visible circle. Cache plots in a bounded pool.
  // Normal travel adds a few at a time, a teleport fills its destination now.
  let oldX=Infinity,oldZ=Infinity,previousA,previousB
  const spare=[],queue=[]
  function get(i,j){
    const id=key(i,j)
    let cell=cells.get(id)
    if(!cell){cell=seed(i,j);cells.set(id,cell)}
    return cell
  }
  return (x,z)=>{
    fine(x,z)
    const a=Math.floor(x/tile),b=Math.floor(z/tile)
    if(a!==previousA||b!==previousB){
      previousA=a;previousB=b;queue.length=0
      for(const [id,o] of cells){
        if(Math.abs(o.i-a)>8||Math.abs(o.j-b)>8){spare.push(o);cells.delete(id)}
      }
      for(let i=a-7;i<=a+7;i++)for(let j=b-7;j<=b+7;j++){
        const distance=((i+.5)*tile-x)**2+((j+.5)*tile-z)**2
        if(distance<86*86&&!cells.has(key(i,j)))queue.push({i,j,distance})
      }
      queue.sort((p,q)=>q.distance-p.distance)
    }
    let budget=3
    while(queue.length&&budget>0){
      const q=queue.pop()
      if(!cells.has(key(q.i,q.j))){get(q.i,q.j);budget--}
    }
    if((oldX-x)**2+(oldZ-z)**2<18)return
    oldX=x;oldZ=z
    permanent.update(x,z)
    fringe(x,z)
    for(const m of sets)m.count=0
    for(let i=a-6;i<=a+6;i++)for(let j=b-6;j<=b+6;j++){
      if(((i+.5)*tile-x)**2+((j+.5)*tile-z)**2>66*66)continue
      const {data:d,count}=get(i,j)
      for(let k=0;k<count;k+=10){
        const d2=(d[k]-x)**2+(d[k+1]-z)**2
        const type=d[k+3]
        if(d2>range[type])continue
        // Keep the shadow tier until after its 16 m fade plus one 4.25 m
        // batch update. The visible blades keep the same mesh and material.
        const m=sets[type===0&&d2<20.5**2?6:type]
        if(m.count>=m.instanceMatrix.count)continue
        const idx=m.count++,e=m.instanceMatrix.array,h=idx*16,rgb=m.instanceColor.array
        e[h]=e[h+10]=d[k+6];e[h+2]=-d[k+5];e[h+8]=d[k+5];e[h+5]=d[k+4]
        e[h+12]=d[k];e[h+13]=d[k+2];e[h+14]=d[k+1]
        rgb[idx*3]=d[k+7];rgb[idx*3+1]=d[k+8];rgb[idx*3+2]=d[k+9]
      }
    }
    for(const m of sets)upload(m)
  }
}

export async function createFlora(scene,world){
  const [maps,models]=await Promise.all([loadTextures(),makeModels()])
  const uniforms={floraEye:{value:new T.Vector2()},floraTime:{value:0},windPressure:{value:1},chaseCar:{value:new V(0,-2000,0)},floraCapture:{value:0}}
  const updateTrees=grove(scene,world,maps,models,uniforms)
  const updateHedges=hedgerows(scene,world,maps,uniforms)
  const updateMeadow=meadows(scene,world,maps,uniforms)
  return {update(dt,time,cameraPosition,wind=.55,car=null){
    const {x,z}=cameraPosition
    uniforms.floraEye.value.set(x,z)
    uniforms.floraTime.value=time
    uniforms.windPressure.value=wind
    if(car)uniforms.chaseCar.value.copy(car)
    else uniforms.chaseCar.value.y=-2000
    updateTrees(x,z)
    updateHedges(x,z)
    updateMeadow(x,z)
  }}
}




