// Ridge's two-scale crown density reduced to per-vertex AO and smooth normals.
// In WebGL the eight crowns share the result across all of their instances.
// Baking in local space also makes the shading follow yaw, branches and wind.
const width=24, height=36, layer=width*height, count=layer*width
function smoothGrid(input, radius) {
  for (const [step,extent] of [[1,width],[width,height],[layer,width]]) {
    const dest = new Float32Array(count)
    for(let i=0;i<count;i+=step*extent)for(let j=0;j<step;j++){
      const start=i+j
      let sum=0
      for(let t=-radius;t<extent;t++){
        if(t+radius<extent)sum+=input[start+(t+radius)*step]
        if(t>radius)sum-=input[start+(t-radius-1)*step]
        if(t>=0)dest[start+t*step]=sum/(2*radius+1)
      }
    }
    input=dest
  }
  return input
}
const index=(v,size)=>Math.max(1,Math.min(size-2,Math.floor(v)))
export function shadeCrown(wood,crown) {
  crown.computeBoundingBox()
  const {min,max}=crown.boundingBox
  const sx=(width-4)/(max.x-min.x),sy=(height-4)/(max.y-min.y),sz=(width-4)/(max.z-min.z)
  const voxel=(x,y,z)=>index((x-min.x)*sx+2,width)
    +width*index((y-min.y)*sy+2,height)+layer*index((z-min.z)*sz+2,width)
  const density=new Float32Array(count)
  const p=crown.attributes.position
  // Triangles contribute both solid angle and occupied volume, including
  // the centres of wide sprays, without over-weighting small leaf clusters.
  const idx=crown.index.array
  for(let i=0;i<idx.length;i+=3){
    const a=idx[i],b=idx[i+1],c=idx[i+2]
    const x=(p.getX(a)+p.getX(b)+p.getX(c))/3
    const y=(p.getY(a)+p.getY(b)+p.getY(c))/3
    const z=(p.getZ(a)+p.getZ(b)+p.getZ(c))/3
    density[voxel(x,y,z)]+=1
  }
  for(let i=0;i<p.count;i++)density[voxel(p.getX(i),p.getY(i),p.getZ(i))]+=.58
  for(let i=0;i<count;i++)density[i]=1-Math.exp(-density[i]*1900/p.count)
  const small=smoothGrid(density,1),large=smoothGrid(smoothGrid(small,2),2)
  const shade=new Float32Array(count)
  for(let k=0;k<count;k++)shade[k]=1-Math.exp(-1.8*small[k]-4.8*large[k])
  for(const g of [wood,crown]){
    const {position,normal,color}=g.attributes
    for(let i=0;i<position.count;i++){
      const k=voxel(position.getX(i),position.getY(i),position.getZ(i))
      const sky=shade[k+width]
      const occlusion=.4*shade[k]+.6*sky
      const gain=g===wood?.94-.46*occlusion:1.13-.56*occlusion
      color.setXYZ(i,gain*color.getX(i),gain*color.getY(i),gain*color.getZ(i)*(1+.22*occlusion))
      if(g!==crown)continue
      const x=normal.getX(i)+1.4*(shade[k-1]-shade[k+1])
      const y=Math.max(.08,normal.getY(i)+1.1*(shade[k-width]-shade[k+width]))
      const z=normal.getZ(i)+1.4*(shade[k-layer]-shade[k+layer])
      const inv=1/Math.hypot(x,y,z)
      normal.setXYZ(i,x*inv,y*inv,z*inv)
    }
  }
}

// One spatial wave shared by branch, sun depth, fine grass and pasture passes.
export const windSource=`
 vec2 windAt(vec2 p) {
   float phase=dot(p,vec2(.203,.094));
   float wave=floraTime*1.69-phase;
   float gust=windPressure*(.49+.69*sin(wave)+.33*sin(wave*1.77-p.x*.069));
   return vec2(gust,.37*gust+.24*windPressure*cos(floraTime*2.13-phase*.88));
 }
`
