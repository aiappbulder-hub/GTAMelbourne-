import * as T from 'three'
import {extraFleet} from './extraFleet.js'
import {factoryMaps} from './factoryMaps.js'
import {loadVehicleAsset,prepareVehicleMaps} from './mobileTextures.js'
const P=Math.PI
export const fleet = [
  {name:'altezza',l:4.70,w:1.92,h:1.38,wb:2.67,r:.314,track:[.774,.732],z:[-1.441,1.229],tail:[.65,.707,2.18]},
  {name:'mpv',l:4.36,w:1.98,h:1.7,wb:2.693,r:.319,track:[.68,.68],z:[-1.484,1.209],tail:[.74,.894,2.11]},
  {name:'suv',l:4.79,w:1.98,h:1.83,wb:2.704,r:.347,track:[.742,.742],z:[-1.478,1.226],tail:[.74,.98,2.12]},
  {name:'delivery',l:7.20,w:2.46,h:3.62,wb:4.2,r:.438,track:[.915,.977],z:[-2.38,1.82],tail:[.9,.737,3.60]},
  ...extraFleet
];

function add(name,l,w,h,z,track,radius,tail,head,paint){
  fleet.push({name,l,w,h,z,track,radius,tail,head,paint,r:radius[0],wb:z[1]-z[0]})
}
add('mustang',4.79,2.10,1.31,[-1.43642,1.28396],[.891,.919],[.318,.317],[.67,.76,2.3],[.65,.64,-2.17],0xdf8a11)
add('mclaren',4.90,2.09,1.25,[-1.342,1.342],[.854,.843],[.348,.353],[.64,.69,2.04],[.67,.56,-2.1],0xff7617)
add('velora',4.6,2.27,1.237,[-1.33,1.33],[.927,.922],[.325,.376],[.795,.72,2.06],[.67,.52,-2.15],0x175081)
add('raijin',5.26,2.284,1.476,[-1.48,1.48],[.876,.893],[.3745,.3745],[.722,.767,2.47],[.66,.65,-2.42],0x923435)
add('tachyon',4.16,2.414,1.09,[-1.197,1.197],[.972,1.039],[.3215,.326],[.84,.741,1.815],[.76,.46,-1.9],0xa2994f)
const names=['Toyota Altezza','MPV','SUV','Delivery Truck','Lamborghini Centenario','Aventador SVJ Katana',
  'BMW M8 Competition','Porsche 911 Turbo S','Cadillac Escalade','Ferrari LaFerrari','Toyota Supra','BMW M3 GTR',
  'Nissan Skyline R34','Mazda Furai','Lamborghini Veneno','Zhiguli I','Zhiguli II','Zhiguli III','Zhiguli IV',
  'Ford Mustang GT-R',
  'McLaren','Velora','Raijin','Tachyon']
const twin=(x,z,h)=>[[-x,z,h],[x,z,h]]
// x, z, height, optional outward yaw. +Z points to the back of the car.
const outlets={
 m8:[...twin(.5416,2.4387,.2436),...twin(.3815,2.4742,.2436)],
 turbo:twin(.081,2.293,.248),mustang:twin(.056,2.37,.423),
 gtr:[[-.932,.369,.234,-1.225],[-.932,.258,.231,-1.225]],furai:[[0,2.396,.581]],
 veneno:[...twin(.048,2.347,.334),...twin(.048,2.31,.223)],rosso:[...twin(.631,2.224,.291),...twin(.752,2.181,.291)],
 centenario:[[0,2.35,.474],...twin(.118,2.35,.474)],katana:twin(.306,2.033,.556),
 supra:[[.602,2.249,.253]],skyline:[[.421,2.308,.241]],delivery:[[.7,3.4,.389]]
}
// Fixed finishes for the stock cars, including the three UltraDrive profiles.
for(const [i,color] of [0x8999aa,0xdedbd3,0x293947,0xf2f2eb].entries())fleet[i].paint=color
fleet[4].paint=0x303038
fleet[5].paint=0xc7c7cb
fleet[7].paint=0x53563b
fleet[8].paint=0xc8cbc7
fleet[11].paint=0xd2d8df
fleet[13].paint=0x8f222b
fleet[14].paint=0x9c9ea2
fleet[20].paint=0x131b35
fleet[7].plate=[0,.524,2.241]
for(const [i,v] of fleet.entries()){
  v.label=names[i]
  v.radius??=[v.r,v.r]
  v.paint??=0x989999
  v.cockpit=i===6
  v.pipes=outlets[v.name]??(v.map?[[-.558,v.l*.49,.22]]:twin(v.w*.287,v.l*.481,v.r*.82))
}
class Shell {
  constructor(){this.p=[];this.n=[];this.r=[];this.uv=[];this.idx=[];}
  vertex(x,y,z,role,nx,ny,nz,u=0,v=0){
    this.p.push(x,y,z);this.n.push(nx,ny,nz);this.uv.push(u,v);this.r.push(role);
  }
  quad(a,b,c,d,role){
    const i=this.r.length;
    const u=new T.Vector3(b[0]-a[0],b[1]-a[1],b[2]-a[2]);
    const v=new T.Vector3(d[0]-a[0],d[1]-a[1],d[2]-a[2]);
    u.cross(v).normalize();
    for(const t of [a,b,c,d])this.vertex(...t,role,u.x,u.y,u.z);
    this.idx.push(i,i+1,i+2,i,i+2,i+3);
  }
  box(x,y,z,w,h,l,role){
    const a=x-w*.5,b=x+w*.5,c=y-h*.5,d=y+h*.5,e=z-l*.5,f=z+l*.5;
    this.quad([a,c,f],[b,c,f],[b,d,f],[a,d,f],role);
    this.quad([b,c,e],[a,c,e],[a,d,e],[b,d,e],role);
    this.quad([a,d,f],[b,d,f],[b,d,e],[a,d,e],role);
    this.quad([b,c,f],[a,c,f],[a,c,e],[b,c,e],role);
    this.quad([b,c,f],[b,c,e],[b,d,e],[b,d,f],role);
    this.quad([a,c,e],[a,c,f],[a,d,f],[a,d,e],role);
  }
  geometry(){
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(this.p,3));
    g.setAttribute('normal',new T.Float32BufferAttribute(this.n,3));
    g.setAttribute('uv',new T.Float32BufferAttribute(this.uv,2));
    g.setAttribute('panel',new T.Float32BufferAttribute(this.r,1));
    g.setIndex(this.idx);
    return g;
  }
  read(data,hero=false){
    const view=new DataView(data),n=view.getUint32(0,true);
    for(let i=0;i<n;i++){
      const o=i*14+4;
      this.vertex(view.getInt16(o,true)*.0001,view.getInt16(o+2,true)*.0001,view.getInt16(o+4,true)*.0001,
        view.getUint8(o+9),view.getInt8(o+6)/127,view.getInt8(o+7)/127,view.getInt8(o+8)/127,
        view.getInt16(o+10,true)*.0001,view.getInt16(o+12,true)*.0001);
    }
    for(const i of hero?new Uint32Array(data.slice(n*14+4)):new Uint16Array(data,n*14+4))this.idx.push(i);
    return this;
  }
}
function plate(s,x,y,z,w,type,far){
  s.box(x,y,z,w,.126,.018,14);
  if(far)return;
  s.box(x-w*.44,y,z+.011,w*.102,.121,.005,15);
  const serial=['TE 8874','UA 9173','AJ 2260','CT 4926'][type];
  const bars={' ':0,0:119,1:36,2:93,3:109,4:46,5:107,6:123,7:37,8:127,9:111,
    A:63,C:83,E:91,H:62,J:116,K:58,L:82,R:26,T:90,U:118};
  for(let i=0;i<7;i++){
    const dx=x+w*(-.325+i*.122);
    const size=w*.065;
    const bits=bars[(serial||('TK '+(2814+type*103)))[i]];
    for(let j=0;j<7;j++) if(bits&(1<<j)){
      const vertical=j%3!==0;
      const px=vertical?dx+((j%3)-1.5)*size:dx;
      const py=y+[.033,.016,.016,0,-.016,-.016,-.033][j];
      const hw=vertical?.0035:size*.5,hh=vertical?.016:.0035;
      s.quad([px-hw,py-hh,z+.010],[px+hw,py-hh,z+.010],[px+hw,py+hh,z+.010],[px-hw,py+hh,z+.010],3);
    }
  }
}
function classicBody(data,type){
  const s=new Shell().read(data),spec=fleet[type],blue=type===16;
  plate(s,...spec.plate,.492,type,false);
  for(const side of [-1,1]){
    const [x,y,z]=spec.tail;
    s.box(side*x,y,z,blue?.141:.217,.109,.021,6);
    s.box(side*(blue?.75:.608),y,z+.012,.041,.092,.011,side<0?7:8);
    const [hx,hy,hz]=spec.head;
    if(type===18){
      const base=s.r.length;
      for(let j=0;j<16;j++){
        const a=j*P/8;
        s.vertex(side*hx+.079*Math.cos(a),hy+.079*Math.sin(a),hz,5,0,0,-1);
        if(j>=2)s.idx.push(base,base+j,base+j-1);
      }
    }else s.box(side*hx,hy,hz,.218,.121,.067,5);
  }
  return s.geometry();
}
function wing(s){
  // Two shaped aluminium hangers attached to the moving factory spoiler.
  function extrude(x,thickness,curve,role){
    const a=curve.map(([y,z])=>[x-thickness/2,y,z])
    const b=curve.map(([y,z])=>[x+thickness/2,y,z])
    for(let j=0;j<a.length;j++){
      const k=(j+1)%a.length
      s.quad(a[j],b[j],b[k],a[k],role)
      if(j>0&&j<a.length-1){
        s.quad(a[0],a[j],a[k],a[k],role)
        s.quad(b[0],b[k],b[j],b[j],role)
      }
    }
  }
  for(const side of [-1,1]){
    s.box(side*.39,.958,1.993,.071,.031,.175,19)
    extrude(side*.39,.026,[[.957,1.932],[1.306,2.022],[1.335,2.066],[1.342,2.16],[1.316,2.166],[1.274,2.104],[.957,2.045]],19)
    extrude(side*.935,.02,[[1.226,1.921],[1.347,1.953],[1.377,2.231],[1.276,2.244],[1.221,2.125]],19)
  }
  extrude(0,1.87,[[1.271,1.948],[1.291,1.943],[1.312,2.067],[1.347,2.227],[1.325,2.229],[1.279,2.101]],19)
  s.box(0,1.343,2.223,1.857,.026,.017,1)
}
function sportBody(data,type,far,hero=false){
  const s=new Shell().read(data,hero),spec=fleet[type];
  // The donor windows and lamp covers share a material. The bonnet and
  // boot masks are spatially separate from the cabin and roof glazing.
  if([10,11,12,14,19,20,21,22,23].includes(type)){
    for(let i=0;i<s.r.length;i++){
      const z=s.p[3*i+2]
      if(s.r[i]===2&&Math.abs(z)>spec.l*.34&&s.p[3*i+1]<spec.h*.78){
        s.r[i]=hero?(z>0?21:20):(z>0?6:5)
      }
    }
  }
  if(type===7)wing(s)
  if(hero)return s.geometry()

  if(spec.plate)plate(s,...spec.plate,.344,type,far);
  const [x,y,z]=spec.tail;
  if(type!==5){
    for(const side of [-1,1])s.box(side*x,y-.063,z+.007,.065,.026,.016,side<0?7:8);
  }
  return s.geometry();
}
function importedBody(data,type,far){
  const s=new Shell().read(data);
  for(let i=0;i<s.r.length;i++)if(s.r[i]===7&&s.p[i*3]>0)s.r[i]=8;
  plate(s,type===2?-.42:0,[.67,.76,.63][type],[2.186,2.16,2.164][type],.335,type,far);
  s.box(0,.31,-[2.281,2.16,2.166][type],.321,.156,.018,14);
  if(type===0){
    s.box(0,1.007,1.743,.326,.018,.027,13);
    for(const side of [-1,1]){
      s.box(side*.539,.611,2.162,.125,.028,.015,side<0?7:8);
      s.box(side*.631,.673,2.134,.115,.027,.022,13);
    }
  }
  return s.geometry();
}
// Cab-over delivery van with a roll-up loading door and a recessed chassis.
// Only the closer mesh receives hardware and door slats.
function delivery(far){
  const s=new Shell(),box=s.box.bind(s);
  box(0,.59,.15,1.54,.47,6.43,3);
  box(0,2.267,1.018,2.338,2.594,4.88,16);
  box(0,.925,1.024,2.4,.12,4.94,4);
  box(0,3.582,1.017,2.39,.064,4.938,4);
  box(0,2.272,3.466,2.345,2.574,.054,3);
  box(0,2.28,3.493,2.14,2.409,.042,16);
  box(0,.729,3.407,2.3,.23,.231,3);
  box(0,.366,3.361,2.148,.1,.172,4);
  box(0,.746,3.535,.517,.183,.045,4);
  plate(s,0,.746,3.56,.446,3,far);
  box(0,1.275,-2.525,2.138,.678,1.928,1);
  box(0,.674,-3.247,2.136,.568,.539,1);
  box(0,.846,-3.529,1.07,.76,.048,3);
  box(0,.42,-3.458,2.104,.138,.199,4);
  box(0,.418,-3.561,.462,.126,.014,14);
  box(0,1.981,-2.423,2.068,.797,1.727,2);
  s.quad([1.027,1.578,-3.49],[-1.027,1.578,-3.49],[-1.014,2.384,-3.28],[1.014,2.384,-3.28],2);
  box(0,2.45,-2.404,2.128,.176,1.83,1);
  box(0,1.977,-1.663,2.112,.93,.205,1);
  box(0,3.486,3.521,.368,.043,.021,13);
  for(const side of [-1,1]){
    const x=side*1.12;
    box(x,2.27,3.48,.094,2.49,.095,4);
    box(x,3.512,3.528,.089,.055,.018,6);
    box(side*.923,.735,3.531,.249,.117,.044,6);
    box(side*.747,.735,3.531,.084,.117,.042,side<0?7:8);
    box(side*.797,.847,-3.534,.394,.181,.047,5);
    box(side*1.047,.831,-3.526,.072,.151,.048,side<0?7:8);
    box(side*.793,.539,3.36,.085,.304,.113,3);
    box(side*1.094,1.817,-3.118,.193,.041,.057,3);
    box(side*1.183,1.959,-3.109,.094,.289,.108,3);
    box(side*1.028,1.979,-3.256,.064,.872,.077,1);
    box(side*.94,.46,2.392,.414,.664,.05,3);
    box(side*.922,.615,-.411,.367,.456,1.99,4);
    if(far)continue;
    box(side*1.024,2.248,3.525,.027,2.297,.035,4);
    box(side*.981,1.102,3.549,.178,.053,.07,3);
    box(side*1.058,1.912,-2.262,.037,.682,.088,3);
    box(side*1.074,1.412,-1.799,.022,.077,.174,3);
    box(side*1.097,.591,-.357,.043,.251,1.741,3);
    for(let i=0;i<5;i++){
      box(side*1.174,1.077,-1.249+1.121*i,.027,.089,.131,17);
      box(side*1.093,1.317+.46*i,3.542,.141,.091,.044,4);
      box(side*1.104,1.317+.46*i,3.567,.028,.028,.016,3);
    }
    for(let i=0;i<11;i++)box(side*1.172,2.293,-1.287+i*.46,.008,2.312,.014,18);
    for(let i=0;i<9;i++)box(side*(.138+i*.122),.937,3.503,.09,.059,.031,i%2?11:14);
  }
  if(!far){
    for(let i=0;i<13;i++)box(0,1.219+i*.173,3.515,2.034,.009,.01,18);
    for(let i=0;i<6;i++)box(0,.53+i*.127,-3.557,.962,.022,.026,4);
    box(0,1.188,3.527,.41,.062,.041,4);
    box(0,1.145,3.555,.309,.04,.024,3);
  }
  return s.geometry();
}
// Beyond 130 metres use a silhouette derived from each car's wheelbase,
// beltline, roof section and exact lamp centres. At this point a sedan is
// typically under 12 pixels tall. Preserve signals and the roof highlight.
function distantBody(type){
  const s=new Shell(),spec=fleet[type],sport=type>=4,boxy=type===8;
  const w=sport?spec.w*.44:[.864,.842,.885][type],l=sport?spec.l*.5:[2.27,2.141,2.16][type];
  const belt=sport?spec.h*(boxy?.64:.691):[.861,1.086,1.167][type];
  const rear=sport?l-(boxy?.21:.68):type?l-.13:l-.61;
  const ring=(y,x,a,b)=>[[-x,y,b],[x,y,b],[x,y,a],[-x,y,a]];
  const skirt=ring(.117,w*.95,-l+.12,l-.12),base=ring(.306,w,-l,l);
  const hood=ring(belt,w*.98,-l+.174,spec.tail[2]-.13);
  const glass=ring(belt,w*.953,-l+(sport?(boxy?1.2:1.467):type?.88:1.24),rear);
  const roof=ring(spec.h-.035,w*.802,glass[2][2]+.66,rear-(type?.2:.63));
  const band=(a,b,k)=>{
    for(let i=0;i<4;i++)s.quad(a[i],a[(i+1)%4],b[(i+1)%4],b[i],k);
  };
  band(skirt,base,3);band(base,hood,1);s.quad(...hood,1);
  band(glass,roof,2);s.quad(...roof,1);
  for(const side of [-1,1]){
    const x=spec.tail[0]*side,y=spec.tail[1],z=sport?Math.max(l-.03,spec.tail[2]+.014):spec.tail[2]+.014;
    s.box(x,y,z,boxy?.074:sport?.237:type?.147:.288,boxy?.63:sport?.086:.142,.054,6);
    s.box(x,y-.108,z,.105,.059,.042,side<0?7:8);
    s.box(side*(spec.head?.[0]??.628),spec.head?.[1]??(type?.744:.526),-l+.03,.296,.135,.112,5);
  }
  return s.geometry();
}
// One local unit radius, +X is the outboard side. Disc sits behind the spokes.
export function wheelGeometry(far){
  const s=new Shell(),segments=far?10:24;
  if(!far){
    // The axle is X. Split the normals at each profile edge, smooth around the circumference.
    const strip=(x0,r0,x1,r1,panel,n=segments)=>{
      const first=s.r.length, length=Math.hypot(x1-x0,r1-r0);
      const nx=(r0-r1)/length,nr=(x1-x0)/length;
      for(let i=0;i<n;i++){
        const a=2*P*i/n,c=Math.cos(a),d=Math.sin(a);
        s.vertex(x0,r0*c,r0*d,panel,nx,nr*c,nr*d);
        s.vertex(x1,r1*c,r1*d,panel,nx,nr*c,nr*d);
        const j=first+i*2,k=first+((i+1)%n)*2;
        s.idx.push(j,k,j+1,j+1,k,k+1);
      }
    };
    const disc=(x,r,panel,n=segments,y=0,z=0)=>{
      const first=s.r.length;
      s.vertex(x,y,z,panel,1,0,0);
      for(let i=0;i<n;i++){
        const a=2*P*i/n;
        s.vertex(x,y+r*Math.cos(a),z+r*Math.sin(a),panel,1,0,0);
        s.idx.push(first,first+1+i,first+1+(i+1)%n);
      }
    };
    // A crowned tread with two recessed rain channels and a rolled sidewall.
    const tyre=[[-.33,.91],[-.278,.98],[-.23,1],
      [-.108,1],[-.09,.973],[-.072,1],[.072,1],[.09,.973],[.108,1],
      [.23,1],[.278,.98],[.327,.91],[.33,.81],[.315,.698]];
    for(let i=1;i<tyre.length;i++)strip(...tyre[i-1],...tyre[i],3);
    strip(.315,.698,.332,.677,4);
    strip(.332,.677,.32,.637,4);
    strip(.32,.637,.161,.637,3);
    disc(.161,.637,9);
    // Five split spokes with a recessed web, polished bevels and dark flanks.
    for(let i=0;i<5;i++){
      const a=2*P*i/5,c=Math.cos(a),d=Math.sin(a);
      for(const side of [-1,1]){
        const point=(x,r,w)=>{
          const t=side*(r<.2?.052:.157)+w;
          return [x,r*c-t*d,r*d+t*c];
        };
        const profile=[[.211,-.045],[.276,-.045],[.292,-.03],
          [.292,.03],[.276,.045],[.211,.045]];
        const inner=profile.map(([x,w])=>point(x,.134,w*.84));
        const outer=profile.map(([x,w])=>point(x+.025,.635,w));
        for(let k=0;k<5;k++)s.quad(inner[k],outer[k],outer[k+1],inner[k+1],k===0||k===4?3:4);
      }
      disc(.318,.019,3,6,.113*c,.113*d);
    }
    strip(.161,.18,.289,.18,3,12);
    strip(.289,.18,.315,.146,4,12);
    disc(.315,.146,4,12);
    disc(.319,.066,3,8);
    disc(.321,.053,4,8);
    return s.geometry();
  }
  const ring=(x0,r0,x1,r1,role,n=segments)=>{
    const xy=(x,r,j)=>[x,r*Math.cos(j*P*2/n),r*Math.sin(j*P*2/n)];
    for(let i=0;i<n;i++)s.quad(xy(x0,r0,i),xy(x1,r1,i),xy(x1,r1,i+1),xy(x0,r0,i+1),role);
  };
  if(far===2){
    ring(-.33,1,.33,1,3,7);
    ring(.33,1,.33,.56,3,7);
    ring(.33,.56,.33,.001,4,7);
    return s.geometry();
  }
  ring(-.33,.965,.252,1,3);
  ring(.252,1,.33,.901,3);
  ring(.33,.901,.33,.698,3);
  ring(.33,.698,.317,.631,4);
  ring(.317,.631,.174,.631,3);
  ring(.16,.632,.16,.01,9);
  ring(.317,.185,.317,.001,4,far?8:16);
  const spokes=far?5:10;
  for(let i=0;i<spokes;i++){
    const a=i*2*P/spokes, v=(r,b)=>[.309,r*Math.cos(a+b),r*Math.sin(a+b)];
    s.quad(v(.14,-.261),v(.673,-.102),v(.673,.041),v(.14,.249),4);
  }
  return s.geometry();
}

const base=new URL('../assets/traffic/',import.meta.url)
const paintMaps={gtr:'gtr-finish.jpg',katana:'katana-finish.png',mclaren:'mclaren-finish.png',m8:'m8-finish.png'}
const textures=new Map()
function finishMap(file){
  if(!textures.has(file))textures.set(file,new T.TextureLoader().loadAsync(new URL(file,base).href).then(t=>{
    t.name=file;t.colorSpace=T.SRGBColorSpace;t.flipY=false;t.anisotropy=4
    t.wrapS=t.wrapT=T.RepeatWrapping
    return t
  }))
  return textures.get(file)
}
async function details(name){
  return Promise.all(Object.entries(factoryMaps[name]??{}).map(async ([slot,m])=>({
    slot:Number(slot),role:m.role,name:m.name,map:await finishMap(m.filename)
  })))
}
async function read(path){
  const response=await fetch(new URL(path+'.bin',base))
  if(!response.ok)throw new Error('Missing vehicle '+path+' '+response.status)
  return response.arrayBuffer()
}
export function originalBody(type){
  return (type>=4&&type<=14&&type!==6&&type!==7)||type>=19
}
async function vehicle(spec,type){
  if(type===3)return {near:delivery(false),mid:delivery(true),far:delivery(true)}
  if(spec.map){
    const [data,texture]=await Promise.all([read(spec.name),new T.TextureLoader().loadAsync(new URL(spec.map,base).href)])
    texture.colorSpace=T.SRGBColorSpace
    texture.flipY=false
    texture.anisotropy=4
    const near=classicBody(data,type)
    return {near,texture,far:distantBody(type)}
  }
  const high=type===7
  const image=paintMaps[spec.name]
  const [main,distance,detail,texture,trim]=await Promise.all([read(spec.name),
    (type===0||type>=4)&&read(spec.name+'-far'),high&&read(spec.name+'-hero'),
    image?finishMap(image):null,originalBody(type)?[]:details(spec.name)])
  const body=type<3?importedBody:sportBody
  return {texture,trim,near:body(main,type,false),mid:distance&&body(distance,type,true),
    hero:detail&&body(detail,type,false,true),far:distantBody(type)}
}
let bank
export function loadFleet(){
  return bank??=Promise.all(fleet.map((spec,i)=>loadVehicleAsset(async()=>{
    const model=await vehicle(spec,i)
    await prepareVehicleMaps(model.texture,...(model.trim||[]).map(entry=>entry.map))
    return model
  })))
}

export async function loadWheels(){
  return Promise.all(['wheelF-hero','wheelR-hero'].map(async key=>new Shell().read(await read(key),true).geometry()))
}
export async function loadCabin(){
  return new Shell().read(await read('turbo-cabin'),true).geometry()
}
