import * as T from 'three'
import {slope,road,clamp} from './drive.js'

export function garage(group,b,m,offset,asphalt){
  const concrete=[.28,.29,.32],black=[.052,.056,.064],rubber=[.023,.025,.027],yellow=[.91,.49,.087],white=[.79,.753,.63],led=[3.5,3.53,3.58],hot=[3.42,.62,.089]
  for(let z=2;z<88;z+=4){
    b.box(17.21,-.92,z,16,.884,4,concrete)
    for(let j=z-2;j<z+2;j+=2)asphalt.face([9.24,0,j],[9.24,0,j+2],[25.1,0,j+2],[25.1,0,j],concrete)
    b.box(25.1,-1,z,.47,1.54,4,concrete)
    b.box(25.07,.55,z,.077,.73,.079,black)
    for(let h of [.89,1.26])m.box(25.05,h,z,.096,.098,4,white)
    if(z%12===2)b.box(20,-10,z,2.5,9.11,1.41,black)
    if(z<42){
      m.box(11.96,.003,z,.18,.009,2.41,white)
      m.bar([16,.015,z-1.89],[21,.015,z+1.91],.36,yellow,.009)
    }
  }
  for(const z of [0,88]){
    b.box(17.28,-.92,z,16,.65,.44,black)
    b.box(17.28,-.29,z,16,1.16,.53,concrete)
    b.box(17.28,.87,z,16,.13,.55,yellow)
  }
  for(let i=0;i<=5;i++){
    const x=10.67+2.986*i
    m.box(x,.002,67,.099,.012,6.81,white)
    if(i<5)for(const d of [.71,2.19]){
      m.box(x+d,.006,69.8,1.02,.11,.18,rubber)
      m.box(x+d,.114,69.8,.48,.012,.176,yellow)
    }
  }
  for(let z=45;z<66;z+=3.64){
    b.box(24.12,0,z,.081,.937,.081,black)
    m.box(24.12,.928,z,.117,.221,.117,hot)
    m.box(21.74,.003,z,6.14,.012,.089,white)
  }
  for(const x of [10.67,13.45,16.25]){
    m.box(x,.003,49,.215,.01,2.54,white)
    for(const s of [-1,1])m.bar([x,.01,47.7],[x+.54*s,.01,48.54],.192,white,.012)
  }
  // Service building behind the marked bays, with a lit shop on the east side.
  b.box(17.1,0,79,14.54,5.31,12,black)
  b.box(17.1,4.38,72.42,15.4,.45,5.3,concrete)
  m.box(17.1,4.39,69.73,15.4,.082,.102,hot)
  for(let j=0;j<3;j++){
    const x=12.48+j*4.59
    b.box(x,.11,72.94,4.12,3.48,.18,concrete)
    for(let k=0;k<18;k++)m.box(x,.178+k*.192,72.81,4.12,.025,.065,black)
    m.box(x,4.34,70.43,2.38,.072,.27,led)
  }
  for(let z of [78,71.8,35.5,8.2]){
    b.box(24.7,.002,z,.147,6.2,.143,concrete)
    b.box(23.2,6.05,z,3.19,.17,.26,black)
    b.box(21.89,5.96,z,1.02,.091,.43,led)
  }
  // Lit inward-facing directory at the exit.
  const c=document.createElement('canvas');c.width=1024;c.height=256
  const ctx=c.getContext('2d')
  ctx.fillStyle='#102d32';ctx.fillRect(0,0,c.width,c.height)
  ctx.fillStyle='#f3ecda';ctx.font='900 104px Arial';ctx.fillText('↖   EXPRESSWAY',42,124,935)
  ctx.font='bold 49px Arial';ctx.fillText('E1    /    AKARI   CENTRAL',53,209,924)
  const map=new T.CanvasTexture(c);map.colorSpace=T.SRGBColorSpace
  const sign=new T.Mesh(new T.PlaneGeometry(5.75,1.4375),new T.MeshBasicMaterial({map}))
  sign.position.set(18.67+offset(17),3.17,17);group.add(sign)
  for(const x of [16.424,20.89])b.box(x,0,16.854,.132,3.87,.13,white)
  b.box(18.67,2.408,16.913,5.89,1.52,.093,black)
  for(let z=33;z>=6;z-=5){
    const x=11.5+(z-6)*.174
    b.box(x,0,z,.44,.055,.44,rubber)
    b.box(x,.055,z,.19,.55,.189,yellow)
    b.box(x,.364,z,.202,.132,.2,white)
  }
}
export function walker(p){
  let x,z,a,b,pace
  const reset=()=>{x=3.85;z=5.95;a=-.57;b=-.146;pace=0}
  reset()
  function look(dx,dy){
    a+=dx*.00227;b=clamp(b-dy*.00227,-1.18,1.29)
  }
  function update(dt,keys,run){
    const f=keys.throttle-keys.brake,r=keys.steer
    const v=dt*(run?5.55:2.94)/Math.max(1,Math.hypot(f,r))
    const clear=(x,z)=>Math.abs(x)>1.392||Math.abs(z)>2.79
    const nx=clamp(x+v*(Math.sin(a)*f+Math.cos(a)*r),-3.91,10.32)
    const nz=clamp(z+v*(-Math.cos(a)*f+Math.sin(a)*r),-14.9,8.76)
    if(clear(nx,z))x=nx
    if(clear(x,nz))z=nz
    if(f||r)pace+=v*3.48
    const c=Math.atan(slope(p.s))
    p.eye=[p.x+x*Math.cos(c)-z*Math.sin(c),1.49+.021*Math.sin(pace),x*Math.sin(c)+z*Math.cos(c),-a-c,b]
    return Math.hypot(x,Math.max(0,Math.abs(z)-.93))
  }
  return {reset,look,update}
}


