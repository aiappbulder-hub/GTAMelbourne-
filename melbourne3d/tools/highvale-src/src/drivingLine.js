import * as T from 'three'

// Route distances anchor each chevron to the pavement even as the nearest
// graph node changes. Draw on the driver camera only, outside HDR captures.
export function drivingLine({scene,camera,world,game}){
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute([
    -.66,0,.44, 0,0,-.38, .66,0,.44, .66,0,.12, 0,0,-.72, -.66,0,.12
  ],3))
  g.setIndex([0,1,4,0,4,5,1,2,3,1,3,4])
  const m=new T.MeshBasicMaterial({transparent:true,opacity:.76,depthWrite:false,
    polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1,side:T.DoubleSide,forceSinglePass:true})
  const arrows=new T.InstancedMesh(g,m,32)
  const marker=new T.Object3D(),go=new T.Color(0x4ddacf),brake=new T.Color(0xff8a35)
  arrows.name='Route / braking guide'
  arrows.visible=false;arrows.frustumCulled=false;arrows.count=0
  arrows.instanceMatrix.setUsage(T.DynamicDrawUsage)
  arrows.layers.set(1);camera.layers.enable(1)
  scene.add(arrows)
  function update(plan,instruction){
    if(!arrows.visible)return
    const {dist,next}=plan
    let a=instruction.start,count=0
    const from=dist[a.id],stopping=game.car.speed**2/21+7
    if(Number.isFinite(from)){
      for(let s=Math.floor((from-4)/6)*6;s>1&&count<32;s-=6){
        while(next[a.id]&&dist[next[a.id].id]>s)a=next[a.id]
        const b=next[a.id]
        if(!b)break
        const dx=b.x-a.x,dz=b.z-a.z,len=dist[a.id]-dist[b.id]
        if(len<.001)continue
        const t=(dist[a.id]-s)/len
        const x=a.x+t*dx,z=a.z+t*dz
        const slope=Math.atan2(world.floor(b.x,b.z)-world.floor(a.x,a.z),len)
        marker.position.set(x,world.floor(x,z)+.038,z)
        marker.rotation.set(slope,Math.atan2(-dx,-dz),0,'YXZ')
        marker.updateMatrix()
        arrows.setMatrixAt(count,marker.matrix)
        const toTurn=instruction.distance-(from-s)
        const slow=s<stopping||(['left','right','uturn'].includes(instruction.dir)&&toTurn>0&&toTurn<stopping)
        arrows.setColorAt(count++,slow?brake:go)
      }
    }
    arrows.count=count
    if(count){arrows.instanceMatrix.needsUpdate=true;arrows.instanceColor.needsUpdate=true}
  }
  return {update,set visible(value){arrows.visible=value},get visible(){return arrows.visible}}
}
