// Highvale. Metres in a continuous Y-up world, north is -Z.
export const {PI,sin,cos,abs,min,max,hypot,floor}=Math
export const clamp=(x,a=0,b=1)=>min(b,max(a,x))
export const mix=(a,b,f)=>a+(b-a)*f
export function smooth(a,b,x){const t=clamp((x-a)/(b-a)); return t*t*(3-2*t)}
export function rand(seed){return ()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)}
export const drift=(x,y,t,dt)=>mix(x,y,1-Math.exp(-dt*t))
export const angle=(a,b)=>Math.atan2(sin(b-a),cos(b-a))
export const avenues=[-480,-360,-240,-120,0,120,240,360,480]
export const streets=Array.from({length:9},(_,i)=>-1360+i*128)
export const cross=[-1360,-336,480,1520]
export const city=(x,z)=>abs(x)<512&&z< -317&&z> -1380
export const bend=z=>z>=960||z<=-290?0:68*smooth(960,622,z)-48*smooth(595,379,z)-65*smooth(166,7,z)+45*smooth(-12,-288,z)
export const mainWidth=z=>5.35+4.65*smooth(260,-310,z)
export const outer=(z,side)=>side*780+sin(z*.005)*40+sin(z*.009+.47)*23
export const river=x=>274+24*sin(.006*x)+10*sin(.016*x)
export const riverWidth=x=>48+112*Math.exp(-(((x-365)/166)**2))+51*Math.exp(-(((x+461)/151)**2))+6*cos(.025*x)
export const shore=(x,z)=>abs(z-river(x))-riverWidth(x)
export const waterY=-8.4
export const spot=(x,z)=>{
 if(abs(z-329)<55&&abs(x-outer(z,-1))<28)return 'Raven Lake'
 if(abs(z-719)<42&&abs(x-bend(z))<23)return 'Lookout Bend'
 return city(x,z)?(z< -924?'North Quarter':z< -588?'Highvale City':'Union Station'):shore(x,z)<24?'Raven River':abs(x)>622?(x>0?(z>780&&z<835?'Kestrel Tunnel':'Kestrel Pass'):z< -380?'Glacier Road':'Wilderness Road'):z>972?'Summit Lodge':z>410?'Amber Canyon':z>70?'Sable Crossing':z> -335?'North Parkway':'Highvale Hills'
}
export const depots=[
 ['Summit Lodge',16,1100,PI*.5],
 ['Amber Canyon',bend(905)-2.46,905,-.17],
 ['North Parkway',bend(35)-2.46,35,.018],
 ['Union Station',-2.05,-366,0],
 ['Highvale City',-2.05,-786,0],
 ['North Quarter',-148,-973.6,PI*.5],
 ['Kestrel Pass',outer(964,1)-2.24,964,0],
 ['Sable Crossing',bend(369)-2.46,369,0],
 ['Raven Lake',outer(329,-1)-2.24,329,0],
 ['Lookout Bend',bend(719)+2.7,719,2.90],
 ['Glacier Road',outer(-863,-1)-2.24,-863,.031]
]
const hash=(x,z)=>{let i=Math.imul(x,312857)^Math.imul(z,179424673);i=Math.imul(i^(i>>>13),0x5bd1e995);return ((i^(i>>>15))>>>0)/4294967296}
export function noise(x,z){
 const i=floor(x),k=floor(z),a=smooth(0,1,x-i),b=smooth(0,1,z-k)
 return mix(mix(hash(i,k),hash(i+1,k),a),mix(hash(i,k+1),hash(i+1,k+1),a),b)
}
export function field(x,z){
 if(z< -280||z>1490||x< -697||x>bend(z)-30||shore(x,z)<40||z>536&&z<1350)return false
 return abs(z-480)>22&&abs((x+1700)%94-47)<41&&abs((z+670)%148-74)<68
}
export function roadInfo(x,z){
 const u=abs(x),r=abs(x-bend(z))
 let d=z< -1360||z>1520?1e4:r-mainWidth(z)
 if(z>=-1360&&z<=1520)d=min(d,abs(x-outer(z,x<0?-1:1))-4.45)
 if(x>=outer(z,-1)-4.4&&x<=outer(z,1)+4.4)for(const t of cross)d=min(d,abs(z-t)-(t<0?7:4.35))
 if(z>=-1360&&z<=-336&&u<490)d=min(d,abs(x-Math.round(x/120)*120)-5.1)
 if(u<=480&&z< -332&&z> -1365){
  let t=Math.round((z+1360)/128)*128-1360
  d=min(d,abs(z-t)-(t===-976||t===-592?9:6.15))
 }
 return d
}
export const lot=(x,z)=>x>4.8&&x<76&&abs(z-1100)<(x<28?3.98+max(0,10-x)*.46:12.7) ||x>10&&x<32&&z>1103&&z<1111.8
const farm=(x,z)=>x>-8&&x<113&&z>1055&&z<1142
// Road centreline and terrain use the same longitudinal datum on both passes.
export function grade(x,z){
 if(abs(x)<620)return 0
 const k=x>0?1:.68
 return k*(43*smooth(526,904,z)*smooth(1482,1010,z)+32*smooth(-1302,-864,z)*smooth(-380,-760,z))
}
function relief(x,z){
 const bank=shore(x,z)
 if(bank<32)return -14.8+14.8*smooth(-23,31,bank)+(.9*noise(x*.08,z*.06)-.45)*smooth(32,4,bank)
 const lane=roadInfo(x,z),u=x-bend(z),v=abs(u),outside=max(abs(x)-915,abs(z)-1570)
 const base=grade(x,z)*smooth(620,699,abs(x))*smooth(1060,858,abs(x))
 if(city(x,z)||farm(x,z))return base
 const pass=x>540&&z>558&&z<1190
 if(lane<=21&&!pass)return base
 const fan=smooth(840,1250,abs(x))
 const mask=smooth(21,82,lane)*smooth(32,97+220*fan,bank)*smooth(19,110,max(abs(x)-506,z+337,-1350-z))
 const a=noise(x*.0029+4,z*.0031),b=noise(x*.009,z*.01),c=noise(x*.033,z*.038),d=noise(x*.079,z*.092)
 const f=(a*.69+b*.21+c*.072+d*.028)
 const far=smooth(-32,467,outside)*(96+308*f+24*b+12*c)*(1-.29*fan*(1-smooth(75,480,bank)))*mix(1,.36,smooth(1380,1700,-z))
 // A folded wall beside the orchard. Warping the strike exposes spurs and saddles.
 const south=smooth(500,715,z)*smooth(1480,1210,z)
 const strike=z+.21*x+69*(a-.5)+24*(b-.5)
 const crest=385+104*sin(z*.009)+126*(b-.5)+37*(c-.5)
 const ribs=1-abs(2*noise(strike*.016,x*.0062)-1)
 const ledge=1-abs(2*noise(strike*.041,x*.013)-1)
 const spine=clamp(1-abs(x-crest)/(x<crest?224:317))
 const form=(.52+.56*a+.23*b+.115*ribs+.055*ledge)*spine
 const escarpment=south*smooth(104,250,x)*smooth(736,590,x)
 const ridge=escarpment*(264*Math.pow(form,1.19)+spine*(ribs*43+ledge*16+12*d)+f*38)*smooth(665,496,x)
 const apron=south*smooth(26,173,v)*smooth(710,480,v)*(u<0?58:29)*f
 const knoll=22*f*smooth(70,236,abs(x))*smooth(500,390,-z)
 const saddle=smooth(491,803,z)*smooth(1540,1220,z)*smooth(350,585,-x)*smooth(735,597,-x)*f*173
 // Foreground buttresses follow a tilted fracture line rather than the road.
 const sweep=clamp(1-abs((z-756)+.12*x)/197)
 const axis=192+22*sin(z*.037)+9*(c-.5)
 const toe=clamp(1-abs(x-axis)/(x<axis?83:143))
 const shear=z+.78*x+9*(b-.5)+3*(c-.5)
 const folds=1-abs(2*noise(shear*.034,x*.007)-1)
 const teeth=1-abs(2*noise(shear*.079,x*.014)-1)
 const spur=toe*smooth(.06,.85,sweep)*(67+23*a+28*b+38*folds+19*teeth)
 const roughen=1+(.082*(noise((x+z*.6)*.034,z*.01)-.5)+.033*(d-.5))*smooth(29,142,far+ridge)
 const baseHill=far+apron+ridge*.53+knoll+saddle+spur*.42+(2+b*5)*f
 // Erosion along pitched seams. The cross section narrows into shadowed gullies.
 const downDip=(z+.255*x+16*(b-.5)+4*(d-.5))
 const cleft=1-abs(2*noise(downDip*.019,x*.003)-1)
 const ribs2=1-abs(2*noise(downDip*.051+8,x*.007)-1)
 const foot=smooth(15,68,baseHill)*smooth(380,230,baseHill)
 const grooves=foot*((cleft-.52)*51+(ribs2-.41)*16+(d-.53)*8)
 const hill=max(0,baseHill*roughen+grooves)
 const staging=smooth(85,185,hypot(x-47,(z-1100)*1.66))
 const native=base+mask*hill*staging
 if(pass){
   const east=x-outer(z,1),down=smooth(10,43,-east),fold=noise(x*.027,z*.016)
   const rib=smooth(14,57,east)*smooth(184,72,east)
   const shape=base*(1-.92*down)+((9*fold+7*(c-.46)+4*(d-.5))*down+rib*(45+46*fold))
   const weight=smooth(558,680,z)*smooth(1190,1020,z)*smooth(-117,-77,east)*smooth(184,136,east)
   return mix(native,shape,weight)
 }
 return native
}
const step=5,halfW=280,halfH=380,nx=halfW*2+1,nz=halfH*2+1
function makeSurface(){
 const heights=new Float32Array(nx*nz)
 for(let j=0;j<nz;j++)for(let i=0;i<nx;i++)heights[j*nx+i]=relief((i-halfW)*step,(j-halfH)*step)
 function height(x,z){
  const s=clamp(x/step+halfW,0,nx-1.001),t=clamp(z/step+halfH,0,nz-1.001)
  const i=floor(s),j=floor(t),a=s-i,b=t-j,k=j*nx+i,v=heights
  return a+b<=1?v[k]*(1-a-b)+v[k+1]*a+v[k+nx]*b:v[k+nx+1]*(a+b-1)+v[k+1]*(1-b)+v[k+nx]*(1-a)
 }
 const surface=(x,z)=>{
   if(z>85&&z<461&&abs(x-(abs(x)<400?bend(z):outer(z,Math.sign(x))))<8.1)return 0
   if(abs(x)>620&&abs(x-outer(z,Math.sign(x)))<8)return grade(x,z)
   return height(x,z)
 }
 return {heights,nx,nz,step,height:surface,ground:height,waterDistance:shore,waterY}
}
function spatial(){
 const cells=new Map(),key=(x,z)=>floor(x/16)+floor(z/16)*2048
 function block(x,z,w,d,yaw=0,h=5){
  const c=cos(yaw),s=sin(yaw),o={x,z,w:w/2,d:d/2,c,s,h}
  const dx=abs(c)*w*.5+abs(s)*d*.5+3.3,dz=abs(c)*d*.5+abs(s)*w*.5+3.3
  for(let a=floor((x-dx)/16);a<=floor((x+dx)/16);a++)for(let b=floor((z-dz)/16);b<=floor((z+dz)/16);b++){
    const k=a+b*2048
    if(!cells.has(k))cells.set(k,[])
    cells.get(k).push(o)
  }
 }
 function blocked(x,z,r=.31,y=0){
  if(abs(x)+r>1340||abs(z)+r>1840)return true
  const cell=cells.get(key(x,z))
  if(!cell)return false
  for(let i=0;i<cell.length;i++){
   const o=cell[i],dx=x-o.x,dz=z-o.z
   if(y>o.h)continue
   const a=max(0,abs(dx*o.c-dz*o.s)-o.w),b=max(0,abs(dx*o.s+dz*o.c)-o.d)
   if(a*a+b*b<r*r)return true
  }
  return false
 }
 return {block,blocked}
}
export function makeWorld(){
 const W={...spatial(),...makeSurface(),buildings:[],trees:[],hedges:[],roads:[]},random=rand(9814)
 const hit=W.blocked
 W.blocked=(x,z,r=.31,y=0,lane)=>{
   if(hit(x,z,r,y))return true
   if((lane??roadInfo(x,z))<.6||lot(x,z)||city(x,z))return false
   const h=W.height(x,z)
   if(h<waterY+.22)return true
   if(h>2&&max(abs(h-W.ground(x+1,z)),abs(h-W.ground(x,z+1)))>1.04)return true
   return false
 }
 function build(type,x,z,w,d,h,yaw=0){
   const y=W.height(x,z)+(city(x,z)?.128:0)
   if(shore(x,z)<37||abs(W.ground(x-w/2,z-d/2)-y)>.9||abs(W.ground(x+w/2,z+d/2)-y)>.9)return
   W.buildings.push({type,x,z,w,d,h,yaw,y,seed:Math.floor(1e6*random())});W.block(x,z,w,d,yaw,h)
 }
 function hedge(x,z,w,d,h=1){
   W.hedges.push([x,z,w,d,0,h]);W.block(x,z,w,d,0,h)
 }
 build('house',19.9,1085.4,10.3,9.65,6.75,0)
 W.block(37,1085.5,16,9.8,0,5.7)
 build('market',80.5,1095,17,8,4.65,-PI/2)
 build('house',80,1110,10,8.8,7.15,-PI/2)
 build('house',93,1086,10.5,9,6.2,-PI/2)
 for(let j=0;j<8;j++)for(let i=0;i<8;i++){
   const a=avenues[i],b=a+120,c=streets[j],d=c+128
   const left=a+(a===0?14.8:9.5),right=b-(b===0?14.8:9.5),top=c+13,bottom=d-13
   const park=(i===4&&j===5)||(i===3&&j===2)||(i===6&&j===4)||(i===1&&j===5)
   if(!park){
     const addFace=(axis,at,start,end,yaw)=>{
       const n=Math.max(1,Math.round((end-start)/(24+random()*10)))
       for(let k=0;k<n;k++){
        const mid=mix(start,end,(k+.5)/n),depth=12+random()*10,front=at+(yaw===0||yaw===PI/2?-1:1)*(depth*.5+random()*1.6)
        const t=random(),center=(i>=2&&i<=5&&j<=5),type=(j===7||j===6&&t<.5)?'apartment':t<(center?.28:.082)?'tower':t<.53?'office':t<.77?'apartment':'shop'
        const h=type==='tower'?44+random()*46:type==='office'?18+random()*25:type==='shop'?7.4+random()*6:13+random()*17
        build(type,axis?front:mid,axis?mid:front,(end-start)/n-1-random()*1.5,depth,h,yaw)
       }
     }
     addFace(true,left,top,bottom,-PI/2);addFace(true,right,top,bottom,PI/2)
     addFace(false,top,left+25,right-25,PI);addFace(false,bottom,left+25,right-25,0)
   }else{
    for(let n=0;n<30;n++)W.trees.push([mix(left+6,right-6,random()),mix(top+6,bottom-6,random()),6+random()*9])
   }
   for(const x of [left-2.85,right+2.85]){
    for(let k=0;k<5;k++){
     const z=top+10+20*k
     W.trees.push([x,z,6.2+random()*4.3])
     if(k%2===0)hedge(x,z+5.6,1.04,7,.68)
    }
   }
   for(const z of [top-1.7,bottom+1.7])for(let k=0;k<3;k++) W.trees.push([mix(left,right,(k+.5)/3),z,5.5+random()*5.2])
 }
 for(const z of [1420,1290,960,790,595,435,267,92,-127,-235]){
   const a=bend(z)
   for(let k=0;k<3;k++){
    const x=a-46-random()*22,zz=z+k*25
    if(roadInfo(x,zz)>16)build(k===1?'shed':'house',x,zz,9+random()*4,8, k===1?3.1:5+random()*3,PI/2)
   }
 }
 for(const x of [-537,-555,-429,-315,168,340,487,589])for(const z of [451,1550,-302,-1396]){
   if(roadInfo(x,z)>16)build('house',x,z,11,8,6.3,z===451||z===-1396?0:PI)
 }
 for(let i=0;i<66;i++){
   const x=6+i*1.62,z=1053+random()*14
   W.trees.push([x,z,9+random()*11])
 }
 for(let i=0;i<15;i++)W.trees.push([87+random()*16,1072+i*3.65,10+random()*9])
 for(let i=0;i<21;i++)W.trees.push([11+4*i,1120+random()*9,6+random()*11])
 function road(fn,lo,hi,r,kind){
   const pts=[]
   for(let n=lo;n<hi;n+=4)pts.push([...fn(n),typeof r==='number'?r:r(n)])
   pts.push([...fn(hi),typeof r==='number'?r:r(hi)])
   W.roads.push({pts,kind})
 }
 road(z=>[bend(z),z],-1367,1524.3,mainWidth,'main')
 for(const s of [-1,1])road(z=>[outer(z,s),z],-1366,1524,4.45,'outer')
 for(const t of cross)road(x=>[x,t],outer(t,-1)-4,outer(t,1)+4,t<0?7:4.35,'cross')
 for(const x of avenues)if(x!==0)road(z=>[x,z],-1360,-336,5.1,'avenue')
 for(const z of streets.slice(1,-1))road(x=>[x,z],-480,480,(z===-976||z===-592)?9:6.15,'street')
 function plant(x,z,r=roadInfo(x,z),bank=shore(x,z)){
   if(city(x,z)||lot(x,z)||bank<1.4)return 0
   if(x>600&&z>583&&z<1166){
     const side=x-outer(z,1)
     if(side>0&&side<26||side<0&&side> -11-52*smooth(620,775,z)*smooth(1090,932,z)||z>777&&z<838&&side> -32&&side<45)return 0
   }
   if(x< -530&&z< -380&&x> -1110){
     const edge=abs(x-outer(z,-1)),alpine=noise(x*.012,z*.014)
     if(edge<8)return 0
     if(edge<37||x> -882&&alpine<.71)return 1
   }
   const ht=W.ground(x,z)
   if(ht>203||ht>9&&abs(W.ground(x+3,z)-ht)+abs(W.ground(x,z-3)-ht)>4.6)return 0
   if(r<.15)return 0
   if(farm(x,z)){
     if(z<1070||z>1133)return 2
     if((x>12&&x<53&&z<1094&&z>1080)||(x>56&&z>1074&&z<1119))return 0
     return 1
   }
   if(x>bend(z)&&x<200&&z>700&&z<967&&r<48+19*sin(.05*z))return 1
   if(r<5)return 1
   if(r<12||(r<90&&W.blocked(x,z,.8,0,r)))return r<12?1:0
   if(x<bend(z)&&x> -699&&z> -285&&z<1495&&field(x,z))return 1
   if(z>531&&z<1350&&abs(x)<721)return r<18?1:3
   return x>0&&z<950&&z> -290&&x<365?3:2
 }
 W.plant=plant
 W.noCrown=(x,z,r)=>{
   if(x< -530&&z< -380&&x> -1110&&abs(x-outer(z,-1))<8+r)return true
   if(x<600||z<580||z>1167)return false
   const side=x-outer(z,1)
   return side> -10-r-52*smooth(620,775,z)*smooth(1090,932,z)&&side<25+r||z>776-r&&z<839+r&&side> -32-r&&side<45+r
 }
 W.land=(x,z)=>roadInfo(x,z)<.09?'road':lot(x,z)?'gravel':city(x,z)?'city':'grass'
 W.floor=(x,z)=>{
   const h=W.height(x,z)
   if(abs(x)>=480||z<=-1360||z>=-336)return h
   const a=Math.round(x/120)*120,b=Math.round((z+1360)/128)*128-1360
   const dx=abs(x-a)-(a===0?10:5.1),dz=abs(z-b)-(b===-976||b===-592?9:b===-1360||b===-336?7:6.15)
   return dx>0&&dz>0&&dx+dz>=2?h+.128:h
 }
 return W
}

