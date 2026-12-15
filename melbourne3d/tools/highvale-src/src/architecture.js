import * as T from 'three'
import {wearSheet} from './streets.js'
import {scans} from './patina.js'
import {bindHistory} from './probeHistory.js'
import {isMobile} from './mobileQuality.js'

// One material and a single recurring sheet for shutters, blinds, room interiors,
// shop windows and sign painting, shared by the whole district. No DOM text in play.
function random(seed){
 let x=seed|0
 return ()=>((x=(Math.imul(x,1664525)+1013904223)>>>0)/4294967296)
}
// Sheet indices 0..23 are reflective window bays. Other parts use
// architectural finishes on metric UVs. Texture and ambient shading
// are applied before lights; practical lights are introduced at dusk.
const WALL=-1,BRICK=-2,TILE=-3,RIB=-4,FOIL=-5,TIN=-6
// Distance to the same survey point drives both representations, even on
// façades set back from a balcony. Each pair shares a complementary mask.
const cityBlend=isMobile?[122,160]:[192,235],countryBlend=isMobile?[244,344]:[387,491]
const profileBlend=isMobile?[57,87]:[104,142],detailBlend=isMobile?[28,47]:[43,67]
function facadeMaterial(atlas,concrete,night,probe,eye){
 const material=new T.MeshStandardMaterial({roughness:.85,metalness:.015,vertexColors:true})
 material.onBeforeCompile=s=>{
   Object.assign(s.uniforms,{uBuildingSheet:{value:atlas},uBuildingStone:{value:concrete},uBuildingNight:night,districtMap:probe.map,districtOrigin:probe.origin,districtReady:probe.active})
   bindHistory(s)
   s.uniforms.uDistrictEye={value:eye}
   s.uniforms.uBuildingWear={value:wearSheet()}
   s.uniforms.uOldWall=scans.worn_plaster_wall
   s.uniforms.uOxide=scans.rusty_metal
   s.uniforms.uSoilPhoto=scans.park_dirt
   s.vertexShader='attribute vec2 finish; attribute vec3 districtLot; uniform vec2 uDistrictEye; varying vec2 vDistrictLOD; varying vec4 vSurface; varying vec3 vBuilding; varying float vCourse;\n'+s.vertexShader.replace('#include <begin_vertex>',`
     #include <begin_vertex>
     vSurface=vec4(uv,finish.x,finish.y/48.);vBuilding=position;
     // Each batch uses four vertices per face, lower edge first.
     vCourse=float((gl_VertexID%4)/2);
     float d=length(districtLot.xy*.125-uDistrictEye);
     float level=mod(districtLot.z,4.);
     vec2 span=districtLot.z>3.5?vec2(${countryBlend}):vec2(${cityBlend});
     if(level==1.)span=vec2(${profileBlend});
     if(level==2.)span=vec2(${detailBlend});
     vDistrictLOD=vec2(smoothstep(span.x,span.y,d),step(2.5,level));
   `).replace('#include <project_vertex>',`
     #include <project_vertex>
     if(vDistrictLOD.x==1.-vDistrictLOD.y)gl_Position=vec4(2.,2.,2.,1.);
   `)
   s.fragmentShader=`
    uniform samplerCube districtMap;
    uniform vec3 districtOrigin;
    uniform float districtReady;
    uniform sampler2D uBuildingSheet;
    uniform sampler2D uBuildingStone;
    uniform sampler2D uBuildingWear;
    uniform sampler2D uOldWall,uOxide,uSoilPhoto;
    uniform float uBuildingNight;
    varying vec4 vSurface;
    varying vec3 vBuilding;
    varying float vCourse;
    varying vec2 vDistrictLOD;
   `+s.fragmentShader.replace('#include <clipping_planes_fragment>',`
     #include <clipping_planes_fragment>
     if(vDistrictLOD.x>0.&&vDistrictLOD.x<1.){
       float threshold=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
       if((threshold<vDistrictLOD.x)!=(vDistrictLOD.y>.5))discard;
     }
   `).replace('#include <color_fragment>',`
    #include <color_fragment>
    float panel=vSurface.z;
    vec2 localST=vSurface.xy;
    bool isGlass=panel>-.5&&panel<23.5;
    float nightGain=vSurface.w;
    float roomTone=fract((panel+1.)*.618034);
    float paneLight=1.;
    vec2 runoffUV=vec2(vBuilding.x+vBuilding.z,vBuilding.y);
    float wallPatch=texture2D(uBuildingWear,runoffUV*vec2(.119,.081)).r;
    float streaksAtSill=texture2D(uBuildingWear,runoffUV*vec2(.544,.038)+wallPatch*.034).r;
    float rainTrace=smoothstep(.438,.67,streaksAtSill)*(.48+.59*wallPatch);
    if(panel< -8.5){
      // Far field uses the same floor count, bay width and colours as the real elevations.
      vec2 f=fract(localST),grid=floor(localST);
      float roll=fract(sin(dot(grid,vec2(11.128,19.437)))*5296.753);
      roomTone=roll;
      bool balcony=panel< -11.5;
      float xspan=panel< -10.5?.98:panel< -9.5?.74:.48;
      float yspan=vSurface.w;nightGain=0.;
      vec2 uv=(f-.5)/vec2(xspan,yspan)+.5;
      if(balcony)uv.y-=.123;
      vec2 coverage=max(fwidth(localST),vec2(.00001));
      vec2 aperture=smoothstep(-coverage*.48,coverage*.48,min(uv,1.-uv)*vec2(xspan,yspan));
      float fill=mix(aperture.x*aperture.y,xspan*yspan,smoothstep(.34,.99,max(coverage.x,coverage.y)));
      if(fill>.001){
        isGlass=true;
        nightGain=roll>.71?.52*fill:0.;
        vec3 cellTone=vec3(.056,.077,.092)*(.44+roll*.57)*(balcony?.67:1.);
        diffuseColor.rgb=mix(diffuseColor.rgb,cellTone,fill);
      }
    }else if(panel>-.5){
      diffuseColor.rgb*=texture2D(uBuildingSheet,localST).rgb;
      if(isGlass){
        // Work inside the padded atlas tile. Fade seals and blinds out
        // as a pane approaches a single pixel on the distant elevations.
        vec2 st=fract(localST*8.);
        vec2 px=max(fwidth(localST)*8.,vec2(.001));
        vec2 inset=min(st,1.-st);
        vec2 rubber=smoothstep(vec2(.014)-px*.5,vec2(.027)+px*.5,inset);
        float resolvable=1.-smoothstep(.09,.31,max(px.x,px.y));
        paneLight=mix(1.,.25+.75*rubber.x*rubber.y,resolvable);
        float sill=1.-smoothstep(.015,.277,st.y-.109*wallPatch);
        paneLight*=1.-(.165+.474*sill)*rainTrace;
        float shadow=1.-smoothstep(.02,.24,1.-st.y);
        diffuseColor.rgb*=1.-.33*shadow*resolvable;
        if(panel<15.5){
          float blind=smoothstep(.66-.5*px.y,.69+.5*px.y,st.y+roomTone*.36);
          float fabric=step(.46,roomTone)*blind*resolvable;
          vec3 shade=mix(vec3(.082,.097,.101),vec3(.175,.152,.115),roomTone);
          diffuseColor.rgb=mix(diffuseColor.rgb,shade,.34*fabric);
          diffuseColor.rgb*=.72+.46*roomTone;
          nightGain*=1.-.63*fabric;
        }
        diffuseColor.rgb*=paneLight;
      }else{
        // Exposed shop fascia and shutters collect moisture behind the lip.
        float discolour=rainTrace*(.39+.56*vCourse);
        diffuseColor.rgb*=1.-vec3(.367,.468,.565)*discolour;
        nightGain*=1.-.37*discolour;
      }
    }else{
      vec3 stain=texture2D(uBuildingStone,localST*.246).rgb;
      float grit=texture2D(uBuildingStone,localST*vec2(.095,.029)).g;
      diffuseColor.rgb*=.34+.91*stain+.357*grit;
      float base=smoothstep(.05,1.9,vBuilding.y+.1*stain.g);
      float streak=smoothstep(.25,.71,texture2D(uBuildingStone,vec2((vBuilding.x+vBuilding.z)*.324,vBuilding.y*.019)).g);
      float film=.69+.31*base;
      // Splash line near the curb and rain streaks below the first ledge.
      float damp=(1.-smoothstep(.05,2.95,vBuilding.y))*(1.-streak);
      diffuseColor.rgb*=film*(.881+.186*streak)*mix(vec3(1.),vec3(.71,.69,.626),damp);
      float salts=texture2D(uBuildingWear,localST*.621+wallPatch*.124).r;
      float lip=smoothstep(.27,.99,vCourse+.32*(wallPatch-.5));
      float drips=rainTrace*(.45+.62*lip);
      float splash=1.-smoothstep(.115,2.16,vBuilding.y+.77*salts-1.11*streaksAtSill);
      float crust=.45*salts+.39*wallPatch+.16*stain.g+.075*drips+.067*splash;
      float spall=smoothstep(.57,.637,crust);
      float chip=smoothstep(.631,.651,crust);
      vec3 weathered=texture2D(uOldWall,runoffUV*.243+vec2(.09,.12)*wallPatch).rgb;
      vec3 soilPhoto=texture2D(uSoilPhoto,runoffUV*.47).rgb;
      diffuseColor.rgb*=clamp(vec3(.68)+weathered*1.07,.7,1.34);
      diffuseColor.rgb=mix(diffuseColor.rgb,soilPhoto,.43*splash*spall);
      diffuseColor.rgb*=1.-vec3(.657,.679,.668)*drips;
      diffuseColor.rgb*=1.-vec3(.404,.469,.546)*spall*(.53+.45*splash);
      diffuseColor.rgb*=1.-vec3(.36,.388,.494)*splash*smoothstep(.29,.61,salts);
      // Pale exposed mortar and chipped plaster interrupt the darker splash band.
      diffuseColor.rgb=mix(diffuseColor.rgb,weathered*(.25+.63*stain),chip*(.19+.61*splash));
      if(panel< -4.5&&panel> -5.5){
         // Greenhouse: dust trapped under the polythene at the rail, soft
         // planting silhouettes, condensation and tension marks at the hoops.
         vec2 filmUV=vec2(vBuilding.x+vBuilding.z,vBuilding.y);
         float soil=texture2D(uBuildingStone,filmUV*vec2(.38,.66)).g;
         float plants=texture2D(uBuildingStone,filmUV*vec2(.067,.212)).g;
         float edge=pow(.5+.5*cos((vBuilding.x-20.5)*4.549+soil*.2),12.);
         float under=1.-smoothstep(.38,1.46,filmUV.y+.31*sin(filmUV.x*.76)+.28*soil);
         float weather=1.-smoothstep(0.,.68,filmUV.y);
         diffuseColor.rgb*=mix(vec3(.46,.58,.39),vec3(1.),1.-under);
         diffuseColor.rgb*=.54+.32*soil+.45*plants-.066*edge-.15*weather;
      }
      if(panel< -5.5){
        float rust=texture2D(uBuildingStone,localST*vec2(.39,.067)).g;
        diffuseColor.rgb*=.48+.76*rust;
        float oxide=smoothstep(.577,.708,streaksAtSill*.42+salts*.58+.062*splash);
         vec3 oxidized=texture2D(uOxide,runoffUV*.432).rgb;
         diffuseColor.rgb=mix(diffuseColor.rgb,oxidized,oxide*.87);
      }
      if(panel< -1.5&&panel> -3.5){
        bool brick=panel> -2.5;
        vec2 cell=localST*(brick?vec2(3.43,8.85):vec2(1.28,2.1));
        vec2 fw=max(fwidth(cell),vec2(.0001));
        if(brick)cell.x+=mod(floor(cell.y),2.)*.5;
        vec2 inset=.5-abs(fract(cell)-.5);
        vec2 joint=1.-smoothstep(vec2(0.),fw+vec2(brick?.036:.008),inset);
        float jointStrength=max(joint.x,joint.y)*(1.-smoothstep(.15,1.,max(fw.x,fw.y)));
        float unitTone=fract(52.982*fract(dot(floor(cell),vec2(.06711,.005838))));
        float wear=(unitTone-.5)*(1.-smoothstep(.17,.63,max(fw.x,fw.y)));
        diffuseColor.rgb*=1.+wear*(brick?vec3(.28,.24,.19):vec3(.11));
        diffuseColor.rgb*=1.-jointStrength*(brick?-.233:.149);
      }
      if(panel< -3.5){
        float D=panel< -5.5?localST.x*4.65:panel< -4.5?localST.y*.93:localST.x*9.8;
        float ripple=sin(6.283185*D)*(1.-smoothstep(.05,.49,fwidth(D)));
        diffuseColor.rgb*=1.+ripple*(panel< -4.5&&panel> -5.5?.044:.132);
      }
    }
   `).replace('#include <roughnessmap_fragment>',`
     #include <roughnessmap_fragment>
     if(isGlass)roughnessFactor=.181+.123*roomTone+.24*(1.-paneLight);
     if(panel< -4.5&&panel> -8.5)roughnessFactor=.608;
   `).replace('#include <emissivemap_fragment>',`
     #include <emissivemap_fragment>
     if(!isGlass){
       vec2 shadowUV=vec2((vBuilding.x+vBuilding.z)*.21,vBuilding.y*.092);
       float streaks=texture2D(uBuildingStone,shadowUV).g;
       float foot=1.-smoothstep(.04,.91,vBuilding.y+.086*streaks);
       diffuseColor.rgb*=mix(vec3(1.),vec3(.51,.52,.473),foot);
       if(panel>23.5&&panel<32.){
         float grain=texture2D(uBuildingStone,shadowUV*vec2(3.77,1.45)).g;
         diffuseColor.rgb*=.471+grain*.97;
       }
     }
     if(isGlass){
       vec3 reflected=inverseTransformDirection(reflect(-normalize(vViewPosition),normal),viewMatrix);
       float azimuth=(reflected.x+reflected.z)*9.;
       // Interpolate the distant skyline between adjacent directions. A hard
       // angular bin made the entire pane jump as the observer moved past.
       float block=floor(azimuth);
       float city=.122+.24*mix(fract(sin(block*8.17)*131.16),
         fract(sin((block+1.)*8.17)*131.16),smoothstep(.28,.72,fract(azimuth)));
       float sky=smoothstep(city-.131,city+.094,reflected.y);
       float retained=.68+.32*smoothstep(.152,.47,reflected.y);
       float glassGrid=clamp(.33+diffuseColor.g*6.65,.25,1.);
       float falloff=1.-smoothstep(.02,.64,reflected.y);
       float rowWave=cos(6.283185*(atan(reflected.y)*17.-.675));
       float row=smoothstep(-.64,-.27,rowWave);
       float litBand=row*.028*falloff;
       float fres=pow(1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.),3.);
       float displayCase=step(15.5,panel);
       vec3 rel=vBuilding-districtOrigin;
       float local=districtReady*(1.-smoothstep(19.,74.,length(rel)));
       if(local>.001){
         // Approximate the opposite side of the street, with parallax for close windows.
         vec3 dir=normalize(reflected*max(23.,length(rel)*1.84)+rel*.66);
          vec3 actual=probeRadiance(districtMap,dir,1.4+2.2*displayCase);
         float a=local*(.232+.45*fres)*(1.-.56*displayCase)*paneLight;
         diffuseColor.rgb*=1.-a;
         totalEmissiveRadiance+=min(actual,vec3(2.4))*a*vec3(.81,.92,.99);
       }
       totalEmissiveRadiance+=vec3(.36,.446,.48)*(.045+.078*fres+.175*sky*retained+litBand)*(.24+.76*glassGrid)*(1.-uBuildingNight*.858)*(1.-displayCase*.34)*paneLight;
       vec3 interior=mix(vec3(1.,.568,.284),vec3(.806,.861,.918),roomTone*roomTone);
       totalEmissiveRadiance+=interior*nightGain*uBuildingNight*(.14+diffuseColor.g*4.)*paneLight;
       totalEmissiveRadiance+=displayCase*diffuseColor.rgb*nightGain*vec3(.65,.545,.416);
     }else{
       totalEmissiveRadiance+=diffuseColor.rgb*(nightGain*(.163+uBuildingNight)+vec3(.019,.029,.05)*uBuildingNight);
     }
   `)
 }
 return material
}

const shades=new Map()
function rgb(color){
 if(!shades.has(color))shades.set(color,new T.Color(color))
 return shades.get(color)
}
const white=0xffffff,dark=0x303536,alum=0xa4a6a1,cement=0x9b9a8e,tar=0x555856,steel=0x6b7271
// Indexed quads are packed directly in world space, without allocating a
// separate Object3D or material for each repeated structural element.
class Batch {
 constructor(){
   this.pos=[];this.rgb=[];this.uv=[];this.style=[];this.n=[];this.idx=[];this.lots=[]
 }
 mark(b,country){this.lots.push({end:this.pos.length,x:Math.round(8*b.x),z:Math.round(8*b.z),country})}
 put(a,b,c,d,col,panel,glow,ao,low){
   const S=this.pos.length/3
   const dx=b[0]-a[0],dy=b[1]-a[1],dz=b[2]-a[2]
   const ux=d[0]-a[0],uy=d[1]-a[1],uz=d[2]-a[2]
   const i=dy*uz-dz*uy,j=dz*ux-dx*uz,k=dx*uy-dy*ux
   const m=127/Math.sqrt(i*i+j*j+k*k)
   if(!Number.isFinite(m))return
   const tint=rgb(col)
   let x0=0,y0=0,x1=1,y1=1
   if(panel>=0){
     const u=(panel%8)/8,v=1-Math.floor(panel/8)/8
     x0=u+.0016;y0=v-.1234;x1=u+.1234;y1=v-.0016
   }else{
     // Project on the dominant vertical plane and align the roof with the eaves.
     x0=(a[0]*dx+a[1]*dy+a[2]*dz)/(Math.sqrt(dx*dx+dy*dy+dz*dz)||1)
     y0=(a[0]*ux+a[1]*uy+a[2]*uz)/(Math.sqrt(ux*ux+uy*uy+uz*uz)||1)
     x1=x0+Math.sqrt(dx*dx+dy*dy+dz*dz)
     y1=y0+Math.sqrt(ux*ux+uy*uy+uz*uz)
   }
   this.uv.push(x0,y0,x1,y0,x1,y1,x0,y1)
   this.pos.push(...a,...b,...c,...d)
   for(let n=0;n<4;n++){
     const shadow=n<2?low*ao:ao
     this.rgb.push(Math.round(tint.r*shadow*255),Math.round(tint.g*shadow*255),Math.round(tint.b*shadow*255))
     this.n.push(Math.round(i*m),Math.round(j*m),Math.round(k*m))
     this.style.push(panel,Math.round(glow*48))
   }
   this.idx.push(S,S+1,S+2)
   if(c!==d)this.idx.push(S,S+2,S+3)
 }
 build(material,lod){
   if(!this.idx.length)return
   const g=new T.BufferGeometry()
   g.setAttribute('position',new T.Float32BufferAttribute(this.pos,3))
   g.setAttribute('normal',new T.Int8BufferAttribute(this.n,3,true))
   g.setAttribute('color',new T.Uint8BufferAttribute(this.rgb,3,true))
   g.setAttribute('uv',new T.Float32BufferAttribute(this.uv,2))
   g.setAttribute('finish',new T.Int8BufferAttribute(this.style,2))
   const points=new Int16Array(this.pos.length)
   let offset=0
   for(const {x,z,end,country} of this.lots){
     const code=lod+(country?4:0)
     while(offset<end){points[offset++]=x;points[offset++]=z;points[offset++]=code}
   }
   g.setAttribute('districtLot',new T.BufferAttribute(points,3))
   g.setIndex(this.idx);g.computeBoundingSphere()
   const obj=new T.Mesh(g,material)
   obj.name='Meridian / '+['shells','profiles','street detail','distant'][lod]
   obj.matrixAutoUpdate=false
   obj.castShadow=obj.receiveShadow=lod!==3
   return obj
 }
}

// Faces are authored in a local elevation. The caller's +Z is the frontage.
function exterior(b,layers){
 const {w,d,h}=b,seed=b.seed??Math.round(b.x*11+b.z*7)
 const rand=random(seed),choose=a=>a[Math.floor(rand()*a.length)]
 let layer=layers[0],sin,cos,detailTier=2
 const tier=n=>{layer=n===3||n<=detailTier?layers[n]:null}
 function side(n){
   const a=(b.yaw||0)+n*Math.PI*.5
   sin=Math.sin(a);cos=Math.cos(a)
 }
 side(0)
 const P=(x,y,z)=>[b.x+cos*x+sin*z,(b.y||0)+y,b.z+cos*z-sin*x]
 const quad=(a,b,c,d,col,panel=WALL,glow=0,ao=1,low=1)=>layer?.put(a,b,c,d,col,panel,glow,ao,low)
 function panel(x,y,z,width,height,col,tile=WALL,glow=0,ao=1,low=1){
   const l=x-width*.5,r=x+width*.5
   quad(P(l,y,z),P(r,y,z),P(r,y+height,z),P(l,y+height,z),col,tile,glow,ao,low)
 }
 // y denotes the base for all axis aligned solids.
 function box(x,y,z,width,height,depth,col,tile=WALL,ao=1,low=1){
   if(!layer)return
   const l=x-width*.5,r=x+width*.5,f=z+depth*.5,e=z-depth*.5,t=y+height
   const A=P(l,y,f),B=P(r,y,f),C=P(r,t,f),D=P(l,t,f)
   const E=P(l,y,e),F=P(r,y,e),G=P(r,t,e),H=P(l,t,e)
   quad(A,B,C,D,col,tile,0,ao,low)
   // For attached trim retain its profile but skip the buried rear surfaces.
   if(depth>.26||layer===layers[3]||b.type==='house'||b.type==='market')quad(F,E,H,G,col,tile,0,ao,low)
   if(width<.32||width<depth*8||depth>.29){
     quad(B,F,G,C,col,tile,0,ao,low);quad(E,A,D,H,col,tile,0,ao,low)
   }
   if(height<=.346||height<depth*5||depth>.28){
     quad(D,C,G,H,col,WALL,0,ao);quad(E,F,B,A,col,WALL,0,ao*.62)
   }
 }
 function beam(a,b,r,col,count=5){
   if(!layer)return
   const dir=new T.Vector3(b[0]-a[0],b[1]-a[1],b[2]-a[2]).normalize()
   const u=new T.Vector3(0,1,0)
   if(Math.abs(dir.y)>.98)u.set(1,0,0)
   const v=new T.Vector3().crossVectors(dir,u).normalize()
   u.crossVectors(v,dir)
   const at=(pt,i)=>{
     const angle=i*Math.PI*2/count
     const dx=r*Math.cos(angle),dy=r*Math.sin(angle)
     return [pt[0]+dx*u.x+dy*v.x,pt[1]+dx*u.y+dy*v.y,pt[2]+dx*u.z+dy*v.z]
   }
   let A=at(a,0),B=at(b,0)
   for(let i=1;i<=count;i++){
     const C=at(b,i),D=at(a,i)
     quad(B,A,D,C,col);A=D;B=C
   }
 }
 const Z=d*.5,X=w*.5
 function equipment(x,y,z,ao=1){
   box(x,y,z+.17,.91,.62,.35,0xc2bfb1,WALL,ao)
   if(layer===layers[1]||b.type==='house'){
     panel(x-.017,y-.062,z+.012,.957,.694,0x66645c,WALL,0,ao)
     for(const s of [-1,1])box(x+.317*s,y-.052,z+.147,.054,.054,.318,steel)
   }
   panel(x,y+.02,z+.351,.86,.58,white,25,0,ao)
 }
 function machine(x,z,cell=rand()<.6?26:27){
   box(x,.033,z+.367,1.13,1.87,.72,cell===26?0x9c3026:0xc3bfb0)
   panel(x,.075,z+.737,1.112,1.81,white,cell,.81)
   for(const s of [-1,1])box(x+s*.465,-.08,z+.4,.09,.155,.58,dark)
 }
 function glazing(x,y,z,width,height,cell,light,ao=1){
   panel(x,y,z,width,height,white,cell,light,ao,.79)
 }

 // Keep the valley silhouette intact across the long views from the ridge.
 // Reuse the actual eave, pitch and hip dimensions of the nearby roofs.
 function farmSilhouette(eave,siding,roofCol,hip=0){
   tier(3)
   box(0,-.45,0,w,eave+.45,d,siding,WALL,.88,.63)
   const x=X+.41,z=Z+.45,r=Math.max(x*.25,x-hip)
   for(let k=0;k<4;k++){
     side(k)
     if(k%2===0){
       const apex=P(r,h,0)
       quad(P(-x,eave,z),P(x,eave,z),apex,P(-r,h,0),roofCol)
       if(hip>0)quad(P(x,eave,z),P(x,eave,-z),apex,apex,roofCol)
       else{
         const peak=P(X,h,0)
         quad(P(X,eave,Z),P(X,eave,-Z),peak,peak,siding)
       }
     }
     const span=k%2?d:w,front=k%2?X:Z
     for(const s of [-1,1])panel(s*span*.245,eave*.247,front+.12,span*.18,eave*.432,0x4c5150)
   }
   side(0);tier(0)
 }

 function greenhouse(){
   const rise=h*.515,eave=h-rise,segments=32
   const ribs=Math.max(5,Math.round(d/1.37))
   const arch=(i,z,extra=0)=>{
     const theta=Math.PI*i/segments
     return P((X+extra)*Math.cos(theta),eave+(rise+extra)*Math.sin(theta),z)
   }
   const film=0xcdd8dd,channel=0x7d8885,shade=0x87968a
   tier(3)
   box(0,-.15,0,w,eave+.15,d,film,WALL,.88,.5)
   for(let i=0;i<segments;i+=4){
     const a=arch(i,Z),c=arch(i+4,Z),e=arch(i,-Z),f=arch(i+4,-Z)
     quad(a,e,f,c,film)
     quad(P(0,eave,Z),a,c,c,film)
     quad(P(0,eave,-Z),f,e,e,film)
   }
   tier(0)
   for(let i=0;i<segments;i++){
     const a=arch(i,Z),c=arch(i+1,Z),e=arch(i,-Z),f=arch(i+1,-Z)
     quad(a,e,f,c,film,FOIL,0,.89+.11*Math.sin((i+.5)*Math.PI/segments))
     const f0=P(0,eave,Z),f1=P(0,eave,-Z)
     quad(f0,a,c,c,0xc5cecb,FOIL)
     quad(f1,f,e,e,0xc5cecb,FOIL)
   }
   for(let i=0;i<2;i++){
     side(i*2)
     panel(0,-.15,Z,w,eave+.15,0xcad0ca,FOIL,0,.88,.39)
     const width=Math.min(w*.56,2.7),top=h*.713
     for(const s of [-1,1]){
       box(s*width*.5,-.09,Z+.03,.084,top+.2,.078,channel)
       const x=s*(width*.25+.015)
       panel(x,.07,Z+.04,width*.5-.043,top-.07,0xb6c1bb,FOIL,0,1,.54)
       box(x,1.02,Z+.058,width*.5,.045,.057,channel)
       box(s*.072,.938,Z+.108,.046,.251,.041,dark)
     }
     for(const y of [eave,top])box(0,y,Z+.028,y===eave?w:width+.42,.065,.086,channel)
     box(0,-.05,Z+.069,.054,top+.111,.061,channel)
     for(const s of [-1,1])box(s*w*.312,-.12,Z+.04,.047,2.24,.056,channel)
     side(i*2+1)
     // Smoky, doubled polyethylene side curtains with a rolled-up edge.
     panel(0,-.155,X,d,eave+.16,0xcdd6d2,FOIL,0,.89,.38)
     box(0,.06,X+.024,d,.22,.072,shade)
     box(0,eave-.08,X+.04,d,.107,.085,channel)
     box(0,1.115,X+.018,d,.061,.034,steel)
     for(let k=0;k<=ribs;k++)box(-Z+d*k/ribs,-.082,X+.023,.027,eave+.095,.035,channel)
     tier(2)
     for(let k=0;k<ribs;k++){
       const x=-Z+d*(k+.5)/ribs
       panel(x,.32,X+.006,d/ribs-.06,.756,choose([0x9ca59a,0x9ba699,0x9aa394]),FOIL,0,.93,.73)
     }
     for(const s of [-1,1])beam(P(s*(Z-.05),eave,X+.047),P(s*(Z-2.118),.18,X+.047),.023,alum)
     tier(0)
   }
   side(0)
   for(let k=0;k<=ribs;k++){
     const z=-Z+k*d/ribs,edge=k===0||k===ribs
     tier(edge?0:1)
     for(let i=0;i<segments;i++){
       const r=edge?.047:.018
       quad(arch(i,z+r,r*.41),arch(i,z-r,r*.41),arch(i+1,z-r,r*.41),arch(i+1,z+r,r*.41),edge?channel:0xb5b9b1)
     }
   }
   tier(1)
   for(const i of [6,16,26])beam(arch(i,-Z,.028),arch(i,Z,.028),.024,alum)
   for(let p=0;p<Math.floor(d/7);p++){
     const a=Z-2.796-p*7
     box(0,h-.014,a,.486,.067,3.053,0xb2bcb9)
     box(.068,h+.051,a,.392,.076,2.861,0xb9c4c1)
   }
   tier(2)
   for(const s of [-1,1]){
     for(let j=1;j<ribs;j+=2){
       const z=-Z+d*j/ribs
       box(s*(X+.058),.23,z,.071,.248,.049,0x7e766b)
       beam(P(s*(X+.109),.219,z),P(s*(X+.12),1.473,z),.016,0x56544a)
     }
     beam(P(s*(X+.116),.566,-Z),P(s*(X+.116),.566,Z),.028,0x827d70)
     box(s*.087,1.291,Z+.103,.061,.089,.032,alum)
   }
   panel(0,2.476,Z+.03,1.021,.339,alum,30)
   for(let j=0;j<6;j++)box(0,2.494+j*.056,Z+.05,1.018,.031,.037,steel)
   box(-.834,1.311,Z+.118,.391,.311,.05,0xc1beb3)
   panel(-.834,1.374,Z+.15,.36,.156,white,44)
   // Water feed and service fittings just beyond the end frame.
   const px=X-.419
   beam(P(px,-.077,Z+.18),P(px,1.137,Z+.18),.047,steel,9)
   beam(P(px-.281,1.085,Z+.17),P(px-.281,1.085,Z+.373),.037,steel,9)
   beam(P(px,1.11,Z+.18),P(px-.301,1.11,Z+.18),.053,steel,9)
   box(px-.26,1.164,Z+.18,.124,.036,.099,0xa54734)
   for(let i=0;i<3;i++){
     for(let k=0;k<20;k++){
       const turn=n=>P(px-.281+Math.cos(n*.31416)*.292,.739+Math.sin(n*.31416)*.352,Z+.224+i*.046)
       beam(turn(k),turn(k+1),.023,0x455954)
     }
   }
 }
 function roof(roofCol,hip,eave){
   const x=X+.41,z=Z+.45
   const ridge=Math.max(x*.25,x-hip)
   const sides=hip>0
   for(let i=0;i<2;i++){
     side(i*2)
     const L=P(-ridge,h,0),R=P(ridge,h,0)
     quad(P(-x,eave,z),P(x,eave,z),R,L,roofCol,TIN)
     quad(P(-x,eave-.038,z),P(-ridge,h-.038,0),P(ridge,h-.038,0),P(x,eave-.038,z),dark)
     if(sides){
       const apex=P(x-hip,h,0)
       quad(P(x,eave,z),P(x,eave,-z),apex,apex,roofCol,TIN)
       beam(P(x,eave,z),R,.064,roofCol)
       beam(P(-x,eave,z),L,.064,roofCol)
     }else{
       const peak=P(X,h,0)
       quad(P(X,eave,Z),P(X,eave,-Z),peak,peak,0xd2cbb9,WALL,0,.67)
       for(const s of [-1,1]){
         beam(P(s*x,eave,z),s>0?R:L,.085,roofCol)
         box(s*X,eave-.17,0,.14,.182,d+.335,dark)
       }
     }
     box(0,eave-.114,z-.022,2*x,.131,.114,roofCol)
     box(0,eave-.153,z+.028,2*x+.044,.082,.085,steel)
     tier(2)
     for(const s of [-1,1]){
       beam(P((X-.082)*s,-.05,Z+.112),P((X-.082)*s,eave-.417,Z+.112),.041,steel,7)
       beam(P((X-.082)*s,eave-.417,Z+.112),P((X-.082)*s,eave-.125,z),.041,steel)
     }
     const steps=Math.max(5,Math.round(w/.823))
     for(let k=0;k<steps;k++)box(-X+(k+.5)*w/steps,eave-.165,Z+.17,.071,.078,.443,0x554842)
     if(sides){
       const n=Math.round(z/.28)
       for(let i=1;i<n;i++){
         const f=i/n,r=x+(ridge-x)*f
         box(0,eave+(h-eave)*f,z*(1-f),r*2,.023,.041,roofCol)
       }
     }
     tier(0)
   }
   side(0)
   box(0,h-.024,0,ridge*2,.12,.196,roofCol)
 }
 function shed(){
   const high=h-.085,low=high-.57
   const e=Z+.21,x=X+.215
   tier(3)
   box(0,-.45,0,w,low+.721,d,0x8f745e)
   quad(P(-x,high,e),P(x,high,e),P(x,low,-e),P(-x,low,-e),0x978b7d)
   tier(0)
   box(0,-.45,0,w,low+.45,d,0x93755b,RIB,.65)
   quad(P(-x,high,e),P(x,high,e),P(x,low,-e),P(-x,low,-e),0x978b7d,TIN)
   quad(P(-x,high-.04,e),P(-x,low-.04,-e),P(x,low-.04,-e),P(x,high-.04,e),woodDark)
   box(0,high-.092,0+.5*d+.133,w+.51,.113,.152,0x645843)
   for(let i=0;i<4;i++){
     side(i)
     const front=i===0,span=i%2?d:w,z=i%2?X:Z
     const bays=Math.ceil(span/1.76)
     for(let j=0;j<bays;j++){
       const ww=span/bays,x=-span*.5+(j+.5)*ww
       const y0=front?high:i===2?low:low+(high-low)*(.5+(i===1?-x:x)/span)
       const t0=y0-(i%2?(i===1?-1:1)*(high-low)*.5/bays:0)
       const t1=2*y0-t0,A=x-ww/2,B=x+ww/2
       quad(P(A,-.06,z+.014),P(B,-.06,z+.014),P(B,t1,z+.014),P(A,t0,z+.014),choose([white,0xdacab7,0xeee3ce]),28+(j%2),0,.98,.5)
       box(A,-.143,z+.044,.09,t0+.142,.11,woodDark)
     }
     for(const y of [.14,low-.22])box(0,y,z+.042,span,.074,.076,woodDark)
   }
   side(0)
   panel(.25,.024,Z+.098,w*.53,high*.854,0x403831)
   for(const side of [-1,1]){
     const x=side*w*.16+.25
     box(x,.03,Z+.128,w*.243,high*.846,.05,0x524438)
     panel(x,.047,Z+.159,w*.238,high*.832,0xdfc8b4,29)
     beam(P(x-w*.119,.179,Z+.182),P(x+w*.119,high*.78,Z+.182),.061,woodDark,4)
   }
   box(.22,high*.862,Z+.112,w*.81,.11,.095,steel)
   for(const s of [-1,1])box(.25+s*.292,high*.413,Z+.198,.051,.193,.078,alum)
 }
 const woodDark=0x453a32
 function market(){
   const eave=h*.673
   farmSilhouette(eave,0xede5d3,0x764d4a)
   box(0,-.203,0,w,eave+.205,d,0xede5d3,RIB,1,.69)
   roof(0x764d4a,0,eave)
   const bays=Math.max(2,Math.round(w/5.75)),width=w/bays
   for(let j=0;j<bays;j++){
     const x=-X+(j+.5)*width
     if(j===bays-1){
       glazing(x,.21,Z+.025,width*.825,eave-.63,22,.31)
       box(x,1,Z+.036,width*.83,.043,.072,alum)
     }else{
       panel(x,.01,Z+.013,width*.814,eave-.42,0xddd9d2,24,0,.91,.79)
       box(x,eave-.432,Z+.101,width*.85,.243,.188,alum)
     }
     const a=-X+j*width
     box(a+.122,.019,Z+.093,.223,eave-.03,.225,0xcdc6ba)
   }
   const x=X-width*.5,z=Z+1.43
   const canopy=width*.866
   for(const s of [-1,1]){
     box(x+s*(canopy/2-.059),-.05,z-.068,.084,eave-.227,.086,alum)
     const peak=P(x,eave+.271,Z+.72),a=P(x+s*canopy/2,eave-.334,z),b=P(x+s*canopy/2,eave-.334,Z+.032)
     quad(s>0?a:b,s>0?b:a,peak,peak,0xfff9e5)
   }
   const peak=P(x,eave+.271,Z+.72)
   quad(P(x-canopy/2,eave-.334,z),P(x+canopy/2,eave-.334,z),peak,peak,0xfaf4e6)
   quad(P(x+canopy/2,eave-.334,Z+.032),P(x-canopy/2,eave-.334,Z+.032),peak,peak,0xfaf4e6)
   box(x,eave-.497,z,canopy+.033,.17,.077,0xeae4d6)
   for(const s of [-1,1]){
     box(x+s*(canopy/2-.032),eave-.453,Z+.712,.064,.124,1.412,0xe5ded0)
     beam(P(x+s*canopy*.5,eave-.345,z),P(x+s*canopy*.5,eave-.791,z-.442),.023,steel)
   }
   box(x-.06,-.146,Z+.4,canopy,.256,.77,cement)
   box(x-.54*width,1.014,Z+.232,.714,1.54,.148,0x395231)
   panel(x-.54*width,1.044,Z+.315,.686,1.474,white,48,.24)
   machine(-X+.825,Z+.043)
   const signX=x-width*.311
   box(x,eave-.841,Z+.131,width*.491,.447,.128,0x544d43)
   panel(x,eave-.811,Z+.207,width*.479,.389,white,44,.73)
   const post=X-width*.064
   for(const s of [-1,1]){
     box(s*(X-.122),-.153,Z+.08,.122,eave+.025,.149,0x908f85)
     for(const y of [.232,1.361,2.3])box(s*(X-.122),y,Z+.113,.133,.066,.153,steel)
   }
   for(let i=0;i<bays-1;i++){
     const center=-X+(i+.5)*width
     for(const s of [-1,1]){
       box(center+s*width*.412,.022,Z+.051,.081,eave-.453,.141,0x8d8a7c)
       box(center+s*width*.143,.457,Z+.061,.168,.048,.06,dark)
     }
     panel(center,eave-.36,Z+.211,1.135,.208,white,44,.049)
     for(let q=0;q<2;q++)box(center-.742+q*1.414,eave-.331,Z+.188,.073,.176,.096,steel)
   }
   tier(1)
   // Menu board and awning uprights.
   box(signX,.027,Z+.693,.688,1.023,.09,woodDark)
   panel(signX,.171,Z+.744,.591,.819,white,48,.08)
   for(const s of [-1,1])beam(P(signX+s*.283,.86,Z+.661),P(signX+s*.283,-.053,Z+.874),.029,0x6b4c32,4)
   for(const y of [.246,.748])box(post,y,Z+.263,.48,.08,.337,steel)
   box(post,.292,Z+.18,.469,.571,.21,0xb2b0ab)
   panel(post,.354,Z+.301,.421,.472,white,30,0,.82)
   tier(1)
   for(let i=0;i<3;i++){
     const cx=x+width*.332-i*.583
     box(cx,.11,Z+.552,.539,.718,.42,choose([0x8e694d,0x947059,0x735239]))
     for(const s of [-1,1])box(cx+s*.243,.124,Z+.785,.041,.694,.037,0x71432b)
     box(cx,.556,Z+.797,.174,.094,.021,0xdfd7b8)
     for(let k=0;k<4;k++)box(cx,.176+k*.163,Z+.777,.541,.047,.032,woodDark)
     for(let j=0;j<6;j++)box(cx-.159+j%3*.153,.828,Z+.441+.169*Math.floor(j/3),.141,.115+rand()*.045,.143,choose([0xc68f37,0x728244,0xab4421]))
   }
 }
 function house(){
   const eave=h*.793,stories=eave>4.65?2:1,floor=(eave-.29)/stories
   const siding=choose([0xd5caba,0xddd9c8,0xbab6a8,0xc1b7a5])
   // Carry the footing down into the hillside without shifting the entrance.
   box(0,-.45,0,w,.785,d,cement)
   box(0,.29,0,w,eave-.28,d,siding,TILE,1,.82)
   const tile=choose([0x4c5159,0x5a5c60,0x6f5546,0x41494c]),hip=Math.min(w*.23,d*.397)
   farmSilhouette(eave,siding,tile,hip)
   roof(tile,hip,eave)
   for(let k=0;k<4;k++){
     side(k)
     const span=k%2?d:w,z=k%2?X:Z,count=Math.max(2,Math.round(span/(k%2?4:3.12)))
     for(let i=0;i<stories;i++){
       const base=.29+i*floor
       for(let j=0;j<count;j++){
         const x=-span/2+(j+.5)*span/count
         const width=Math.min(k%2?1.192:2.145,span/count*.728)
         if(k===0&&j===0&&i===0){
           box(x,.03,z+.37,1.963,.155,.731,cement)
           box(x,.174,z+.197,1.853,.129,.421,cement)
           panel(x,.28,z+.029,1.427,2.07,white,31)
           box(x+.421,1.12,z+.078,.052,.379,.042,alum)
           box(x,2.422,z+.433,2.16,.114,.962,woodDark)
           box(x+.802,1.307,z+.055,.116,.217,.089,steel)
           continue
         }
         const half=k===0&&i===1
         const y=base+(half?.116:.76),wh=Math.min(floor-.31,half?2.066:1.27)
         box(x,y-.063,z+.056,width+.139,wh+.124,.122,woodDark)
         glazing(x,y,z+.123,width,wh,Math.floor(rand()*8),rand()>.73?.78:0)
         box(x,y+wh+.08,z+.178,width+.31,.062,.379,woodDark)
         if(half){
           box(x,base,z+.28,width+.39,.132,.65,0x68645b)
           box(x,base+.12,z+.613,width+.347,.742,.096,0x908878)
           box(x,base+.96,z+.61,width+.35,.059,.064,dark)
           for(const s of [-1,1])box(x+s*(width*.5+.111),base+.114,z+.61,.057,.852,.049,dark)
         }
       }
     }
     if(k%2===1)equipment(0,.08,z+.032)
   }
 }
 switch(b.type){
   case 'greenhouse':return greenhouse()
   case 'shed':return shed()
   case 'market':return market()
   case 'house':return house()
 }

 const flats=b.type==='apartment',shop=b.type==='shop',tower=b.type==='tower'
 const style=Math.floor(rand()*5)
 const skin=flats?
   choose([0xb5ad99,0xe3ddc9,0xcac6b7,0x656565,0x92786b,0xd6d4cf]):
   tower?choose([0x475564,0x586975,0x353f49,0x777b7e]):
   choose([0xd3cfc1,0xa8a59e,0xb7b3ac,0x939b9f,0x827369,0x7c635b,0xa19a87,0xcbd0cc,0x747373,0xc6bba7])
 const facade=skin===0x92786b||skin===0x7c635b?BRICK:tower?WALL:choose([TILE,WALL,TILE])
 const frame=choose([0x555758,0xa7a89e,0x888d8e,0x706e68,0xcecbc1])
 const ink=choose([0x272a2b,0x393a3a,0x454641])
 const paneTint=tower?choose([0x88a3b6,0xb9e1f9,0x889caa,0xa9b8c4]):
   choose([0xcdd9da,0xe2e0ca,0xd7ecec,0xe5e2db,0xd8dfdf])
 const depth=flats?1.31:shop?.34:.384
 const ground=Math.min(h*.49,flats?3.23:shop?3.658:4.123)
 const top=h-(tower?.61:.554)
 const floors=Math.max(1,Math.round((top-ground)/(tower?3.68:flats?2.902:3.241)))
 const level=(top-ground)/floors
 const balconySpan=flats&&style===2?Math.min(.25*w,6):0
 const rail=choose([0xc1c6c3,0x6e7372,0xa7a598])
 const stone=choose([0x858378,0x6d6a65,0x787571])
 const frontage=random(seed^0x461a70)
 const urbanAxis=Math.abs(b.x)<38||Math.abs(b.z+976)<35||Math.abs(b.z+592)<35
 const baseTint=[0x8b8477,0x756d69,0x535b60,0x847067,0x9e9683,0x455360][Math.abs(seed)%6]
 const shopIds=[0,1,2,3,4,5,6,7,8,9,10,11,13,14]
 const awnings=[0x296043,0x694839,0x9b362a,0x256f69,0x29517d,0x6b604e,0x283d6b,0x962820,0x3d6d84,0xbd732a,0x2f7183,0xa45931,0x5c704d,0x542e22,0x304a70]
 const glassCell=()=>Math.floor(rand()*8)
 const lit=()=>rand()<(flats?.43:.31)?.23+rand()*.91:0

 function distanceBlock(){
   tier(3)
   box(0,-.31,0,w,ground+.31,d,stone,facade,.64,.57)
   for(let k=0;k<4;k++){
     side(k)
     const span=k%2?d:w,z=(k%2?w:d)*.5
     const front=k===0
     const bays=front&&flats?4.24:tower?3.005:style===1?2.051:3.956
     const strip=tower||(!flats&&!shop&&(style===0||style===3))
     const ratio=tower?.889:strip?.635:.566
     const nx=Math.max(2,Math.round(span/bays))
     const kind=flats&&front?-12:strip?-11:flats&&k%2?-9:-10
     panel(0,ground,z,span,top-ground,skin,kind,ratio,.915,.83)
     const st=layer.uv
     st.splice(st.length-8,8,0,0,nx,0,nx,floors,0,floors)
   }
   side(0)
   box(0,top,0,w,h-top,d,skin)
   box(w*.13,h,d*.08,w*.28,tower?3.41:2.15,d*.35,stone)
   tier(0)
 }
 distanceBlock()
 function entrance(x,y,z,width,ht){
   const a=Math.min(2.84,width*.62)
   const left=(width-a)*.5
   for(const s of [-1,1]){
     glazing(x+s*(a+left)*.5,y+.15,z,left-.019,ht-.15,21,.52,.85)
     box(x+s*a*.5,y,z+.013,.091,ht,.134,ink)
   }
   glazing(x,y+.033,z,a,ht-.033,23,.43)
   box(x,y+.027,z+.056,a,.075,.117,ink)
   for(const s of [-1,1])box(x+s*.157,y+1.044,z+.08,.038,.354,.048,alum)
   const reach=flats?1.79:1.04
   box(x,y+ht,z+reach*.5,width+.093,.152,reach,ink)
   tier(1)
   panel(x,y+ht+.036,z+reach+.009,width-.066,.044,alum)
   for(const s of [-1,1])box(x+s*width*.293,y+ht-.033,z+reach*.71,.415,.036,.156,0xebd1a1)
   tier(0)
 }
 function shopBay(x,width,z,height,index,id){
   const shut=frontage()<(shop?.142:.068)
   const canopy=!shut&&frontage()<(tower?.297:.69)
   const widthSign=width*(shut?.714:.966)
   const ht=Math.max(2.54,height-.927)
   if(shut){
     panel(x,.023,z,width-.081,ht,white,24,0,.69,.78)
     box(x,ht-.07,z+.06,width,.174,.172,steel)
   }else{
     const n=Math.max(2,Math.round(width/2.372))
     const entry=Math.floor(frontage()*n)
     for(let k=0;k<n;k++){
       const door=entry===k,x0=x-width*.5+width/n*(k+.5),u=width/n
       const y=door?.054:.313
       glazing(x0,y,z,u-.025,ht-y,door?22:16+Math.floor(frontage()*5),door?.517:.85,.94)
       tier(2)
       if(door){
         for(const s of [-1,1])box(x0+s*.107,1.06,z+.076,.039,.416,.068,alum)
         box(x0,.022,z+.067,u,.065,.134,steel)
       }else box(x0,.256,z+.045,u,.091,.128,cement)
       box(x0+u*.5,0,z+.04,.076,ht,.106,ink)
       tier(0)
     }
   }
   const signH=Math.min(height-ht-.211,.8,widthSign*.159)
   const signY=ht+.035
   box(x,signY-.031,z+.154,widthSign+.093,signH+.059,.311,ink)
   panel(x,signY,z+.327,widthSign,signH,white,32+id,shut?.093:.921)
   tier(1)
   if(canopy){
     const awn=awnings[id]
     const a=x-width*.495,c=x+width*.495,lip=ht-.304
     const reach=flats?1.196:1.067
     const left=P(a,lip,z+reach),right=P(c,lip,z+reach)
     const L=P(a,ht,z),R=P(c,ht,z)
     quad(left,right,R,L,awn)
     quad(L,R,right,left,awn,WALL,0,.48)
     panel(x,lip-.134,z+reach,width*.99,.137,awn)
     panel(x,lip-.112,z+reach+.009,width*.989,.021,0xe4d5b8)
     const e=P(a,lip,z),f=P(c,lip,z)
     quad(left,L,e,e,awn,WALL,0,.72)
     quad(R,right,f,f,awn,WALL,0,.72)
     tier(2)
     for(const s of [-1,1]){
       const px=x+s*width*.487
       beam(P(px,lip-.17,z),P(px,lip,z+reach),.019,steel,4)
     }
   }else if(!shut){
     box(x,ht-.077,z+.117,width*.997,.103,.398,steel)
   }
   if(!index&&!tower&&!shut&&!canopy&&frontage()<.47){
     // A small menu plaque on the side jamb, above pedestrian clearance.
     const u=x-width*.471
     box(u,ht+.107,z+.481,.124,.057,.433,ink)
     box(u,ht-.36,z+.702,.302,.529,.046,ink)
     panel(u,ht-.355,z+.733,.294,.519,white,48+(id%8),.364)
   }
   tier(0)
 }
 function vendingBay(x,z,width){
   // The entire alcove, including the machines, sits inside the building box.
   panel(x,.02,z,width,2.922,baseTint,TILE,0,.73,.421)
   box(x,2.499,z+.578,width,.149,1.183,ink)
   tier(1)
   machine(x-.677,z+.247,26)
   if(width>3.66)machine(x+.551,z+.247,27)
   const u=x+width*.398
   panel(u,1.106,z+.045,.595,1.138,white,56+Math.floor(frontage()*2),.325)
   panel(x,2.525,z+1.182,width*.916,.047,0xe4ca9f,WALL,.847)
   tier(0)
 }
 function plinth(){
   box(0,-.24,-depth*.5,w,ground+.24,d-depth,stone,facade,.78,.42)
   box(0,-.115,-depth*.5,w+.055,.328,d-depth+.045,ink)
   const z=Z-depth+.051
   const shops=shop||(!flats&&!tower&&rand()<.57)
   const n=Math.max(2,Math.round(w/(shops?7.7:5.76)))
   const bay=w/n,door=Math.floor(rand()*n)
   const next=(door+1)%n
   const kiosk=flats&&frontage()<(urbanAxis?.68:.31)?(door+n-1)%n:-1
   const retail=urbanAxis||frontage()<(tower?.25:flats?.39:.48)
   const brand=Math.floor(frontage()*shopIds.length)
   const lower=flats||tower||style===1?baseTint:skin
   for(let i=0;i<=n;i++){
     const x=-X+i*bay
     const column=flats?.441:tower?.331:.287
     const edge=i===n||i===0
     const height=ground-.025
     box(x+(edge?(i?-1:1)*column*.5:0),-.11,Z-depth*.47,column,height+.12,depth+.057,lower,facade,.86,.65)
     if(i===n)continue
     const mid=x+bay*.5
     if(shops||retail&&i!==door&&i!==kiosk&&(i===next||flats&&frontage()<.48||tower&&i===(next+1)%n)){
       const retailZ=flats?Z-.319:z
       shopBay(mid,bay-column-.032,retailZ,ground,i,shopIds[(brand+i*5)%shopIds.length])
     }else if(i===door){
       entrance(mid,.041,z,bay-column-.23,height-.57)
       if(!flats){
         const signW=Math.min(bay*.597,3.43)
         const code=(tower?[46,38,36,40]:[38,42,36,40])[brand%4]
         panel(mid,height-.36,z+.034,signW,.265,white,code,.49)
       }
     }
     else if(i===kiosk)vendingBay(mid,z,bay-column-.042)
     else if(flats){
       if(i%3===1){
         panel(mid,.041,z,bay*.766,height-.482,0xaca898,24,0,.72,.69)
         panel(mid,height-.392,z+.03,2.014,.258,white,47,.451)
       }else{
         panel(mid,.065,z,bay-column-.023,height-.145,baseTint,TILE,0,.869,.587)
         tier(1)
         glazing(mid+.21,.572,z+.052,bay*.431,height-.954,glassCell(),lit(),.59)
         equipment(mid-bay*.319,1.76,z+.071,.77)
         tier(0)
       }
     }else{
       const count=Math.max(2,Math.round(bay/1.795)),blinds=frontage()>.49
       for(let k=0;k<count;k++){
         const u=(bay-column)/count
         const slot=blinds?8+Math.floor(frontage()*8):21
         glazing(x+column*.5+(k+.5)*u,.192,z,u-.025,height-.463,slot,.273,.79)
       }
     }
   }
   box(0,ground-.187,Z-depth*.5,w+.062,.252,depth+.19,skin,facade,.82)
   for(let i=1;i<4;i++){
     side(i)
     const span=i%2?d-depth:w,offset=i===1?depth*.5:i===3?-depth*.5:0
     const n=Math.max(2,Math.round(span/4.53)),outside=(i%2?X:Z)+.037
     for(let k=0;k<n;k++){
       const mid=offset-span*.5+(k+.5)*span/n
       if(i===2&&k===0){
         panel(mid,.03,outside,Math.min(3.74,span/n-.224),ground-.56,0xb4b0a9,24)
       }else if(!flats||k%2===0){
         const loft=flats?1.66:.552
         glazing(mid,loft,outside,span/n*.75,ground-loft-.61,glassCell()+8,lit(),.65)
       }else{
         panel(mid,1.42,outside,1.135,.692,alum,30)
         if(i!==2&&k===1){
           tier(1)
           equipment(mid,2.218,outside+.01,.878)
           box(mid+.555,.087,outside+.046,.046,2.467,.062,frame)
           tier(0)
         }
       }
     }
   }
   side(0)
 }

 function apartment(){
   const span=w-balconySpan
   const offset=balconySpan*.5
   const n=Math.max(2,Math.round(span/4.24)),bay=span/n
   const z=Z-depth
   if(balconySpan){
     box(-X+balconySpan*.5,ground,Z-depth*.5,balconySpan,top-ground,depth,skin,facade)
   }
   for(let i=0;i<=n;i++){
     if(i===0||i===n||style===4){
       const x=offset-span*.5+bay*i+(i===0?.106:i===n?-.106:0)
       box(x,ground,z+.614,.206,top-ground,1.242,skin,facade,.87)
     }
   }
   for(let k=0;k<floors;k++){
     const y=ground+k*level
     const face=style===3&&k%2?0xb4aca1:skin
     // Full-depth projecting balconies and continuous handrails, as on the avenue.
     box(offset,y-.115,Z-depth*.5,span,.218,depth+.081,skin,facade)
     box(offset,y+.083,Z-.049,span-.016,.809,.153,face,facade,.94,.83)
     box(offset,y+.912,Z-.049,span,.039,.147,rail)
     tier(1)
     box(offset,y+1.143,Z-.044,span,.045,.049,rail)
     tier(0)
     if(balconySpan)glazing(-X+balconySpan*.5,y+.72,Z+.027,balconySpan*.737,level*.47,glassCell(),lit())
     for(let j=0;j<n;j++){
       const x=offset-span*.5+(j+.5)*bay
       glazing(x+.255,y+.145,z+.039,bay*.616,level-.582,glassCell(),lit(),.614)
       tier(1)
       const sx=x+bay*.5
       if(j<n-1&&style!==4)box(sx,y+.077,z+.588,.063,level-.136,1.171,0xc5c1b5,WALL,.76)
       if(rand()<.67){
         const left=x-.354*bay
         if(k<4)equipment(left,y+level-1.139,z+.014,.704)
         else panel(left,y+level-1.13,z+.038,.882,.57,white,25,0,.7)
       }
       if(j<n-1){
         box(sx,y+.911,Z-.043,.043,.246,.057,rail)
         for(let l=-1;l<=1;l++)panel(sx+.183*l,y+.358,Z+.039,.094,.413,steel)
       }
       tier(2)
       if(k<3){
         for(let r=1;r<=2;r++)box(x+bay*(r/3-.5),y+.917,Z-.037,.026,.236,.041,rail)
         box(x,y+1.021,Z-.043,bay,.027,.034,rail)
         if(rand()<.22){
           box(x+.147,y+1.76,z+.714,bay*.56,.034,.041,steel)
           box(x+.028,y+.995,z+.689,.584,.753,.055,choose([0x7d9399,0xbeb7a9,0xac9486]))
           for(const s of [-1,1])box(x+.147+s*bay*.26,y+1.724,z+.709,.026,level-1.817,.036,steel)
         }
       }
       tier(0)
     }
   }
 }

 function elevation(face){
   const front=face===0,back=face===2,span=front||back?w:d-(flats?depth:0)
   const shift=flats&&!back?(face===1?.5:-.5)*depth:0
   const z=(front?Z:back?Z:X)
   const ribbon=tower||(!flats&&!shop&&(style===0||style===3))
   const fins=!flats&&!tower&&style===1
   const blank=flats&&!back&&style!==1||!tower&&!front&&!back&&style===4
   const n=Math.max(2,Math.round(span/(ribbon?3.005:fins?2.051:3.956)))
   const u=span/n
   const rim=style===4&&front?.307:.118
   const ratio=tower?.889:ribbon?.635:style===1?.657:.554
   const columns=Array.from({length:n},(_,j)=>!blank||j===0||j===n-1||rand()>.84)
   for(let j=0;j<=n;j++){
     const x=shift-span*.5+j*u
     if(fins&&j>0&&j<n)box(x,ground,z+.137,.135,top-ground,.371,skin)
     else if(tower&&j%4===0&&j!==0&&j<n&&style===2)box(x,ground,z+.083,.133,top-ground,.211,frame)
   }
   for(let k=0;k<floors;k++){
     const base=ground+level*k
     const y=base+(1-ratio)*level*.551
     const height=level*ratio
     if(ribbon){
       const band=tower?.159:.124
       box(shift,y-.085,z+.074,span+.015,band,.18,tower?frame:skin,facade,.828)
     }else if(style===4){
       tier(1);box(shift,base,z+.053,span,.072,.147,frame)
     }
     tier(0)
     const blinds=rand()<.621
     for(let j=0;j<n;j++){
       if(!columns[j])continue
       const x=shift-span*.5+(j+.5)*u
       const ww=ribbon?u-.02:fins?u*.826:u*(style===4?.605:.72)
       const slot=flats||shop?glassCell():8+glassCell()
       const light=blinds?lit():0
       panel(x,y,z+.043,ww,height,paneTint,slot,light,tower?.84:.98,.91)
       if(k>4||ribbon)continue
       tier(1)
       box(x,y-.063,z+.066,ww+.038,.082,rim+.083,frame)
       tier(2)
       if(k<2){
         for(const s of [-1,1])box(x+s*ww*.5,y,z+.052,.057,height,rim,frame)
         box(x,y+height,z+.056,ww+.041,.056,rim,frame)
       }
       tier(0)
     }
   }
 }

 function roofscape(){
   box(0,top-.128,0,w+.165,h-top+.128,d+.167,skin,facade)
   box(0,h-.058,0,w+.216,.109,d+.221,frame)
   const x=choose([-1,1])*w*.19,z=d*.098
   const pentW=w*.296,pentD=d*.362,pentH=tower?3.41:2.15
   box(x,h+.016,z,pentW,pentH,pentD,stone,RIB)
   box(x,h+pentH,z,pentW+.235,.137,pentD+.238,steel)
   panel(x,h+.321,z+pentD*.5+.021,pentW*.697,pentH*.54,white,30)
   box(-x,h+.025,-z,w*.206,1.127,d*.306,alum,RIB)
   tier(1)
   if(rand()<.52){
     const y=h+pentH
     beam(P(x,y,z),P(x,y+5.18,z),.051,alum)
     for(const py of [1.53,3.19,4.65]){
       box(x,y+py,z,1.266,.047,.059,steel)
       for(const s of [-1,1])box(x+s*.569,y+py-.295,z,.083,.764,.112,alum)
     }
   }
   if(flats){
     const n=Math.ceil(w/2.9)
     box(0,h+.939,Z-.231,w,.055,.047,steel)
     for(let j=0;j<=n;j++)box(-X+j*w/n,h+.01,Z-.231,.043,.953,.054,steel)
     panel(0,h+.067,Z-.232,w,.81,0x869393,30,0,.8)
   }
   tier(0)
 }
 function blade(){
   const x=(X-.526)*(rand()<.5?-1:1)
   const y=ground+1.031,height=Math.min(4.95,h-y-.26)
   if(height<1.7)return
   const design=48+Math.floor(rand()*8)
   const size=Math.min(height*.298,flats?.871:1.15)
   tier(1)
   for(const delta of [.3,height-.3])box(x,y+delta,Z+.333,.118,.121,.831,ink)
   box(x,y,Z+.256+size*.5,.237,height,size,0x746e67)
   for(const s of [-1,1]){
     const a=Z+.282+(s>0?size-.051:0),c=a-s*(size-.054)
     const front=x+s*.125
     quad(P(front,y+.041,a),P(front,y+.041,c),P(front,y+height-.04,c),P(front,y+height-.04,a),white,design,.97)
   }
   tier(0)
 }
 function street(){
   tier(2)
   if(!tower)for(const s of [-1,1]){
     const x=s*(X-.145),z=Z-.024
     const length=h
     beam(P(x,.066,z+.197),P(x,length-.15,z+.197),.05,steel,7)
     for(let k=0;k<Math.min(7,length/3);k++)box(x,.257+k*3,z+.119,.132,.058,.286,steel)
   }
   if(!tower){
     side(1)
     const x=-Z*.301
     for(let i=0;i<3;i++){
       const px=x+.365*i
       box(px,1.241,X+.108,.306,.437,.223,alum)
       panel(px,1.47,X+.231,.209,.109,ink)
       beam(P(px,-.036,X+.132),P(px,1.246,X+.132),.031,steel)
     }
     side(0)
   }
   tier(0)
 }
 // Leave the fronts, shop displays, signs, balconies and glass in place.
 // Phones can skip the thousands of small upstairs fittings before the
 // vertex arrays are built. Rural landmarks retain every tier.
 if(isMobile)detailTier=1
 plinth()
 if(isMobile)detailTier=0
 box(0,ground-.03,flats?-depth*.5:0,w,top-ground+.047,d-(flats?depth:0),skin,facade,1,.832)
 if(flats)apartment()
 for(let k=flats?1:0;k<4;k++){side(k);elevation(k)}
 side(0)
 roofscape()
 if(isMobile)detailTier=1
 if(!tower&&(shop||!flats&&rand()<.54||flats&&urbanAxis&&frontage()<.446))blade()
 if(!flats&&!tower&&!shop&&h>16&&rand()<.113){
   const sw=Math.min(2.811,w*.146),sy=Math.min(h*.513,10.19)
   for(let k=0;k<2;k++){
     const x=X-(k+.822)*sw
     box(x,h-sy-1.11,Z+.22,sw,.1+sy,.316,ink)
     panel(x,h-sy-1.054,Z+.392,sw-.041,sy,white,56,.319)
   }
 }
 if(!isMobile)street()
}

// Bake contact gradients into a small strip at each footing. The inner
// polygon reaches under recessed entrances, and the outer ring fades fully.
function foundations(scene,buildings,world,eye){
 const pos=[],rgba=[],idx=[]
 for(const b of buildings){
   const c=Math.cos(b.yaw||0),s=Math.sin(b.yaw||0)
   const rural=['shed','house','market','greenhouse'].includes(b.type)
   const X=b.w*.5,Z=b.d*.5
   const extent=rural?1.286:2.32,depth=b.type==='apartment'?1.277:rural?.062:.394
   const rows=[[-depth,.62],[-.021,.57],[.183,.37],[extent*.53,.141],[extent,0]]
   const fluid=b.type==='market'
   let prev=-1
   for(const [dist,opacity] of rows){
     const n=pos.length/3,a=X+dist,r=Z+dist
     for(const [x,z] of [[-a,r],[a,r],[a,-r],[-a,-r]]){
       const px=b.x+x*c+z*s,pz=b.z+z*c-x*s
       const y=rural?(world.height?.(px,pz)??(b.y||0))+(fluid?.013:.007):.132
       pos.push(px,y,pz)
       rgba.push(.008,.008,.011,opacity)
     }
     if(prev>=0){
       for(let j=0;j<4;j++){
         const k=(j+1)%4
         idx.push(n+j,n+k,prev+k,n+j,prev+k,prev+j)
       }
     }
     prev=n
   }
 }
 if(!idx.length)return ()=>{}
 const geo=new T.BufferGeometry()
 geo.setAttribute('position',new T.Float32BufferAttribute(pos,3))
 geo.setAttribute('color',new T.Float32BufferAttribute(rgba,4))
 geo.setIndex(idx)
 const mat=new T.MeshBasicMaterial({vertexColors:true,transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1})
 mat.onBeforeCompile=s=>{
   s.uniforms.uDistrictEye={value:eye}
   s.vertexShader='uniform vec2 uDistrictEye;\n'+s.vertexShader.replace('#include <color_vertex>',`
     #include <color_vertex>
     vColor.a*=1.-smoothstep(101.,140.,length(position.xz-uDistrictEye));
   `)
 }
 const shadow=new T.Mesh(geo,mat)
 shadow.name='Building ambient occlusion'
 scene.add(shadow)
 const raw=geo.index.array.slice(),span=raw.length/buildings.length
 let lastX=Infinity,lastZ=Infinity
 return pos=>{
   if((lastX-pos.x)**2+(lastZ-pos.z)**2<81)return
   lastX=pos.x;lastZ=pos.z
   let n=0
   for(let i=0;i<buildings.length;i++){
     const b=buildings[i]
     if((b.x-pos.x)**2+(b.z-pos.z)**2>183*183)continue
     for(let j=i*span,end=j+span;j<end;j++)geo.index.array[n++]=raw[j]
   }
   shadow.visible=n>0
   geo.setDrawRange(0,n)
   if(n){
     geo.index.clearUpdateRanges()
     geo.index.addUpdateRange(0,n);geo.index.needsUpdate=true
   }
 }
}

export async function createArchitecture(scene,world){
 const eye=new T.Vector2()
 const updateFootings=foundations(scene,world.buildings,world,eye)
 const loader=new T.TextureLoader()
 const [stone,atlas]=await Promise.all(['env/concrete.jpg','architecture/facades.png'].map(file=>
   loader.loadAsync(new URL('../assets/'+file,import.meta.url).href)))
 atlas.colorSpace=T.SRGBColorSpace
 atlas.anisotropy=isMobile?2:4
 stone.wrapS=stone.wrapT=T.RepeatWrapping
 stone.anisotropy=2
 const dusk={value:0}
 const probe={map:{value:null},origin:{value:new T.Vector3()},active:{value:0}}
 const material=facadeMaterial(atlas,stone,dusk,probe,eye)
 const clusters=new Map(),lods=[],skyline=new Batch()
 for(const b of world.buildings){
   const key=Math.floor(b.x/64)+':'+Math.floor(b.z/64)
   if(!clusters.has(key))clusters.set(key,[])
   clusters.get(key).push(b)
 }
 for(const buildings of clusters.values()){
   const layers=[new Batch(),new Batch(),new Batch(),skyline]
   let hasCountry=false
   for(const b of buildings){
     const country=['shed','house','market','greenhouse'].includes(b.type)
     hasCountry=hasCountry||country
     exterior(b,layers)
     for(const layer of layers)layer.mark(b,country)
   }
   for(let i=0;i<3;i++){
     const obj=layers[i].build(material,i)
     if(!obj)continue
     scene.add(obj)
     const {center}=obj.geometry.boundingSphere
     const radius=Math.max(...buildings.map(b=>Math.hypot(b.x-center.x,b.z-center.z)))+.2
     const end=[hasCountry?countryBlend:cityBlend,profileBlend,detailBlend][i][1]
     lods.push({obj,center,show:(end+radius)**2})
   }
 }
 // Keep one immutable skyline buffer. The vertex shader rejects the
 // near lots before rasterization, including in reflection passes.
 const horizon=skyline.build(material,3)
 if(horizon)scene.add(horizon)
 return {
   setProbe(texture,position){
     probe.map.value=texture;probe.origin.value.copy(position);probe.active.value=texture?1:0
   },
   update(cameraPosition,night=0){
     updateFootings(cameraPosition)
     dusk.value=night
     eye.set(cameraPosition.x,cameraPosition.z)
     for(const entry of lods){
       const {obj,center,show}=entry
       const dx=cameraPosition.x-center.x,dz=cameraPosition.z-center.z
       const rho=dx*dx+dz*dz
       obj.visible=rho<show
     }
   }
 }
}

