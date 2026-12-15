import {depots,clamp} from './atlas.js'

// The map and the guidance line share the exact road splines and driveway.
// Join actual crossings, not points that just happen to be near each other.
export function roadNetwork(world){
 const [,x,z]=depots[0]
 const roads=[...world.roads,{kind:'driveway',pts:[[0,z],[x,z],[56,z]]}]
 const flat=[],long=[]
 const lines=roads.map(({pts})=>pts.map(([x,z])=>[x,z]))
 for(const line of lines)(line[0][1]===line.at(-1)[1]?flat:long).push(line)
 for(const row of flat){
   const z=row[0][1],lo=row[0][0],hi=row.at(-1)[0]
   for(const col of long){
     const i=col.findIndex(p=>p[1]>=z)
     if(i<0||(!i&&col[i][1]>z))continue
     const [x1,z1]=col[i],[x0,z0]=col[Math.max(0,i-1)]
     const x=z===z1?x1:x0+(x1-x0)*(z-z0)/(z1-z0)
     if(x<lo||x>hi)continue
     if(z!==z1)col.splice(i,0,[x,z])
     row.push([x,z])
   }
   row.sort((a,b)=>a[0]-b[0])
 }
 const nodes=[],byPoint=new Map()
 function point(x,z){
   const key=Math.round(x*1000)+','+Math.round(z*1000)
   if(!byPoint.has(key)){
     const p={x,z,id:nodes.length,edges:[]}
     byPoint.set(key,p);nodes.push(p)
   }
   return byPoint.get(key)
 }
 for(const line of lines){
   let prev
   for(const [x,z] of line){
     const end=point(x,z)
     if(prev&&prev!==end){
       const start=prev,d=Math.hypot(end.x-start.x,end.z-start.z)
       const pieces=d>6?Math.ceil(d/4):1
       for(let k=1;k<=pieces;k++){
         const p=k===pieces?end:point(start.x+(x-start.x)*k/pieces,start.z+(z-start.z)*k/pieces)
         prev.edges.push([p,d/pieces]);p.edges.push([prev,d/pieces]);prev=p
       }
     }
     prev=end
   }
 }
 // In an outer lane the nearest node can belong to the crossing street
 // even though the driver is still going straight. Index just the arms of
 // each junction, up to the width of the widest approach.
 for(const junction of nodes){
   if(junction.edges.length<3)continue
   for(const [first,length] of junction.edges){
     let last=junction,p=first,d=length
     while(d<=11&&p.edges.length===2){
       p.junction=junction
       const [next,len]=p.edges[p.edges[0][0]===last?1:0]
       last=p;p=next;d+=len
     }
   }
 }
 function nearest(x,z){
   let best=Infinity,match=null
   for(const p of nodes){
     const d=(p.x-x)**2+(p.z-z)**2
     if(d<best){best=d;match=p}
   }
   return match
 }
 // Compute all approaches once per chosen destination. A wrong turn only
 // changes the starting node, even if the driver takes another bridge.
 function destination(index,point){
   const custom=index===depots.length&&Number.isFinite(point?.x)&&Number.isFinite(point?.z)
   if(!custom&&(!Number.isInteger(index)||!depots[index]))return null
   const [name,x,z]=custom?['Map pin',point.x,point.z]:depots[index]
   const end=nearest(x,z)
   const dist=new Float64Array(nodes.length).fill(Infinity),next=new Array(nodes.length)
   const frontier=[end]
   dist[end.id]=0
   while(frontier.length){
     let least=0
     for(let i=1;i<frontier.length;i++)if(dist[frontier[i].id]<dist[frontier[least].id])least=i
     const [p]=frontier.splice(least,1)
     for(const [q,len] of p.edges){
       const d=dist[p.id]+len
       if(d>=dist[q.id])continue
       if(!Number.isFinite(dist[q.id]))frontier.push(q)
       dist[q.id]=d;next[q.id]=p
     }
   }
   return {index,name,end,dist,next}
 }
 return {nodes,roads,nearest,destination}
}

export function guidance(net,route,driver){
 const {x,z,yaw}=driver,{dist,next,end}=route
 const sx=Math.sin(yaw),sz=Math.cos(yaw)
 let p=net.nearest(x,z)
 const gap=Math.hypot(x-p.x,z-p.z),junction=p.junction
 if(junction&&gap<=13){
   const dx=p.x-junction.x,dz=p.z-junction.z
   if(Math.abs(dx*sx+dz*sz)<.58*Math.hypot(dx,dz))p=junction
 }
 const remaining=dist[p.id],direct=Math.hypot(x-end.x,z-end.z)
 const out={start:p,dir:'ahead',distance:remaining,total:remaining,arrived:direct<11}
 if(out.arrived)return out
 if(gap>13)return {...out,dir:'return',distance:gap,total:remaining+gap}
 let forward=p
 while(next[forward.id]&&remaining-dist[forward.id]<10)forward=next[forward.id]
 const dx=forward.x-p.x,dz=forward.z-p.z
 const along=clamp(((x-p.x)*dx+(z-p.z)*dz)/Math.max(.001,Math.hypot(dx,dz)),-2.1,2.1)
 out.total=Math.max(direct,remaining-along)
 if(dx*sx+dz*sz>.63*Math.hypot(dx,dz)){
   out.dir='uturn';out.distance=0;return out
 }
 if(p.edges.length>2&&forward!==p){
   // Keep the instruction at the turn until the car faces the exit arm.
   const turn=Math.atan2(sz*dx-sx*dz,-sx*dx-sz*dz)
   if(Math.abs(turn)>.72){
     out.distance=Math.max(0,(x-p.x)*sx+(z-p.z)*sz)
     out.total=Math.max(direct,remaining+out.distance)
     out.dir=turn>0?'right':'left'
     return out
   }
 }
 let prev=p,at=next[p.id]
 while(at&&next[at.id]){
   const b=next[at.id]
   if(at.edges.length>2){
     const ax=at.x-prev.x,az=at.z-prev.z,bx=b.x-at.x,bz=b.z-at.z
     const turn=Math.atan2(ax*bz-az*bx,ax*bx+az*bz)
     if(Math.abs(turn)>.72){
       out.distance=Math.max(0,out.total-dist[at.id])
       out.dir=turn>0?'right':'left'
       return out
     }
   }
   prev=at;at=b
 }
 out.distance=out.total
 if(out.total<135)out.dir='finish'
 return out
}
export const metres=n=>n>=995?(n/1000).toFixed(1)+' km':Math.max(0,Math.round(n))+' m'
