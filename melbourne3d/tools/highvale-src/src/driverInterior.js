import * as T from 'three'

// Driver eye in chassis metres. Keep right-hand drive where the factory
// column sits on the right. The M8 already owns a separate animated cabin.
const seats={
  altezza:[-.38,1.16,.16],mpv:[-.38,1.46,-.32],suv:[-.39,1.55,-.19],
  delivery:[-.54,2.13,-2.51],centenario:[-.356,.989,.248],katana:[-.34,.85,.27],
  turbo:[-.358,1.058,.072],escalade:[-.455,1.61,-.1],rosso:[-.325,.93,.073],
  supra:[.346,1.087,.241],gtr:[.333,1.162,.077],skyline:[-.365,1.171,.136],
  furai:[-.055,.844,-.18],veneno:[.401,.973,.017],mustang:[-.369,1.046,.176],
  mclaren:[-.344,1.02,.309],velora:[-.33,.985,.138],raijin:[-.387,1.178,.24],tachyon:[-.344,.86,.32]
}
const classic=[-.34,1.163,.106]

// Steering axis [height, longitudinal coordinate, rake], display [height,
// longitudinal coordinate, width]. Triangle intervals in the source wheel
// islands leave the column, stalks and instrument binnacle fixed in place.
const columns={
  centenario:[.748,-.139,.24,.769,-.382,.28],
  escalade:[1.3335,-.626,.34,1.373,-.84,.36],
  turbo:[.738,-.333,.27,.75,-.509,.258,[
    [null,4796,5700,19710,20204,22598,22998]
  ]],
  rosso:[.681,-.343,.23,.717,-.593,.267,[
    ['Material_7'],['Material_13'],['Material_18']
  ]],
  supra:[.835,-.179,.3,.848,-.388,.272,[['mesh_1',0,3781]]],
  gtr:[.886,-.337,.24,.903,-.563,.302,[['mesh_0',13728,15473]]],
  skyline:[.895,-.268,.25,.91,-.47,.3,[['mesh_0_1',76651,79541]]],
  veneno:[.73,-.413,.25,.785,-.638,.31,[['mesh_0_1',121091,126014],['mesh_0_5',2620,2755]]],
  mustang:[.761,-.226,.29,.788,-.429,.304,[
    ['GT-R 7-trim / 0',13504,14297],['GT-R 0-chrome / 0',171,237],['GT-R 2-metal / 0',11502,11627]
  ]]
}

function splitGeometry(mesh,test){
  const g=mesh.geometry,indices=g.index.array,parts=[new T.BufferGeometry(),new T.BufferGeometry()]
  const buffers=[[],[]],groups=g.groups.length?g.groups:[{start:0,count:indices.length}]
  for(const {start,count,materialIndex} of groups){
    const first=buffers.map(b=>b.length)
    for(let i=start;i<start+count;i+=3){
      const out=buffers[test(i/3,indices[i],indices[i+1],indices[i+2])?1:0]
      out.push(indices[i],indices[i+1],indices[i+2])
    }
    if(g.groups.length)parts.forEach((p,k)=>{
      if(buffers[k].length>first[k])p.addGroup(first[k],buffers[k].length-first[k],materialIndex)
    })
  }
  parts.forEach((p,i)=>{
    for(const [k,a] of Object.entries(g.attributes))p.setAttribute(k,a)
    p.setIndex(buffers[i])
  })
  return parts
}

function column(parent,x,y,z,angle){
  const axis=new T.Group(),spin=new T.Group(),offset=new T.Group()
  axis.position.set(x,y,z);axis.rotation.x=-angle
  offset.rotation.x=angle
  parent.add(axis);axis.add(spin);spin.add(offset)
  spin.name='Driver steering axis'
  return {spin,offset}
}

function factoryWheel(body,x,data){
  const [y,z,angle,,,,ranges]=data
  const {spin,offset}=column(body,x,y,z,angle)
  body.updateMatrixWorld(true)
  if(!ranges){
    const yoke=body.getObjectByName('Yoke')
    offset.attach(yoke)
    return spin
  }
  for(const [name,...cut] of ranges){
    const mesh=name?body.getObjectByName(name):body.children[0]
    if(!mesh?.geometry?.index)continue
    const pos=mesh.geometry.attributes.position,v=new T.Vector3()
    const select=(n,a,b,c)=>{
      if(cut.length){
        for(let j=0;j<cut.length;j+=2)if(n>=cut[j]&&n<cut[j+1])return true
        return false
      }
      // The Ferrari rim is interleaved with the seat and console islands.
      v.set(pos.getX(a)+pos.getX(b)+pos.getX(c),pos.getY(a)+pos.getY(b)+pos.getY(c),
        pos.getZ(a)+pos.getZ(b)+pos.getZ(c)).multiplyScalar(1/3).applyMatrix4(mesh.matrixWorld)
      return Math.abs(v.x-x)<.18&&Math.abs(v.y-y)<.166&&Math.abs(v.z-z+(v.y-y)*.24)<.085
    }
    const [fixed,rim]=splitGeometry(mesh,select)
    if(!rim.index.count)continue
    mesh.geometry=fixed
    const part=new T.Mesh(rim,mesh.material)
    part.applyMatrix4(mesh.matrixWorld)
    part.position.sub(offset.getWorldPosition(v))
    part.receiveShadow=true
    offset.add(part)
  }
  return spin
}

// Classic models have an opaque texture atlas over one continuous shell.
// Remove only the tall pane faces in first person. Leave posts and roof.
function windows(body,spec){
  const switches=[]
  if(spec.map){
    const g=body.geometry,p=g.attributes.position
    const [open]=splitGeometry(body,(_,a,b,c)=>{
      const lo=Math.min(p.getY(a),p.getY(b),p.getY(c)),hi=Math.max(p.getY(a),p.getY(b),p.getY(c))
      return lo>.83&&hi-lo>.28&&hi>1.18
    })
    switches.push(inside=>{body.geometry=inside?open:g})
  }
  body.traverse(o=>{
    if(!o.isMesh)return
    if(o.material?.userData?.role==='glass')switches.push(inside=>{o.visible=!inside})
    if(Array.isArray(o.material)&&o.geometry.groups.some(g=>g.materialIndex===2)){
      const original=o.material,open=original.slice()
      open[2]=new T.MeshBasicMaterial({visible:false})
      switches.push(inside=>{o.material=inside?open:original})
    }
  })
  return inside=>{for(const set of switches)set(inside)}
}

// One complete cockpit insert for cars delivered as exterior shells.
// It only draws on the driver's car, anchored to the actual steering side.
function touringCockpit(parent){
  const dash=new T.Group()
  parent.add(dash);dash.name='Touring cockpit'
  const matte=(color,roughness=.57,metalness=.03)=>new T.MeshStandardMaterial({color,roughness,metalness})
  const soft=matte(0x20242a),black=matte(0x090a0d,.81),alloy=matte(0x939ba1,.32,.78)
  const band=matte(0xb18a52,.35,.28)
  const box=new T.BoxGeometry()
  function part(p,g,m,x,y,z){
    const item=new T.Mesh(g,m)
    item.position.set(x,y,z);item.receiveShadow=true
    p.add(item);return item
  }
  function bar(p,m,x,y,z,w,h,d){
    const item=part(p,box,m,x,y,z)
    item.scale.set(w,h,d);return item
  }
  const fascia=new T.Group()
  dash.add(fascia)
  bar(fascia,soft,0,-.426,-.775,1.82,.35,.54)
  bar(fascia,black,0,-.385,-.491,1.82,.128,.048)
  bar(fascia,alloy,0,-.321,-.464,1.82,.007,.011)
  bar(fascia,band,0,-.331,-.463,1.82,.007,.011)
  const lip=part(fascia,new T.CylinderGeometry(.059,.059,1.824,18),soft,0,-.309,-.52)
  lip.rotation.z=Math.PI/2
  for(const s of [-1,1]){
    bar(fascia,soft,.851*s,-.48,-.128,.14,.43,1.01)
    bar(fascia,black,.798*s,-.258,-.116,.056,.029,.985)
    bar(fascia,alloy,.774*s,-.289,-.108,.018,.009,.968)
    for(const u of [.128,.666]){
      bar(fascia,alloy,u*s,-.388,-.464,.184,.083,.015)
      bar(fascia,black,u*s,-.388,-.454,.176,.074,.012)
      for(let i=-2;i<=2;i++)bar(fascia,soft,u*s,-.388+.013*i,-.446,.168,.006,.012)
    }
  }
  const {spin}=column(dash,0,-.293,-.426,.285)
  const leather=new T.TorusGeometry(.166,.019,14,70)
  part(spin,leather,soft,0,0,0)
  part(spin,new T.TorusGeometry(.166,.0196,14,4,.108),band,0,0,0).rotation.z=1.517
  for(const s of [-1,1]){
    bar(spin,alloy,s*.106,-.018,0,.112,.055,.02).rotation.z=s*.14
    bar(spin,black,s*.106,-.013,.009,.081,.043,.014).rotation.z=s*.14
    for(let i=-1;i<=1;i++)bar(spin,soft,s*.106+i*.023,-.013,.018,.018,.021,.004)
    bar(spin,alloy,s*.027,-.094,-.004,.022,.134,.019).rotation.z=.28*s
    bar(dash,alloy,s*.119,-.28,-.476,.03,.133,.016).rotation.z=s*.116
  }
  const face=(r,d,z,m)=>{part(spin,new T.CylinderGeometry(r,r+.004,d,32),m,0,0,z).rotation.x=Math.PI/2}
  face(.07,.06,0,soft);face(.031,.006,.031,alloy);face(.027,.006,.035,black)
  for(const s of [-1,1])bar(spin,alloy,.012*s,0,.039,.005,.025,.002).rotation.z=.4*s
  return {dash,spin,fit(spec,x){
    fascia.position.x=-x
    fascia.scale.x=spec.w*.476
    band.color.setHex(spec.map?0x98714e:spec.paint).lerp(alloy.color,.18)
  }}
}

export function driverInterior(shell,models,native,display){
  const insert=new T.Group()
  insert.name='Driver instruments'
  insert.visible=false
  shell.add(insert)
  const tour=touringCockpit(insert)
  const screen=new T.Mesh(new T.PlaneGeometry(1,1),new T.MeshBasicMaterial({map:display.map,toneMapped:false}))
  const bezel=new T.Mesh(new T.BoxGeometry(1,1,1),new T.MeshStandardMaterial({color:0x11141a,roughness:.51}))
  bezel.add(screen);insert.add(bezel)
  bezel.rotation.x=-.232
  screen.position.z=.509;screen.scale.set(.94,.86,1)
  const cabins=new Map()
  let open,spin
  function select(spec,id,eye){
    if(open)open(false)
    const [x,y,z]=seats[spec.name]||classic
    eye.set(x,y,z)
    const data=columns[spec.name]
    const body=native[id]?.body||models[id]
    if(!cabins.has(body)){
      const wheel=data?factoryWheel(body,x,data):tour.spin
      cabins.set(body,{wheel,glass:windows(body,spec)})
    }
    const cabin=cabins.get(body)
    spin=cabin.wheel;open=cabin.glass
    tour.dash.visible=!data
    tour.dash.position.copy(eye);tour.fit(spec,x)
    const [dy,dz,w]=data?data.slice(3):[y-.247,z-.545,.292]
    bezel.position.set(x,dy,dz-.019)
    bezel.scale.set(w,w*.363,.04)
    insert.visible=false
  }
  function update(state){
    const active=!!state.inside
    if(insert.visible!==active){insert.visible=active;open(active)}
    spin.rotation.z=(state.steer||0)*13.3
    if(active)display.refresh(state)
  }
  return {select,update}
}

