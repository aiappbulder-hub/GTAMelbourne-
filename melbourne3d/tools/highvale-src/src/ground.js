import * as T from 'three'
import {isMobile} from './mobileQuality.js'
import {glacierRange} from './glacier.js'
import {cirque} from './cirque.js'
import {concreteTunnel} from './concreteTunnel.js'
import {kestrelPass} from './kestrel.js'
import {PI,sin,cos,abs,max,min,floor,noise,smooth,field,lot,city,roadInfo,avenues,streets,grade} from './atlas.js'
export const E=n=>new URL('../assets/env/'+n,import.meta.url).href
const textureLoader=new T.TextureLoader()
let rockStudy
export function surveyMap(){
 if(!rockStudy)rockStudy=tile("kestrel-survey.png").then(t=>{
   t.wrapS=t.wrapT=T.ClampToEdgeWrapping
   return t
 })
 return rockStudy
}
export async function tile(path,normal=false){
 const t=await textureLoader.loadAsync(E(path))
 t.colorSpace=normal?T.NoColorSpace:T.SRGBColorSpace
 t.anisotropy=isMobile?(path.startsWith('riverbend-')?4:2):8
 t.wrapS=t.wrapT=T.RepeatWrapping
 return t
}
function slab(scene,verts,colors,uv,idx,m){
 const geo=new T.BufferGeometry()
 for(const [key,data,size] of [['position',verts,3],['color',colors,3],['uv',uv,2]])if(data)geo.setAttribute(key,new T.Float32BufferAttribute(data,size))
 geo.setIndex(idx)
 geo.computeVertexNormals()
 const o=new T.Mesh(geo,m)
 scene.add(o);o.receiveShadow=true
 return o
}
function valleys(scene,W,grass,rock,forest,windTime,strata,strataRelief,survey){
 glacierRange(scene,strata,strataRelief)
 kestrelPass(scene,W,strata,strataRelief,rock,survey)
 const mat=new T.MeshStandardMaterial({roughness:1,map:grass,vertexColors:true})
 mat.onBeforeCompile=s=>{
  s.uniforms.strata={value:strata};s.uniforms.strataRelief={value:strataRelief}
  s.vertexShader='varying vec3 cliffPoint, cliffNormal;\n'+s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\ncliffPoint=position; cliffNormal=normal;')
  s.uniforms.rock={value:rock};s.uniforms.forest={value:forest};s.uniforms.windTime=windTime
  s.fragmentShader='varying vec3 cliffPoint,cliffNormal; uniform sampler2D rock,forest,strata,strataRelief; uniform float windTime;\n'+s.fragmentShader.replace('#include <map_fragment>',`
    vec2 p=vMapUv;
    vec3 c1=texture2D(map,p*.24).rgb;
    vec3 c2=texture2D(forest,p*.07).rgb;
    vec3 c3=texture2D(rock,p*.028).rgb;
    float row=(p.x+.27*p.y)*3.6;
    float furrows=mix(smoothstep(.13,.98,abs(sin(row))),.59,smoothstep(.275,2.3,fwidth(row)));
    float soil=vColor.r;float plots=vColor.b;
    diffuseColor.rgb=mix(c1*vec3(.46,.69,.29),c2*vec3(.45,.81,.39),soil);
    diffuseColor.rgb=mix(diffuseColor.rgb, c3*.68, max(0.,soil-.5)*1.55);
    float grassWave=sin(windTime*1.69-dot(p,vec2(.203,.094))+.37*c1.r);
    float clusters=texture2D(map,p*.051+vec2(.2,.018*grassWave)).g;
    float dunes=smoothstep(.065,.34,clusters);
    vec3 cereal=mix(vec3(.071,.088,.023),vec3(.154,.154,.048),dunes);
    cereal*=.74+.38*furrows+.11*grassWave+.46*c2.g;
    diffuseColor.rgb=mix(diffuseColor.rgb, cereal,plots);
    diffuseColor.rgb*=vColor.g;
    float steep=1.-abs(normalize(cliffNormal).y);
    float h=cliffPoint.y;
    float exposure=smoothstep(.20,.55,steep+.37*smoothstep(32.,198.,h)+.26*(c1.r-.37));
    if(exposure>.002){
      vec3 tr=pow(abs(normalize(cliffNormal)),vec3(4.));
      tr/=max(.01,dot(tr,vec3(1.)));
      vec3 pt=vec3(p.x,h,p.y);
      pt.y+=.18*pt.z+.3*sin(p.x*.07)+.46*sin(p.y*.18);
      pt.z+=.34*pt.y+sin(.046*pt.y)*1.2;
      vec2 east=pt.zy*vec2(.059,.043);
      vec2 north=pt.xy*vec2(.059,.043);
      vec3 detail=texture2D(strata,east).rgb*tr.x+texture2D(strata,north).rgb*tr.z+texture2D(strata,p*.045).rgb*tr.y;
      vec3 high=texture2D(rock,east*.33).rgb*tr.x+texture2D(rock,north*.33).rgb*tr.z+texture2D(rock,p*.014).rgb*tr.y;
      vec3 ao=texture2D(strataRelief,east).rgb*tr.x+texture2D(strataRelief,north).rgb*tr.z+texture2D(strataRelief,p*.045).rgb*tr.y;
      float ledge=abs(sin(pt.y*.37+high.g*7.+detail.r*4.));
      float joint=abs(sin(pt.z*.48+pt.x*.23+4.2*high.r+detail.g*1.7));
      float variation=texture2D(rock,pt.zy*vec2(.025,.011)).r;
      float rift=smoothstep(.01,.17,ledge+.11*(ao.b-.4));
      vec3 face=mix(high,detail,.48)*vec3(.83,.77,.75)*(.46+.65*ao.b)*(.52+.48*rift);
      float sunward=dot(normalize(cliffNormal),normalize(vec3(-.72,.24,.61)));
      face*=mix(vec3(.34,.375,.435),vec3(.79,.69,.54),smoothstep(.66,.988,sunward));
      face*=(.62+.38*smoothstep(.03,.63,joint))*(.60+1.35*variation);
      diffuseColor.rgb=mix(diffuseColor.rgb,face*clamp(vColor.g*1.37,.14,1.12),exposure);
    }
    float alpine=smoothstep(535.,690.,-p.x)*smoothstep(395.,626.,-p.y);
    float stoneBed=smoothstep(.06,.24,c2.g+.28*c1.r);
    vec3 scree=mix(vec3(.032,.042,.024),vec3(.12,.12,.10),stoneBed);
    diffuseColor.rgb=mix(diffuseColor.rgb,scree*(.28+2.15*c1.g+.48*c2.g),alpine*(1.-.71*exposure));
    float shoulder=smoothstep(600.,671.,p.x)*smoothstep(581.,683.,p.y)*(1.-smoothstep(1050.,1161.,p.y));
    float chips=smoothstep(.1,.36,c2.r+.38*c1.r);
    diffuseColor.rgb=mix(diffuseColor.rgb,c3*vec3(.55,.51,.45),shoulder*chips*(1.-exposure));
    if(h< -1.)diffuseColor.rgb=mix(diffuseColor.rgb,c3*vec3(.83,.78,.67),smoothstep(1.,5.,-h));
  `).replace('#include <color_fragment>','').replace('#include <fog_fragment>',`
    #ifdef USE_FOG
      // Match the atmospheric perspective of the mountain at the head of
      // the valley. A fully opaque foreground fog would cut off its base.
      float pass=smoothstep(1100.,1610.,-cliffPoint.z);
      float mist=mix(.000216,fogDensity,smoothstep(.00082,.0024,fogDensity));
      float rho=mix(fogDensity,mist,pass);
      float haze=1.-exp(-rho*rho*vFogDepth*vFogDepth);
      gl_FragColor.rgb=mix(gl_FragColor.rgb,fogColor,haze);
    #endif
  `)
 }
 const {nx,nz,step,heights}=W
 const mobileIndices=new Map()
 function patch(ix,iz,w,d){
  const p=[],u=[],c=[],idx=[]
  for(let j=0;j<=d;j++)for(let i=0;i<=w;i++){
    const x=(ix+i-(nx-1)*.5)*step,z=(iz+j-(nz-1)*.5)*step,y=heights[(iz+j)*nx+ix+i]
    const dry=noise(x*.012,z*.012),r=roadInfo(x,z)
    p.push(x,y-.065,z);u.push(x,z)
    const woods=(W.plant(x,z)>1?.35:0)
    let vista=1
    if(y>6||r>20){
      const H=W.ground
      const cavity=(H(x+15,z)+H(x-15,z)+H(x,z+15)+H(x,z-15))*.25-y
      const ridge=Math.max(H(x-15,z+12)-y-8,H(x-36,z+31)-y-22,H(x-81,z+68)-y-56)
      const far=max(H(x-21,z+18)-y-9,H(x-44,z+37)-y-20,H(x-85,z+71)-y-39,H(x-150,z+124)-y-69)
      vista=(1-.41*smooth(0,21,ridge))*(1-.5*smooth(.5,14,cavity))*(1-.52*smooth(0,11,far)*smooth(16,87,y))
    }
    c.push(min(1,.16*dry+woods+.53*smooth(35,151,y)+.46*(1-smooth(0,5,r))),(.57+.5*dry)*(1-.68*woods)*vista,field(x,z)?.9:0)
    const a=i+j*(w+1)
    if(i<w&&j<d)idx.push(a,a+w+1,a+1,a+1,a+w+1,a+w+2)
  }
  let obj
  if(isMobile){
    // Five-metre survey coordinates are exact in signed shorts. Keep the
    // heightfield full precision and share the same grid index across tiles.
    const g=new T.BufferGeometry(),key=w+':'+d
    if(!mobileIndices.has(key))mobileIndices.set(key,new T.Uint16BufferAttribute(idx,1))
    g.setIndex(mobileIndices.get(key))
    g.setAttribute('position',new T.Float32BufferAttribute(p,3))
    g.setAttribute('uv',new T.Int16BufferAttribute(u,2))
    g.setAttribute('color',new T.BufferAttribute(Uint8Array.from(c,n=>min(255,Math.round(255*n))),3,true))
    g.setAttribute('normal',new T.BufferAttribute(new Int8Array(p.length),3,true))
    obj=new T.Mesh(g,mat)
    obj.receiveShadow=true
    scene.add(obj)
  }else obj=slab(scene,p,c,u,idx,mat)
  // The same central differences on both sides of every terrain tile.
  const ns=obj.geometry.getAttribute('normal'),H=W.ground
  for(let k=0;k<p.length;k+=3){
    const x=p[k],z=p[k+2],a=H(x-step,z)-H(x+step,z),b=H(x,z-step)-H(x,z+step),len=Math.sqrt(a*a+4*step*step+b*b)
    ns.setXYZ(k/3,a/len,2*step/len,b/len)
  }
  obj.name='Valley' 
 }
 for(let z=0;z<nz-1;z+=80)for(let x=0;x<nx-1;x+=80)patch(x,z,min(80,nx-x-1),min(80,nz-z-1))
 const col=new T.Color()
 const p=[],u=[],c=[],idx=[]
 for(let j=0;j<=75;j++)for(let i=0;i<=300;i++){
   let a=i*PI*2/300,r=1500+j*46
   const x=sin(a)*r*1.08,z=cos(a)*r*1.34
   const dip=x+.39*z+62*noise(x*.004,z*.003)
   const spur=1-abs(2*noise(dip*.0051,z*.0017)-1)
   const teeth=1-abs(2*noise(dip*.013,z*.007)-1)
   const y=-120+smooth(0,9,j)*(86+noise(x*.0016,z*.0016)*318+spur*153+teeth*65+noise(x*.0006,z*.0006)*j*10)*(1-.9*smooth(1120,1720,-z))
   p.push(x,y,z);u.push(x/80,z/80)
   col.set(0x495446).multiplyScalar(.54+noise(x*.01,z*.01)*.48+smooth(388,709,y)*2.2)
   c.push(col.r,col.g,col.b)
   let k=i+j*301
   if(j<75&&i<300)idx.push(k,k+301,k+1,k+1,k+301,k+302)
 }
 slab(scene,p,c,u,idx,new T.MeshStandardMaterial({map:rock,side:T.DoubleSide,roughness:1,vertexColors:true})).name='Ridge'
}
function pavement(scene,W,mat){
 // Map the entire ribbon in metres. Road shading is continuous across joining streets.
 const p=[],u=[],idx=[],c=[]
 const spans=[],corner=new T.Vector3()
 function rect(x,z,w,d,level){
  const k=p.length/3
  for(const [a,b] of [[0,0],[1,0],[1,1],[0,1]]){
   const X=x+(a-.5)*w,Z=z+(b-.5)*d
   p.push(X,level+W.height(x,z),Z);u.push(X,Z);c.push(1,1,1)
  }
  idx.push(k,k+2,k+1,k,k+3,k+2)
 }
 for(const {pts,kind} of W.roads){
   const level={main:0,avenue:.0002,outer:-.0003,street:-.001,cross:-.001}[kind]
   let bounds=new T.Box3()
   for(let j=0;j<pts.length;j++){
    const [x,z,r]=pts[j],k=p.length/3
    const along=kind==='street'||kind==='cross'
    const h=level+W.height(x,z)
    for(const side of [-r,r]){
      const X=x+(along?0:side),Z=z+(along?-side:0)
      p.push(X,h,Z);u.push(X,Z);c.push(side,r,along?1:0)
      bounds.expandByPoint(corner.set(X,h,Z))
    }
    if(j>0)idx.push(k-2,k,k-1,k-1,k,k+1)
    if(j>0&&(j%5===0||j===pts.length-1)){
      spans.push(bounds.expandByScalar(.15))
      // Share the end edge between adjacent spans, also on hairpins.
      bounds=new T.Box3().setFromArray(p.slice(-6))
    }
   }
 }
 const tarmac=slab(scene,p,c,u,idx,mat)
 tarmac.name='Rain-dark asphalt'
 tarmac.geometry.setAttribute('laneData',tarmac.geometry.getAttribute('color'))
 tarmac.geometry.deleteAttribute('color')
 const frustum=new T.Frustum(),projection=new T.Matrix4()
 return eye=>{
   frustum.setFromProjectionMatrix(projection.multiplyMatrices(eye.projectionMatrix,eye.matrixWorldInverse))
   const {x,z}=eye.position
   let distance=Infinity
   for(const b of spans){
     if(x<b.min.x-160||x>b.max.x+160||z<b.min.z-160||z>b.max.z+160)continue
     if(frustum.intersectsBox(b)){
       distance=min(distance,b.distanceToPoint(eye.position))
       if(distance<11)break
     }
   }
   return distance
 }
}
function shoulders(scene,W,gravel,normal){
 let p=[],u=[],idx=[]
 for(const {pts,kind} of W.roads){
  const along=kind==='street'||kind==='cross'
  for(let i=0;i<pts.length;i++){
   const [x,z,r]=pts[i],k=p.length/3
   const v=r+.38+.34*noise(x*.21,z*.21)
   // The west pass has a wide graded inside shoulder. The opposite side
   // tapers to its original verge under the W-beam at 5.28 m from centre.
   const apron=kind==='outer'&&x< -620?1.5*smooth(-1348,-1313,z)*smooth(-380,-419,z):0
   const rail=apron?smooth(-1309,-1290,z)*smooth(-400,-418,z):0
   const scree=kind==='outer'&&x>620?3.25*smooth(590,642,z)*smooth(1160,1110,z)*(1-smooth(777,780,z)*smooth(838,835,z)):0
   for(const s of [-v-apron*(1-rail),v+apron+scree]){
     const a=along?x:x+s,b=along?z-s:z
     p.push(a,W.height(x,z)-.019,b);u.push(a/4,b/4)
   }
   if(i)idx.push(k-2,k,k-1,k-1,k,k+1)
  }
 }
 const shoulder=new T.MeshStandardMaterial({map:gravel,normalMap:normal,roughness:.92,color:0xb7b09e,normalScale:new T.Vector2(.42,.42)})
 shoulder.onBeforeCompile=s=>{
  s.fragmentShader=s.fragmentShader.replace('#include <map_fragment>',`
    #include <map_fragment>
    float alpine=smoothstep(620.,697.,-vMapUv.x*4.)*smoothstep(380.,425.,-vMapUv.y*4.);
    float granite=dot(diffuseColor.rgb,vec3(.24,.64,.12));
    float pass=smoothstep(611.,695.,vMapUv.x*4.)*smoothstep(569.,635.,vMapUv.y*4.);
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(1.22,1.21,1.16)*granite,pass*.87);
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(1.31,1.30,1.28)*granite,alpine);
  `)
 }
 slab(scene,p,null,u,idx,shoulder)
 const m=shoulder.clone()
 m.color.set(0xdce1ea);m.roughness=.74
 m.onBeforeCompile=s=>{
  s.fragmentShader=s.fragmentShader.replace('#include <map_fragment>',`
    #include <map_fragment>
    vec2 p=vMapUv*4.6;
    vec2 edge=p-vec2(8.15,1105.9);
    float dirt=texture2D(map,vMapUv*.71).r;
    float mouth=length(edge*vec2(.64,.9))+.88*dirt;
    if(mouth<1.08 || (p.x<11.8&&(p.x>7.||p.y>1105.)&&p.y>1105.9+dirt*.54))discard;
    float wear=smoothstep(0.,.75,abs(abs(p.y-1100.)-1.08));
    float cool=dot(diffuseColor.rgb,vec3(.24,.64,.12));
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.982,1.,1.014)*cool,.54);
    diffuseColor.rgb*=mix(vec3(.35,.363,.206),vec3(1.),smoothstep(.99,1.46,mouth));
    diffuseColor.rgb*=mix(.77,1.08,wear)*(.985+.49*texture2D(map,vMapUv*.219).r);
  `)
 }
 p=[];u=[];idx=[]
 for(let i=0;i<3;i++){
  const [x,z,w,d]=[[5.33,1095.9,23,8.2],[27.98,1087.3,48,25.4],[10,1104,22,7.8]][i]
  let k=p.length/3
  for(const [a,b] of [[0,0],[1,0],[1,1],[0,1]]){
    const X=x+w*a,Z=z+d*b+(i===0&&!a?(b?1:-1)*2.15:0)
    p.push(X,-.0018+.0004*i,Z);u.push(X/4.6,Z/4.6)
  }
  idx.push(k,k+2,k+1,k,k+3,k+2)
 }
 slab(scene,p,null,u,idx,m)
}
function sidewalks(scene,W,concrete){
 const p=[],uv=[],idx=[]
 function quad(a,b,c,d,h){
  const k=p.length/3
  for(const [x,y,z] of [a,b,c,d]){p.push(x,y,z);uv.push((x+y)/3,(z+y)/3)}
  idx.push(k,k+1,k+2,k,k+2,k+3)
 }
 for(let j=0;j<8;j++)for(let i=0;i<8;i++){
   const w=x=>x===0?10:5.1,D=z=>z===-976||z===-592?9:z===-1360||z===-336?7:6.15
   const a=avenues[i]+w(avenues[i]),b=avenues[i+1]-w(avenues[i+1]),c=streets[j]+D(streets[j]),d=streets[j+1]-D(streets[j+1])
   const k=p.length/3
   const ring=[[a,c+2],[a,d-2],[a+2,d],[b-2,d],[b,d-2],[b,c+2],[b-2,c],[a+2,c]]
   for(const [x,z] of ring){p.push(x,.128,z);uv.push(x/3,z/3)}
   for(let n=1;n<7;n++)idx.push(k,k+n,k+n+1)
   for(let n=0;n<8;n++){
    let [x,z]=ring[n],[xx,zz]=ring[(n+1)%8]
    quad([x,.128,z],[x,-.055,z],[xx,-.055,zz],[xx,.128,zz])
   }
 }
 const m=new T.MeshStandardMaterial({map:concrete,side:T.DoubleSide,color:0x9b958c})
 m.onBeforeCompile=s=>s.fragmentShader=s.fragmentShader.replace('#include <map_fragment>',`
  #include <map_fragment>
  vec2 seam=abs(fract(vMapUv*vec2(3.,6.))-.5);
  vec2 edge=smoothstep(vec2(.006),vec2(.008)+fwidth(vMapUv)*4.,seam);
  float dirt=texture2D(map,vMapUv*.32).r;
  float crust=texture2D(map,vMapUv*3.27).g;
  float gap=min(edge.x,edge.y);
  diffuseColor.rgb*=(.56+.46*gap)*(.61+.53*dirt+.32*crust);
  diffuseColor.rgb*=mix(vec3(.53,.51,.39),vec3(1.),smoothstep(.12,.33,dirt+.23*crust+.034*gap));
 `)
 slab(scene,p,null,uv,idx,m)
}
export async function createGround(scene,W){
 const [grass,forest,rock,gravel,norm,asphalt,concrete,detail]=await Promise.all([tile('ground.jpg'),tile('forest_ground_04_Diffuse.jpg'),tile('rock_face_03_Diffuse.jpg'),tile('gravel_ground_01_Diffuse.jpg'),tile('gravel_ground_01_nor_gl.jpg',true),tile('riverbend-asphalt.webp'),tile('concrete.jpg'),tile('riverbend-detail.png',true)])
 // UltraDrive Riverbend's exported road UVs are world XZ in half-metres^-1.
 // KTX detail decoded offline so the game can start without a transcoder.
 asphalt.flipY=detail.flipY=false
 const bytes=new Uint8Array(256*256*4)
 for(let i=0;i<bytes.length;i+=4){
   const k=i/4,x=k%256,y=k>>8
   for(let ch=0;ch<4;ch++){
     const ix=ch*379
     let sum=0
     for(const f of [8,16,32]){
       const a=x*f/256,b=y*f/256,X=Math.floor(a),Y=Math.floor(b),u=smooth(0,1,a-X),v=smooth(0,1,b-Y)
       const s=ix+X,t=Y
       const r=ix+(X+1)%f,q=(Y+1)%f
       sum+=((1-v)*(noise(s,t)*(1-u)+noise(r,t)*u)+v*(noise(s,q)*(1-u)+noise(r,q)*u))*8/f
     }
     bytes[i+ch]=Math.round(sum*255/1.75)
   }
 }
 const patches=new T.DataTexture(bytes,256,256)
 patches.wrapS=patches.wrapT=T.RepeatWrapping
 patches.magFilter=T.LinearFilter;patches.minFilter=T.LinearMipmapLinearFilter
 patches.generateMipmaps=true;patches.needsUpdate=true
 const wet={value:.58}
 const pool=new T.WebGLRenderTarget(640,360,{type:T.HalfFloatType,generateMipmaps:true,minFilter:T.LinearMipMapLinearFilter})
 const mirrored=new T.PerspectiveCamera(),dir=new T.Vector3(),hidden=[]
 const reflection={value:pool.texture},proj={value:new T.Matrix4()},enabled={value:0}
 const plane={value:new T.Vector4(0,1,0,0)},normal=new T.Vector3()
 const clip=new T.Plane(),c=new T.Vector4(),q=new T.Vector4()
 const capturedAt=new T.Vector3(),capturedView=new T.Quaternion()
 let last=-10,lastFov=0,lastQuality=-1
 function reflect(renderer,eye,car,quality,time=windTime.value,force=false,didWater=false){
   enabled.value=0
   const {x,z}=eye.position
   // The bridge has its own component materials. Feather the overlap,
   // rather than switching every wet pixel at the same world coordinate.
   let weight=smooth(107,155,abs(z-274))*smooth(.16,.32,wet.value)
   if(quality===0||weight===0)return
   const distance=visibleRoad(eye)
   if(distance>156)return
   // On the passes the road is level across its width. Follow the tangent
   // just ahead of the camera, independent of the terrain beside the lane.
   eye.getWorldDirection(dir)
   const pass=smooth(620,699,abs(x))
   const sampleZ=z+5*dir.z
   const slope=pass*(grade(x,sampleZ+2)-grade(x,sampleZ-2))*.25
   const level=pass*(grade(x,sampleZ)-.0003)
   normal.set(0,1,-slope).normalize()
   const offset=-(normal.y*level+normal.z*sampleZ)
   const height=normal.dot(eye.position)+offset
   weight*=smooth(.04,.3,height)*smooth(16,9,height)
   if(weight<=0)return
   const w=isMobile?Math.min(quality===2?512:384,Math.round(540*eye.aspect)):quality===2?1152:640
   const h=Math.max(144,Math.round(w/eye.aspect))
   // Reproject with the *captured* mirror plane and matrix. In particular,
   // walking a few centimetres should not cause a second full scene pass
   // every frame. Keep refreshing rapidly around passing cars and turns.
   const age=time-last,shift=capturedAt.distanceToSquared(eye.position)
   const turn=1-abs(capturedView.dot(eye.quaternion))
   if(!force&&lastQuality===quality&&pool.height===h&&age>=0&&
      abs(eye.fov-lastFov)<1.5&&turn<.00027){
     const still=shift<.0001&&turn<.000003
     const remote=1+1.75*smooth(11,51,distance)
     const interval=still?(quality===2?.045:.065):(quality===2?.021:.032)
     const budget=remote*(quality===2?.16:.33)
     // Water gets this frame if both mirrors would otherwise update
     // together. Never postpone a cut, a large turn or two fast frames.
     if((shift<budget*budget&&age<interval*remote)||(didWater&&age<.026&&shift<3.6)){
       enabled.value=weight
       return
     }
   }
   pool.setSize(w,h)
   mirrored.position.copy(eye.position).addScaledVector(normal,-2*height)
   mirrored.up.set(0,1,0).applyQuaternion(eye.quaternion).reflect(normal)
   mirrored.lookAt(dir.reflect(normal).add(mirrored.position))
   mirrored.projectionMatrix.copy(eye.projectionMatrix)
   // Leave a guard band for sub-frame turns and perturbed puddle normals.
   const m=mirrored.projectionMatrix.elements
   m[0]*=.875;m[5]*=.875
   mirrored.updateMatrixWorld()
   // Make the road the near clip plane so the camera beneath the grade
   // cannot see through retaining walls, gravel shoulders or the vehicle.
   clip.set(normal,offset+.012).applyMatrix4(mirrored.matrixWorldInverse)
   c.set(clip.normal.x,clip.normal.y,clip.normal.z,clip.constant)
   q.set((Math.sign(c.x)+m[8])/m[0],(Math.sign(c.y)+m[9])/m[5],-1,(1+m[10])/m[14])
   const denom=c.dot(q)
   if(denom<=.001)return
   proj.value.multiplyMatrices(mirrored.projectionMatrix,mirrored.matrixWorldInverse)
   plane.value.set(0,normal.y,normal.z,offset)
   c.multiplyScalar(2/denom)
   m[2]=c.x;m[6]=c.y;m[10]=c.z+1;m[14]=c.w
   mirrored.projectionMatrixInverse.copy(mirrored.projectionMatrix).invert()
   for(const o of scene.children){
     if(!o.visible)continue
     if(o.material===road||(o===car.root&&(quality<2||!car.root.visible))||/Valley|Meadow|ambient occlusion|street detail|Rain/.test(o.name)){
       hidden.push(o);o.visible=false
     }
   }
   const previous=renderer.getRenderTarget()
   try{
     renderer.setRenderTarget(pool)
     renderer.render(scene,mirrored)
     enabled.value=weight
     capturedAt.copy(eye.position);capturedView.copy(eye.quaternion)
     last=time;lastFov=eye.fov;lastQuality=quality
   }finally{
     renderer.setRenderTarget(previous)
     for(const o of hidden)o.visible=true
     hidden.length=0
   }
 }
 const road=new T.MeshStandardMaterial({map:asphalt,roughness:.65,color:0xffffff})
 road.onBeforeCompile=s=>{
  Object.assign(s.uniforms,{weatherWet:wet,asphaltDetail:{value:detail},patchData:{value:patches},roadReflection:reflection,reflectionMatrix:proj,mirrorPlane:plane,mirrorOn:enabled})
  s.vertexShader='attribute vec3 laneData; varying vec4 stripe;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nstripe=vec4(laneData,position.y);')
  s.fragmentShader='varying vec4 stripe; uniform vec4 mirrorPlane; uniform float weatherWet,mirrorOn; uniform sampler2D roadReflection,asphaltDetail,patchData; uniform mat4 reflectionMatrix;\n'+s.fragmentShader.replace('#include <map_fragment>',`
   vec2 p=vMapUv;
   float west=smoothstep(620.,697.,-p.x)*smoothstep(380.,425.,-p.y);
   float east=smoothstep(650.,701.,p.x)*(smoothstep(590.,628.,p.y)-smoothstep(1122.,1160.,p.y));
   float tunnel=smoothstep(660.,700.,p.x)*(smoothstep(772.,780.,p.y)-smoothstep(835.,843.,p.y));
   float wet=weatherWet*(1.-.86*tunnel);
   vec3 grain=texture2D(map,p*.5).rgb;
   vec4 grain2=texture2D(patchData,p*.045);
   vec4 tone=texture2D(patchData,p*.19+.31);
   vec4 fine=texture2D(patchData,p*2.3+.17);
   vec4 micro=texture2D(patchData,p*.60);
   vec4 age=texture2D(patchData,p*.0173+.7);
   float dist=length(vViewPosition);
   vec2 stretch=vec2(stripe.x,mix(p.y,p.x,stripe.z));
   vec3 aggregate=texture2D(patchData,stretch*vec2(.157,.018)).rgb;
   float laneCount=1.+smoothstep(6.,9.,stripe.y);
   float offset=abs(stripe.x)-.5*stripe.y;
   float dual=abs(offset)-.25*stripe.y;
   float rolling=mix(offset,dual,laneCount-1.);
   float grooves=1.-smoothstep(.14,.63,abs(abs(rolling+(.5-grain2.r)*.23)-.9));
   float margin=max(0.,stripe.y-abs(stripe.x));
   float sideWater=1.-smoothstep(0.,1.55,margin);
   float rubber=(1.-smoothstep(.9,2.1,abs(rolling)))*(.36+.48*aggregate.g+.23*grooves);
   float cover=.90*(grain2.r-.5)+.55*(tone.r-.5)+.30*(micro.r-.5);
   float pool=smoothstep(.162,.335,cover+.172*sideWater+.12*(wet-.5))*(1.-.92*rubber)*(1.-.60*grooves)*wet*wet;
   float film=clamp(wet*(.78+.26*tone.g+.18*sideWater+.042*grooves)+pool*.32,0.,1.);
   float grit=mix(.5,mix(micro.a,fine.a,.4),(1.-smoothstep(3.,16.,dist))*(1.-wet*.5));
   // Weathered mineral aggregate, tyre paths and dust feathered in from
   // the shoulders. A second grain orientation breaks up the two-metre tile.
   vec2 rotated=mat2(.8,-.6,.6,.8)*p*.383;
   grain=mix(grain,texture2D(map,rotated).rgb,.15+.25*age.b);
   float dry=1.-film;
   float seam=smoothstep(.72,.81,age.b*.68+grain2.b*.24+micro.g*.08);
   float dust=1.-smoothstep(.07,.51,margin+.24*(micro.g-.5)+.35*(tone.g-.5));
   vec3 stone=grain*vec3(.78,.83,.87)*(.32+.39*dry)+vec3(.002+.002*dry);
   stone*=.84+.18*grit+.14*age.a+.19*(tone.r-.5);
   stone*=1.-(.41-.17*dry)*rubber;
   stone+=dust*dry*vec3(.034,.022,.009);
   float chips=dot(grain,vec3(.24,.64,.12))*(.76+.48*fine.g);
   float mineral=smoothstep(.063,.16,chips+.032*(micro.r-.5));
   stone+=vec3(.9,.92,.96)*(.006*west+.033*mineral)*dry;
   float binder=texture2D(map,p*.282+.05*age.rg).g;
   stone*=clamp(.94+1.9*(binder-.083)+.72*(micro.r-.5)+.33*(tone.g-.5),.44,1.61);
   diffuseColor.rgb=stone*(1.-.45*pool)*(1.-.24*seam);

   // Two independent fracture fields in metres. Preserve subpixel line
   // coverage as the camera moves, even across the UV wrap of a crack.
   vec2 warp=2.16*(age.rg-.5)+.81*(grain2.gb-.5)+.131*(tone.gb-.5)
            +.038*(micro.gb-.5)+.011*(fine.gb-.5);
   vec2 phase=mat2(.72,.437,-.694,.901)*p+warp+vec2(.32,-1.17);
   vec2 period=vec2(2.544,3.803);
   vec2 gap=abs(fract(phase/period+.5)-.5)*period;
   vec2 footprint=max(fwidth(phase),vec2(.0003));
   vec2 radius=vec2(.0065,.0044)*(.58+.81*fine.rb);
   vec2 trace=clamp((radius-gap)/footprint+.5,vec2(0.),min(vec2(1.),2.*radius/footprint));
   vec2 chipped=1.-smoothstep(radius,radius*4.+footprint*.6,gap);
   vec2 coverage=smoothstep(vec2(.28,.39),vec2(.62,.72),
       vec2(.8-grain2.a,grain2.b)+.41*(tone.ba-.35));
   vec2 cracks=(.73*trace+.19*chipped)*coverage;
   float fissure=max(cracks.x,cracks.y)*(1.-smoothstep(7.,26.,dist));
   diffuseColor.rgb*=1.-fissure;
   float bridge=min(abs(p.y+336.),abs(p.y+1360.));
   diffuseColor.rgb*=.5+.5*smoothstep(4.,21.,bridge);
   diffuseColor.rgb*=.91+.12*dry;
  `).replace('#include <roughnessmap_fragment>',`
   float roughnessFactor=mix(.8+.14*micro.a,.282+.14*(1.-grit)+.17*(tone.r-.5),wet);
   roughnessFactor*= (1.-.34*rubber*wet)*(1.-.45*grooves*wet);
   roughnessFactor=mix(clamp(roughnessFactor-.07*seam-.063*grooves*dry+.06*dust,.065,1.),.035,pool);
   roughnessFactor=mix(roughnessFactor,.95,fissure*(1.-pool));
  `).replace('#include <normal_fragment_maps>',`
    vec2 tileNormal=texture2D(asphaltDetail,p*.7).xy*2.-1.;
    vec2 grainSlope=texture2D(asphaltDetail,rotated).xy*2.-1.;
    vec2 cutNormal=sign(fract(phase/period+.5)-.5)*chipped*coverage;
    vec2 bump=(tileNormal*1.03+.68*grainSlope+.21*cutNormal)*(1.-smoothstep(7.,41.,dist))*(1.-film*.64);
    bump+=.07*(micro.rg-.5)*(1.-pool)*film;
    normal=normalize(normal+mat3(viewMatrix)*vec3(bump.x,0.,bump.y));
  `).replace('#include <opaque_fragment>',`
    // Blend back to the material probe as the asphalt curves away.
    vec4 surfacePoint=vec4(p.x,stripe.w,p.y,1.);
    float deviation=dot(mirrorPlane,surfacePoint);
    float planar=mirrorOn*(1.-smoothstep(.035,.38,abs(deviation)))*(1.-smoothstep(62.,154.,dist));
    if(planar>.001){
      vec4 reflected=reflectionMatrix*surfacePoint;
      vec2 uv=.5+.5*reflected.xy/max(.001,reflected.w);
      vec2 distortion=mix(micro.rg-.5,tileNormal,.42)*(1.-.86*pool);
      float fade=smoothstep(.0,.08,min(uv.x,1.-uv.x))*smoothstep(.0,.055,min(uv.y,1.-uv.y));
      float viewCos=clamp(dot(cameraPosition-surfacePoint.xyz,mirrorPlane.xyz)/max(.05,dist),0.,1.);
      vec2 jitter=clamp(distortion*vec2(.017,.053),vec2(-.035),vec2(.035));
      vec3 environment=textureLod(roadReflection,clamp(uv+jitter,vec2(.001),vec2(.999)),mix(1.12,5.62,smoothstep(.02,.74,roughnessFactor))).rgb;
      float fresnel=.063+(.419+.39*pool)*pow(1.-viewCos,3.6);
      float gloss=fade*film*planar*(1.-fissure*(1.-pool));
      outgoingLight=mix(outgoingLight,outgoingLight*(.89-fresnel*.66)+min(environment,vec3(2.2))*fresnel,gloss);
    }
    float poolZ=mod(p.y-780.,5.)-2.5;
    vec2 poolOffset=vec2(abs(stripe.x)-3.52,poolZ);
    outgoingLight*=(1.-.66*tunnel)*(1.-.29*film);
    outgoingLight+=tunnel*vec3(1.,.68,.36)*(.005+.047*exp(-dot(poolOffset,poolOffset)*.223))*(.35+grain.g*8.);
    #include <opaque_fragment>
  `)
 }
 const windTime={value:0}
 const [strata,relief,photo,survey]=await Promise.all([tile("strata.webp"),tile("strata-relief.webp",true),tile("alpine-cirque.jpg"),surveyMap()])
 photo.wrapS=photo.wrapT=T.ClampToEdgeWrapping
 valleys(scene,W,grass,rock,forest,windTime,strata,relief,survey)
 cirque(scene,photo,strata,relief)
 concreteTunnel(scene,W,concrete)
 const visibleRoad=pavement(scene,W,road)
 shoulders(scene,W,gravel,norm)
 sidewalks(scene,W,concrete)
 return {wet,road,reflect,mirrorOn:enabled,windTime}
}
