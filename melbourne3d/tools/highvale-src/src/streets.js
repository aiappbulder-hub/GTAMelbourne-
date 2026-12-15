import * as T from 'three'
import {isMobile} from './mobileQuality.js'
import {scans} from './patina.js'
import {PI,cos,sin,abs,rand,mainWidth,bend,avenues,streets,city,cross,outer,roadInfo} from './atlas.js'

const V=(x,y,z)=>new T.Vector3(x,y,z),up=V(0,1,0),black=0x232726,metal=0xa3a5a0,pale=0xe5e2d5,red=0xc93d2d
// One seamless, mip-filtered mask shared by street hardware, bridge,
// workshop, painted markings and façades. No frame-dependent grain.
let wearTexture
export function wearSheet(){
 if(wearTexture)return wearTexture
 const size=256,samples=new Float32Array(size*size),rng=rand(3741)
 let sum=0,weight=1
 for(let n=4;n<=size;n*=2){
   const texels=Float32Array.from({length:n*n},rng),mask=n-1
   for(let j=0;j<size;j++){
     const y=j*n/size,b=Math.floor(y),row=b*n,next=((b+1)&mask)*n
     const v=y-b,t=v*v*(3-2*v)
     for(let i=0;i<size;i++){
       const x=i*n/size,a=Math.floor(x),c=(a+1)&mask,u=x-a
       const l=texels[row+a]*(1-t)+texels[next+a]*t
       const r=texels[row+c]*(1-t)+texels[next+c]*t
       samples[j*size+i]+=weight*(l+(r-l)*u*u*(3-2*u))
     }
   }
   sum+=weight;weight*=.743
 }
 const data=Uint8Array.from(samples,v=>Math.round(Math.min(1,Math.max(0,(v/sum-.5)*1.44+.5))*255))
 const tex=new T.DataTexture(data,size,size,T.RedFormat)
 tex.wrapS=tex.wrapT=T.RepeatWrapping
 tex.magFilter=T.LinearFilter;tex.minFilter=T.LinearMipmapLinearFilter
 tex.generateMipmaps=true;tex.needsUpdate=true
 wearTexture=tex
 return tex
}

// kind 0 is painted polymer, 1 steel, 2 concrete, 3 timber, 4 sign.
export function weatherFixture(material,kind){
 material.onBeforeCompile=s=>{
   s.uniforms.uWear={value:wearSheet()}
   s.uniforms.uAge=kind===3?scans.weathered_planks:kind===2?scans.worn_plaster_wall:scans.rusty_metal
   s.uniforms.uMud=scans.park_dirt
   s.uniforms.uFixtureKind={value:kind}
   s.vertexShader='varying vec3 vFixture; varying vec2 vPlate; varying vec4 vFixing;\n'+s.vertexShader.replace('#include <begin_vertex>',`
     #include <begin_vertex>
     vFixture=(instanceMatrix*vec4(transformed,1.)).xyz;
     vPlate=vec2(position.y,abs(normalize(mat3(instanceMatrix)*normal).y));
     // Crossing beams extend along local Y, roadside webs along local Z.
     // Measure from each splice in metres, even on the mountain grades.
     vec3 sizeM=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
     bool beamY=abs(instanceMatrix[1].y)<sizeM.y*.45;
     float span=beamY?sizeM.y:sizeM.z;
     bool web=span>2.8&&span<5.2&&sizeM.x<.16;
     bool upright=sizeM.x<.39&&sizeM.z<.39&&instanceMatrix[1].y>.48;
     bool powerPole=abs(sizeM.x-.235)<.002&&instanceMatrix[1].y>8.;
     float longitudinal=span*(beamY?position.y:position.z);
     float faceY=beamY?position.z*sign(instanceMatrix[2].y):position.y;
     vFixing=vec4(web?longitudinal:0.,faceY,powerPole?2.:upright?1.:0.,web?span*.5:1.);
   `)
   s.fragmentShader='uniform sampler2D uWear,uAge,uMud; uniform float uFixtureKind; varying vec3 vFixture; varying vec2 vPlate; varying vec4 vFixing;\n'+s.fragmentShader.replace('#include <color_fragment>',`
     #include <color_fragment>
     vec2 planeUV=mix(vec2(vFixture.x+vFixture.z,vFixture.y),vFixture.xz,step(.67,vPlate.y));
     float patchWear=texture2D(uWear,planeUV*.233).r;
     float pits=texture2D(uWear,planeUV*1.793+patchWear*.124).r;
     float wash=texture2D(uWear,planeUV*vec2(.72,.047)+pits*.029).r;
     float joint=smoothstep(.343,.51,abs(vPlate.x));
     float soil=1.-smoothstep(.02,.83,vFixture.y+.42*(patchWear-.5));
     float wetMark=smoothstep(.5,.702,wash+.16*(pits-.5));
     float erosion=0.;
     vec3 patina=texture2D(uAge,planeUV*(uFixtureKind==3.?vec2(.51,.28):vec2(.68,.68))).rgb;
     vec3 mud=texture2D(uMud,planeUV*.525).rgb;
     diffuseColor.rgb=mix(diffuseColor.rgb,mud,.28*soil*smoothstep(.25,.67,patchWear));
     diffuseColor.rgb*=.711+.32*patchWear+.22*(pits-.5);
     diffuseColor.rgb*=1.-vec3(.21,.239,.29)*(soil+.62*wetMark);
     if(uFixtureKind>3.5){
       #ifdef USE_MAP
       vec2 border=.5-abs(fract(vMapUv*4.)-.5);
       float scuff=1.-smoothstep(.006,.071,min(border.x,border.y)+.058*(pits-.54));
       float flake=smoothstep(.56,.66,.56*pits+.44*wash+.126*scuff);
       diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.32,.285,.215),.055+.09*patchWear);
       diffuseColor.rgb*=1.-vec3(.31,.35,.4)*wetMark;
       diffuseColor.rgb=mix(diffuseColor.rgb,patina,flake*(.17+.72*scuff));
       #endif
     }else if(uFixtureKind>.5&&uFixtureKind<1.5&&vFixing.z<1.5){
       // Oxide breaks through paint at seams. A broader dark stain extends
       // below the chipped layer while the remaining zinc stays reflective.
       float grime=step(.5,vFixing.z)*(1.-smoothstep(-.48,.23,vPlate.x+.38*(patchWear-.5)));
       float bolt=1.-smoothstep(.019,.151,vFixing.w-abs(vFixing.x)+.095*(pits-.56)+.091*vFixing.y);
       float peeling=.38*patchWear+.35*pits+.27*wash+.072*joint+.038*soil+.12*bolt+.056*grime;
       erosion=smoothstep(.566,.632,peeling);
       vec3 oxide=patina*(.63+.68*pits);
       diffuseColor.rgb*=1.-.42*smoothstep(.469,.615,peeling);
       diffuseColor.rgb=mix(diffuseColor.rgb,oxide,erosion*.94);
       diffuseColor.rgb*=1.-vec3(.4,.48,.54)*grime;
       diffuseColor.rgb*=1.-.38*bolt*(1.-smoothstep(-.19,.16,vFixing.y));
     }else if(uFixtureKind>=1.5||vFixing.z>1.5){
       float runoff=wetMark*(.47+.44*patchWear);
       diffuseColor.rgb*=1.-vec3(.386,.364,.326)*runoff;
       if(uFixtureKind<2.5){
         if(uFixtureKind>1.5)diffuseColor.rgb*=clamp(.65+patina*1.18,.68,1.32);
         float tide=1.-smoothstep(-8.48,-6.88,vFixture.y+.38*patchWear+.24*pits);
         diffuseColor.rgb*=mix(vec3(1.),vec3(.396,.47,.38),tide);
         diffuseColor.rgb*=1.+.17*smoothstep(.55,.827,patchWear)*(1.-wash);
       }else{
         diffuseColor.rgb=mix(diffuseColor.rgb,patina,.68);
         float fibre=texture2D(uWear,planeUV*vec2(4.64,.07)+.027*patchWear).r;
         diffuseColor.rgb*=vec3(.87,.75,.63)*max(.13,.33+.83*wash+.76*(fibre-.45));
         diffuseColor.rgb*=1.-.47*smoothstep(.583,.714,fibre+.07*wetMark);
       }
     }
   `).replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\n roughnessFactor=mix(roughnessFactor,.947,erosion);')
     .replace('#include <metalnessmap_fragment>','#include <metalnessmap_fragment>\n metalnessFactor*=1.-erosion;')
 }
 return material
}
function graphics(){
 const c=document.createElement('canvas');c.width=c.height=isMobile?1024:2048
 const ctx=c.getContext('2d')
 if(isMobile)ctx.scale(.5,.5)
 function paint(index,bg,draw){
  ctx.save();ctx.translate(index%4*512,Math.floor(index/4)*512);ctx.beginPath();ctx.rect(0,0,512,512);ctx.clip()
  ctx.fillStyle=bg;ctx.fillRect(0,0,512,512)
  draw(ctx,(t,y,h,x=256,color='white')=>{ctx.fillStyle=color;ctx.font='bold '+h+'px "Yu Gothic","MS Gothic",sans-serif';ctx.textAlign='center';ctx.fillText(t,x,y,460)})
  ctx.restore()
 }
 const labels=['北  野','大  阪','伊  勢','青  山','浅  川','中  央']
 const en=['Highvale','Summit','Raven Lake','Kestrel','Sable','Central']
 for(let i=0;i<6;i++)paint(i,'#116d54',(g,t)=>{
  g.strokeStyle='#f2f4e9';g.lineWidth=8;g.strokeRect(10,10,492,492)
  t(labels[i],163,114);t(en[i],252,80)
  t(i===2?'↖':i===3?'←':'↑',468,200)
  g.lineWidth=6;g.strokeRect(365,343,105,81);t(i%2?'R4':'E8',406,53,418)
 })
 for(let i=6;i<=7;i++)paint(i,i===6?'#b42035':'#e6e1d8',(g,t)=>{
   g.fillStyle=i===6?'#eeeace':'#c12735'
   for(let j=0;j<3;j++)g.fillRect(68,33+j*24,385-j*60,14)
   for(const [k,ch] of Array.from(i===6?'直売所':'青山農園').entries())t(ch,182+92*k,93,256,i===6?'#feedd8':'#282624')
   if(i===6)t('MARKET',470,49)
 })
 paint(8,'#e09b20',(g,t)=>{g.lineWidth=19;g.strokeStyle='#25221c';g.strokeRect(20,20,473,473);t('路',224,180,256,'#201d16');t('面',432,180,256,'#201d16')})
 paint(9,'#eba539',(g,t)=>{g.fillStyle='#9c3722';g.beginPath();g.moveTo(70,0);g.lineTo(300,0);g.lineTo(471,256);g.lineTo(300,512);g.lineTo(70,512);g.lineTo(248,256);g.fill()})
 paint(10,'#284c83',(g,t)=>{t('県 道',138,95);t(' 16 ',391,237)})
 paint(11,'#86202b',(g,t)=>{t('北',177,105);t('野',301,105);t('KITANO',450,61)})
 paint(12,'#d5cec0',(g,t)=>{
   g.fillStyle='#5c6d46';g.fillRect(0,333,512,179)
   t('青山農園',177,106,256,'#424737');t('野菜直売所',277,62,256,'#764734')
   t('AOYAMA FARM',442,51,256,'#e8e6d7')
 })
 paint(13,'#384d64',(g,t)=>{
   g.fillStyle='#d5d8cd';g.fillRect(0,349,512,163)
   t('北野温泉',172,106,256,'#f2eee3');t('KITANO ONSEN',278,47,256,'#e2dfd7')
   t('この先  ↑',461,72,256,'#52483f')
 })
 paint(14,'#f6b62e',(g,t)=>{
   g.lineWidth=19;g.strokeStyle='#242222';g.strokeRect(17,17,478,478)
   g.beginPath();g.moveTo(119,371);g.lineTo(228,263);g.lineTo(177,212);g.lineTo(304,85);g.lineWidth=49;g.stroke()
   g.beginPath();g.moveTo(211,60);g.lineTo(355,60);g.lineTo(355,204);g.closePath();g.fillStyle='#242222';g.fill()
 })
 paint(15,'#f6b62e',(g,t)=>{g.lineWidth=17;g.strokeStyle='#242222';g.strokeRect(18,18,475,475);t('45',333,245,256,'#242222')})
 const m=new T.CanvasTexture(c);m.colorSpace=T.SRGBColorSpace;m.anisotropy=isMobile?2:8
 return new T.MeshStandardMaterial({map:m,roughness:.53,side:T.DoubleSide})
}
export function roadsides(scene,W){
 const plain=weatherFixture(new T.MeshStandardMaterial({roughness:.69,metalness:.23}),1)
 const roadPaint=new T.MeshStandardMaterial({roughness:.71,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-2})
 roadPaint.onBeforeCompile=s=>{
  s.uniforms.uWear={value:wearSheet()}
  s.vertexShader='varying vec2 vStrip;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n vStrip=(instanceMatrix*vec4(transformed,1.)).xz;')
  s.fragmentShader='uniform sampler2D uWear; varying vec2 vStrip;\n'+s.fragmentShader.replace('#include <color_fragment>',`
    #include <color_fragment>
    vec2 cell=floor(vStrip*78.);
    vec3 randomCell=fract(cell.xyx*vec3(.1031,.103,.0973));
    randomCell+=dot(randomCell,randomCell.yzx+33.33);
    float grain=fract((randomCell.x+randomCell.y)*randomCell.z);
    float fade=smoothstep(.004,.026,max(fwidth(vStrip.x),fwidth(vStrip.y)));
    float worn=texture2D(uWear,vStrip*.195).r;
    float chip=texture2D(uWear,vStrip*1.86+worn*.18).r;
    float bare=smoothstep(.606,.713,.42*worn+.58*chip+.086*(grain-.5)*(1.-fade));
    diffuseColor.rgb*=mix(.32+.22*grain,.43,fade)*(.72+.38*worn);
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.046,.048,.051),bare*.92);
  `)
 }
 const light=new T.MeshBasicMaterial({color:0xffffff})
 const labels=graphics(),rng=rand(1931),groups=new Map(),visible=[]
 const cube=new T.BoxGeometry(),pole=new T.CylinderGeometry(.5,.5,1,10)
 // Integral reflective bands follow the taper without intersecting sleeves.
 const cone=new T.CylinderGeometry(.12,.5,1,24,8).toNonIndexed()
 const coneTint=new T.Float32BufferAttribute(new Float32Array(cone.attributes.position.count*3),3)
 const conePaint=weatherFixture(plain.clone(),0)
 conePaint.vertexColors=true
 for(let i=0;i<coneTint.count;i+=3){
   const pos=cone.attributes.position,y=(pos.getY(i)+pos.getY(i+1)+pos.getY(i+2))/3
   const c=new T.Color(Math.abs(y+.188)<.052||Math.abs(y-.187)<.052?0xeee9dd:red)
   for(let j=i;j<i+3;j++)coneTint.setXYZ(j,c.r,c.g,c.b)
 }
 cone.setAttribute('color',coneTint)
 const line=new T.PlaneGeometry(1,1);line.rotateX(-PI/2)
 const board=new T.PlaneGeometry(),unit=new T.Object3D()
 const tint=new T.Color()
 function add(g,x,y,z,w,h,d,color,yaw=0,kind='hard',q=null){
   const id=(kind==='span'?'rail:'+Math.floor(z/188):Math.floor(x/188)+':'+Math.floor(z/188))+':'+g.id+':'+kind
   if(!groups.has(id))groups.set(id,{g,kind,arr:[]})
   unit.position.set(x,y+(kind==='road'?W.height(x,z):0),z);unit.scale.set(w,h,d)
   if(q)unit.quaternion.copy(q);else unit.rotation.set(0,yaw,0)
   if(kind==='road'&&!q&&Math.abs(x)>650)unit.rotateX(-Math.atan((W.height(x+1.95*Math.sin(yaw),z+1.95*Math.cos(yaw))-W.height(x-1.95*Math.sin(yaw),z-1.95*Math.cos(yaw)))/3.9))
   unit.updateMatrix()
   groups.get(id).arr.push([unit.matrix.clone(),color])
 }
 const box=(...a)=>add(cube,...a)
 const fitting=(x,y,z,w,h,d,col,yaw=0)=>add(cube,x,y,z,w,h,d,col,yaw,'trim')
 const post=(x,z,h,w,col=metal,y=0)=>add(pole,x,y+h*.5,z,w,h,w,col)
 function bar(x,y,z,a,b,c,w,col,round=false){
  const dir=V(a-x,b-y,c-z),len=dir.length()
  add(round?pole:cube,(x+a)/2,(y+b)/2,(z+c)/2,w,len,w,col,0,'hard',new T.Quaternion().setFromUnitVectors(up,dir.normalize()))
 }
 function sign(x,y,z,w,h,id,yaw=0){
  box(x,y,z,w+.07,h+.065,.082,0x6e736f,yaw)
  add(board,x+.044*sin(yaw),y,z+.044*cos(yaw),w,h,1,id,yaw,'board')
 }
 const paint=(x,z,w,d,a=0,c=0xe5e0ce,y=.009)=>add(line,x,y,z,w,1,d,c,a,'road')
 function power(x,z,prev,id){
  const H=9.25+.3*sin(id)
  post(x,z,H,.235,id%4===1?0x726453:0x66594c);post(x,z,1.35,.26,0x695f4e)
  for(const y of [.37,1.234,H-2.21,H-.41])fitting(x,y,z,.259,.057,.259,0x494842)
  for(const s of [-1,1])bar(x,H-1.11,z,x+s*.942,H-.41,z,.051,0x5a5852)
  if(id%2===0){
    fitting(x,2.415,z+.119,.138,.326,.059,0xd7d2bd)
    for(let i=0;i<3;i++)fitting(x,2.35+i*.056,z+.151,.095,.022,.015,0x373a36)
  }
  box(x,H-.4,z,2.46,.109,.12,0x564e43)
  box(x,H-2.2,z,1.32,.088,.12,black)
  if(id%3===0){
    post(x+.412,z,1.18,.504,0x777570,H-1.82)
    box(x+.29,H-1.86,z,.846,.083,.58,0x494844)
    for(const y of [H-.674,H-1.679])post(x+.412,z,.066,.551,0x535752,y)
    for(let k=0;k<3;k++){
      const Z=z-.14+k*.14
      post(x+.412,Z,.17,.083,0x454342,H-.66)
      bar(x+.412,H-.5,Z,x+.75,H-.128,Z,.022,black)
      bar(x+.75,H-.128,Z,x+1,H-.207,z,.022,black)
    }
  }
  W.block(x,z,.26,.26,0,H)
  for(let j=0;j<5;j++){
   const dx=[-1,0,1,-.45,.45][j],dy=j>2?-2.14:-.28
   post(x+dx,z,.23,.105,0xc4bdaa,H+dy-.16)
   if(prev)for(let k=0;k<6;k++){
    const coord=u=>[x+(prev[0]-x)*u+dx,H+dy+(prev[2]-H)*u-.56*sin(u*PI),z+u*(prev[1]-z)]
    bar(...coord(k/6),...coord((k+1)/6),.021,0x242220)
   }
  }
  return [x,z,H]
 }
 function lamp(x,z,s,h=8){
  post(x,z,h,.146,0x747974);post(x,z,1.15,.23,0x5b615f)
  fitting(x,.106,z,.345,.212,.345,0x474b49)
  fitting(x,1.13,z,.254,.067,.254,0x85857c)
  fitting(x-s*.116,.712,z,.032,.338,.104,0x383d3d)
  bar(x,h-.38,z,x-s*.69,h+.22,z,.103,metal)
  box(x-s*1.03,h+.22,z,.8,.13,.31,0x626568)
  box(x-s*1.1,h+.14,z,.65,.035,.245,0xffe3a8,0,'glow')
  W.block(x,z,.18,.18,0,h)
 }
 // Flush cast-iron drains sit outside the wheel tracks. Only the local
 // hardware batch carries the slats, so they don't sparkle in the distance.
 function drain(x,z){
   fitting(x,.003,z,.342,.014,.798,0x494a45)
   for(let i=-3;i<=3;i++)fitting(x,.012,z+i*.097,.27,.005,.045,0x141718)
 }
 function sableHardware(){
   // Corresponds to the 184 m straight span and its two stay fans in crossing.js.
   for(const z of [188,234,326,372]){
     paint(20,z,11.45,.057,0,0x282a2a,.016)
     for(const s of [-1,1]){
       paint(20,z+s*.068,11.45,.076,0,0x919087,.015)
       drain(20+s*5.484,z+(z<280?1.53:-1.53))
     }
   }
   for(const z of [234,326])for(const side of [-1,1]){
     const shaft=20+side*7.12
     for(const face of [-1,1]){
       // Marker plates on the inside of the pylon's broad concrete face.
       const x=shaft-side*.491
       box(x,1.683,z+face*1.101,.378,1.253,.055,0x373939)
       for(let j=-1;j<=1;j++)
         fitting(x,1.683+j*.371,z+face*1.137,.307,.172,.025,0xe4a43a)
       fitting(20+side*5.36,12.293,z+face*.841,.378,1.054,.039,0x847c70)
       for(let k=0;k<8;k++){
         // Clamp sleeves follow each actual wire, including the shallow outer stays.
         const length=10+k*4.9,height=19.44+1.8*k
         const dx=side*(.28-.047*k),end=20+side*6.15,at=z+face*length
         const point=y=>[end+dx*(y-.06)/height,y,at-face*length*(y-.06)/height]
         bar(...point(.68),...point(1.39),.188,0x51575a,true)
         bar(...point(1.39),...point(1.467),.215,0xa9a192,true)
       }
     }
   }
 }
 sableHardware()
 function barrier(fn,a,b,side,thin=false,anchored=false){
  for(let t=a;t<b;t+=4){
    const [x,z]=fn(t),[X,Z]=fn(Math.min(b,t+4))
    const len=Math.hypot(x-X,z-Z),yaw=Math.atan2(X-x,Z-z)
    const cap=thin?0x827d6f:0x6c685d
    if(t>a||!anchored)post(x,z,.751,thin?.104:.114,cap)
    if(t+4>=b)post(X,Z,.751,thin?.104:.114,cap)
    if(t>a||!anchored)fitting(x,.74,z,.113,.044,.116,t%16?cap:0xd6b362,yaw)
    if(thin){
      for(const h of [.275,.454,.644])bar(x,h,z,X,h,Z,.019,0xb2b0a3)
    }else{
      // Corrugated steel web on the road-facing side of the support.
      const u=(x+X)*.5-side*.067*cos(yaw),v=(z+Z)*.5+side*.067*sin(yaw)
      const enamel=rng()<.22?0x766b5b:0x858982
      for(const h of [.505,.687])box(u,h,v,.106,.107,len+.006,enamel,yaw)
      box(u,.596,v,.049,.115,len+.006,0x585c56,yaw)
      const out=-side*.127
      for(const h of [.501,.68])fitting(x+out*cos(yaw),h,z-out*sin(yaw),.029,.048,.041,0x5a5b54,yaw)
    }
    W.block((x+X)/2,(z+Z)/2,thin?.118:.231,len,yaw,.8)
  }
 }
 function farm(){
  const x=10.51,z=1095.78
  post(x,z,5.23,.193,0x68564b)
  box(x,5.18,z,.923,.142,.638,0x383934)
  box(x,5.083,z,.729,.047,.485,0xddd9ca,0,'glow')
  for(const y of [.57,1.278,2.019,2.893,3.729,4.637,5.021])post(x,z,.043,.219,0x454540,y)
  box(x-.116,1.67,z,.33,.71,.46,0xd8d9d3)
  for(let i=0;i<2;i++)box(x-.288,1.8,z-.12+i*.2,.018,.177,.114,black)
  box(x-.116,2.04,z,.382,.035,.503,0x97988e)
  box(x-.29,1.474,z+.131,.03,.089,.034,0x5f605d)
  box(x-.291,1.534,z-.072,.02,.066,.121,0x9e9f92)
  bar(x-.09,1.89,z+.06,x-.09,5.055,z+.06,.031,0x393b37)
  bar(x-.079,.024,z+.08,x-.079,1.47,z+.08,.049,0x545659)
  box(x+.079,2.57,z,.27,.52,.355,0x755549)
  box(x+.079,2.839,z,.306,.035,.392,0x514640)
  W.block(x,z,.42,.42)
  for(let i=0;i<3;i++){
    const X=[10.16,56.23,61.355][i],Z=[1092.41,1095.95,1103.4][i]
    post(X,Z,2.84,.032,pale)
    bar(X,2.77,Z,X,2.77,Z-.726,.025,pale)
    add(board,X,1.787,Z-.374,.619,1.914,1,i===1?7:6,-PI/2,'board')
    W.block(X,Z-.35,.09,.79,0,2.84)
  }
  for(let i=0;i<2;i++){
    const X=8.772+i*1.603,Z=1104.764+.071*sin(i)
    box(X,.036,Z,.425,.072,.414,0x582929,i*.153)
    add(cone,X,.391,Z,.39,.69,.39,0xffffff)
    post(X,Z,.009,.075,0x642d2b,.735)
    W.block(X,Z,.3,.3,0,.72)
  }
  for(let i=0;i<2;i++){
    const X=9.128+i*1.682,Z=1105.012
    post(X,Z,.974,.107,0xddd8c8)
    post(X,Z,.068,.114,0xb2a899,.819)
    if(i===0)bar(X,.921,Z,X+1.682,.921,Z,.064,0xd6d3ca)
  }
  W.block(9.969,1105.012,1.786,.109,0,.974)
  for(let i=0;i<=24;i++){
   if(i>=8&&i<=20)continue
   const X=9.38+2*i,Z=1095.12
   post(X,Z,1.66,.058,0x898077)
   if(i<24){
    for(const h of [.18,1.54])bar(X,h,Z,X+2,h,Z,.038,0x81786b)
    for(let k=0;k<15;k++)bar(X+k*2/15,.19,Z,X+k*2/15,1.54,Z,.009,0x958f82)
    for(let k=0;k<8;k++)bar(X,.31+k*.15,Z,X+2,.31+k*.15,Z,.011,0x928e7f)
   }
  }
  W.block(17.38,1095.12,16,.07,0,1.66);W.block(54.38,1095.12,6,.07,0,1.66)
  barrier(t=>[9.128,t],1105.012,1145,1,true,true)
  for(let j=0;j<4;j++){
    post(8.95,1093.11,.224,.866,0x282627,j*.221)
    for(let i=0;i<4;i++)post(8.95,1093.11,.015,.879,0x131619,j*.221+.03+i*.046)
  }
  W.block(8.95,1093.11,.82,.82,0,.91)
  for(const x of [11.76,15.14])paint(x,1108.92,.076,5.45,0,pale,.004)
  for(let i=0;i<=16;i++)paint(19.71+i*3.38,1108.92,.076,5.45,0,pale,.004)
  for(let i=0;i<=7;i++)paint(27.41+i*3.38,1093.62,.076,i>=6?6.35:5.45,0,pale,.004)
  for(const X of [9.23,24.4,60.8]){
    post(X,1094.93,6.7,.133,0xa6aaa3)
    W.block(X,1094.93,.14,.14,0,6.7)
    if(X<60)bar(X,6.44,1094.93,X<20?24.4:60.8,6.44,1094.93,.02,black)
  }
 }
 farm()
 // Open farm plots on the western verge. Both wire runs and boards are
 // offset beyond the utility poles, with breaks for field access.
 function fieldEdge(z){return bend(z)-mainWidth(z)-7.71}
 function fieldFence(start,bays){
   for(let j=0;j<=bays;j++){
     const z=start+j*3.8,x=fieldEdge(z),h=.987+rng()*.071
     box(x,h*.5-.036,z,.082,h+.072,.094,0x746755)
     if(j===bays)break
     const X=fieldEdge(z+3.8)
     for(const y of [.406,.878])bar(x,y,z,X,y,z+3.8,.017,0x67675f)
     W.block((x+X)/2,z+1.9,.097,Math.hypot(X-x,3.8),Math.atan2(X-x,3.8),1)
   }
 }
 function ruralBoard(z,index,back){
   const x=fieldEdge(z)
   sign(x,2.79,z,5.23,3.01,index,back>0?PI:0)
   const Z=z+back*.122
   for(let j=-3;j<=3;j++)box(x+.776*j,2.79,Z,.047,2.98,.186,0x746d5d)
   for(const y of [1.41,2.778,4.16])box(x,y,z+back*.182,5.34,.117,.129,0x766e5d)
   for(const s of [-1,1]){
     const X=x+s*1.733
     box(X,2.11,z+back*.305,.143,4.27,.147,0x655d4e)
     box(X,.215,z+back*.305,.32,.436,.358,0x858276)
   }
   W.block(x,z+back*.174,5.34,.629,0,4.32)
 }
 for(const [a,count] of [[-91,11],[48,10],[137,7],[384,8],[401,9],[551,12],[671,16],[811,17],[930,10],[1190,13],[1355,18]])fieldFence(a,count)
 ruralBoard(989,12,1);ruralBoard(755,13,1);ruralBoard(1295,12,-1)
 function cabinet(z){
   const x=bend(z)-mainWidth(z)-4.27
   box(x,.096,z,.84,.226,1.34,0x7c7c72)
   box(x,.933,z,.712,1.45,1.133,0x999b8b)
   fitting(x,1.682,z,.797,.076,1.197,0x636860)
   fitting(x+.37,.946,z,.035,1.342,.98,0xb1b2a4)
   fitting(x+.396,.907,z-.299,.054,.182,.045,0x484944)
   fitting(x+.396,1.365,z,.023,.126,.22,0xd3ab44)
   for(let k=0;k<4;k++)fitting(x+.397,.443+k*.044,z,.029,.027,.675,0x494640)
   W.block(x,z,.84,1.34,0,1.72)
 }
 for(const z of [1323,1005,787,609,114,-103])cabinet(z)
 let prev=null
 for(let z=1538,id=0;z> -340;z-=38,id++){
    if(z>182&&z<378){prev=null;continue}
    if(abs(z-480)<10||abs(z-1520)<10)continue
    prev=power(bend(z)-mainWidth(z)-3.25,z,prev,id)
 }
 for(let z=-291;z<1510;z+=102)if((z<175||z>378)&&abs(z-480)>12&&abs(z-1100)>14){
   const x=bend(z)-mainWidth(z)-1
   post(x,z,2.82,.075);W.block(x,z,.10,.10,0,2.82);sign(x,2.6,z,.72,.8,z>0?10:8)
 }
 for(const z of [912,795,663]){
   const x=bend(z)+7.46,yaw=-.29
   const q=new T.Quaternion().setFromEuler(new T.Euler(0,yaw,PI/4,'YXZ'))
   post(x,z,2.67,.069);W.block(x,z,.094,.094,0,2.75)
   add(cube,x,2.41,z,.834,.834,.073,0x555044,0,'hard',q)
   add(board,x+.04*sin(yaw),2.41,z+.04*cos(yaw),.82,.82,1,14,0,'board',q)
   sign(x,1.51,z,.42,.461,15,yaw)
 }
 for(const s of [-1,1]){
  const edge=z=>[bend(z)+s*(mainWidth(z)+.82),z]
  for(const [a,b] of [[-310,64],[100,188],[372,438],[535,726],[810,983],[1018,1180],[1302,1452]]){
   if(s===1&&a===1018){barrier(edge,a,1082,s,true);barrier(edge,1118,b,s,true)}
   else barrier(edge,a,b,s,s>0&&a>0&&a<500)
  }
  for(let z=-198;z<178;z+=24)lamp(bend(z)+s*(mainWidth(z)+1.42),z,s,9.65)
   for(const z of s<0?[598,102]:[824,406])for(let i=0;i<4;i++){
    const Z=z+i*16,X=bend(Z)+s*(mainWidth(Z)+1.32);post(X,Z,1.66,.08);W.block(X,Z,.11,.11,0,1.9);sign(X,1.57,Z,.516,.635,9,s<0?.15:PI-.14)
  }
 }
 for(const {pts,kind} of W.roads){
  const along=kind==='street'||kind==='cross'
  for(let i=1;i<pts.length;i++){
   const [x,z,r]=pts[i],[X,Z]=pts[i-1]
   const u=(x+X)*.5,v=(z+Z)*.5,urban=city(u,v)
   const yaw=Math.atan2(x-X,z-Z),span=Math.hypot(x-X,z-Z)
   if(along?abs(u-bend(v))<11||urban&&abs(u-120*Math.round(u/120))<7||abs(u-outer(v,Math.sign(u)))<8:
      cross.some(t=>abs(v-t)<10)||urban&&abs((v+1360)-128*Math.round((v+1360)/128))<12)continue
   const stripe=(l,width,length,col)=>paint(u+(along?0:l),v+(along?l:0),width,length,yaw,col)
   if(kind==='outer'&&u>650&&v>=590&&v<=1160){
     // Match the grade of the actual pavement segment. A planar 4 m
     // marking lifted at its midpoint would clip through a convex crest.
     const from=W.height(X,Z),to=W.height(x,z),dy=to-from
     const q=new T.Quaternion().setFromEuler(new T.Euler(-Math.atan2(dy,span),yaw,0,'YXZ'))
     const length=Math.hypot(span,dy)+.023
     for(const offset of [-.12,.12]){
       const cx=u+offset/cos(yaw)
       add(line,cx,(from+to)*.5+.009-W.height(cx,v),v,.12,1,length,0xffbf42,0,'road',q)
     }
     continue
   }
   if(kind==='outer'&&u< -600&&v>=-1350&&v<=-395){
     for(const s of [-1,1])stripe(s*(r-.195),.115,span+.025,0xf5f1e8)
     if(i%3===0)stripe(0,.139,4.7,0xffbf42)
     continue
   }
   // The country road has open shoulders and a dashed centre. A worn
   // edge returns at the market entrance and along the built-up avenues.
   const entry=kind==='main'&&abs(v-1100)<71
   if(urban||entry||kind==='outer'||kind==='main'){
     const edge=urban?0xb5b3a9:0x9b998d
     if(!entry||abs(v-1100)>7.5)stripe(r-.195,.092,span+.014,edge)
     stripe(-r+.195,.092,span+.014,edge)
   }
   if(r>8.5){
    if(i%2===0)for(const s of [-1,1])stripe(r*s*.48,.139,3.68,0xe5e2d9)
    stripe(0,.154,span+.011,0xc9c7b9)
   }else if(i%(urban?2:3)===0)stripe(0,.146,urban?3.42:4.75,pale)
  }
 }
 for(const z of streets){
  for(const x of avenues){
    const a=x===0?10:5.1,b=z===-592||z===-976?9:6.42
    for(const s of [-1,1]){
     if(x===0||s===1&&x!==480||s===-1&&x!==-480)
       for(let k=-b+1;k<b-.28;k+=.96)paint(x+s*(a+2.3),z+k,2.83,.426)
     if(s>0&&z===-336||s<0&&z===-1360)continue
     if(x===0)drain(-s*(a-.523),z+s*(b+7.225))
     for(let k=-a+.65;k<a-.1;k+=.94)paint(x+k,z+s*(b+2.33),.443,2.83)
     paint(x-s*a*.502,z+s*(b+4.5),a-.72,.266)
     if(abs(x)>240&&z!==-976)continue
     const X=x-s*(a+1.12),Z=z+s*(b+1.04)
     post(X,Z,5.36,.178);W.block(X,Z,.19,.19,0,5.37)
     box(X+s*2.11,5.15,Z,4.24,.089,.094,metal)
     box(X+s*3.46,4.9,Z,1.19,.46,.271,black)
     for(let k=-1;k<=1;k++)add(pole,X+s*3.46+k*.373,4.89,Z+s*.153,.299,.05,.299,k===-s?0x48e5c4:0x383837,0,'glow',new T.Quaternion().setFromAxisAngle(V(1,0,0),PI/2))
     if(x===0||z===-976){
      lamp(X,Z+18*s,-s)
      for(let n=0;n<8;n++){
        const zz=Z+s*(6+n*3)
        if(n!==4)post(X,zz,.84,.088,0x373a38)
        if(n<7)bar(X,.78,zz,X,.78,zz+s*3,.066,0x393e3d)
      }
      W.block(X,Z+s*16.5,.088,21,0,.84)
      sign(X,3.62,Z,.872,1.91,11,s>0?0:PI)
     }
    }
  }
 }
 function gantry(z,r=11){
  for(const x of [-r,r]){
    box(x,3.45,z,.38,6.9,.42,metal)
    bar(x,4.44,z,x*.8,6.86,z,.21,metal);W.block(x,z,.4,.47,0,7)
  }
  box(0,6.89,z,r*2+.39,.41,.45,metal)
  for(let s of [-1,1])sign(s*r*.47,5.69,z,4.18,2.52,s<0?0:4,s>0?PI:0)
 }
 gantry(-275,12.1);gantry(-540);gantry(-925)
 // Green steel railway viaduct above the eastern boulevard.
 // Both decks and the piers remain in the skyline at any distance. Group
 // each 970 m crossing as one instanced draw rather than cutting by cell.
 const span=(x,y,z,w,h,d,col)=>box(x,y,z,w,h,d,col,0,'span')
 for(const Z of [-336,-1360]){
   const side=Z===-336?1:-1,pierZ=Z+side*8.95
   const web=0x456758,flange=0x344e45,shade=0x24372f
   span(0,7.473,Z,970,.78,12.43,0x3d574d)
   span(0,8.003,Z,970,.286,12.55,0x767a70)
   // Longitudinal beams, transverse diaphragms and underside bracing.
   for(const dz of [-3.337,0,3.337]){
     span(0,6.697,Z+dz,970,.835,.221,shade)
     span(0,6.326,Z+dz,970,.093,.408,0x1e312a)
   }
   for(let x=-484;x<=484;x+=8){
     box(x,6.796,Z,.235,.631,12.061,0x2f453e)
     if(x>=478)continue
     for(const s of [-1,1]){
       const m=Z+s*3.046
       fitting(x+4,6.413,m,.156,.126,10.044,0x293e35,s*.925)
       fitting(x+4,6.413,m,.156,.126,10.044,0x293e35,-s*.925)
     }
   }
   for(const s of [-1,1]){
     const z=Z+s*6.063
     span(0,7.044,z,970,1.598,.233,web)
     span(0,6.295,z,970,.117,.507,flange)
     span(0,7.797,z,970,.097,.559,flange)
     span(0,8.119,z,970,.145,.447,0x91948b)
     for(let n=-484;n<=484;n+=4){
       box(n,7.037,z+s*.133,.086,1.39,.191,0x476d5e)
       box(n,8.737,z+s*.103,.072,1.244,.076,0x81857f)
       fitting(n,7.952,z+s*.272,.16,.405,.071,0x53675c)
     }
     for(let k=0;k<3;k++)span(0,8.56+.383*k,z+s*.103,970,.055,.056,0x92958e)
     for(const x of [-421,-365,-305,-245,-185,-125,-66,0,66,125,185,245,305,365,421]){
       box(x,10.418,z-s*.509,.152,4.673,.152,0x626b65)
       box(x,11.922,z-s*2.68,.085,.107,4.677,0x575e5b)
       bar(x,12.595,z-s*.509,x,11.958,z-s*2.738,.055,flange)
       fitting(x,11.798,z-s*3.16,.18,.224,.196,0xb6b7a7)
     }
     for(const y of [11.62,11.48])span(0,y,z-s*3.16,970,.026,.026,0x353d36)
   }
   for(let i=-480;i<480;i+=120){
    for(const offset of [14,44,76,106]){
     let X=i+offset
     if(abs(X)<20)X=Math.sign(X)*11.8
     span(X,2.95,pierZ,1.37,5.9,3.35,0x928c83)
     span(X,5.9,Z+side*3.7,2.83,.8,14.3,0x858479)
     span(X,.28,pierZ,1.38,.557,3.367,0x67665d)
     span(X,5.32,pierZ,1.848,.38,3.592,0x79786e)
     for(const s of [-1,1]){
       fitting(X+s*.702,1.266,pierZ-s*1.047,.062,1.345,.311,0xcc9f3f)
       for(let j=0;j<3;j++)fitting(X+s*.734,.807+j*.415,pierZ-s*1.047,.037,.142,.315,0x2c3531)
     }
     W.block(X,pierZ,1.37,3.35,0,6)
    }
   }
 }
 const eye=new T.Vector2(),trim=plain.clone(),bridge=plain.clone()
 trim.onBeforeCompile=bridge.onBeforeCompile=plain.onBeforeCompile
 for(const {g,kind,arr} of groups.values()){
  const mat=g===cone?conePaint:kind==='board'?labels:kind==='glow'?light:kind==='road'?roadPaint:kind==='trim'?trim:kind==='span'?bridge:plain
  const o=new T.InstancedMesh(g,mat,arr.length)
  const atlas=kind==='board'?new T.InstancedBufferAttribute(new Float32Array(arr.length*2),2):null
  arr.forEach(([m,col],i)=>{
    o.setMatrixAt(i,m)
    if(atlas)atlas.setXY(i,col%4,3-Math.floor(col/4))
    else o.setColorAt(i,tint.set(col))
  })
  if(atlas){o.geometry=g.clone();o.geometry.setAttribute('region',atlas)}
  o.castShadow=kind!=='road'&&kind!=='glow'&&kind!=='trim'
  o.receiveShadow=true
  o.computeBoundingSphere()
  if(kind!=='span')visible.push([o,o.boundingSphere.center,(o.boundingSphere.radius+(kind==='road'?490:kind==='trim'?114:422))**2])
  scene.add(o)
 }
 const weatherLabel=weatherFixture(labels,4).onBeforeCompile
 labels.onBeforeCompile=s=>{weatherLabel(s);s.vertexShader='attribute vec2 region;\n'+s.vertexShader.replace('#include <uv_vertex>','#include <uv_vertex>\n vMapUv=(region+uv*.986+.007)/4.;')}
 // Cull a cell only after every individual fixture has fully faded. The
 // same observer is used in cube-camera reflections and the main pass.
 for(const mat of [plain,conePaint,trim,light,labels,roadPaint]){
   const prepare=mat.onBeforeCompile
   const range=mat===trim?'79.,113.':mat===roadPaint?'350.,489.':'310.,421.'
   const id=mat.customProgramCacheKey()
   mat.customProgramCacheKey=()=>id+range
   mat.onBeforeCompile=s=>{
     prepare(s)
     s.uniforms.uStreetEye={value:eye}
     s.vertexShader='uniform vec2 uStreetEye; varying float vStreetFade;\n'+s.vertexShader.replace('#include <begin_vertex>',`
       #include <begin_vertex>
       vStreetFade=smoothstep(${range},length(instanceMatrix[3].xz-uStreetEye));
     `).replace('#include <project_vertex>',`
       #include <project_vertex>
       if(vStreetFade>=1.)gl_Position=vec4(2.,2.,2.,1.);
     `)
     s.fragmentShader='varying float vStreetFade;\n'+s.fragmentShader.replace('#include <clipping_planes_fragment>',`
       #include <clipping_planes_fragment>
       if(vStreetFade>0. && fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))<vStreetFade)discard;
     `)
   }
 }
 return {update(pos,night){
   eye.set(pos.x,pos.z);light.color.setScalar(.9+night*3)
   for(const [o,c,r] of visible)o.visible=(pos.x-c.x)**2+(pos.z-c.z)**2<r
 }}
}
