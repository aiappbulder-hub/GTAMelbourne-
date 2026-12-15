import * as T from 'three'
import {clamp,noise,mix,smooth} from './atlas.js'

// Independent ridge rails traced in the supplied 2048 x 1367 mountain study.
// The second value is the ridge elevation in the source. The third sets
// distance to the blade, in metres. Hidden slopes are inferred from the saddles.
const summit=[
 [0,423,2240],[76,372,2280],[165,315,2370],[224,294,2430],[253,306,2440],
 [382,269,2490],[415,275,2500],[501,311,2460],[558,345,2620],[618,364,2560],
 [632,336,2520],[666,363,2660],[710,320,2710],[730,336,2720],[756,341,2790],
 [784,362,2800],[827,364,2830],[863,353,2810],[909,333,2800],[925,319,2780],
 [973,259,2740],[1019,214,2700],[1075,201,2580],[1110,158,2580],[1155,145,2670],
 [1224,141,2700],[1272,142,2750],[1347,129,2690],[1386,123,2640],[1448,151,2500],
 [1529,177,2420],[1577,150,2200],[1619,108,2100],[1651,103,2090],[1664,125,2070],
 [1704,105,1990],[1724,109,1980],[1756,144,2050],[1781,146,2060],[1820,174,2150],
 [1854,209,2330],[1874,179,2480],[1931,171,2670],[1986,152,2570],[2026,160,2450],[2048,146,2380]]
const shoulder=[[0,439,1510],[139,418,1530],[300,454,1560],[430,444,1530],[560,375,1610],
 [637,401,1650],[672,478,1750],[745,506,1890],[750,534,1900],[848,572,1950],
 [977,505,1850],[1131,475,1780],[1318,378,1520],[1391,412,1540],[1472,493,1510],
 [1685,445,1420],[1800,470,1520],[1940,543,1630],[2048,506,1640]]
const moraine=[[0,520,975],[150,568,1010],[358,600,1120],[575,630,1180],[753,657,1190],
 [912,685,1250],[1122,648,1240],[1365,626,1160],[1500,616,1130],[1710,674,1030],[2048,607,1040]]
function rail(line,x){
 const i=line.findIndex(p=>p[0]>=x)
 const b=line[i],a=line[Math.max(0,i-1)],t=(x-a[0])/Math.max(.001,b[0]-a[0])
 return [mix(a[1],b[1],t),mix(a[2],b[2],t)]
}
export function cirque(scene,photo,stone,normals){
 const g=new T.BufferGeometry(),vertices=[],rgb=[],uv=[],ids=[]
 // Continue the ridges out past both ends of the survey. The apron fans
 // out below the crest, so the massif remains solid from the east pass.
 const rows=128,cols=512,step=4,wings=144
 for(let i=-wings;i<=cols+wings;i++){
   const end=clamp(i,0,cols),offset=i-end,t=Math.abs(offset)/wings
   const span=Math.sign(offset)*t*(1160+2250*t),wing=smooth(0,.27,t)
   const u=end*step,[top,depth]=rail(summit,u),[rib,face]=rail(shoulder,u),[lip,toe]=rail(moraine,u)
   const strike=u+span*.57
   const tooth=1-Math.abs(noise(strike*.044,2.87)*2-1)
   const peak=top+6.5+noise(strike*.105,3)*3.1
   const row1=Math.max(peak+4,rib)
   for(let j=0;j<=rows;j++){
     const slope=j/rows
     let v,d
     if(j<=65){
       const t=j/65
       v=mix(peak,row1,t)
       d=mix(depth,face,t)+Math.sin(t*Math.PI)*(65-114*noise(strike*.009,t*2))
     }else if(j<=99){
       const t=(j-65)/34
       v=mix(row1,lip,t)
       d=mix(face,toe,t)+Math.sin(t*Math.PI)*(-70+129*noise(strike*.006,t*3))
     }else{
       const t=(j-99)/29
       v=mix(lip,836,t)
       d=mix(toe,667+32*noise(u*.003,0),t)
     }
     const chute=strike+.19*v+16*(noise(strike*.018,v*.008)-.5)
     const crest=1-Math.abs(2*noise(chute*.015,v*.009)-1)
     const furrow=1-Math.abs(2*noise((strike-.23*v)*.055,v*.024)-1)
     const striae=(noise(strike*.133,v*.089)-.5)*10
     const glacial=smooth(671,990,u)*smooth(1600,1330,u)*smooth(560,312,v)
     const crag=(crest-.47)*72+(furrow-.5)*25+striae
     const split=1-Math.abs(2*noise((strike+.36*v)*.0058,v*.0022)-1)
     const spur=split*.72+.22*crest+.06*furrow
     d+=(crag+(split-.5)*84)*(1-.81*glacial)*(1-.74*smooth(.81,1,slope))
     const sx=(u-1006)/1190,sy=(803-v)/1190
     // The ice bowl sits west of town. Fold its east arm back along the
     // valley so the city looks through a saddle to the separate north range.
     const east=smooth(950,1630,u)
     let radius=d-.605*east*Math.max(0,d-650)
     // Taper the eastern spur along its survey rays. A rounded transition
     // into the fault keeps the snow crest supported from the pass, while
     // retaining the western elevation and the saddle above town.
     if(u>794&&u<1890){
       const fault=.383-.000098*(u-965)
       const limit=(1492-1860*fault)/(sx*mix(1,.85,east)-.036+fault*(1-.062*sx))+43*(spur-.49)
       const knee=Math.max(0,1-Math.abs(radius-limit)/252)
       const shoulderWeight=smooth(794,899,u)*smooth(1890,1640,u)
       radius=mix(radius,Math.min(radius,limit)-63*knee*knee,shoulderWeight)
     }
     const x=-760+radius*(sx*mix(1,.85,east)-.036)+span*(1+.58*slope)
     const z=-941-radius*(1-.062*sx)-wing*(115+275*noise(strike*.0021,.3))*(1-slope)
     const snowLine=1-.77*smooth(.09,.58,t)+.21*smooth(.52,.67,t)
     const crown=(.42+.33*spur+.33*noise(strike*.003,11))*snowLine
     const serration=(tooth-.5)*15+(furrow-.5)*12+striae
     const saddle=smooth(1695,2021,strike)
     let y=14+sy*radius*(.96-.06*east)*mix(1,crown,smooth(0,.20,t))
     y*=1-saddle*(.817-.058*spur)
     y+=serration*(1-.86*glacial)*(1-.78*slope)
     y+=wing*(1-slope)*(129*(spur-.55)+.62*crag)
     y-=smooth(.82,1,t)*1050+smooth(.96,1,slope)*49
     vertices.push(x,y,z)
     uv.push(clamp((u-span*.31)/2048,.0005,.9995),1-Math.min(v,731)/1367)
     const border=smooth(-.052,.135,t-Math.min(end,cols-end)*.0014+.032*(spur-.5))
     rgb.push((1-border)*smooth(758,676,v)*(1-smooth(1730,1928,u)),glacial,spur)
     const k=(i+wings)*(rows+1)+j
     if(i> -wings&&j)ids.push(k-rows-2,k-1,k,k-rows-2,k,k-rows-1)
   }
 }
 for(const [name,b,n] of [['position',vertices,3],['color',rgb,3],['uv',uv,2]])g.setAttribute(name,new T.Float32BufferAttribute(b,n))
 g.setIndex(ids);g.computeVertexNormals();g.computeBoundingSphere()
 const mat=new T.MeshStandardMaterial({map:photo,vertexColors:true,roughness:.95,side:T.DoubleSide})
 mat.onBeforeCompile=s=>{
   s.uniforms.shale={value:stone};s.uniforms.erosion={value:normals}
   s.vertexShader='varying vec3 massif;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nmassif=position;')
   s.fragmentShader='varying vec3 massif; uniform sampler2D shale,erosion;\n'+s.fragmentShader
   .replace('#include <color_fragment>','')
   .replace('#include <map_fragment>',`
     vec3 p=massif;
     vec2 st=vec2(p.x+.18*p.y,p.y-.48*p.z-.11*p.x);
     vec3 rock=texture2D(shale,st*.028).rgb;
     vec3 weathering=texture2D(erosion,st*.015).rgb*2.-1.;
     vec3 basal=texture2D(shale,vec2(p.x-.38*p.y+.24*p.z,p.y-.25*p.z)*.0036).rgb;
     vec3 stone=(.019+.23*rock+.14*basal)*vec3(.59,.74,.91)*(.19+1.35*vColor.b);
     vec3 study=texture2D(map,vMapUv,-.35).rgb;
     float frost=smoothstep(484.,950.,p.y+210.*(basal.r-.25)+75.*weathering.y);
     float gain=abs((normalize(vNormal)*mat3(viewMatrix)).y)+.49*frost+.38*(1.-vColor.b)+basal.r*.37;
     float drift=smoothstep(1.11,1.24,gain)*smoothstep(392.,590.,p.y);
     stone=mix(stone,vec3(.63,.76,.89)*(.84+.24*basal.r),max(drift,.85*smoothstep(998.,1430.,p.y)));
     vec3 grit=mix(stone,study,vColor.r);
     float snow=smoothstep(.34,.68,grit.r);
     vec3 tint=mix(vec3(.78,.85,.96),vec3(.92,.99,1.08),snow);
     diffuseColor.rgb=grit*tint*(.74+.61*rock.g+.12*weathering.z);
   `).replace('#include <normal_fragment_maps>',`
     normal=normalize(normal+mat3(viewMatrix)*vec3(weathering.xy,.0)*mix(.28,.047,snow));
   `).replace('#include <opaque_fragment>',`
     float skyLevel=clamp(dot(irradiance,vec3(.056,.102,.022)),.015,1.1);
     vec3 light=clamp(outgoingLight/max(diffuseColor.rgb,vec3(.0025)),vec3(.01),vec3(1.6));
     outgoingLight=diffuseColor.rgb*(.23+.24*skyLevel+.51*light);
    #include <opaque_fragment>
   `)
   .replace('#include <fog_fragment>',`
     #ifdef USE_FOG
      float extinction=mix(.000132,fogDensity,smoothstep(.00082,.0024,fogDensity));
      float groundMist=.29*(1.-smoothstep(18.,305.,massif.y));
      float f=1.-exp(-extinction*extinction*vFogDepth*vFogDepth);
      gl_FragColor.rgb=mix(gl_FragColor.rgb,fogColor,mix(f,1.,groundMist));
     #endif
   `)
 }
 const mesh=new T.Mesh(g,mat);mesh.name='Glacier Road / Western cirque';scene.add(mesh)
}
