import * as T from 'three'
import {MeshBatch} from './road.js'

// Two route boards, a small central interchange plate and a spur marker.
// Distances refer to road chainage on this loop.
const routes={
  1:['11','芝　浦','Shibaura','台　場','Daiba','B','空港中央','Haneda Airport','羽　田','Haneda','空　港','AIRPORT',480],
  3:['1','品　川','Shinagawa','港　町','Minatomachi','B','湾岸橋','Bayside Bridge','大井埠頭','Oi Wharf','湾　岸','BAYSIDE',320],
  6:['2','目　黒','Meguro','五反田','Gotanda','C1','都心環状','Inner Loop','銀　座','Ginza','都　心','CENTRAL',640],
  9:['B','有　明','Ariake','新木場','Shinkiba','11','芝浦埠頭','Shibaura Pier','新　橋','Shimbashi','港','HARBOR',450],
  12:['4','新　宿','Shinjuku','新　町','Shinmachi','C2','中央環状','Central Loop','大　橋','Ohashi','環　状','LOOP',510],
  15:['3','渋　谷','Shibuya','青　山','Aoyama','1','羽田空港','Haneda Airport','横　浜','Yokohama','空　港','AIRPORT',360]
}
const width=2048,height=320
const white='#f6fff5'
function paint(n){
  const [fork,kanjiA,nameA,kanjiB,nameB,thru,kanjiC,nameC,kanjiD,nameD,aux,label,meters]=routes[n]
  const canvas=document.createElement('canvas')
  canvas.width=width;canvas.height=height
  const c=canvas.getContext('2d',{alpha:false})
  c.fillStyle='#254a43';c.fillRect(0,0,width,height)
  c.textAlign='center';c.textBaseline='middle'
  c.lineJoin=c.lineCap='round'
  function type(str,x,y,size,max,color=white,jp=false){
    c.fillStyle=color
    c.font='bold '+size+'px '+(jp?'"Yu Gothic","Meiryo","MS Gothic",sans-serif':'Arial,Helvetica,sans-serif')
    c.fillText(str,x,y,max)
  }
  function line(p,w=5,color=white,fill=false){
    c.beginPath()
    for(let i=0;i<p.length;i+=2)c.lineTo(p[i],p[i+1])
    c.lineWidth=w
    if(fill){c.closePath();c.fillStyle=color;c.fill()}
    else{c.strokeStyle=color;c.stroke()}
  }
  function frame(x,y,w,h,r,stroke=white){
    c.beginPath();c.roundRect(x,y,w,h,r);c.lineWidth=5;c.strokeStyle=stroke;c.stroke()
  }
  function badge(id,x){
    c.save();c.translate(x,39);c.scale(.89,.89)
    c.beginPath()
    c.moveTo(-51,9);c.quadraticCurveTo(0,-2,51,9)
    c.lineTo(51,54);c.quadraticCurveTo(51,87,0,109)
    c.quadraticCurveTo(-51,87,-51,54);c.closePath()
    c.strokeStyle=white;c.lineWidth=6;c.stroke()
    type(id,0,52,64,78)
    c.restore()
  }
  function arrow(x,turn){
    c.save();c.translate(x,257)
    if(turn)c.rotate(-.46)
    line([-8,0,-8,-168,-30,-168,0,-215,30,-168,8,-168,8,0],0,white,true)
    c.restore()
  }
  function routeBoard(start,isFork){
    c.save();c.translate(start,0)
    const paint=c.createLinearGradient(0,0,0,308)
    paint.addColorStop(0,'#458f80');paint.addColorStop(.46,'#156e61');paint.addColorStop(1,'#085746')
    c.fillStyle=paint;c.fillRect(0,0,816,320)
    const divider=isFork?169:625
    line([divider,15,divider,305],4)
    frame(10,10,796,300,16)
    if(isFork){
      arrow(315,true)
      type('出 口',87,109,43,125,white,true)
      type('EXIT',88,152,29,104)
      line([37,182,138,182],3)
      type(meters+' m',87,227,35,132)
      badge(fork,736)
      type(kanjiA,494,65,61,306,white,true)
      type(nameA,494,116,35,306)
      type(kanjiB,494,196,61,306,white,true)
      type(nameB,494,247,35,306)
      frame(691,163,90,53,6)
      type('JCT',736,191,30,73)
    }else{
      badge(thru,77)
      type(kanjiC,322,65,61,317,white,true)
      type(nameC,322,116,35,322)
      type(kanjiD,322,196,61,317,white,true)
      type(nameD,322,247,35,322)
      arrow(554,false)
      type('本 線',77,185,31,97,white,true)
      type('THRU',77,222,22,95)
      if(label==='AIRPORT'){
        line([719,38,726,54,726,81,779,113,779,127,726,109,726,145,744,159,744,167,
          719,161,694,167,694,159,712,145,712,109,659,127,659,113,712,81,712,54],0,white,true)
      }else{
        line([662,137,774,137],7)
        line([685,155,685,62,685,107,750,107,750,62,750,155],7)
        line([651,117,684,78,718,105,750,78,783,117],5)
      }
      type(aux,720,214,43,140,white,true)
      type(label,720,261,26,154)
    }
    // Retroreflective ink and four soft pools cast by the individual lamps.
    for(let k=0;k<4;k++){
      const x=102+k*204
      const spot=c.createRadialGradient(x,0,5,x,0,212)
      spot.addColorStop(0,'rgba(205,250,255,.29)')
      spot.addColorStop(.38,'rgba(192,247,255,.118)')
      spot.addColorStop(1,'rgba(180,238,255,0)')
      c.fillStyle=spot;c.fillRect(0,0,816,300)
    }
    for(let j=1;j<=4;j++){
      line([163*j,18,163*j,302],1,'rgba(8,34,27,.25)')
      line([163*j+1,19,163*j+1,301],1,'rgba(225,255,247,.17)')
    }
    c.restore()
  }
  routeBoard(0,true);routeBoard(824,false)
  const dark='#365355'
  c.fillStyle='#fffbe8';c.fillRect(1648,0,230,178)
  frame(1653,5,220,168,8,dark)
  type('分 岐',1763,43,44,188,dark,true)
  type('JUNCTION',1763,85,27,183,dark)
  type(meters+' m',1763,135,39,190,dark)
  c.fillStyle='#197254';c.fillRect(1886,0,152,243)
  frame(1891,5,142,233,8)
  type('出口',1962,61,49,120,white,true)
  type('EXIT',1962,113,34,118)
  c.fillStyle=white;c.fillRect(1891,146,142,92)
  type('1'+String(n).padStart(2,'0'),1962,191,58,127,'#11604b')
  c.fillStyle='#fff';c.fillRect(1650,187,226,131)
  const tex=new T.CanvasTexture(canvas)
  tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=4
  return tex
}



const steel=[.263,.174,.114],cap=[.488,.339,.222],dark=[.057,.039,.032]
const chrome=[.72,.54,.38],flood=[3.3,3.16,2.81]
function portals(b,z){
  for(const side of [-1,1]){
    const x=side*9.41
    b.box(x,.842,z,.534,.66,.74,steel)
    b.box(x,1.482,z,.571,.099,.785,cap)
    b.box(x,1.58,z,.406,6.515,.56,steel)
    b.box(x-side*.186,1.58,z+.268,.038,6.19,.058,cap)
    b.bar([x,6.52,z],[side*8.25,7.73,z],.17,steel,.242)
    for(const k of [-1,1]){
      b.box(x+k*.181,.996,z+.382,.056,.064,.042,chrome)
      b.box(x+k*.181,1.336,z+.382,.056,.064,.042,chrome)
    }
  }
  b.box(0,7.706,z,18.5,.386,.56,steel)
  b.box(0,7.671,z,19.25,.053,.64,dark)
  b.box(0,8.092,z,19.31,.056,.638,cap)
  for(let k=-7;k<9;k+=2){
    b.box(k,7.69,z+.287,.103,.414,.031,cap)
    for(const y of [7.753,8.029])b.box(k,y,z+.31,.044,.035,.034,chrome)
  }
}
function board(b,z,rects,x,w,h,lampCount,u,sw,sh){
  const top=8.184,y=top-h
  b.box(x,y,z+.443,w,h,.228,dark)
  b.box(x,y+.02,z+.571,w-.036,h-.04,.048,cap)
  for(const direction of [-1,1]){
    const x0=x+direction*w*.411
    b.box(x0,y+.097,z+.288,.095,h-.14,.15,steel)
    b.box(x0,7.778,z+.248,.252,.13,.21,cap)
    for(const v of [y+.107,top-.103]){
      b.box(x+direction*(w*.5-.101),v,z+.607,.037,.039,.021,chrome)
    }
  }
  for(let j=0;j<lampCount;j++){
    const p=w/lampCount,xx=x-w*.5+p*(j+.5),l=p*.819
    b.box(xx,8.043,z+.638,.096,.17,.872,steel)
    b.box(xx,8.049,z+.978,l,.17,.281,cap)
    b.box(xx,8.036,z+1.109,l-.05,.139,.056,flood)
    b.box(xx,8.022,z+.977,l-.056,.041,.257,flood)
  }
  // Insert only the print quad in the multicolour area of the atlas.
  const a=x-w*.5+.031,d=x+w*.5-.031,y0=y+.037,y1=top-.037,k=z+.603
  const boost=u===1648?[.95,.99,1.03]:[1.32,1.61,1.71]
  rects.push([b.uv.length,u,sw,sh])
  b.face([a,y0,k],[d,y0,k],[d,y1,k],[a,y1,k],boost)
}
export function createSigns(){
  return (group,n,center,offset)=>{
    if(!routes[n])return
    const b=new MeshBatch(offset,center),z=30,rects=[]
    portals(b,z)
    board(b,z,rects,-5.43,6.36,2.494,4,0,816,320)
    board(b,z,rects,5.01,6.36,2.494,4,824,816,320)
    board(b,z,rects,-.21,1.836,1.422,2,1648,230,178)
    board(b,z,rects,8.728,.837,1.339,0,1886,152,243)
    for(let j=0;j<b.uv.length;j+=2){
      b.uv[j]=1740/width;b.uv[j+1]=.19
    }
    for(const [k,u,sw,sh] of rects){
      const u0=(u+1)/width,u1=(u+sw-1)/width,v0=1-(sh-1)/height,v1=1-1/height
      b.uv.splice(k,8,u0,v0,u1,v0,u1,v1,u0,v1)
    }
    const material=new T.MeshBasicMaterial({name:'Reflective highway enamel',map:paint(n),side:T.DoubleSide,vertexColors:true})
    const mesh=b.bake(group,material,'Interchange | '+routes[n][2])
    const g=mesh.geometry,{normal,tint}=g.attributes
    for(let i=0;i<tint.count;i++){
      const r=tint.getX(i)
      if(tint.getZ(i)>1)continue
      const light=.787+.23*normal.getZ(i)+.183*normal.getX(i)+.19*normal.getY(i)
      tint.setXYZ(i,r*light,tint.getY(i)*light,tint.getZ(i)*light)
    }
    g.setAttribute('color',tint)
    g.deleteAttribute('tint')
    g.deleteAttribute('normal')
    g.computeBoundingSphere()
  }
}
