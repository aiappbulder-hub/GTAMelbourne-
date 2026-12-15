import * as T from 'three'
import {rand} from './atlas.js'

// Mountain distances still use rooted tree meshes. The inner tier keeps the
// same whorls as the full tree, dropping only the folds and small side shoots.
function build(){
  const position=[],normal=[],uv=[],color=[],indices=[]
  function point(x,y,z,nx,ny,nz,u,v,r,g,b) {
    const norm=1/Math.max(.0001,Math.hypot(nx,ny,nz))
    normal.push(nx*norm,ny*norm,nz*norm);uv.push(u,v);color.push(r,g,b)
    position.push(x,y,z)
    return position.length/3-1
  }
  function finish(){
    const g=new T.BufferGeometry()
    for(const [name,data,size] of [['position',position,3],['normal',normal,3],['color',color,3],['uv',uv,2]]){
      g.setAttribute(name,new T.Float32BufferAttribute(data,size))
    }
    g.setIndex(indices)
    return g
  }
  return {point,indices,finish}
}
function stem(b,h,r,cap,reach){
  const tip=b.point(0,h*reach,0,0,1,0,-1,0,.05,.039,.026)
  for(let i=0;i<3;i++){
    const theta=i*2.094395
    const x=Math.cos(theta),z=Math.sin(theta)
    b.point(x*r,-cap,z*r,x,.04,z,-1,0,.108,.085,.061)
    b.indices.push(tip,tip+i+1,tip+1+(i+1)%3)
  }
}
export function sapling(crown,spec,id){
  const b=build()
  stem(b,spec.h,spec.r*1.14,1.9,.86)
  const a=crown.attributes
  const r=rand(3834+id*7)
  const cuts=id===5?[0,2,3,5]:[0,1,4,5]
  const conifer=id<5, rate=conifer?.323:id===5?1:.53
  const last=a.position.count-(conifer?78:0)
  let next=r()
  for(let i=0;i<a.position.count;i+=6){
    next+=rate
    if(i<last&&next<1)continue
    next-=Math.floor(next)
    const spread=conifer?1.39:id===5?1.05:1.19
    let start
    for(let j=0;j<4;j++){
      const source=i+cuts[j],other=i+cuts[j^1]
      const move=(spread-1)*.5
      const x=a.position.getX(source),y=a.position.getY(source),z=a.position.getZ(source)
      const brightness=conifer?1.09:1.03
      const n=b.point(x+(x-a.position.getX(other))*move,
        y+(y-a.position.getY(other))*move,z+(z-a.position.getZ(other))*move,
        a.normal.getX(source),a.normal.getY(source),a.normal.getZ(source),
        a.uv.getX(source),a.uv.getY(source),
        a.color.getX(source)*brightness,a.color.getY(source)*brightness,a.color.getZ(source)*brightness)
      if(j===0)start=n
    }
    b.indices.push(start,start+1,start+2,start+2,start+1,start+3)
  }
  return b.finish()
}

// A conifer needs staggered, overlapping whorls in silhouette. Arranging
// long upright sprays against the outside of the crown made a solid cone.
// Keep the same 13 shoots, but grow them out from the stem at uneven pitch.
function ridgeFir(){
  const b=build(),r=rand(15091)
  stem(b,1,.101,.36,.97)
  for(let i=0;i<13;i++){
    const t=i/12,angle=i*2.39996+.48*r()
    const c=Math.cos(angle),s=Math.sin(angle)
    const span=(1.04-.31*t-.55*t*t)*(.91+.24*r())
    const base=.225+.613*t+.018*(r()-.5)
    const axis=i===12,tilt=.034+.024*r()
    const height=axis?1.012-base:.212-.076*t+.032*(r()-.5)
    const warmth=.69+.36*r()+.21*t
    const tile=Math.floor(r()*4),start=i*4+4
    for(const tip of [0,1])for(const sign of [-1,1]){
      // The inner edge straddles the bole and the tip reaches out over
      // the previous whorl. V follows the midrib of the source branch.
      const reach=span*(tip?(axis?.29:1.04):-.25)
      const lateral=sign*span*(tip?.87:1.01)*(.83+.24*r())
      const x=c*reach-s*lateral,z=s*reach+c*lateral
      const y=base+height*tip+(axis?0:sign*tilt*(.96-.55*t)+.036*(r()-.5))
      const u=(tile%2)*.5+.25+sign*.241,v=Math.floor(tile/2)*.5+.009+tip*.482
      const k=warmth*(tip?1.12:.56)
      b.point(x,y,z,x,tip?.86:.41,z,u,v,k*.405,k*.522,k*.49)
    }
    b.indices.push(start,start+1,start+2,start+2,start+1,start+3)
  }
  return b.finish()
}

export function ridgeModel(broad){
  if(!broad)return ridgeFir()
  const b=build(),r=rand(72316)
  stem(b,1,.075,.12,.92)
  const arms=11
  for(let i=0;i<arms;i++){
    const t=i/(arms-1),azimuth=i*2.39996+.45*r()
    const c=Math.cos(azimuth),s=Math.sin(azimuth)
    const span=(.95-.33*t)*(.83+.37*r())
    const width=.87*span
    const base=.25+.43*t
    const height=.5-.13*t
    const variation=.78+.4*r()+t*.22
    const tint=[.64,.71,.68]
    const tile=Math.floor(4*r())
    let start
    for(const end of [0,1]){
      for(const sign of [-1,1]){
        const side=width*sign*(end?.83:.76)
        const depth=end?.7:-.07
        const reach=span*(depth+r()*.52-.26)
        const x=c*reach-s*side,z=s*reach+c*side
        const y=base+height*end+.089*(r()-.5)
        const k=variation*(end?1.17:.56)
        const u=.5*(tile%2)+.25+sign*.227,v=.5*Math.floor(tile/2)+.014+.476*end
        const vertex=b.point(x,y,z,x,end?.91:.28,z,u,v,k*tint[0],k*tint[1],k*tint[2])
        if(sign<0&&!end)start=vertex
      }
    }
    b.indices.push(start,start+1,start+2,start+2,start+1,start+3)
  }
  return b.finish()
}
