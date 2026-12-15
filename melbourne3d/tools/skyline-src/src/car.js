import * as T from 'three'
import {rackAngle,follow,clamp} from './drive.js'
import {createExhaust} from './exhaust.js'
import {createVapour} from './vapour.js'

const vertexShader=`
varying vec2 st;
varying vec3 wp,wn,localP;
void main(){
  st=uv;localP=position;
  wp=(modelMatrix*vec4(position,1.)).xyz;
  wn=mat3(modelMatrix)*normal;
  gl_Position=projectionMatrix*viewMatrix*vec4(wp,1.);
}`

const fragmentShader=`
varying vec2 st;
varying vec3 wp,wn,localP;
uniform float enabled,day,kind,progress,brake,heat,rough,coat,origin;
uniform vec3 pigment;
uniform sampler2D label;
uniform samplerCube localSky;
float sat(float x){return clamp(x,0.,1.);}
void main(){
  vec3 n=normalize(wn);
  vec3 eye=normalize(cameraPosition-wp);
  if(dot(eye,n)<0.)n=-n;
  vec3 ray=reflect(-eye,n);
  vec3 base=pigment;
  #ifdef MAPPED
    vec4 map=texture2D(label,st);
    if(map.a<.11)discard;
    base*=map.rgb;
  #endif
  float grazing=pow(1.-sat(dot(eye,n)),4.);
  float gloss=coat+(1.-coat)*grazing;
  float ao=.45+.55*smoothstep(.02,.72,wp.y);
  float z=mod(progress,32.)-16.;
  vec3 lit=vec3(.19,.15,.135)+vec3(.67,.505,.362)*(.5+.5*n.y);
  float beam=0.;
  for(int i=0;i<2;++i){
    float x=i==1?6.5:-6.5;
    for(int k=-1;k<=1;k++){
      vec3 l=vec3(x-origin,8.16,z+32.*float(k))-wp;
      float atten=(1.-smoothstep(25.,47.9,abs(z+32.*float(k))))/(1.+.005*dot(l,l));l=normalize(l);
      lit+=vec3(2.3,1.74,1.18)*sat(dot(n,l))*atten;
      float f=sat(dot(ray,l));
      beam+=(8.*pow(f,mix(1100.,39.,rough))+1.21*pow(f,48.))*atten;
    }
  }
  vec3 env=textureLod(localSky,ray,rough*4.6).rgb;
  env*=mix(.32,1.45,smoothstep(.032,.375,max(env.r,max(env.g,env.b))));
  // The low lobe gathers the soft bloom of luminous architecture under the lacquer.
  if(coat>.24)env+=textureLod(localSky,ray,2.8).rgb*.095;
  lit=mix(lit,vec3(1.9,2.1,2.22),day);
  vec3 rgb=(base*lit*(1.-.46*gloss)+env*gloss+vec3(1.,.845,.66)*beam*gloss*(1.-rough))*ao;
  if(kind==14.||kind==13.){
    rgb*=vec3(.89,.998,1.07);
    gl_FragColor=vec4(rgb,(wp.z>1.95?.138:.78)+.18*grazing);
    return;
  }
  if(kind==27.)rgb=vec3(.14,.001,.002)+enabled*vec3(1.,.004,.011)*(2.65+4.2*brake+.83*sat(n.z))+.12*env;
  if(kind==34.)rgb=vec3(.18)+enabled*vec3(4.,4.2,4.9);
  if(kind==29.)rgb+=vec3(1.,.107,.009)*heat*2.5;
  if(kind==9.&&wp.z< -1.95)rgb+=enabled*base*2.;
  if(kind==25.)rgb+=.23*base;
  gl_FragColor=vec4(rgb,1.);
}`
const params={
  10:[.006,.006,.007,.74,.009],2:[.14,.13,.12,.21,.27],
  14:[.004,.009,.012,.73,.019],13:[.002,.004,.005,.117,.074],
  7:[.32,.34,.39,.043,.67],8:[.034,.028,.024,.028,.71],1:[.026,.027,.028,.05,.69],
  16:[.34,.023,.002,.37,.20],17:[.024,.014,.008,.093,.44],19:[.32,.32,.33,.29,.16],
  21:[.156,.147,.14,.49,.17],22:[.019,.022,.024,.16,.52],23:[.064,.064,.066,.2,.3],
  24:[.018,.017,.017,.112,.44],26:[.006,.008,.009,.18,.37],27:[1,.003,.008,.18,.13],
  28:[.73,.715,.692,.48,.137],29:[.23,.217,.2,.26,.39],30:[.24,.215,.201,.51,.22],
  31:[.129,.006,.002,.28,.201],32:[.246,.225,.187,.49,.14],33:[.48,.48,.49,.034,.69]
}
async function load(url,binary=false){
  const r=await fetch('assets/mustang/'+url)
  if(!r.ok)throw Error('Missing car file '+url)
  return binary?r.arrayBuffer():r.json()
}

export async function createMustang(scene){
  const [layout,buffer]=await Promise.all([load('model.json'),load('model.bin',true)])
  const root=new T.Group(),body=new T.Group(),wheels=[]
  root.name='Ford Mustang GT-R';root.add(body);scene.add(root)
  const u={enabled:{value:0},day:{value:0},localSky:{value:null},brake:{value:0},heat:{value:0},progress:{value:0},origin:{value:0}}
  // Cambered wheel centres and local spin axes measured from the four tyres.
  for(let i=0;i<4;i++){
    const front=i%2===0,sign=i<2?1:-1
    const pivot=new T.Group(),spin=new T.Group(),axis=new T.Vector3(1,sign*(front?.0539:.0524),0).normalize()
    pivot.position.set(sign*(front?.891:.919),front?.318:.317,front?-1.43642:1.28396)
    pivot.add(spin);root.add(pivot)
    wheels.push({pivot,axis,spin,front,sign})
  }
  let offset=0
  const mats=new Map()
  const create=async(id,tex)=>{
    const [r,g,b,coat,rough]=params[id]||[.73,.73,.73,.118,.271]
    let label
    if(tex){
      label=await new T.TextureLoader().loadAsync('assets/mustang/'+id+'.png')
      label.colorSpace=T.SRGBColorSpace;label.flipY=false;label.wrapT=label.wrapS=T.RepeatWrapping;label.anisotropy=8
    }
    const glass=id===13||id===14
    return new T.ShaderMaterial({uniforms:{...u,label:{value:label},pigment:{value:new T.Vector3(r,g,b)},
      coat:{value:coat},rough:{value:rough},kind:{value:id}},vertexShader,fragmentShader,
      defines:tex?{MAPPED:1}:{},side:T.DoubleSide,transparent:glass,depthWrite:!glass,forceSinglePass:true})
  }
  for(const {id,tex} of layout)if(!mats.has(id))mats.set(id,create(id,tex))
  for(const {id,wheel,nv,ni} of layout){
    const data=new T.InterleavedBuffer(new Float32Array(buffer,offset,nv*8),8)
    offset+=nv*32
    const g=new T.BufferGeometry()
    for(const [name,len,start] of [['position',3,0],['normal',3,3],['uv',2,6]])
      g.setAttribute(name,new T.InterleavedBufferAttribute(data,len,start))
    g.setIndex(new T.BufferAttribute(new Uint32Array(buffer,offset,ni),1));offset+=ni*4
    const mesh=new T.Mesh(g,await mats.get(id))
    mesh.name='GT-R '+id+' / '+wheel
    if(wheel){
      const w=wheels[wheel-1]
      mesh.position.copy(w.pivot.position).negate();w.spin.add(mesh)
    }else body.add(mesh)
    g.computeBoundingSphere()
  }
  const jets=createExhaust(body),vapour=createVapour(body)
  let rotation=0,temp=0
  function update(p,dt,home){
    u.enabled.value=p.lights?1:0;u.day.value=p.day||0;u.progress.value=p.s%3072;u.origin.value=p.x
    u.brake.value=Math.max(p.brake,p.hand)
    temp=follow(temp,clamp((p.speed-6)/18)*Math.max(clamp((p.brake-.72)*4),p.hand,p.hand*p.slip),u.brake.value>.7?1.75:.91,dt)
    u.heat.value=clamp((temp-.22)*1.29)
    rotation=(rotation-p.speed*dt/.317)%(2*Math.PI)
    const steering=rackAngle(p)
    for(const w of wheels){
      w.spin.quaternion.setFromAxisAngle(w.axis,rotation)
      if(w.front)w.pivot.rotation.y=-steering*(1+.17*w.sign*steering)
    }
    body.rotation.x=follow(body.rotation.x,.00068*p.accel-.018*p.impact,14,dt)
    body.rotation.z=follow(body.rotation.z,.0012*p.lateralAcc,9,dt)
    body.position.y=p.impact*.019
    jets(p,home||p.engineOff);vapour(p,home||p.engineOff)
  }
  return {root,localSky:u.localSky,update}
}



