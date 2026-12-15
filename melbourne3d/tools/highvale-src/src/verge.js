import * as T from 'three'
import {rand,roadInfo,smooth,bend,outer} from './atlas.js'
import {windSource} from './canopy.js'
import {isMobile} from './mobileQuality.js'

// Fine geometry grows out of the same terrain triangle sampled by the tyres.
// Each 4 m patch stays in the same place while visible. A small reserve of
// reusable buffers avoids creating GPU resources as the player drives.
const span=4, perSide=isMobile?11:19, max=3*perSide*perSide
const key=(x,z)=>1024*x+z
// Guardrails, deck shoulders and cable feet extend beyond the painted lane.
// Cover each abutment as well as the open span. margin is the plant radius.
export function onBridge(x,z,margin=0) {
  if(z<168-margin||z>400+margin)return false
  if(Math.abs(x)<400)return z>=184-margin&&z<=376+margin&&Math.abs(x-bend(z))<7.6+margin
  const west=x<0
  return z>=(west?204:168)-margin&&z<=(west?400:348)+margin&&Math.abs(x-outer(z,west?-1:1))<6.6+margin
}
function seed(cell,world,i,j) {
  const random=rand(14423+Math.imul(i,16777619)+Math.imul(j,31621))
  const {root,shape}=cell.geometry.attributes
  let n=0,low=Infinity,high=-Infinity
  const centreX=(i+.5)*span,centreZ=(j+.5)*span
  // If the whole patch is safely inland, all roots share its water mask.
  // Terrain and road checks stay per root, including inside steep bends.
  const dryPatch=world.waterDistance(centreX,centreZ)>10
  for(let k=0;k<perSide*perSide;k++){
    const x=(i+(k%perSide+random())/perSide)*span
    const z=(j+(Math.floor(k/perSide)+random())/perSide)*span
    const margin=roadInfo(x,z)
    if(margin<.15||onBridge(x,z,.4)||!world.plant(x,z,margin,dryPatch?100:world.waterDistance(x,z)))continue
    const y=world.ground(x,z)
    const tuft=Math.cos(2.57*x+.52*z)*Math.sin(z*3.12-x)+.65*Math.cos(5.7*x+4.6*z)
    const sun=.5+.29*Math.sin(.11*x+.63*Math.sin(.34*z))+.15*Math.cos(.46*z-.107*x)
    const dry=Math.min(1,(1-smooth(.2,2.4,margin))*.47+.33*sun+.16*random())
    const length=(.18+.24*random()+.063*tuft)*(.29+.71*smooth(.16,.73,margin))
    if(length<.076)continue
    const width=(.0036+.0056*random())*(isMobile?1.35:1)
    const yaw=random()*6.2831853
    const count=random()<.57?3:2
    low=Math.min(low,y);high=Math.max(high,y)
    for(let l=0;l<count;l++){
      root.setXYZW(n,x,y-.016,z,length*(l===0?1:.49+.47*random()))
      shape.setXYZW(n++,width,yaw+l*2.39996,dry,sun)
    }
  }
  cell.geometry.instanceCount=n
  if(n){
    const sphere=cell.geometry.boundingSphere
    sphere.center.set(centreX,(low+high)*.5+.21,centreZ)
    sphere.radius=Math.hypot(.71*span,(high-low)*.5)+.64
    for(const a of [root,shape]){
      a.clearUpdateRanges();a.addUpdateRange(0,n*4);a.needsUpdate=true
    }
  }
}
function bladeMaterial(uniforms){
  const mat=new T.MeshLambertMaterial({side:T.DoubleSide})
  mat.customProgramCacheKey=()=> 'highvale-blades'
  mat.onBeforeCompile=s=>{
    Object.assign(s.uniforms,uniforms)
    s.vertexShader=`
      uniform float floraTime,windPressure;
      uniform vec2 floraEye;
      attribute vec4 root,shape;
      varying vec3 pigment;
      varying vec2 rib;
      ${windSource}
    `+s.vertexShader.replace('#include <beginnormal_vertex>',`
      float t=position.y;
      vec2 sh=shape.zw;
      float a=shape.y;
      float radius=length(floraEye-root.xz);
      float fade=1.-smoothstep(8.4,13.6,radius);
      float h=root.w*fade;
      float curl=.19+.31*sh.y+.16*sin(a*2.43);
      vec2 lean=.37*vec2(cos(a),sin(a));
      vec2 flow=windAt(root.xz)*(.19+.31*curl)+.22*vec2(sin(a),cos(a));
      float twist=a+.96*t*sin(2.43*a)+.18*t*flow.x;
      vec3 across=vec3(cos(twist),0.,sin(twist));
      vec3 tangent=vec3(lean+2.*t*flow,1.-1.29*curl*t*t).xzy;
      vec3 objectNormal=normalize(vec3(0.,1.,0.)+.67*cross(across,tangent));
      vec3 green=mix(vec3(.092,.184,.024),vec3(.29,.395,.065),sh.y);
      vec3 straw=mix(vec3(.19,.187,.071),vec3(.48,.39,.165),sh.y);
      pigment=mix(green,straw,sh.x)*(.33+.83*smoothstep(0.,.85,t))*(.91+.13*sin(a));
      rib=position.xy;
    `).replace('#include <begin_vertex>',`
      float breadth=shape.x*(1.-t*t)*fade;
      vec3 transformed=root.xyz+vec3(t*lean+t*t*flow,t-.43*curl*t*t*t).xzy*h+across*position.x*breadth;
    `)
    s.fragmentShader='varying vec3 pigment; varying vec2 rib;\n'+s.fragmentShader
      .replace('#include <normal_fragment_begin>',T.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;',''))
      .replace('#include <map_fragment>',`
        float mid=1.-smoothstep(.03,.23+fwidth(rib.x)*.5,abs(rib.x));
        diffuseColor.rgb=pigment*(.99+mid*.15+rib.x*.08);
      `)
  }
  return mat
}
export function verge(scene,world,uniforms) {
  const material=bladeMaterial(uniforms),pieces=[],tri=[]
  const segments=isMobile?3:4
  for(let k=0;k<segments;k++) {
    pieces.push(-1,k/segments,0,1,k/segments,0)
    const n=k*2
    tri.push(n,n+1,n+2)
    if(k<segments-1)tri.push(n+2,n+1,n+3)
  }
  pieces.push(0,1,0)
  const position=new T.Float32BufferAttribute(pieces,3)
  const index=new T.Uint16BufferAttribute(tri,1)
  const pool=[],active=new Map()
  // A 38 m diameter crosses at most ten patch centres along either axis.
  for(let k=0;k<100;k++){
    const g=new T.InstancedBufferGeometry()
    g.setAttribute('position',position);g.setIndex(index)
    for(const name of ['root','shape'])g.setAttribute(name,new T.InstancedBufferAttribute(new Float32Array(max*4),4).setUsage(T.DynamicDrawUsage))
    g.boundingSphere=new T.Sphere()
    g.instanceCount=0
    const o=new T.Mesh(g,material)
    o.name='Meadow / mountain fescue';o.visible=false;o.receiveShadow=true
    scene.add(o);pool.push(o)
  }
  // Stage the next strip before the blades are visible. At the former 4 m
  // grid boundary an entire row (two rows on diagonals) seeded in one frame.
  const pending=[],reserve=[]
  let lastX=Infinity,lastZ=Infinity
  const distance=(i,j,x,z)=>((i+.5)*span-x)**2+((j+.5)*span-z)**2
  return (x,z)=>{
    if((x-lastX)**2+(z-lastZ)**2>.8**2){
      lastX=x;lastZ=z
      const a=Math.floor(x/span),b=Math.floor(z/span)
      while(pending.length)reserve.push(pending.pop())
      for(const [id,o] of active)if(distance(o.i,o.j,x,z)>19**2){
        o.visible=false;active.delete(id);pool.push(o)
      }
      for(let i=a-5;i<=a+5;i++)for(let j=b-5;j<=b+5;j++){
        const d=distance(i,j,x,z)
        if(d>19**2||active.has(key(i,j)))continue
        const item=reserve.pop()||{}
        item.i=i;item.j=j;item.d=d
        pending.push(item)
      }
      pending.sort((p,q)=>q.d-p.d)
    }
    // Include the 13.6 m fade radius, half the patch diagonal and the
    // maximum movement before rebuilding the queue. A teleport fills it now.
    let budget=3
    while(pending.length&&(budget>0||pending[pending.length-1].d<17.3**2)){
      const item=pending.pop(),{i,j}=item
      const o=pool.pop()
      seed(o,world,i,j);o.visible=o.geometry.instanceCount>0
      o.i=i;o.j=j;active.set(key(i,j),o)
      reserve.push(item);budget--
    }
  }
}
