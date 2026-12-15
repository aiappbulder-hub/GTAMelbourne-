import * as T from 'three'
import { road, slope, zone } from './drive.js'

// Two draws in the main view. Rain is a moving volume in road coordinates;
// spray is instanced by axle, with a shared cloud of short-lived droplets.
const dropsVertex = `
attribute vec4 seed;
uniform float clock, intensity, exposure, compensation;
uniform vec3 origin, relative;
uniform vec2 portal;
varying vec2 brush;
varying vec4 tint;
void main() {
  // The inner volume gives nearby water a visible angular speed. The wider
  // volume extends it into the distance without a hard curtain or a grid.
  float nearBand = step(.57,seed.w);
  vec3 span = mix(vec3(58.,18.,102.),vec3(28.,10.,42.),nearBand);
  float grain = fract(seed.x*17.27+seed.z*33.17);
  float velocity = 5.5+grain*4.6;
  vec3 drift = vec3(.64+intensity*1.53,-velocity,.58);
  vec3 p = mod(seed.xyz*span+drift*clock+vec3(origin.x,0.,origin.z),span);
  p.x += origin.y-span.x*.5;
  p.z -= span.z*.5;
  vec3 point = (viewMatrix*vec4(p,1.)).xyz;
  float z = max(-point.z,.01);
  float distanceFade = smoothstep(.68,2.85,z) * (1.-smoothstep(.52,1.,length(p.xz-vec2(origin.y,0.))/(span.z*.49)));
  float border = 1.-smoothstep(.39,.5,abs(p.x-origin.y)/span.x);
  float ground = smoothstep(.0,.14,p.y)*(1.-smoothstep(.89,1.,p.y/span.y));
  // Rain outside the portal stays visible up to the mouth of the tunnel.
  float roof = smoothstep(portal.x-1.,portal.x,p.z)*(1.-smoothstep(portal.y,portal.y+1.,p.z));
  vec3 velocityEye = mat3(viewMatrix)*(relative+drift);
  // A perspective velocity rather than a 2-D slash. Near the vanishing point
  // the falling component dominates. A fast drive fans out the outer drops.
  vec2 travel = velocityEye.xy + point.xy*(velocityEye.z/z);
  float speed = max(length(travel),.02);
  vec2 axis = travel/speed;
  float height = min(exposure*speed*(.66+.52*seed.y),z*.054);
  float width = max(.0023,z*.00136/projectionMatrix[1][1])*(.77+.44*seed.x);
  // Perpendicular chosen so that the triangles are front-facing.
  point.xy += axis*(position.y*height*.5)+vec2(axis.y,-axis.x)*(position.x*width);
  gl_Position = projectionMatrix*vec4(point,1.);
  brush = position.xy;
  float lit = 1.-smoothstep(3.,18.,abs(p.z));
  float gleam = .53+grain*.34+.11*lit;
  vec3 colour = mix(vec3(.38,.46,.55),vec3(.615,.705,.81),gleam);
  float alpha = (.115+.135*grain) * compensation * distanceFade * ground * border * (1.-roof);
  tint = vec4(colour,alpha);
}`
const dropsFragment = `
varying vec2 brush;
varying vec4 tint;
void main(){
  float body = (1.-brush.x*brush.x);
  float taper = (1.-brush.y*brush.y)*(.82+.18*brush.y);
  gl_FragColor=vec4(tint.rgb,tint.a*body*body*taper);
}`

const mistVertex = `
attribute vec4 seed;
attribute vec4 basis;
attribute vec4 tyre;
uniform float clock, wet, mistGain;
varying vec2 brush;
varying vec4 tint;
void main() {
  float side = sign(seed.x);
  float vel = clamp(tyre.z/38.,0.,1.3);
  float id = abs(seed.x);
  float fine = step(.72,seed.z);
  float birth = fract(seed.y+clock*(1.66+.82*id+.63*fine)+tyre.w);
  float age = birth*birth*(2.-birth);
  float wake = (2.7+8.5*vel) * (.61+.44*seed.z) * mix(1.,.54,fine);
  float crossWind = (.37*wet+(seed.w-.5)*1.94)*age;
  float lane = side*(tyre.x+.035+age*.44)+crossWind;
  float along = tyre.y+.17+wake*mix(birth,age,.35);
  float rise = (.085+.68*vel)*(1.-pow(1.-birth,2.))*(.35+seed.z);
  float radius = (.062+.56*age+.18*birth)*(.74+.63*id)*mix(1.,.32,fine);
  float h = .085 + rise + radius*.42;
  vec3 center = vec3(basis.x+lane*basis.w-along*basis.z,h,basis.y+lane*basis.z+along*basis.w);
  vec3 point = (viewMatrix*vec4(center,1.)).xyz;
  // Cull against the eye rather than the car. Chase, bonnet, and rear view
  // can pass through a wake without filling the frame with any one particle.
  float range = smoothstep(.74,2.9,-point.z)*(1.-smoothstep(36.,76.,-point.z));
  point.xy += position.xy*radius*vec2(1.38,.82);
  gl_Position = projectionMatrix*vec4(point,1.);
  brush=position.xy;
  float fade = smoothstep(0.,.095,birth)*(1.-smoothstep(.30,1.,birth));
  float amount = wet * mistGain * range * fade * smoothstep(2.,24.,tyre.z);
  vec3 colour = mix(vec3(.32,.38,.43),vec3(.62,.66,.69),.54*seed.w+.39*fine);
  tint = vec4(colour,amount*(.073+.075*id + .093*fine));
}`
const mistFragment = `
varying vec2 brush;
varying vec4 tint;
void main() {
  float radius = max(0.,1.-dot(brush,brush));
  gl_FragColor=vec4(tint.rgb,tint.a*radius*radius*(.56+.44*radius));
}`

function quads(count) {
  const mesh = new T.InstancedBufferGeometry()
  const corner = new Float32Array(count*12)
  const triangles = new Uint16Array(count*6)
  for(let j=0;j<count;j++){
    const n=j*4
    corner.set([-1,-1,0, 1,-1,0, 1,1,0, -1,1,0],j*12)
    triangles.set([n,n+1,n+2, n,n+2,n+3],j*6)
  }
  mesh.setIndex(new T.BufferAttribute(triangles,1))
  mesh.setAttribute('position',new T.BufferAttribute(corner,3))
  mesh.instanceCount=0
  return mesh
}

export function createRain(scene) {
  let n = 0x994cf417
  function rnd() {
    n ^= n << 13; n ^= n >>> 17; n ^= n << 5
    return (n>>>0) / 4294967296
  }
  const maxDrops=10240, maxClouds=32, maxSpray=96
  const drops = quads(1)
  drops.setAttribute('seed',new T.InstancedBufferAttribute(Float32Array.from({length:maxDrops*4},rnd),4))
  const mist = quads(maxSpray)
  const seeds = new Float32Array(maxSpray*16)
  for(let i=0;i<maxSpray;i++){
    const v = [(i%2===0?-1:1)*(.001+rnd()*.999),rnd(),rnd(),rnd()]
    for(let j=0;j<4;j++)seeds.set(v,i*16+j*4)
  }
  mist.setAttribute('seed',new T.BufferAttribute(seeds,4))
  const basis = new T.InstancedBufferAttribute(new Float32Array(maxClouds*4),4).setUsage(T.DynamicDrawUsage)
  const tyre = new T.InstancedBufferAttribute(new Float32Array(maxClouds*4),4).setUsage(T.DynamicDrawUsage)
  mist.setAttribute('basis',basis)
  mist.setAttribute('tyre',tyre)
  const u = {clock:{value:0},intensity:{value:0},origin:{value:new T.Vector3()},relative:{value:new T.Vector3()},
    portal:{value:new T.Vector2()},wet:{value:0},compensation:{value:1},exposure:{value:.014},mistGain:{value:1}}
  function layer(name,geometry,vertexShader,fragmentShader,order) {
    const material = new T.ShaderMaterial({vertexShader,fragmentShader,uniforms:u,
      transparent:true,depthTest:true,depthWrite:false,blending:T.NormalBlending,toneMapped:false})
    const mesh = new T.Mesh(geometry,material)
    mesh.name=name
    mesh.layers.set(1)
    mesh.renderOrder=order
    mesh.frustumCulled=false
    mesh.visible=false
    scene.add(mesh)
    return mesh
  }
  const sheets=layer('Passing rain',drops,dropsVertex,dropsFragment,42)
  const cloud=layer('Rear tyre spray',mist,mistVertex,mistFragment,41)
  let chunk, entrance, exit
  return function updateRain(p,cars=[],quality='Auto',cover=0) {
    const rate=Math.min(1,Math.max(0,p.rain||0))
    const exposed=1-Math.min(1,Math.max(0,cover))
    sheets.visible=false
    cloud.visible=false
    if(rate<.005||exposed<.01)return
    const eco=quality==='Eco', ultra=quality==='Ultra'
    const center=road(p.s)
    const current=Math.floor(p.s/48)
    if(current!==chunk){
      chunk=current
      entrance=exit=chunk*48+200
      for(let i=chunk-2;i<=chunk+2;i++){
        const z=zone(i)
        if(z.kind==='tunnel'){
          entrance=(i-z.index)*48
          exit=entrance+z.span*48
          break
        }
      }
    }
    u.portal.value.set(p.s-exit,p.s-entrance)
    const cap=eco?4450:ultra?maxDrops:7550
    const amount=eco?40:ultra?maxSpray:72
    u.clock.value=p.time
    u.intensity.value=rate
    u.exposure.value=.014+.002*rate
    u.compensation.value=(.68+.41*rate)*(eco?1.25:ultra?.95:1.06)*exposed
    u.wet.value=rate*exposed
    u.mistGain.value=(maxSpray/amount)**.8
    // 714 m is a multiple of both depth periods. Keep arithmetic local even
    // after hours of play, and prevent sheets following a steering input.
    u.origin.value.set(-center-p.x,p.x,p.s%714)
    u.relative.value.set(-slope(p.s)*p.speed-(p.vx||0),0,p.speed)
    drops.instanceCount=Math.ceil(cap*(.20+.80*rate))
    sheets.visible=true
    let count=0
    for(const c of cars){
      if(!c.active||c.speed<2||count>=maxClouds)continue
      const z=p.s-c.s
      if(z< -94||z>78)continue
      const angle=Math.atan(slope(c.s))+(c.angle||0)
      const spec=c.spec
      const track=c.type===0 ? .732 : .704
      const axle=(spec?.wb??2.7)*.5+(c.type===0 ? -.106 : -.1635)
      basis.setXYZW(count,c.x+road(c.s)-center,z,Math.sin(angle),Math.cos(angle))
      tyre.setXYZW(count,track,axle,c.speed,((c.id??count)*.618034)%1)
      count++
    }
    mist.setDrawRange(0,amount*6)
    mist.instanceCount=count
    if(count){
      basis.needsUpdate=true
      tyre.needsUpdate=true
      cloud.visible=true
    }
  }
}
