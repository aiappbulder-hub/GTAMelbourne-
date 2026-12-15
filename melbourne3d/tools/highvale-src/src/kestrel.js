import * as T from 'three'
import {outer,grade,rand,noise,smooth,mix} from './atlas.js'
import {rockSurvey} from './rockSurvey.js'

const axis=z=>outer(z,1)
const base=z=>grade(axis(z),z)
const {sin,cos,PI}=Math
const mouth=835,exit=780
// Tunnel height and both portals follow the same profile as the road and traffic.
export function inBore(x,z){
 return z>=exit&&z<=mouth&&Math.abs(x-axis(z))<5.68
}
function mineral(stone,relief,rock,survey,masonry=false){
 const mat=new T.MeshStandardMaterial({map:stone,roughness:.93,vertexColors:true,side:T.DoubleSide})
 if(masonry)mat.defines={...mat.defines,PARAPET:1}
 mat.onBeforeCompile=s=>{
   s.uniforms.cutN={value:relief};s.uniforms.cutB={value:rock};s.uniforms.cragSurvey={value:survey}
   s.vertexShader='varying vec3 cliff;\n'+s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\ncliff=position;')
   s.fragmentShader=rockSurvey+'varying vec3 cliff; uniform sampler2D cutN,cutB;\n'+s.fragmentShader
    .replace('#include <map_fragment>',`
      vec3 pt=cliff;
      vec3 plane=normalize(cross(dFdx(pt),dFdy(pt)));
      vec3 soft=inverseTransformDirection(normalize(vNormal),viewMatrix)*(gl_FrontFacing?1.:-1.);
      vec3 n=normalize(mix(soft,plane,.41));
      vec3 wt=pow(abs(n),vec3(3.8));wt/=max(.00001,dot(wt,vec3(1.)));
      float uplift=pt.y-.13*pt.z+.22*pt.x;
      vec2 uvA=vec2(pt.z-.11*pt.y,uplift),uvB=vec2(pt.x+.23*pt.y,uplift),uvC=pt.xz;
      vec3 patchRock=texture2D(cutB,(uvA+.38*uvB)*.037).rgb;
      float shift=.012*sin(pt.x*.62+pt.z*.029)+patchRock.g*.115;
      vec2 a=uvA*.237+shift,b=uvB*.237+shift,c=uvC*.237;
      vec3 slab=texture2D(map,a).rgb*wt.x+texture2D(map,b).rgb*wt.z+texture2D(map,c).rgb*wt.y;
      vec3 micro=texture2D(cutN,a).xyz*wt.x+texture2D(cutN,b).xyz*wt.z+texture2D(cutN,c).xyz*wt.y;
      micro=micro*2.-1.;
      vec3 wash=texture2D(map,(uvA+.63*uvB)*vec2(.037,.012)).rgb;
      float oxide=smoothstep(.29,.58,wash.r+.6*patchRock.r-.15*micro.z);
      vec3 schist=mix(vec3(.52,.60,.69),vec3(1.05,.87,.72),oxide);
      vec3 fissure=texture2D(cutB,(uvA+.37*uvB)*vec2(.34,.22)+shift).rgb;
      float dark=smoothstep(.02,.20,fissure.g*.65+slab.g*.45);
      float cut=mix(.46,1.,dark)*(.56+.52*micro.z);
      diffuseColor.rgb=(slab*.84+.24*fissure)*schist*cut*(.48+1.7*wash.g);
      #ifdef PARAPET
        // vMapUv.y is height above the sloping carriageway and x is
        // distance from the nearest joint on this particular stone.
        float seam=1.-smoothstep(.008,.076,vMapUv.x+.026*(micro.x-.22));
        float splash=1.-smoothstep(.068,.438,vMapUv.y+.17*micro.x+.16*fissure.r);
        vec2 runoff=vec2(pt.z*1.14+pt.x*.34,pt.y*.14);
        float trail=texture2D(cutB,runoff+.046*micro.xy).r;
        float trench=1.-smoothstep(.115,.316,trail+.14*slab.g);
        float stain=clamp(.35*seam+.52*trench+.47*splash,0.,1.);
        float lichen=smoothstep(.41,.71,.62*patchRock.r+fissure.g+.27*seam+.28*splash+.14*micro.x);
        vec3 sandstone=vec3(.86,.78,.67)*dot(diffuseColor.rgb,vec3(.31,.57,.12));
        diffuseColor.rgb=mix(sandstone,diffuseColor.rgb,.36);
        diffuseColor.rgb*=vec3(.79,.76,.69)*(1.-stain*.65);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.032,.041,.013)*(.71+.74*micro.z),lichen*.82);
        diffuseColor.rgb+=vec3(.047,.043,.032)*smoothstep(.52,.68,slab.r+.1*micro.x)*(1.-stain);
      #else
        vec3 survey=cragAlbedo(pt,n,diffuseColor.rgb,patchRock.g);
        // A metric grain and fracture layer stays sharp inside the broad
        // photographic joints, even a few centimetres from the shoulder.
        vec2 closeUV=vec2(pt.z+pt.x*.78,pt.y+.21*pt.z-.11*pt.x);
        vec3 chips=texture2D(cutB,closeUV*.38).rgb;
        vec3 pores=texture2D(cutN,closeUV*.59).rgb*2.-1.;
        micro.xy+=pores.xy*.76;
        float fissures=smoothstep(.04,.34,.76*chips.g+.44*slab.r+.18*fissure.g);
        survey*=clamp(.37+.48*fissures+1.52*chips.g+.68*(pores.z-.87),.24,1.95);
        survey=mix(survey,survey*vec3(1.13,.89,.59),smoothstep(.4,.55,patchRock.r+.29*chips.r+.28*wash.r));
        float soil=smoothstep(.31,.78,n.y+.17*micro.x)*smoothstep(.1,.34,wash.g+.31*patchRock.g);
        diffuseColor.rgb=mix(survey,vec3(.042,.057,.021)*(.42+1.23*micro.z),soil*.73);
      #endif
    `).replace('#include <normal_fragment_maps>',`
      vec3 detail=vec3(wt.z*micro.x+wt.y*micro.x,(1.-wt.y)*micro.y,wt.x*micro.x+wt.y*micro.y);
      normal=normalize(mat3(viewMatrix)*(n+(detail-n*dot(n,detail))*.87));
    `).replace('#include <lights_fragment_end>',`
      #include <lights_fragment_end>
      #if NUM_DIR_LIGHTS > 0 && !defined(PARAPET)
        float sun=smoothstep(1.74,3.33,directionalLights[0].color.r);
        float aspect=dot(mat3(viewMatrix)*n,directionalLights[0].direction);
        float crown=smoothstep(.65,1.17,vColor.g)*smoothstep(.37,.96,aspect);
        float warm=sun*crown*smoothstep(37.,72.,cliff.y);
        reflectedLight.indirectDiffuse*=vec3(.72,.81,.98);
        reflectedLight.directDiffuse*=mix(vec3(.58,.59,.62),vec3(2.54,1.11,.36),warm);
      #endif
    `)
 }
 return mat
}
function batch(scene,name,mat){
 const p=[],rgb=[],uv=[],idx=[]
 function surface(w,h,sample){
   const first=p.length/3
   for(let j=0;j<=h;j++)for(let i=0;i<=w;i++){
     const [x,y,z,k=1,s=z,t=y]=sample(i,j)
     p.push(x,y,z);rgb.push(k,k,k);uv.push(s,t)
     if(i&&j){
       const d=first+(w+1)*j+i
       idx.push(d-w-2,d-w-1,d,d-w-2,d,d-1)
     }
   }
 }
 function bake(shadow=true){
   const g=new T.BufferGeometry()
   for(const [key,buf,n] of [['position',p,3],['uv',uv,2],['color',rgb,3]])g.setAttribute(key,new T.Float32BufferAttribute(buf,n))
   g.setIndex(idx);g.computeVertexNormals();g.computeBoundingSphere()
   const o=new T.Mesh(g,mat);o.name=name;o.castShadow=shadow;o.receiveShadow=true;scene.add(o)
   return o
 }
 return {surface,bake}
}
// Paired fracture families. One set follows the dip of the beds and the
// other cuts through them, so each spur has a sunlit facet and a dark joint.
function fracture(x,y) {
 const cross=x-.27*y+1.7*noise(x*.043,y*.077)
 const tooth=Math.abs(2*noise(cross*.119,y*.026)-1)
 const rough=Math.abs(2*noise((cross+.12*y)*.33,y*.091)-1)
 const slip=noise(cross*.28,Math.floor((y+.29*x)*.37)*.21)
 const gap=Math.max(0,1-3.8*tooth)
 return {ridge:3.91*tooth+1.75*rough+1.61*slip-1.76*gap,
   light:(.61+.29*tooth+.21*slip)*(1-.59*gap)}
}
function escarpment(scene,W,mat){
 const wall=batch(scene,'Kestrel / cut limestone',mat)
 const rows=73
 // Cut the near wall in stepped sheets. Fold the crest back into the hill.
 wall.surface(572,rows+9,(i,j)=>{
   const z=588+i,lip=axis(z),t=Math.min(j/rows,1)
   const taper=smooth(588,663,z)*smooth(1160,1066,z)
   const H=taper*(35+27*noise(1,z*.018)+34*noise(0,z*.0041)
     +11*Math.abs(2*noise(.4,z*.095)-1)+5*noise(z*.51,.61))+1.5
   const rise=t**1.26*(H+3.5)-3.5
   let y=base(z)+rise
   const u=z+.06*rise,r=fracture(u,rise)
   const vein=noise(u*.84,rise*.51)
   const swell=3.89*noise(.03*u,.031*rise)+r.ridge+1.28*vein
   const foot=smooth(-1,13,rise)
   const scarp=noise(u*.42+.14*rise,rise*.62)-.5
   const split=Math.abs(2*noise(.78*u-.17*rise,.16*rise)-1)
   const face=lip+5.75+.112*Math.max(0,rise)+(.18+.83*foot)*Math.max(0,swell+1.06*scarp+1.36*split)
   let x=face
   if(j>rows){
     const q=(j-rows)/9
     x=mix(face,lip+59,q)
     y=mix(y,W.ground(x,z)-3,smooth(0,1,q))+taper*5*sin(PI*q)*vein
   }
   return [x,y,z,(.57+.57*foot)*r.light*(1-.44*smooth(7.1,2.1,swell)*foot)]
 })
 // Fractured bedding planes break through the main cut. Their roots run
 // into the wall, their exposed faces slope and fracture at different levels.
 const random=rand(82351)
 for(let at=636;at<1115;at+=2.7+random()*5.3){
   if(at>773&&at<842)continue
   const width=1.33+2.65*random(),height=7+random()*23
   const heel=-.72+random()**2*9
   const depth=1.45+random()*2.36,lean=(random()-.67)*.47
   const layer=Array.from({length:9},()=>[random(),random()])
   const points=[[1,-1],[.19,-.91],[-.47,-.78],[-.77,-.28],[-1,.30],[-.53,.78],[.33,.99],[1,.77]]
   wall.surface(8,10,(i,j)=>{
     const a=i%8,[dx,dz]=points[a],[tip,chisel]=layer[a]
     const t=j/10,h=heel+height*t
     const line=Math.min(1,(1-t)*4.72,t*4.5)
     const z=at+width*dz*line*(.81+.31*chisel)+lean*h
     const root=axis(z)+9.6+.18*h
     const step=(j===3||j===7)?.13:0
     const x=root+depth*dx*(.91+.32*tip-step)*line+7.7*(smooth(.25,0,t)+smooth(.72,1,t))
     const y=base(z)+h+line*((tip-.45)*width*1.35+dz*width*.32)
     return [x,y,z,(.55+.51*tip)*(1-step*2)*(.51+.49*smooth(0,.29,t))]
   })
 }
 talus(wall)
 wall.bake()
}

// Embed irregular shards beneath the gravel. Each course is a single mesh
// with the wall so the small rockfall adds no draw calls or unique textures.
function talus(wall){
 const r=rand(173190)
 for(let z=596;z<1150;z+=.27+r()*.98){
   if(z>exit-10&&z<mouth+10)continue
   const pile=noise(z*.12,.82)
   const count=Math.floor(1+4.5*pile)
   for(let k=0;k<count;k++){
     const at=z+1.63*(r()-.5)
     const size=(.061+.37*r()**2+.19*pile)*(k===0?1.13:.55)
     const offset=4.85+1.41*r()+size*.87
     const A=r()*PI*2,height=size*(.44+.84*r())
     const tint=.48+.68*r(),drift=.37*r()
     const sides=Array.from({length:6},()=>[.67+.39*r(),.29+.58*r()])
     wall.surface(6,3,(i,j)=>{
       const a=A+(i%6)*PI/3,[w,h]=sides[i%6]
       const scale=[.87,1,.60,.0][j]*w*size
       const b=at+1.16*scale*sin(a)
       return [axis(b)+offset+cos(a)*scale+drift*j*size*.25,
         base(b)+[-.22,.026,h*.83,.88][j]*height-.052,b,
         tint*[.33,.65,.87,1.26][j]]
     })
   }
 }
}

const ribs=64
// This function is also the exact planting grid for the trees on the pass.
// Fissures narrow up the face, while adjacent pinnacles lean into the massif.
function crown(i,z){
 const t=i/ribs,x=mix(-30,29,t)
 if(i===0||i===ribs)return [x,-4,.46]
 const fault=fracture(x+37,z-797)
 const ridge=Math.abs(2*noise((x-.18*z)*.101,z*.049)-1)
 const skirt=smooth(-30,-6,x)
 const spire=7*Math.exp(-((x-5)**2)/37)+11*Math.exp(-((x-16)**2)/42)
 const groove=4*Math.exp(-((x+1)**2)/19)
 const top=15+.88*x+ridge*3.7+fault.ridge*.63+spire-groove+5*noise(.1*x,.14*z)
 return [x,mix(-2,top,skirt),fault.light+.11]
}
export function kestrelSpruces(){
 const r=rand(726105),roots=[]
 for(let z=exit+1;z< mouth;z+=2){
   for(let i=6;i<=41;i+=2){
     const k=i+Math.floor(2*r()),v=z+Math.floor(2*r())
     const [d,h]=crown(k,v)
     if(h<3||d>14.5||v>=mouth)continue
     // Avoid near-vertical fracture faces and the exposed peaks. Small
     // hollows and wide rock shelves collect soil and support family groups.
     const steep=Math.hypot(crown(k+1,v)[1]-crown(k-1,v)[1],crown(k,v+1)[1]-crown(k,v-1)[1])
     const grove=noise(d*.13,v*.109)
     if(steep>6.4||r()>grove*.93)continue
     if(roots.some(p=>(p.x-axis(v)-d)**2+(p.z-v)**2<2.48**2))continue
     roots.push({x:axis(v)+d,z:v,y:base(v)+h,height:2.45+grove*4.43+r()**2*6.9})
   }
 }
 return roots
}

function passage(scene,mat){
 const bore=batch(scene,'Kestrel / hand-cut tunnel',mat)
 function rim(i){
   const t=(i-1)/(ribs-2)
   if(i===0||i===ribs)return [i?5.56:-5.56,-1]
   return [-5.56*cos(PI*t),2.7+5.56*sin(PI*t)]
 }
 const rows=45
 for(const [z,dir] of [[exit,-1],[mouth,1]]){
   bore.surface(ribs,rows,(i,j)=>{
     const t=j/rows,[dx,h]=rim(i),[end,top]=crown(i,z)
     const x=mix(dx,end,t),y=mix(h,top,t)
     const gap=Math.hypot(x,Math.max(y-2.7,0))-5.56
     const reveal=smooth(.89,3.4,gap)
     const q=fracture(x+dir*.13*y+dir*51,y)
     const blade=4.21*noise((x-.32*y)*.137,z*.772)+4.6*noise(.082*x,.047*y)
     const face=Math.max(.26,blade+q.ridge+noise(x*.92,y*.59))
     const offset=dir*face*reveal*smooth(1,.69,t)
     const worldZ=z+offset
     return [axis(worldZ)+x,base(worldZ)+y,worldZ,.31+.84*reveal*q.light]
   })
 }
 bore.surface(ribs,mouth-exit,(i,j)=>{
   const z=exit+j,[x,y]=rim(i)
   const f=Math.sin(PI*j/(mouth-exit)),rock=.39*(noise(i*.62,j*.74)-.5)*f
   return [axis(z)+x+rock,base(z)+y+rock,z,.074+.52*(1-smooth(0,10,Math.min(j,mouth-exit-j)))]
 })
 bore.surface(ribs,mouth-exit,(i,j)=>{
   const z=exit+j,[x,y,k]=crown(i,z)
   return [axis(z)+x,base(z)+y,z,k]
 })
 bore.bake()
}
function barrier(scene,W,mat){
 const blocks=batch(scene,'Kestrel / split stone parapet',mat),rng=rand(764)
 // Individual capstones project beyond the courses underneath.
 function block(a,b,left,right,floor,top,value){
   const q=.024+rng()**2*.096
   const corners=[[left+q,a],[right-q,a],[right,a+q],[right,b-q],[right-q,b],[left+q,b],[left,b-q],[left,a+q]]
   const lip=.039*(rng()-.32)
   const chip=corners.map(()=>rng()**3*.032)
   const cap=i=>top+chip[i%8]*-.79
   blocks.surface(8,3,(i,j)=>{
     let [x,z]=corners[i%8]
     if(j===0||j===3){x=mix(x,(left+right)/2,.1);z=mix(z,(a+b)/2,.045)}
     const y=[floor,floor+.038,cap(i)-.034,cap(i)][j]
     const age=j===0?.29:j===1?.68:j===2?.83:1
     return [axis(z)+x,base(z)+y+lip*(z-a),z,value*age,Math.min(z-a,b-z),y]
   })
   blocks.surface(4,1,(i,j)=>{
     const index=j?7-i:i
     const [x,v]=corners[index],z=mix(v,(a+b)/2,.045)
     return [axis(z)+mix(x,(left+right)/2,.1),base(z)+cap(index)+lip*(z-a),z,value,Math.min(z-a,b-z),cap(index)]
   })
 }
 for(let a=588;a<1160;a+=2){
   const b=a+2,x=axis(a),X=axis(b),len=Math.hypot(X-x,2)
   W.block((x+X)/2+5.82,a+1,.48,len+.07,Math.atan2(X-x,2),75)
   const inside=a>=exit&&a<mouth
   W.block((x+X)/2-(inside?5.59:5.14),a+1,inside?.19:.58,len+.05,Math.atan2(X-x,2),inside?45:1.02)
   if(inside)continue
   block(a,b,-5.49,-4.86,-.8,.27,.76+rng()*.44)
   const raised=(a%6)===0?.26:0
   const split=a+.65+rng()*.74
   for(const [l,r] of [[a,split],[split,b]]){
     block(l+.012,r-.012,-5.5,-4.84,.25,.49+raised,.82+rng()*.57)
     block(l+.004,r-.004,-5.55,-4.78,.451+raised,.622+raised+rng()*.048,.85+rng()*.51)
   }
 }
 blocks.bake()
}
export function kestrelPass(scene,world,stone,relief,rock,survey){
 const mat=mineral(stone,relief,rock,survey)
 escarpment(scene,world,mat)
 passage(scene,mat)
 barrier(scene,world,mineral(stone,relief,rock,survey,true))
}
