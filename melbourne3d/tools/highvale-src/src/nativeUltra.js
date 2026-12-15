import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {MeshoptDecoder} from '../assets/traffic/originals/supra.meshopt.js'

// First value is metres per source unit. Wheel radii are measured from the
// donor's axle anchors, before adapting them to Highvale's contact patches.
const sizes={
  supra:    [.891,.3866,.3867],
  gtr:      [.957,.3763,.3763],
  skyline:  [.922,.3764,.3764],
  furai:    [.918,.3814,.3890],
  veneno:   [1,.3193,.3558],
  mclaren:  [1,.3479,.3524],
  velora:   [.95,.3424,.3955],
  raijin:   [1,.3745,.3745],
  tachyon:  [.855,.3763,.3816]
}
const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)

function roleOf(key,wheel){
  if(/livery|paint/.test(key))return 'paint'
  if(/glass/.test(key))return 'glass'
  if(key.includes('indicator'))return 'signal'
  if(key.endsWith('reverse'))return 'reverse'
  if(/lens|cover/.test(key))return 'lens'
  if(/headlight|optics_front/.test(key))return 'head'
  // "details" includes the grille, tires and cabin. It is not a tail light.
  if(/(?:^|_)tail(?:light)?$/.test(key))return 'tail'
  if(/brake/.test(key))return 'stop'
  if(/tire/.test(key)||wheel&&key==='details')return 'rubber'
  if(/disc|reflector/.test(key))return 'metal'
  if(/(?:^|_)(?:chrome|rim)$/.test(key))return 'chrome'
  return 'trim'
}

function mount(group,mesh,matrix,wheel=false,role=null){
  const mat=mesh.material.clone(),k=mat.name.toLowerCase()
  const part=new T.Mesh(mesh.geometry,mat)
  part.name=mesh.name
  part.userData.role=role??roleOf(k,wheel)
  part.userData.livery=k.includes('livery')
  part.userData.local=matrix.clone()
  if(k.includes('indicator'))part.userData.signal=k.endsWith('_left')?1:-1
  // These original optical maps are linear reflectance masks, not emissions.
  // Keep their UV details visible when the shared lamp controller turns on.
  if(k==='unity_optics_tail'||k==='unity_optics_brake'){
    mat.color.setRGB(.98,.025,.032)
    mat.emissive.setRGB(k==='unity_optics_tail'?4.8:3.5,.015,.028)
  }else if(k==='unity_optics_front'&&mat.map)mat.emissive.setRGB(2,2.2,2.4)
  else if(part.userData.role==='tail'&&mat.map)mat.emissive.setRGB(1.65,.008,.016)
  else if(part.userData.role==='head'&&mat.map)mat.emissive.setRGB(.86,.94,1)
  if(k.includes('caliper'))part.userData.caliper=true
  matrix.decompose(part.position,part.quaternion,part.scale)
  group.add(part)
  return part
}

// Split only triangle ownership. All original corners keep their UVs and normals.
function partition(geometry,local,test){
  const q=new T.Vector3(),point=new T.Vector3(),index=geometry.index.array
  const halves=[[],[]]
  for(let i=0;i<index.length;i+=3){
    q.set(0,0,0)
    for(let j=0;j<3;j++)q.add(point.fromBufferAttribute(geometry.attributes.position,index[i+j]))
    q.multiplyScalar(1/3).applyMatrix4(local)
    const target=halves[Number(test(q))]
    target.push(index[i],index[i+1],index[i+2])
  }
  return halves.map(ids=>{
    const g=new T.BufferGeometry()
    const vertices=Array.from(new Set(ids))
    const remap=new Map(vertices.map((id,i)=>[id,i]))
    for(const [key,source] of Object.entries(geometry.attributes)){
      const buffer=new Float32Array(vertices.length*source.itemSize)
      vertices.forEach((id,i)=>{
        for(let k=0;k<source.itemSize;k++)buffer[i*source.itemSize+k]=source.getComponent(id,k)
      })
      g.setAttribute(key,new T.BufferAttribute(buffer,source.itemSize))
    }
    g.setIndex(ids.map(id=>remap.get(id)))
    return g
  })
}

// The same dark material was assigned to windshields and lamp covers on four
// source cars. These cut planes fall in the gaps between their separate islands.
const lampCover={
  supra:p=>p.z< -1.55||p.z>1.93,
  skyline:p=>Math.abs(p.z)>1.85,
  furai:p=>p.z>1.8||p.z< -1.5&&Math.abs(p.x)>.32,
  veneno:p=>p.z>1.95||p.z< -1.52
}
function separateOptics(body,mesh,local,name){
  const k=mesh.material.name
  let test,roles
  if(k==='glass'&&lampCover[name]){
    test=lampCover[name];roles=['glass','lens']
  }else if(k==='unity_optics_indicator'){
    test=p=>p.x>0;roles=['signal','signal']
  }else if(k==='headlight'&&name==='furai'){
    test=p=>p.z>0;roles=['head','metal']
  }else return false
  const pieces=partition(mesh.geometry,local,test)
  for(const [i,geometry] of pieces.entries()){
    if(!geometry.index.count)continue
    const part=mount(body,{name:mesh.name,material:mesh.material,geometry},local,false,roles[i])
    if(roles[i]==='signal')part.userData.signal=i?1:-1
    if(roles[i]==='lens')part.material.opacity=.14
    if(roles[i]==='metal')part.material.emissive.setScalar(0)
  }
  return true
}

// Rebase a centered source mesh to chassis height. The shared clearcoat shader
// uses the distance from its model origin to darken the sill near the ground.
function rebasePaint(mesh,local){
  const g=mesh.geometry,pos=g.attributes.position,p=new T.Vector3()
  const offset=new T.Vector3().setFromMatrixPosition(local)
  const delta=offset.clone().applyMatrix3(new T.Matrix3().setFromMatrix4(local).invert())
  const buffer=new Float32Array(3*pos.count)
  for(let i=0;i<pos.count;i++)p.fromBufferAttribute(pos,i).add(delta).toArray(buffer,3*i)
  g.setAttribute('position',new T.BufferAttribute(buffer,3))
  g.boundingBox=null;g.boundingSphere=null
  local.setPosition(0,0,0)
}

function assemble(scene,spec){
  const [scale,front,rear]=sizes[spec.name]
  const body=new T.Group(),wheels=Array.from({length:4},()=>new T.Group()),brakes=[]
  const transform=new T.Matrix4().makeScale(-scale,scale,-scale)
  if(spec.name==='furai')transform.setPosition(0,0,.043)
  scene.updateMatrixWorld(true)
  const mounts=new Map()
  scene.traverse(node=>{
    if(!/^(front_left|front_right|rear_left|rear_right|Wheel_[FR][LR])$/.test(node.name))return
    const origin=node.getWorldPosition(new T.Vector3())
    const axle=origin.z<0?1:0
    const slot=2*axle+(origin.x<0?1:0)
    const radius=spec.radius[axle]/(axle?rear:front)
    const centre=new T.Matrix4().makeTranslation(-origin.x,-origin.y,-origin.z)
    const frame=new T.Matrix4().makeScale(-scale,radius,-radius).multiply(centre)
    mounts.set(node,{frame,group:wheels[slot],slot})
  })
  scene.traverse(mesh=>{
    if(!mesh.isMesh)return
    let node=mesh.parent
    while(node&&!mounts.has(node))node=node.parent
    const wheel=mounts.get(node)
    const local=(wheel?.frame??transform).clone().multiply(mesh.matrixWorld)
    if(!wheel&&separateOptics(body,mesh,local,spec.name))return
    if(wheel&&mesh.material.name.includes('caliper')){
      brakes[wheel.slot]??=new T.Group()
      mount(brakes[wheel.slot],mesh,local,true)
      return
    }
    // A disconnected Supra interior island was exported under a wheel.
    if(spec.name==='supra'&&node?.name==='front_left'&&mesh.material.name==='details'){
      const [spin,fixed]=partition(mesh.geometry,local,q=>Math.abs(q.x)>.23||q.y*q.y+q.z*q.z>.185)
      mount(body,{...mesh,geometry:fixed},transform.clone().multiply(mesh.matrixWorld))
      mount(wheel.group,{...mesh,geometry:spin},local,true)
      return
    }
    if(!wheel&&roleOf(mesh.material.name,false)==='paint'&&local.elements[13]>.1)rebasePaint(mesh,local)
    const part=mount(wheel?.group??body,mesh,local,!!wheel)
    if(part.userData.role==='paint'&&!part.userData.livery)part.material.color.setHex(spec.paint)
  })
  if(!body.children.length||wheels.some(w=>!w.children.length))throw Error('Incomplete vehicle rig '+spec.name)
  return {body,wheels,brakes}
}

export async function loadUltra(spec){
  if(!Object.hasOwn(sizes,spec.name))throw Error('Unknown UltraDrive model '+spec.name)
  const url=new URL('../assets/traffic/originals/'+spec.name+'.glb',import.meta.url)
  const {scene}=await loader.loadAsync(url.href)
  return assemble(scene,spec)
}
