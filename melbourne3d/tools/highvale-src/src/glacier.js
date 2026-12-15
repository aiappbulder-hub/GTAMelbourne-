import * as T from 'three'
import {noise,clamp,smooth,mix} from './atlas.js'

// The glacial cirque sits beyond the walkable boundary. Several shoulders
// overlap in depth, so parallax is preserved when crossing the valley.
const crests=[
 [-3370,2720,545,990,1.18],[-2320,2550,706,740,1.26],
 [-1770,2330,500,633,1.41],[-1225,2400,609,558,1.31],
 [-750,3080,802,902,1.12],[-315,2660,918,772,1.29],
 [-228,2850,543,880,1.08],[71,2710,417,590,1.1],[326,3010,604,660,1.16],
 [619,2930,738,740,1.39],[816,2540,481,552,1.36],
 [1405,2760,695,841,1.21],[2235,2450,496,730,1.14],[2904,2740,744,880,1.16]
]
const rib=(u,v)=>1-Math.abs(2*noise(u,v)-1)
function massif(x,d){
 const a=noise(x*.0025,d*.002)-.5,b=noise(x*.006,d*.008)-.5
 const u=x+137*a+29*b, v=d+111*(noise(x*.003+13,d*.003)-.5)+37*b
 let h=0
 for(const [px,pd,height,width,stretch] of crests){
   const dx=(u-px)/width,dz=(v-pd)/(width*stretch)
   const r=Math.sqrt(dx*dx+dz*dz+.002)
   const profile=height*(1-.70*r-.17*Math.sqrt(r)+.067*a)
   h=Math.max(h,profile)
 }
 const amp=smooth(1470,2130,d)
 const fault=u-.31*v+36*noise(v*.005,u*.003)
 const edge=rib(fault*.0041,v*.00144)
 const talus=rib(fault*.012,v*.006)
 const vein=rib((fault-.66*v)*.031,v*.011)
 const teeth=rib((u+.16*v)*.061,v*.032)
 const shelf=104+227*noise(u*.0021,v*.0028)
 const low=shelf+edge*61+talus*26
 const base=Math.max(low,h*.97)
 // Narrow gullies cut steep ribs. The sheltered middle is a smoother ice field.
 const glacier=Math.exp(-(((x+695+.16*(d-2230))/217)**2+((d-2470)/592)**2))
 const striation=(edge-.57)*124+(talus-.5)*60+(vein-.46)*24+(teeth-.4)*10
 const relief=mix(base+striation,base*.83+66+striation*.19,glacier)
 const backdrop=Math.max(smooth(-533,-30,x),smooth(1350,2450,Math.abs(x+760)))
 const valley=smooth(1280,2140,d)*smooth(-279,182,x)
 const foothills=57+89*edge+29*talus+46*noise(u*.004,v*.004)
 const rock=mix(relief+20,Math.max(foothills,h*.99+striation),valley)
 return amp*rock*mix(.50,1,backdrop)-48*(1-amp)-155*(1-backdrop)
}
export function glacierRange(scene,stone,relief){
 const cols=540,rows=161,x0=-4070,step=15,z0=1470,dz=15
 const p=[],uv=[],rgb=[],idx=[]
 for(let j=0;j<=rows;j++)for(let i=0;i<=cols;i++){
   const x=x0+i*step,d=z0+j*dz,y=massif(x,d)
   p.push(x,y,-d);uv.push(x*.004,d*.004)
   const k=i+j*(cols+1)
   if(i<cols&&j<rows)idx.push(k,k+1,k+cols+1,k+1,k+cols+2,k+cols+1)
 }
 const get=(i,j)=>p[(clamp(i,0,cols)+(cols+1)*clamp(j,0,rows))*3+1]
 for(let j=0;j<=rows;j++)for(let i=0;i<=cols;i++){
   const k=i+j*(cols+1),h=get(i,j)
   let ao=0,shadow=0
   for(const n of [2,5,12,26]){
     const cut=(get(i+n,j)+get(i-n,j)+get(i,j-n)+get(i,j+n))*.25-h
     ao+=clamp(cut/(n*step))*.22
     shadow=Math.max(shadow,smooth(0,36,get(i-n,j-Math.round(n*.83))-h-n*6.8))
   }
   const x=p[k*3],d=-p[k*3+2]
   const ice=Math.exp(-(((x+695+.16*(d-2230))/217)**2+((d-2470)/592)**2))
   rgb.push(clamp(ao),shadow,ice)
 }
 const g=new T.BufferGeometry()
 for(const [name,a,size] of [['position',p,3],['uv',uv,2],['color',rgb,3]])g.setAttribute(name,new T.Float32BufferAttribute(a,size))
 g.setIndex(idx);g.computeVertexNormals();g.computeBoundingSphere()
 const mat=new T.MeshStandardMaterial({map:stone,vertexColors:true,roughness:.94})
 mat.onBeforeCompile=s=>{
   s.uniforms.strataNormal={value:relief}
   s.vertexShader='varying vec3 alpinePt,alpineN;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nalpinePt=position;alpineN=normal;')
   s.fragmentShader='uniform sampler2D strataNormal; varying vec3 alpinePt,alpineN;\n'+s.fragmentShader
    .replace('#include <color_fragment>','')
    .replace('#include <map_fragment>',`
      vec3 pt=alpinePt;
      vec3 n=normalize(alpineN);
      vec2 uvR=vec2(pt.x-.23*pt.y+.14*pt.z,pt.y-.55*pt.z+.08*pt.x);
      vec3 coarse=texture2D(map,uvR*.0023).rgb;
      vec2 split=uvR*vec2(.011,.018)+coarse.gb*.11;
      vec3 layer=texture2D(map,split).rgb;
      vec3 bump=texture2D(strataNormal,split).xyz*2.-1.;
      float heave=pt.y+vColor.r*188.+vColor.b*125.+(coarse.g-.24)*185.+(layer.r-.25)*64.;
      float flatness=n.y+.18*bump.y+.12*(coarse.r-.25);
      float freeze=smoothstep(302.,748.,heave);
      float catchment=flatness+freeze*.56+.33*vColor.b+vColor.r*.34;
      float cover=smoothstep(342.,479.,heave)*smoothstep(.91,1.018,catchment);
      float cap=smoothstep(792.,902.,heave)*smoothstep(.22,.46,flatness);
      cover=max(cap,cover);
      float mineral=clamp((.65*layer.g+.35*coarse.g)*2.95,.14,1.95);
      float shelf=sin(pt.y*.057+.014*pt.x-pt.z*.011+coarse.r*17.);
      vec3 rock=vec3(.075,.092,.119)*mineral*(.81+.15*shelf+.23*bump.z);
      vec3 ice=mix(vec3(.38,.575,.72),vec3(.83,.92,1.),clamp(.82+.2*bump.g-vColor.r*.96,0.,1.));
      diffuseColor.rgb=mix(rock,ice,cover)*(1.-.58*vColor.r)*(1.-.49*vColor.g);
    `).replace('#include <normal_fragment_maps>',`
      vec3 grit=vec3(bump.x,bump.y,-.36*bump.y);
      normal=normalize(normal+mat3(viewMatrix)*(grit-n*dot(grit,n))*mix(.76,.082,cover));
    `).replace('#include <fog_fragment>',`
      #ifdef USE_FOG
        float clearing=1.-smoothstep(.00096,.0024,fogDensity);
        float blue=mix(fogDensity,.000191,clearing);
        float haze=1.-exp(-blue*blue*vFogDepth*vFogDepth);
        gl_FragColor.rgb=mix(gl_FragColor.rgb,fogColor,haze);
      #endif
    `)
 }
 const o=new T.Mesh(g,mat)
 o.name='North range / ice field';scene.add(o)
}
