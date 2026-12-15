import * as T from 'three'
import {MeshBatch} from './road.js'
import {curve} from './drive.js'
import {atmosphere,uniformSky} from './weather.js'

const shops=[2,3,7,8,11,12]
const iron=[.083,.061,.051],dark=[.028,.022,.023],chalk=[.345,.297,.232]
const steel=[.162,.136,.13],brass=[.355,.179,.062],frost=[.47,.44,.41]
const white=[1.89,1.48,1.16],amber=[2.18,.76,.18],cream=[.847,.55,.302]
const signs=[
  ['朱  AKARI','DINING   /   BAR','#47161d','#ff826b'],
  ['港  ホテル','MINATO    HOTEL','#1f2d47','#87f3ff'],
  ['M O R A X','MOTOR   WORKS','#15171f','#ffb25d'],
  ['ÉLUNE','LOUNGE    &    CAFÉ','#3d2931','#ffa8cb'],
  ['青  丘  堂','A O K A    BOOKS','#124241','#a6ffe0'],
  ['T E N R A','DESIGN   STUDIO','#212124','#ffe7b2'],
  ['銀 座  寿 司','GINZA    SUSHI','#532718','#fff0b6'],
  ['C A S A','INTERIOR    GALLERY','#302024','#ffb978']
]
function atlas(){
  let seed=273
  const r=()=>((seed=Math.imul(seed,1664525)+1013904223)>>>0)/4294967296
  const canvas=document.createElement('canvas')
  canvas.width=2048;canvas.height=1024
  const c=canvas.getContext('2d',{alpha:false})
  const fill=(x,y,w,h,col)=>{c.fillStyle=col;c.fillRect(x,y,w,h)}
  function type(label,x,y,size,color,max){
    c.fillStyle=color;c.textAlign='center';c.textBaseline='middle'
    c.font='bold '+size+'px Arial,"Yu Gothic","Meiryo",sans-serif'
    c.fillText(label,x,y,max)
  }
  function opening(i){
    const cold=i===3||i===5,off=i===2
    const lamp=cold?'#b4dbf1':'#ffd799',wood=cold?'#384556':'#5e3825'
    const wall=cold?'#647484':'#aa7147'
    const ceiling=c.createLinearGradient(0,1,0,256)
    ceiling.addColorStop(0,lamp);ceiling.addColorStop(.4,wall)
    ceiling.addColorStop(.83,wood);ceiling.addColorStop(.851,'#271f20');ceiling.addColorStop(1,'#947252')
    fill(0,0,512,256,ceiling)
    for(let j=0;j<4;j++){
      const x=64+128*j
      fill(x-64,0,2,205,'#281c1b5f')
      fill(x-30,68,60,88,wood)
      fill(x-25,72,50,79,i%2?lamp:'#282121')
      fill(x-21,76,42,71,i%2?'#48362d':wall)
      if(j!==1&&i%3!==0){
        for(let y=92;y<151;y+=23){
          fill(x-22,y,44,3,'#2b1c18')
          for(let k=0;k<5;k++)fill(x-19+k*8,y-5-r()*3,5,6,[wood,lamp,'#b16c56','#f0dbbf'][r()*4|0])
        }
      }
      const glow=c.createRadialGradient(x,25,6,x,25,93)
      glow.addColorStop(0,'#fff4cc97');glow.addColorStop(1,'#fffbd800')
      fill(x-94,0,188,120,glow)
      fill(x-22,21,44,6,'#fffedd')
      if(i%2===0){
        const y=75+23*r()
        fill(x-1,0,2,y,wood);fill(x-14,y,28,20,lamp)
        fill(x-13,y+17,26,3,'#fffce5')
      }
      fill(x-48,181,86,8,'#36211d')
      fill(x-43,189,5,23,wood);fill(x+26,189,5,23,wood)
      fill(x-41,170,27,31,'#271e1b');fill(x-38,174,21,16,wood)
      fill(x-40,202,4,13,'#231a18');fill(x-18,202,4,13,'#231a18')
      fill(x+12,165,12,16,wood);fill(x+14,158,3,8,lamp)
      fill(x-66,215,2,41,'#2e202080')
    }
    if(i%3===0){
      fill(12,152,236,68,wood);fill(8,148,244,7,'#251c17')
      for(let k=0;k<20;k++)fill(14+k*12,157,3,59,'#1c14158e')
      fill(13,154,233,2,lamp)
    }
    if(i>=4){
      const bottom=18+142*r()
      for(let j=12;j<bottom;j+=7){
        fill(0,j,512,4,'#d9cfb6bc');fill(0,j+3,512,2,'#140f16ab')
      }
    }
    for(let j=0;j<4;j++){
      fill(j*128,0,7,256,'#241e1b')
      fill(j*128+7,0,1,256,'#f8eed5')
      fill(j*128+10,3,15,249,'#bcd4e119')
    }
    fill(0,47,512,5,'#352823');fill(0,244,512,9,'#352822')
    if(off)fill(0,0,512,256,'#1016279e')
  }
  for(let i=0;i<8;i++){
    const x=i%4*512,y=(i>>2)*256
    c.save();c.translate(x,y);opening(i);c.restore()
    c.save();c.translate(x,512+y/2)
    const [name,sub,bg,col]=signs[i]
    fill(0,0,512,128,bg)
    fill(11,11,490,2,col);fill(11,115,490,2,col)
    c.shadowColor=col;c.shadowBlur=14
    type(name,256,49,58,col,468);type(sub,256,96,22,'#fffedf',429)
    c.restore()
  }
  for(let n=0;n<16;n++){
    const x=n*128
    fill(x,768,128,76,'#124c3d')
    fill(x+3,771,122,70,'#f1f9eb');fill(x+6,774,116,64,'#206e5a')
    type((Math.max(0,192*n-64)/1000).toFixed(1),x+49,809,42,'#fffef3',77)
    type('km',x+103,815,19,'#fffef3',26)
  }
  // Reflective emergency telephone plate.
  fill(0,852,128,168,'#def5e3');fill(5,857,118,158,'#008c50')
  c.save();c.translate(66,912);c.rotate(-.61)
  c.beginPath();c.moveTo(-9,-39);c.bezierCurveTo(-32,-27,-32,27,-9,39)
  c.lineWidth=15;c.lineCap='round';c.strokeStyle='#fbfff8';c.stroke()
  for(const j of [-1,1]){
    c.save();c.translate(-4,j*39);c.rotate(.31*j)
    c.beginPath();c.roundRect(-11,-11,29,22,5);c.fillStyle='#fbfff8';c.fill();c.restore()
  }
  c.restore()
  type('SOS',64,990,38,'#f7fff6',110)
  const t=new T.CanvasTexture(canvas)
  t.anisotropy=4;t.colorSpace=T.SRGBColorSpace
  return t
}


function frontage(clock){
  return new T.ShaderMaterial({
    name:'Canal district | atriums and enamel',
    uniforms:{...atmosphere,shop:{value:atlas()},clock},side:T.DoubleSide,
    vertexShader:`
      attribute vec3 tint;
      attribute float finish;
      varying vec4 fabric;
      varying vec3 eye,norm;
      varying vec2 st;
      void main(){
        vec4 world=modelMatrix*vec4(position,1.);
        st=uv;eye=cameraPosition-world.xyz;norm=normal;
        fabric=vec4(tint,finish);
        gl_Position=projectionMatrix*viewMatrix*world;
      }`,
    fragmentShader:uniformSky+`
      uniform sampler2D shop;
      uniform float clock;
      varying vec4 fabric;
      varying vec3 eye,norm;
      varying vec2 st;
      void main(){
        vec3 rgb=fabric.rgb;
        vec3 n=normalize(norm);
        float dir=.83+.19*n.y+.12*n.x-.075*n.z;
        if(fabric.w<.5){
          if(rgb.r<1.){
            vec3 light=mix(vec3(.91,.77,.66),vec3(1.42,1.51,1.64),day);
            rgb*=dir*(light+flash*.72);
          }else rgb*=1.-.54*day;
        }else{
          vec3 tex=texture2D(shop,st).rgb;
          rgb*=tex;
          if(fabric.w<1.5){
            vec3 v=normalize(eye);
            float fres=pow(max(0.,1.-abs(dot(v,n))),3.);
            vec3 ray=reflect(-v,n);
            float s=dot(ray.xz,vec2(18.63,12.43));
            float reflection=.052+.142*pow(.5+.5*cos(s*3.76),8.)+.047*cos(4.62*s);
            vec3 sky=mix(horizon,zenith,smoothstep(-.25,.65,ray.y));
            rgb=rgb*(1.-.36*fres-.29*day)+reflection*vec3(.64,.45,.29);
            rgb+=sky*(.081+.29*day+.51*fres)+flash*.19;
          }else if(fabric.w<2.5){
            float scan=fract(clock*.122+st.y*9.+st.x*1.43);
            float sheen=pow(.5+.5*cos(scan*6.283185),15.);
            rgb*=1.+.36*sheen-.45*day;
          }
        }
        float mist=mistRate*length(eye);
        gl_FragColor=vec4(mix(horizon,rgb,exp(-mist*mist)),1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  })
}

// Use the same centreline deformations as the deck. Each shop module is
// short enough for the slabs and the recessed glazing to follow the bend.
class Quarter extends MeshBatch{
  finish=[]
  face(a,b,c,d,color){
    super.face(a,b,c,d,color)
    this.finish.push(0,0,0,0)
  }
  print(x,y,z,dx,dz,h,kind,rect,color){
    const [u,v,w,l]=rect,left=(u+2)/2048,right=(u+w-2)/2048,top=1-(v+2)/1024,bot=1-(v+l-2)/1024
    const a=x-dx*.5,b=x+dx*.5,c=z-dz*.5,d=z+dz*.5
    const k=this.uv.length
    super.face([a,y,c],[b,y,d],[b,y+h,d],[a,y+h,c],color)
    this.finish.push(kind,kind,kind,kind)
    this.uv.splice(k,8,left,bot,right,bot,right,top,left,top)
  }
  bake(group,mat){
    const m=super.bake(group,mat,'Street level | east and west')
    if(!m)return
    m.geometry.setAttribute('finish',new T.Float32BufferAttribute(this.finish,1))
    m.geometry.computeBoundingSphere()
    m.userData.fine=true
  }
}
const shopRect=i=>[i%4*512,512+(i>>2)*128,512,128]
const glassRect=i=>[i%4*512,(i>>2)*256,512,256]
function arcade(b,sign,z,l,id,storeys){
  const x=sign*33.52,front=sign*31.96,theme=id%8
  const wall=[chalk,iron,steel,brass][id%4],light=id%4===1?[.69,1.25,1.49]:white
  const top=-5.58+3.42*storeys
  b.box(x,-10.11,z,3.08,top+10.11,l,wall)
  b.box(sign*33.3,-10.13,z,3.99,.68,l+.32,steel)
  b.box(sign*33.18,-9.45,z,4.26,.12,l+.34,chalk)
  // Glazed lower hall with shallow shop entrances.
  const count=l>15?3:2,span=(l-.52)/count
  for(let i=0;i<count;i++){
    const zz=z+(i-(count-1)*.5)*span
    b.print(front,-9.31,zz,0,sign*(span-.09),3.12,1,glassRect((i+id)%4),[1.35,1.17,1.02])
    b.box(front-sign*.074,-9.35,zz-span*.5,.28,3.38,.18,steel)
  }
  b.box(front-sign*.089,-6.27,z,.48,.59,l,iron)
  b.box(front-sign*.31,-6.246,z,.36,.092,l-.15,light)
  // Upper rooms: actual balcony slabs, spandrels, mullions and guard rails.
  for(let level=0;level<storeys;level++){
    const y=-5.58+3.42*level
    for(let j=-1;j<=1;j+=2){
      const zz=z+j*l*.24,skin=4+(theme+level+(j+1)/2)%4
      b.print(front,y+.244,zz,0,sign*(l*.478-.58),2.78,1,glassRect(skin),[.89,.758,.642])
    }
    b.box(front-sign*.08,y,z,.61,.221,l+.05,steel)
    if(level>0&&id%3===0){
      b.box(front-sign*.365,y,z,.81,.165,l-.33,chalk)
      b.box(front-sign*.733,y+.991,z,.058,.074,l-.411,frost)
      for(let k=-2;k<=2;k++)b.box(front-sign*.72,y+.15,z+k*(l-.47)/4,.052,.89,.057,steel)
    }
  }
  for(const k of [-1,0,1])b.box(front-sign*.081,-9.3,z+k*(l*.5-.231),.31,top+9.3,.33,wall)
  b.box(x,top,z,3.59,.32,l+.14,chalk)
  b.box(x,top+.32,z,3.55,.54,l+.095,iron)
  b.box(x,top+.86,z,3.62,.087,l+.142,frost)
  b.box(x,top+.949,z-l*.17,1.94,1.21,l*.37,steel)
  b.box(x,top+2.159,z-l*.17,2.04,.09,l*.38,iron)
  const brand=shopRect(theme),neon=[2.31,1.95,1.77]
  if(id%2===0){
    const width=Math.min(9.6,l*.72)
    b.box(x-sign*1.56,top+.947,z,.17,width*.25+.17,width+.19,dark)
    b.print(x-sign*1.66,top+1.023,z,0,sign*width,width*.25,2,brand,neon)
  }else{
    // A projecting blade mounted to the narrow end, legible along the road.
    const zz=z+l*.5,w=2.82
    b.box(x,.15,zz+.15,w+.08,1.021,.32,dark)
    b.print(x,.29,zz+.322,w,0,.705,2,brand,neon)
    b.box(front-sign*.08,top-.184,z,.29,.114,l,light)
  }
}


function verge(b,n,center){
  const side=n%2?1:-1,post=9.46*side,x=9.62*side,z=64
  b.box(post,1.097,z,.124,.59,.101,steel)
  b.box(x,1.461,z,.799,.489,.095,iron)
  b.print(x,1.48,z+.059,.762,0,.454,3,[n*128,768,128,76],[1.28,1.36,1.21])
  if([2,5,7,11,14].includes(n)){
    // Telephone cabinet bolted to the rear of the existing rail.
    const a=-6,xx=-9.621*side
    b.box(xx,.83,a,.387,.491,.367,steel)
    b.box(xx,1.278,a,.523,1.045,.46,[.852,.227,.034])
    b.box(xx,1.333,a+.23,.434,.351,.037,dark)
    b.box(xx,1.374,a+.253,.292,.25,.032,steel)
    b.box(xx,2.317,a,.575,.071,.55,iron)
    b.box(xx,2.388,a,.476,.11,.452,[.46,2.35,1.12])
    b.print(xx,1.704,a+.241,.426,0,.556,3,[0,852,128,168],[1.76,1.82,1.56])
    b.print(xx+side*.271,1.731,a,0,-side*.351,.489,3,[0,852,128,168],[1.57,1.61,1.59])
  }
  const k=curve(center)
  if(Math.abs(k)<.00069)return
  const turn=Math.sign(k),outer=-turn
  for(let i=0;i<3;i++){
    const zz=40-16*i,px=outer*9.649
    b.box(9.49*outer,1.1,zz,.079,.49,.127,steel)
    b.box(px,1.337,zz,.816,.944,.103,dark)
    const a=px-.31*turn,f=px+.13*turn,t=zz+.062,y=1.81
    for(let j=-1;j<=1;j+=2){
      const tip=y+j*.385
      b.face([a,tip,t],[a+.245*turn,tip,t],[f+.245*turn,y,t],[f,y,t],[1.84,.92,.073])
    }
  }
}

export function createStreets(){
  const clock={value:0},mat=frontage(clock)
  function build(group,n,center,offset){
    if(!n)return
    const b=new Quarter(offset,center)
    verge(b,n,center)
    if(shops.includes(n)){
      // Where ramps approach the block, leave the outer two plots empty.
      // Preserve the entire skewed overpass corridor at -36 +/- 18 m.
      for(const side of [-1,1]){
        const ramp=n===2||n===3||((n===7||n===8)?side<0:side>0)
        const plots=ramp?[[-6,15],[14,16],[35,19],[53,11]]:[[-76,19],[-5,18],[20,19],[47,17],[71,18]]
        for(let j=0;j<plots.length;j++){
          const id=n*5+j*3+(side+1)*2
          if(j===2&&id%5===1)continue
          const [z,l]=plots[j],levels=3+(id*5+Math.floor(n/3))%3
          // Keep each building planar. Its shorter panes otherwise follow
          // the bend more closely than the wall and can clip through it.
          const origin=offset(z),slope=(offset(z+l*.5)-offset(z-l*.5))/l
          b.offset=local=>origin+slope*(local-z)
          arcade(b,side,z,l,id,levels)
        }
      }
    }
    b.bake(group,mat)
  }
  build.update=t=>{clock.value=t}
  return build
}
