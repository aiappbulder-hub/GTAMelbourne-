import * as T from 'three'
import {river,riverWidth,shore,waterY,rand,smooth} from './atlas.js'

export function makeRiver(scene,W,waves,basalt){
 const mirror=new T.PerspectiveCamera(),dir=new T.Vector3(),project=new T.Matrix4()
 const pool=new T.WebGLRenderTarget(640,360,{type:T.HalfFloatType,minFilter:T.LinearMipmapLinearFilter,generateMipmaps:true})
 const uniforms={ripples:{value:waves},reflection:{value:pool.texture},matrixRef:{value:project},elapsed:{value:0},wind:{value:.6},tint:{value:1},valid:{value:0}}
 const material=new T.ShaderMaterial({uniforms,side:T.FrontSide,
 vertexShader:`
   attribute float depth;
   varying vec3 P;
   varying float bank;
   void main(){
     P=position;bank=depth;
     gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
   }`,
 fragmentShader:`
   uniform sampler2D ripples,reflection;
   uniform mat4 matrixRef;
   uniform float elapsed,wind,tint,valid;
   varying vec3 P;
   varying float bank;
   void main(){
     vec3 eye=normalize(cameraPosition-P);
     float dist=length(cameraPosition-P);
     vec2 q=P.xz;
     float t=elapsed*(.39+wind*.52);
     vec2 a=texture2D(ripples,q*vec2(.051,.089)+vec2(.018,.025)*t).xy-.5;
     vec2 b=texture2D(ripples,q.yx*vec2(.21,.053)-vec2(.047,.013)*t+a*.027).yx-.5;
     vec2 slope=(a+b*.64)*(.15+wind*.20)+vec2(.009*sin(q.y*1.4+t),.011*sin(q.x*.62+t));
     vec3 N=normalize(vec3(slope.x,1.,slope.y));
     float fresnel=.021+.979*pow(1.-clamp(dot(eye,N),.0,1.),5.);
     vec4 r=matrixRef*vec4(P,1.);
     vec2 uv=r.xy/max(.0001,r.w)*.5+.5;
     uv+=slope*vec2(.23,.68);
     vec2 boundary=smoothstep(vec2(0.),vec2(.055),min(uv,1.-uv));
     vec3 sky=vec3(.33,.49,.65)*tint;
     vec3 refl=textureLod(reflection,clamp(uv,.002,.998),clamp(length(slope)*12.,0.,2.8)).rgb;
     vec3 reflected=mix(sky,refl,valid*boundary.x*boundary.y*step(0.,r.w));
     vec3 body=mix(vec3(.086,.161,.135),vec3(.009,.057,.064),smoothstep(0.,14.,bank))*tint;
     float foam=(1.-smoothstep(.36,1.26,bank+.75*(a.y+b.x)+.3*sin(t*1.9+q.x)))*smoothstep(.05,.23,b.x+a.y);
     vec3 outc=mix(body,reflected,.18+.8*fresnel)+foam*vec3(.34,.37,.34)*tint;
     gl_FragColor=vec4(mix(outc,sky,smoothstep(400.,2250.,dist)),1.);
     #include <tonemapping_fragment>
     #include <colorspace_fragment>
   }`
 })
 const p=[],idx=[],depth=[],spans=[]
 const corner=new T.Vector3()
 let bounds=new T.Box3()
 for(let j=0;j<=700;j++){
   const x=-1400+j*4
   const centre=river(x),width=riverWidth(x)+11
   bounds.expandByPoint(corner.set(x,waterY,centre-width))
   bounds.expandByPoint(corner.set(x,waterY,centre+width))
   if(j>0&&j%20===0){
     spans.push(bounds.expandByScalar(.1))
     bounds=new T.Box3().expandByPoint(corner.set(x,waterY,centre-width))
     bounds.expandByPoint(corner.set(x,waterY,centre+width))
   }
   for(let k=0;k<=32;k++){
     const z=centre+width*(2*k/32-1)
     p.push(x,waterY,z);depth.push(Math.max(0,-shore(x,z)+.65))
     const i=j*33+k
     if(k<32&&j<700)idx.push(i,i+1,i+33,i+33,i+1,i+34)
   }
 }
 const geometry=new T.BufferGeometry()
 geometry.setAttribute('position',new T.Float32BufferAttribute(p,3))
 geometry.setAttribute('depth',new T.Float32BufferAttribute(depth,1))
 geometry.setIndex(idx)
 const lake=new T.Mesh(geometry,material);lake.name='Raven / open water';scene.add(lake)
 const random=rand(8261),dummy=new T.Object3D()
 const cobbles=new T.InstancedMesh(new T.DodecahedronGeometry(1,0),new T.MeshStandardMaterial({map:basalt,roughness:.83}),2700)
 const color=new T.Color()
 let count=0
 for(let j=0;j<2700;j++){
   const x=random()*2570-1285,z=river(x)+(random()>.5?1:-1)*(riverWidth(x)+random()*15-4)
   const r=.13+random()**3*1.82
   dummy.position.set(x,W.ground(x,z)-.12*r,z);dummy.scale.set(r,r*(.38+random()*.35),r*(.48+random()))
   dummy.rotation.set(.46*random(),random()*6,.35*random());dummy.updateMatrix()
   cobbles.setMatrixAt(count,dummy.matrix)
   cobbles.setColorAt(count++,color.set(0xa8a295).multiplyScalar(.53+.52*random()))
 }
 cobbles.count=count;cobbles.name='Shore talus';cobbles.receiveShadow=true;scene.add(cobbles)
 const clip=new T.Plane(new T.Vector3(0,1,0),-waterY),plane=new T.Plane(),q=new T.Vector4(),c=new T.Vector4()
 const frustum=new T.Frustum(),projection=new T.Matrix4(),hidden=[]
 const capturedAt=new T.Vector3(),capturedView=new T.Quaternion()
 const intervals=[.134,.075,.034],sizes=[384,640,960]
 let last=-10,lastFov=0,lastQuality=-1
 return function reflectWater(renderer,eye,sky,t,quality,force){
   uniforms.elapsed.value=t;uniforms.wind.value=sky.wind
   uniforms.tint.value=1-sky.night*.86
   // Transition to the distant sky continuously. Compute the weight even
   // on cached frames so crossing the update boundary cannot cause a flash.
   const distance=shore(eye.position.x,eye.position.z)
   const weight=smooth(486,324,distance)*smooth(.1,1.5,eye.position.y-waterY)
   uniforms.valid.value=lastQuality<0?0:weight
   if(!weight)return false
   frustum.setFromProjectionMatrix(projection.multiplyMatrices(eye.projectionMatrix,eye.matrixWorldInverse))
   let visible=false
   for(const b of spans)if(frustum.intersectsBox(b)){visible=true;break}
   if(!visible)return false
   const width=sizes[quality],height=Math.max(160,Math.round(width/eye.aspect))
   const age=t-last,shift=capturedAt.distanceToSquared(eye.position)
   const turn=1-Math.abs(capturedView.dot(eye.quaternion))
   if(!force&&lastQuality===quality&&pool.height===height&&age>=0&&
      turn<.00055&&Math.abs(eye.fov-lastFov)<2.5){
     const still=shift<.0001&&turn<.000003
     const remote=1+smooth(75,385,distance)
     const interval=intervals[quality]*remote
     const limit=(quality===2?4.8:6.4)*remote
     if(age<interval*(still?1.75:1)&&shift<limit*limit)return false
   }
   pool.setSize(width,height)
   mirror.position.copy(eye.position);mirror.position.y=2*waterY-eye.position.y
   mirror.up.set(0,1,0).applyQuaternion(eye.quaternion);mirror.up.y*=-1
   eye.getWorldDirection(dir);dir.y*=-1
   mirror.lookAt(dir.add(mirror.position));mirror.updateMatrixWorld()
   mirror.projectionMatrix.copy(eye.projectionMatrix)
   plane.copy(clip).applyMatrix4(mirror.matrixWorldInverse)
   c.set(plane.normal.x,plane.normal.y,plane.normal.z,plane.constant)
   const m=mirror.projectionMatrix.elements
   m[0]*=.86;m[5]*=.86
   q.set((Math.sign(c.x)+m[8])/m[0],(Math.sign(c.y)+m[9])/m[5],-1,(1+m[10])/m[14])
   const denom=c.dot(q)
   if(denom<=.001){uniforms.valid.value=0;return false}
   project.multiplyMatrices(mirror.projectionMatrix,mirror.matrixWorldInverse)
   c.multiplyScalar(2/denom)
   m[2]=c.x;m[6]=c.y;m[10]=c.z+1-.001;m[14]=c.w
   mirror.projectionMatrixInverse.copy(mirror.projectionMatrix).invert()
   const prev=renderer.getRenderTarget()
   for(const a of scene.children)if(a.visible&&(a===lake||/Meadow|Rain|street detail|ambient occlusion/.test(a.name))){a.visible=false;hidden.push(a)}
   try{
     renderer.setRenderTarget(pool);renderer.render(scene,mirror)
     uniforms.valid.value=weight
     capturedAt.copy(eye.position);capturedView.copy(eye.quaternion)
     last=t;lastFov=eye.fov;lastQuality=quality
     return true
   }finally{
     renderer.setRenderTarget(prev)
     for(const a of hidden)a.visible=true
     hidden.length=0
   }
 }
}
