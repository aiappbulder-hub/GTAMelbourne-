import * as T from 'three'

// Upload the real map buffers before accepting input. A single triangle per
// batch is sufficient to bind all attributes, including the far field plots.
export async function primeMap(renderer,scene,camera,showroom,closeRigs=[]){
 const staging=new T.WebGLRenderTarget(16,9,{type:T.HalfFloatType,samples:Math.min(4,renderer.capabilities.maxSamples)})
 const previous=renderer.getRenderTarget()
 const storage=new Map(),nodes=[]
 const samples=[]
 const started=performance.now()
 try{
   // Upload the donor textures and vertex buffers on the loading screen.
   // First use of a new material should not interrupt a walk across the lot.
   function stageMesh(o){
     if(!o.isMesh)return
     const sample=new T.Mesh(o.geometry,o.material)
     sample.receiveShadow=o.receiveShadow
     samples.push(sample);scene.add(sample)
   }
   for(const car of showroom?.originals||[]){
     if(!car)continue
     for(const group of [car.body,...car.wheels,...(car.brakes||[])])group?.traverse(stageMesh)
   }
   // The inspection pass has a separate coverage shader. Compile it while
   // the loading screen is visible, along with the player-only cockpit.
   for(const rig of closeRigs)rig.traverse(stageMesh)
   showroom?.m8?.root.traverse(stageMesh)
   for(const object of scene.children){
     const g=object.geometry
     if(!g||!object.material)continue
     nodes.push([object,object.visible,object.frustumCulled,object.count])
     object.visible=true;object.frustumCulled=false
     if(object.isInstancedMesh&&object.count>1)object.count=1
     if(storage.has(g))continue
     storage.set(g,[g.drawRange.start,g.drawRange.count,g.instanceCount])
     if(g.isInstancedBufferGeometry&&g.instanceCount>1)g.instanceCount=1
     g.setDrawRange(0,3)
   }
   renderer.setRenderTarget(staging)
   // Link the shaders in parallel before the first drawing call requests
   // their uniforms. Only compile the occupied material slots on each mesh.
   if(renderer.extensions.has('KHR_parallel_shader_compile')){
     const arrays=[]
     try{
       scene.traverseVisible(o=>{
         if(!Array.isArray(o.material))return
         arrays.push([o,o.material])
         o.material=[...new Set(o.geometry.groups.map(g=>o.material[g.materialIndex]).filter(Boolean))]
       })
       await renderer.compileAsync(scene,camera)
     }finally{
       for(const [o,m] of arrays)o.material=m
     }
   }
   renderer.render(scene,camera)
   const gl=renderer.getContext()
   const fence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0)
   if(fence){
     gl.flush()
     try{
       while(!gl.isContextLost()&&gl.clientWaitSync(fence,0,0)===gl.TIMEOUT_EXPIRED){
         await new Promise(resolve=>setTimeout(resolve,12))
       }
     }finally{gl.deleteSync(fence)}
   }
   return {batches:nodes.length,buffers:storage.size,geometry:renderer.info.memory.geometries,ms:Math.round(performance.now()-started)}
 }finally{
   for(const sample of samples)scene.remove(sample)
   for(const [g,[start,count,n]] of storage){
     g.setDrawRange(start,count)
     if(g.isInstancedBufferGeometry)g.instanceCount=n
   }
   for(const [o,visible,cull,n] of nodes){
     o.visible=visible;o.frustumCulled=cull
     if(o.isInstancedMesh)o.count=n
   }
   renderer.setRenderTarget(previous)
   staging.dispose()
 }
}
