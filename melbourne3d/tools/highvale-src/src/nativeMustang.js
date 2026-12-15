import * as T from 'three'

// Skyline Run's original GT-R geometry is already in metres with the nose at -Z.
// The normal maps and full-size plate come from the matching source GLB.
const base='assets/traffic/originals/mustang/'
const normalIds={0:1,4:6,5:8,6:10,7:12,8:13,15:17,18:1,33:25}
const roles={
  0:'chrome',1:'trim',2:'metal',4:'trim',5:'trim',6:'trim',7:'trim',8:'trim',
  9:'metal',10:'paint',11:'trim',12:'trim',13:'glass',14:'glass',15:'trim',
  16:'metal',17:'trim',18:'chrome',19:'trim',21:'metal',22:'trim',23:'metal',
  24:'trim',25:'metal',26:'trim',27:'tail',28:'chrome',29:'metal',30:'metal',
  31:'metal',32:'chrome',33:'rubber',34:'head'
}
const pigments={
  1:0x222326,8:0x383331,11:0x67b202,13:0x243540,14:0x273943,16:0xbe1806,
  17:0x30271c,21:0x77716e,22:0x25272a,23:0x4b4b4d,24:0x242323,26:0x202221,
  27:0xb4040a,30:0x756d69,31:0xe20c03,32:0x89837b,34:0xe1eafa
}

async function source(file,format){
  const response=await fetch(base+file)
  if(!response.ok)throw Error('Mustang GT-R: missing '+file)
  return response[format]()
}

async function textures(layout){
  const loader=new T.TextureLoader(),files=new Set()
  for(const {id,tex} of layout){
    if(tex)files.add(String(id))
    if(normalIds[id])files.add('n'+normalIds[id])
  }
  const maps=new Map()
  await Promise.all([...files].map(async file=>{
    const map=await loader.loadAsync(base+file+'.png')
    if(!file.startsWith('n'))map.colorSpace=T.SRGBColorSpace
    map.flipY=false
    map.wrapS=map.wrapT=T.RepeatWrapping
    map.anisotropy=8
    maps.set(file,map)
  }))
  return maps
}

function finish(id,role,spec,maps){
  const transparent=role==='glass'||role==='lens'
  const map=maps.get(String(id))||null
  const normalMap=maps.get('n'+normalIds[id])||null
  const metalness={paint:.38,chrome:.83,metal:.58,trim:.04}[role]??.015
  const roughness={paint:.21,chrome:.14,metal:.28,trim:.57,rubber:.79,glass:.076,lens:.11}[role]??.17
  const m=new T.MeshStandardMaterial({
    color:id===10?spec.paint:role==='lens'?0xcce5fa:pigments[id]??0xffffff,
    map,normalMap,side:T.DoubleSide,metalness,roughness,
    transparent,depthWrite:!transparent,forceSinglePass:true,
    opacity:role==='lens'?.11:role==='glass'?(id===13?.11:.32):1,
    alphaTest:map?.11:0
  })
  m.name=id===29?'GT-R rotor':'GT-R '+role+' '+id
  m.userData.role=role
  return m
}

// Window and lamp covers share two original materials. Split only their
// triangles, leaving the vertices, normals and UVs of both shells unaltered.
function sections(g,id){
  if(id!==13&&id!==14&&id!==27)return [[roles[id],g]]
  const a=[],b=[],p=g.attributes.position,indices=g.index.array
  for(let i=0;i<indices.length;i+=3){
    const x=indices[i],y=indices[i+1],z=indices[i+2]
    const other=id===27?p.getY(x)+p.getY(y)+p.getY(z)<1.2:
      Math.abs(p.getZ(x)+p.getZ(y)+p.getZ(z))>5.1
    const target=other?b:a
    target.push(x,y,z)
  }
  const second=new T.BufferGeometry()
  for(const [name,attr] of Object.entries(g.attributes))second.setAttribute(name,attr)
  g.setIndex(a)
  second.setIndex(b)
  return [[roles[id],g],[id===27?'stop':'lens',second]]
}

function centerWheel(g,wheel,spec){
  // The original order is FR, RR, FL, RL. Remove the baked camber before
  // rotation about X so each rim stays centred on the axle at every speed.
  const axle=(wheel-1)%2,sign=wheel<=2?1:-1
  g.translate(-sign*spec.track[axle],-spec.radius[axle],-spec.z[axle])
  g.rotateZ(-Math.atan(sign*(axle?.0524:.0539)))
  const scale=spec.radius[axle]/.31544
  g.scale(1,scale,scale)
  return axle*2+(sign>0?1:0)
}

export async function loadMustang(spec){
  const model=source('model.json','json')
  const [layout,buffer,maps]=await Promise.all([model,source('model.bin','arrayBuffer'),model.then(textures)])
  const body=new T.Group(),wheels=Array.from({length:4},()=>new T.Group())
  body.name='Ford Mustang GT-R'
  const materials=new Map()
  let offset=0
  for(const {id,wheel,nv,ni} of layout){
    const data=new T.InterleavedBuffer(new Float32Array(buffer,offset,nv*8),8)
    offset+=nv*32
    const g=new T.BufferGeometry()
    for(const [name,size,start] of [['position',3,0],['normal',3,3],['uv',2,6]])
      g.setAttribute(name,new T.InterleavedBufferAttribute(data,size,start))
    g.setIndex(new T.BufferAttribute(new Uint32Array(buffer,offset,ni),1))
    offset+=ni*4
    const parent=wheel?wheels[centerWheel(g,wheel,spec)]:body
    for(const [role,part] of sections(g,id)){
      const key=id+'-'+role
      if(!materials.has(key))materials.set(key,finish(id,role,spec,maps))
      const mesh=new T.Mesh(part,materials.get(key))
      mesh.name='GT-R '+key+' / '+wheel
      mesh.userData.role=role
      mesh.castShadow=!mesh.material.transparent
      mesh.receiveShadow=true
      parent.add(mesh)
    }
  }
  if(offset!==buffer.byteLength)throw Error('Mustang GT-R: invalid mesh table')
  return {body,wheels}
}
