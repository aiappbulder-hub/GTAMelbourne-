import * as T from 'three'
import {field,rand,roadInfo,bend} from './atlas.js'
import {windSource} from './canopy.js'
import {onBridge} from './verge.js'
import {isMobile} from './mobileQuality.js'

// Permanent sub-canopy. Place once in world coordinates, including the plots
// below the western skyline. All passes sample the same travelling wind.
function material(texture,u){
 const m=new T.MeshLambertMaterial({map:texture,side:T.DoubleSide,alphaToCoverage:true,alphaTest:.08})
 m.customProgramCacheKey=()=> 'highvale-field'
 m.onBeforeCompile=s=>{
  Object.assign(s.uniforms,u)
  s.vertexShader=`attribute vec4 tuft;
   attribute vec2 incline;
   varying vec3 stalk;
   varying float grassAlpha;
   uniform vec2 floraEye;
   uniform float floraTime,windPressure;
   ${windSource}
  `+s.vertexShader.replace('#include <beginnormal_vertex>',`
   vec3 objectNormal=normalize(vec3(-incline.x,1.,-incline.y));
  `).replace('#include <begin_vertex>',`
   float crop=step(0.,tuft.w),seed=abs(tuft.w);
   float yaw=seed*36.;
   mat2 local=mat2(cos(yaw),sin(yaw),-sin(yaw),cos(yaw));
   float r=length(tuft.xz-floraEye);
   float phase=dot(tuft.xz,vec2(.203,.094));
   float crest=sin(tuft.x*.213+.81*cos(tuft.z*.22)+tuft.z*.084);
   float lift=uv.y;
   float height=(.46+.27*seed+.118*crest)*(.92+.19*crop);
   vec3 transformed=tuft.xyz;
   vec2 foot=local*position.xz*(${isMobile?'3.18':'2.58'}+seed*.64);
   transformed.xz+=foot+windAt(tuft.xz)*.14*lift;
   transformed.y+=dot(foot,incline)+height*lift-.108;
   vMapUv.x=fract(seed*35.)>.5?1.-uv.x:uv.x;
   grassAlpha=(.18+.82*smoothstep(16.+seed*6.,${isMobile?'32.':'48.'}+seed*9.,r))*
     (1.-smoothstep(${isMobile?'148.+seed*32.,216.+seed*40.':'248.+seed*42.,378.+seed*48.'},r));
   vec3 green=vec3(.651,.694,.36);
   vec3 gold=vec3(.898,.816,.379);
   float tone=.48+.29*sin(phase*.28)+.15*crest;
   stalk=mix(green,gold,.47*crop+.49*tone)*(.79+.39*seed)*(.53+.73*lift);
  `)
  s.fragmentShader='varying vec3 stalk; varying float grassAlpha;\n'+s.fragmentShader
    .replace('#include <normal_fragment_begin>',T.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;',''))
    .replace('#include <map_fragment>',`
      vec4 blade=texture2D(map,vMapUv,-.49);
      vec3 c=blade.rgb*stalk;
      float lum=dot(vec3(.23,.62,.15),c);
      diffuseColor.rgb=mix(vec3(lum),c,.66)/(1.+lum*.51)+vec3(.004,.005,.002);
      diffuseColor.a=smoothstep(.028,.60,blade.a)*grassAlpha;
    `).replace('#include <alphatest_fragment>','if(diffuseColor.a<.051)discard;')
 }
 return m
}

export function fieldCover(scene,world,texture,uniforms){
 const blades=material(texture,uniforms),r=rand(2172195)
 const shape=new T.Float32BufferAttribute([-.5,0,0,.5,0,0,.5,1,0,-.5,1,0,0,0,-.5,0,0,.5,0,1,.5,0,1,-.5],3)
 const uv=new T.Float32BufferAttribute([0,0,1,0,1,1,0,1,0,0,1,0,1,1,0,1],2)
 const indices=new T.Uint16BufferAttribute([0,1,2,0,2,3,4,5,6,4,6,7],1)
 const groups=[],tile=84
 let count=0
 for(let i=-16;i<16;i++)for(let j=-22;j<22;j++){
   const x=(i+.5)*tile,z=(j+.5)*tile
   const valley=x>-775&&x<bend(z)+130&&z>-335&&z<1555
   const nearRoad=roadInfo(x,z)<109
   if(!valley&&!nearRoad&&Math.abs(x)>980)continue
   const dense=valley||nearRoad
   const steps=dense?(isMobile?28:40):(isMobile?14:18)
   const plots=[],slopes=[]
   let lo=Infinity,hi=-Infinity
   for(let u=0;u<steps;u++)for(let v=0;v<steps;v++){
     const a=(i+(u+.08+.84*r())/steps)*tile,b=(j+(v+.08+.84*r())/steps)*tile
     const seed=.01+.99*r()
     const lane=roadInfo(a,b)
     if(lane<1.38||onBridge(a,b,1.9))continue
     const bank=world.waterDistance(a,b)
     if(bank<8+seed*4||!world.plant(a,b,lane,bank))continue
     if(!valley&&lane>63&&dense&&seed<.64)continue
     const y=world.ground(a,b)
     if(y>64+seed*31)continue
     // Store each meadow's tangent in two signed bytes. Both sides of a
     // broad tuft then touch the hill, including where a dirt bank begins.
     const dx=(world.ground(a+1,b)-world.ground(a-1,b))*.5
     const dz=(world.ground(a,b+1)-world.ground(a,b-1))*.5
     if(dx*dx+dz*dz>(.32+.18*seed)**2)continue
     slopes.push(Math.round(dx*127),Math.round(dz*127))
     plots.push(a,y,b,field(a,b)?seed:-seed)
     lo=Math.min(y,lo);hi=Math.max(y,hi)
   }
   if(!plots.length)continue
   const g=new T.InstancedBufferGeometry()
   g.setIndex(indices);g.setAttribute('position',shape);g.setAttribute('uv',uv)
   g.setAttribute('tuft',new T.InstancedBufferAttribute(new Float32Array(plots),4))
   g.setAttribute('incline',new T.InstancedBufferAttribute(new Int8Array(slopes),2,true))
   g.instanceCount=plots.length/4
   count+=g.instanceCount
   g.boundingSphere=new T.Sphere(new T.Vector3(x,(lo+hi)*.5,z),Math.hypot(tile*.708,(hi-lo)*.5)+3)
   const mesh=new T.Mesh(g,blades)
   mesh.name='Meadow / resident field'
   mesh.visible=false;mesh.receiveShadow=true
   scene.add(mesh);groups.push({x,z,mesh})
 }
 // Retire only entire tiles whose last fragment already has zero coverage.
 function update(x,z){
   for(const t of groups)t.mesh.visible=(x-t.x)**2+(z-t.z)**2<(isMobile?326:496)**2
 }
 return {update,count,groups}
}
