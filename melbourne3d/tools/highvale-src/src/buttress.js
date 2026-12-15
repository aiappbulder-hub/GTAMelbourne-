import * as T from 'three'
import {noise,rand,bend,clamp,smooth} from './atlas.js'
import {rockSurvey} from './rockSurvey.js'

// Separate fractures run from the talus through the sunlit cap of each rib.
// Only exposed faces are drawn. The base wedges sink below the height field.
export function buttresses(scene,W,stone,relief,basalt,survey){
 const random=rand(1217),p=[],uv=[],rgb=[],idx=[],outcrop=[]
 const tau=2*Math.PI
 function rock(x,z,r,H,lean,rise,slender){
   const y=W.ground(x,z)
   const large=H>11,n=large?13:8,rows=large?12:4
   const angle=random()*.73,seed=random()*90
   const variation=.85+.32*random(),slip=.12+random()*.21
   // Keep the seeded layout of the original outcrops. One radius sample
   // becomes a bevel variation shared by all edges of this slab.
   const joints=Array.from({length:n},()=>.84+.29*random())
   const wear=random(),tilt=.23+.35*wear,top=large?.14+.47*wear:.32+.27*wear
   const start=p.length/3
   const radiusY=Math.min(r,H*.62)
   let base=y
   for(let j=-1;j<=rows;j++){
     const t=Math.max(0,j)/rows
     const ledge=smooth(.26,.40,t)*(.13-.06*wear)+smooth(.63,.71,t)*.1
     const edge=1-ledge-.1*t-(.67+.06*wear-top)*smooth(.82,1,t)
     const shear=Math.sin(6*t+seed)*.048
     const offset=(noise(t*4.1,seed)-.5)*.16
     let capY=0
     for(let k=0;k<n;k++){
       const a=k*tau/n+angle+shear,u=Math.cos(a),v=Math.sin(a)
       const seam=noise(k*1.35+seed,t*7.8)
       // A bevelled section along the tilted strike, with ledges chipped
       // from the same persistent ribs on each successive stratum.
       const radius=r*joints[k]*edge*(.89+.21*seam)/Math.max(.79,Math.abs(u),Math.abs(v))
       const X=x+(u+.19*v)*radius+r*offset+t*H*lean
       const Z=z+(v-.19*u)*radius*slender+t*H*rise
       const Y=y+H*(t*(1+slip)-slip)+radiusY*((seam-.5)*.29+u*tilt+v*.16)
       if(j<0)base=Math.min(base,Y-r*.65,W.ground(X,Z)-Math.max(.6,r*.83))
       const f=variation*(.57+.43*smooth(0,.47,t))*(.63+.47*seam)
       p.push(X,Y,Z);uv.push(k/n*r*.44,t*H*.091)
       rgb.push(f*.80,f*.85,f*.92)
       outcrop.push(t,.21+.34*smooth(.51,1,t)+.18*Math.max(0,v-u))
       capY+=Y
       if(j>=0){
         const b=p.length/3-1,a0=b-n,c=b-k+(k+1)%n
         idx.push(a0,b,c,a0,c,c-n)
       }
     }
     if(j===rows){
       // Close every cut plane with its own centre. The cap stays broad
       // even on the tall ribs and has no long fan diagonals or UV seam.
       const centre=p.length/3
       p.push(x+r*offset+H*lean,capY/n+.044*radiusY,z+H*rise)
       uv.push(r*.22,H*.091);rgb.push(.77*variation,.81*variation,.88*variation)
       outcrop.push(1,.86)
       for(let k=0;k<n;k++)idx.push(centre,centre-n+(k+1)%n,centre-n+k)
     }
   }
   for(let i=0;i<n;i++)p[3*(start+i)+1]=base
   if(y<42)W.block(x,z,r*1.63,r*1.52*slender,0,y+H)
 }
 // One inclined sandstone formation. Measured stations follow the road in Z.
 // Width, crest elevation and lateral setback are independent, so the foot,
 // terraces and skylines break at different points along the canyon.
 const profile=[
  [528,0,42],[560,23,69],[590,48,87],[611,75,77],[623,77,73],
  [649,127,98],[662,114,90],[689,80,69],[702,85,61],[711,60,58],
  [728,71,55],[742,66,54],[754,45,69],[772,42,59],[788,57,54],
  [805,43,61],[834,29,59],[862,20,69],[889,9,63],[938,0,46]]
 const cols=113,rows=410,stride=cols+1,crestCells=[]
 const heights=new Float32Array((rows+1)*stride)
 function shape(z){
   const k=Math.max(1,profile.findIndex(q=>q[0]>=z))
   const [a,h,r]=profile[k-1],[b,H,R]=profile[k]
   const t=(z-a)/(b-a)
   return [h+(H-h)*t,r+(R-r)*t]
 }
 const ridge=(x,y)=>1-Math.abs(2*noise(x,y)-1)
 for(let j=0;j<=rows;j++){
   const z=j+528,axis=bend(z)
   const [h,back]=shape(z)
   const mass=smooth(528,557,z)*smooth(938,882,z)
   for(let i=0;i<=cols;i++){
     const along=i/cols
     const x=axis+24+1.22*i
     const basal=W.ground(x,z)
     const warp=(noise(x*.039,z*.044)-.5)*5.7+(noise(x*.14,z*.15)-.5)*1.4
     const a=z+.54*x+warp
     const joint=1-ridge(a*.027,x*.008)
     const blade=ridge((z-.22*x+warp*.48)*.057,x*.018)
     const chip=ridge((a-.81*x)*.131,z*.094)
     const cut=noise(x*.21,z*.31)
     const gap=smooth(.66,.92,joint)
     const span=back+9.2*(noise(z*.049,3)-.53)+warp*.57
     const run=x-axis-span
     const dip=run<0?1.05+.46*noise(z*.015,0):.46
     const seam=run+.25*z+1.52*warp
     const shelf=smooth(.68,.81,noise(seam*.071,z*.013))
     const slope=Math.max(0,1-Math.abs(run)/(run<0?span-23:161-span))
     const rough=(blade-.5)*12+(chip-.5)*5.1+(cut-.5)*2.4+9*shelf-gap*14
     const bevel=(joint-.44)*-22+rough
     const rockTop=h*Math.pow(slope,dip)+smooth(.06,.54,slope)*bevel
     const strength=mass*smooth(25,48,x-axis)*smooth(161,110,x-axis)
     const y=basal-1.45+strength*Math.max(0,rockTop-basal+2.12)
     heights[j*stride+i]=y
     p.push(x,y,z);uv.push(x*.06,z*.06)
     const growth=clamp((y-3)/Math.max(h,8))
     const f=(.54+.31*blade+.28*cut)*(1-.53*gap)*(.65+.35*growth)
     rgb.push(.96*f,.92*f,.87*f)
     outcrop.push(growth,.13+.68*growth+.28*(1-joint)-.43*gap)
     const k=p.length/3-1
     if(i&&j)idx.push(k-stride-1,k-1,k,k-stride-1,k,k-stride)
     if(i>1&&y>basal+2.1&&growth<.95&&random()<.098+.056*shelf)crestCells.push(k)
   }
 }
 // Walkers and cars use the same triangles as the visible outcrop. The
 // grid follows the road bend, so interpolate its origin before sampling.
 const low=W.height
 W.height=(x,z)=>{
   const floor=low(x,z)
   if(z<528||z>=938||x<24||x>231)return floor
   const row=Math.floor(z),v=z-row
   const u=(x-24-bend(row)*(1-v)-bend(row+1)*v)/1.22
   if(u<0||u>=cols)return floor
   const i=Math.floor(u),s=u-i,k=(row-528)*stride+i
   const h=heights[k]*(1-Math.max(s,v))+heights[k+stride+1]*Math.min(s,v)
         +(s>v?heights[k+1]:heights[k+stride])*Math.abs(v-s)
   return Math.max(h,floor)
 }
 // Keep the clustered conifers on the ledges, with clearance from the
 // silhouette. Scatter by horizontal distance so tree spacing stays stable.
 W.canyonSpruces=[]
 const occupied=new Set()
 for(const k of crestCells){
   const x=p[k*3],y=p[k*3+1],z=p[k*3+2]
   const cell=Math.floor(z/4)*1000+Math.floor(x/4)
   if(occupied.has(cell))continue
   const steep=Math.hypot(p[(k+1)*3+1]-p[(k-1)*3+1],p[(k-stride)*3+1]-p[(k+stride)*3+1])
   if(steep>3.6||noise(.035*x,.031*z)<.37)continue
   occupied.add(cell)
   const h=(5.4+random()*11.2)*(1-.45*smooth(17,64,y))
   W.canyonSpruces.push({x,z,y,height:h})
   W.block(x,z,.036*h,.036*h,0,h+y)
 }
 // Broken stone skirt. The underlying terrain carries the driveable slopes.
 for(let i=0;i<474;i++){
   const z=545+random()*373,x=bend(z)+22+random()*26
   const r=.24+random()**3*3.8
   rock(x,z,r,r*(.64+random()*.89),.21,-.22,.74+random()*.65)
 }
 const g=new T.BufferGeometry()
 for(const [key,a,size] of [['position',p,3],['color',rgb,3],['uv',uv,2],['outcrop',outcrop,2]])g.setAttribute(key,new T.Float32BufferAttribute(a,size))
 g.setIndex(idx);g.computeVertexNormals();g.computeBoundingSphere()
 const mat=new T.MeshStandardMaterial({map:stone,vertexColors:true,roughness:.89})
 mat.onBeforeCompile=s=>{
   s.uniforms.basalt={value:basalt};s.uniforms.strataData={value:relief};s.uniforms.cragSurvey={value:survey}
   s.vertexShader='attribute vec2 outcrop; varying vec2 lip; varying vec3 deposit,stoneN;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\ndeposit=position;stoneN=normal;lip=outcrop;')
   s.fragmentShader=rockSurvey+'varying vec2 lip; varying vec3 deposit,stoneN;uniform sampler2D basalt,strataData;\n'+s.fragmentShader.replace('#include <map_fragment>',`
    vec3 face=normalize(cross(dFdx(deposit),dFdy(deposit)));
    vec3 n=normalize(mix(stoneN,face,.58));
    vec3 weight=pow(abs(n),vec3(3.4));weight/=dot(weight,vec3(1.));
    vec3 p=deposit;
    p.z+=.41*p.y;p.x-=.38*p.y;p.y+=.38*deposit.z;
    vec3 fold=texture2D(basalt,(p.xy+p.zz*.64)*.026).rgb;
    p+=1.15*fold;
    vec2 a=p.zy*.068,b=p.xy*.068,c=p.xz*.068;
    vec3 layer=texture2D(map,a).rgb*weight.x+texture2D(map,b).rgb*weight.z+texture2D(map,c).rgb*weight.y;
    vec3 grain=texture2D(basalt,a*.53).rgb*weight.x+texture2D(basalt,b*.53).rgb*weight.z+texture2D(basalt,c*.53).rgb*weight.y;
    float fracture=texture2D(basalt,vec2(p.z+.47*p.x,p.y)*vec2(.077,.029)).g;
    vec2 jointPhase=vec2(.1*p.z+.025*p.x,.046*p.y)+.81*fold.gb+.38*fracture;
    vec2 widths=vec2(.014,.006);
    vec2 joints=1.-smoothstep(widths,widths*3.+min(vec2(.12),fwidth(jointPhase)),abs(fract(jointPhase)-.5));
    float shade=1.-max(.55*joints.x,.39*joints.y)*smoothstep(.035,.19,layer.g);
    vec3 lime=mix(layer,grain,.34);
    vec3 portrait=cragAlbedo(vec3(deposit.x-.27*deposit.y,deposit.y,deposit.z+.18*deposit.y)*.49,n,lime,fold.r);
    lime=mix(lime,portrait,.62);
    lime=mix(lime,vec3(dot(lime,vec3(.24,.64,.12))),.66);
    float exposed=smoothstep(.22,.98,lip.x);
    float ridge=lip.y+.25*(fracture-.11)+.19*(layer.r-.31);
    float gully=smoothstep(.19,.48,layer.g+.55*fold.r+.37*fracture);
    diffuseColor.rgb=lime*shade*(.33+.88*gully)*(.62+.55*smoothstep(.024,.19,fracture+.32*layer.r));
   `).replace('#include <normal_fragment_maps>',`
    // Transform the three tangent-space slopes through the same shear as
    // the projected UVs. Remove the normal component before perturbation.
    vec2 da=(texture2D(strataData,a).xy*2.-1.)*weight.x;
    vec2 db=(texture2D(strataData,b).xy*2.-1.)*weight.z;
    vec2 dc=(texture2D(strataData,c).xy*2.-1.)*weight.y;
    vec3 dp=vec3(db.x+dc.x,da.y+db.y,da.x+dc.y);
    vec3 slope=vec3(dp.x,dp.y-.38*dp.x+.41*dp.z,dp.z+.38*dp.y);
    vec3 bumped=normalize(n+.67*(slope-n*dot(n,slope)));
    normal=normalize(mat3(viewMatrix)*bumped);
   `).replace('#include <lights_fragment_end>',`
    #include <lights_fragment_end>
    #if NUM_DIR_LIGHTS > 0
      // Both the normal and Three's directional lights are in view space.
      // Restrict warm glints to actual direct irradiance on exposed edges.
      vec3 sun=directionalLights[0].direction;
      float power=smoothstep(1.75,3.15,directionalLights[0].color.r);
      float incidence=dot(mat3(viewMatrix)*n,sun);
      float grazing=smoothstep(.21,.86,incidence);
      float sunlit=smoothstep(.61,.92,ridge)*smoothstep(.10,.60,lip.x)*grazing*power;
      float opening=.46+.40*exposed+.16*ridge;
      reflectedLight.indirectDiffuse*=vec3(.69,.78,.96)*opening;
      reflectedLight.directDiffuse*=mix(vec3(.52,.62,.78)*opening,vec3(4.12,1.52,.28),sunlit);
    #endif
   `)
 }
 const cliffs=new T.Mesh(g,mat)
 cliffs.name='Amber Canyon / fractured bedrock';cliffs.receiveShadow=true
 scene.add(cliffs)
}
