import * as T from 'three'
import {createStreets} from './streets.js'
import {garage} from './depot.js'
import {road,zone} from './drive.js'
import {probeFaces,probeHeight} from './probe.js'
import {MeshBatch,surface} from './road.js'
import {skyline} from './skyline.js'
import {firmament} from './sky.js'
import {createTrees} from './trees.js'
import {createSigns} from './signs.js'

const stone=[.43,.39,.36], faded=[.51,.474,.445], lead=[.139,.136,.137], joint=[.052,.051,.048]
const inox=[.69,.65,.56], sill=[.31,.286,.268], iron=[.224,.209,.189], brass=[.46,.297,.109]
const white=[4.1,3.17,2.25],amber=[2.1,.69,.079],red=[3.62,.037,.012],green=[.095,.128,.072]
const sides=[-1,1]
const planted=[0,1,5,6,10,13,15]
function deck(b,asphalt,detail,n){
  for(let z=-96;z<96;z+=2){
    asphalt.face([-9.24,0,z],[-9.24,0,z+2],[9.24,0,z+2],[9.24,0,z],stone)
  }
  for(let z=-92;z<96;z+=8){
    b.box(0,-1.07,z,19.7,1.04,8,sill)
    for(const side of sides){
      const x=9.46*side
      if(n===0&&side>0&&z>0&&z<40){b.box(30,-10,z,8,9,8,green);continue}
      b.box(x,-.071,z,.62,.44,8,stone)
      b.box(x,.369,z,.56,.43,8,stone)
      b.box(x,.799,z,.59,.065,8,faded)
      b.box(x,-1.56,z,1.04,.49,8,iron)
      b.box(x,-.671,z,.72,.045,8,lead)
      detail.box(x,.866,z,.119,.111,8,lead)
      detail.box(x-.17*side,.865,z,.059,.28,.076,iron)
      b.box(x,.998,z,.155,.131,8,inox)
      detail.box(9.157*side,.565,z,.073,.187,.25,lead)
      detail.box(9.123*side,.58,z+.022,.04,.104,.16,side<0?amber:white)
      detail.box(x-jside(side),.018,z-3.94,.019,.775,.028,iron)
      detail.box(8.89*side,.006,z,.17,.009,.69,lead)
      if(planted.includes(n))b.box(23*side,-10,z,22,9,8,green)
      if(n===2||n===8||n===9||n===12){
        b.box(23*side,-9.94,z,19,.12,8,lead)
        b.box(22*side,-9.81,z,.22,.02,4.1,faded)
        b.box(30*side,-9.82,z,.33,.22,8,sill)
        if(z%16===4){
          b.box(29*side,-9.8,z,.14,5.86,.14,stone)
          b.box(28*side,-4.,z,2.12,.13,.21,white)
        }
      }
    }
  }
  for(let z=-72;z<=72;z+=48){
    b.box(0,-10.07,z,5.91,8.16,2.08,sill)
    b.box(0,-2.4,z,16,1.31,2.47,stone)
    b.box(0,-9.99,z,7.1,.9,3.01,lead)
  }
}
function jside(side){return .312*side}
function lights(b,detail,offset,dots,n){
  for(const i of sides){
    for(let z=-80;z<=80;z+=32){
      if(n===0&&i>0&&z===16)continue
      let x=9.49*i
      b.box(x,.83,z,.163,6.4,.163,stone)
      detail.box(x,.87,z,.32,.7,.32,lead)
      detail.box(x,1.48,z,.254,1.05,.245,iron)
      detail.box(x,2.6,z,.184,.24,.184,faded)
      b.bar([x,7.21,z],[8.96*i,7.98,z],.132,faded)
      b.bar([8.96*i,7.98,z],[6.5*i,8.3,z],.119,faded)
      b.box(6.5*i,8.221,z,1.01,.153,.43,iron)
      b.box(6.5*i,8.115,z,.84,.112,.35,white)
      dots.push(6.5*i+offset(z),8.12,z)
    }
  }
  if(n===0||n===6||n===9||n===15){
    let z=-38
    for(let i of sides){
      b.box(9.52*i,.85,z,.394,5.61,.44,faded)
      b.bar([8.13*i,6.3,z],[9.52*i,5.4,z],.159,sill)
    }
    b.box(0,6.32,z,19.45,.46,.55,stone)
    detail.box(0,6.72,z,19.7,.123,.62,inox)
    for(const lane of [-5.55,-1.85,1.85,5.55]){
      detail.box(lane,6.82,z,.39,.46,.54,iron)
      detail.box(lane,6.86,z+.29,.25,.25,.061,red)
      detail.box(lane,6.123,z,.83,.19,.46,lead)
    }
  }
}
function crossing(b,detail,z,y,slant){
  const dz=x=>z+x*slant
  b.bar([-36,y,dz(-36)],[36,y,dz(36)],11.9,stone,1.31)
  for(let s of sides){
    const a=s*33.8
    b.box(a,-10,dz(a),5.94,y+14.6,17,sill)
    b.box(a,y+4.6,dz(a),6.1,.22,17.22,faded)
    b.box(a-3*s,y+.63,dz(a),.26,3.31,11.95,joint)
    b.box(a-3.18*s,y+3.7,dz(a),.31,.091,10.55,white)
  }
  for(const s of sides){
    b.bar([-36,y+.89,dz(-36)+s*5.53],[36,y+.89,dz(36)+s*5.53],.64,faded,.89)
    b.bar([-36,y+1.41,dz(-36)+s*5.53],[36,y+1.41,dz(36)+s*5.53],.117,inox,.14)
    b.bar([-36,y-.43,dz(-36)+s*5.94],[36,y-.43,dz(36)+s*5.94],.119,sill,.25)
    for(const x of [13.4*s,30.7*s]){
      b.box(x,-10,dz(x),2.04,y+9,3.1,stone)
      b.box(x,y-1.77,dz(x),3.14,1.19,11.39,sill)
      b.box(x,y-2.34,dz(x),2.33,.63,5.4,stone)
      b.box(x,y-1.07,dz(x),3.19,.082,10.6,lead)
    }
    for(let x=-32;x<=32;x+=4){
      detail.box(x,y+1.21,dz(x)+s*5.53,.113,.273,.11,iron)
    }
  }
  for(let q=-4.85;q<=4.9;q+=1.94)
    detail.bar([-32,y-.81,dz(-32)+q],[32,y-.81,dz(32)+q],.44,sill,.46)
  for(const x of [-6,5.9]){
    detail.box(x,y-1.1,dz(x),.34,.12,2.4,white)
  }
}
function interchange(b,detail,n,i){
  const p=z=>{
    const q=(z-([3,8,12].includes(n)?96:-96))/192
    const ramp=Math.cos(q*Math.PI*.5)
    return [i*(23.1+7.1*Math.cos(q*5.9)), -9.82+14.6*ramp*ramp,z]
  }
  for(let z=-96;z<96;z+=6){
    let [x,y]=p(z),[nx,ny]=p(z+6)
    b.box(x,y-1.14,z+3,8.93,1.21,6,stone,nx-x,ny-y)
    for(let s of sides){
      b.box(x+s*4.21,y-.04,z+3,.49,.96,6,faded,nx-x,ny-y)
      detail.box(x+s*4.22,y+.98,z+3,.163,.147,6,inox,nx-x,ny-y)
      detail.box(x+s*3.13,y-1.51,z+3,.7,.42,6,sill,nx-x,ny-y)
    }
    if(z%24===0&&y>-7.5){
      b.box(x,-10.04,z,1.98,y+8.37,2.2,stone)
      b.box(x,y-2.02,z,8.3,.9,2.3,sill)
      b.box(x,y+.9,z,.1,4,.115,faded)
      b.box(x,y+4.9,z,.89,.137,.26,white)
      b.box(x,y,z,.18,1.2,.16,faded)
    }
  }
}


function viaduct(b,detail,n){
  for(let z=-60;z<=60;z+=120){
    for(const s of sides){
      const x=11.56*s
      b.bar([x,-10,z],[x*1.05,32,z],1.29,faded,1.59)
      b.box(x*1.05-.014*s,31.89,z,1.41,.24,1.71,red)
      b.box(x,-1.4,z,2.2,2.38,2.61,sill)
      b.box(x,7.73,z,1.45,1.5,2.38,sill)
      for(const j of sides)for(let k=1;k<=6;k++){
        detail.bar([x*1.05,30-k*1.68,z],[9.96*s,-.314,z+j*(4+k*4.38)],.104,inox)
      }
    }
    b.box(0,26.72,z,24.1,1.6,1.47,stone)
    b.box(0,26.7,z+.78,24.1,.145,.29,white)
    b.box(0,8.18,z,23.2,.95,1.62,sill)
    b.box(0,8.74,z+.825,23.2,.15,.161,amber)
  }
}
function addFlares(group,coords,mat){
  const g=new T.BufferGeometry()
  let v=[],t=[],k=[]
  for(let i=0;i<coords.length;i+=3){
    const b=v.length/3
    for(const [u,w] of [[-1,-1],[-1,1],[1,1],[1,-1]]){
      v.push(coords[i],coords[i+1],coords[i+2]);t.push(u,w)
    }
    k.push(b,b+1,b+2,b,b+2,b+3)
  }
  g.setAttribute('position',new T.Float32BufferAttribute(v,3));g.setAttribute('uv',new T.Float32BufferAttribute(t,2))
  g.setIndex(k);g.computeBoundingBox();g.boundingBox.expandByScalar(4)
  const m=new T.Mesh(g,mat);m.name='Lamp halation';m.userData.fine=true;group.add(m)
}
function flareMaterial(){
  return new T.ShaderMaterial({side:T.DoubleSide,transparent:true,depthWrite:false,blending:T.AdditiveBlending,
    vertexShader:`varying vec2 st;varying float d;
    void main(){
      st=uv;vec4 eye=modelViewMatrix*vec4(position,1.);d=-eye.z;
      eye.xy+=st*(3.5+max(0.,d)*.013);eye.z+=.67;gl_Position=projectionMatrix*eye;
    }`,
    fragmentShader:`varying vec2 st;varying float d;
    void main(){
      float r=length(st);float halo=(.25*exp(-3.8*r)+1.25*exp(-18.*r)+6.4*exp(-84.*r))*(1.-smoothstep(.39,1.,r));
      gl_FragColor=vec4(halo*vec3(1.,.72,.434),1.-smoothstep(130.,431.,d));
    }`})
}

export async function expressway(scene){
  const [carpet,blocks,trees,signs]=await Promise.all([surface(),skyline(),createTrees(),createSigns()])
  const streets=createStreets(),light=flareMaterial(),clock={value:0},tiles=[]
  scene.fog=new T.FogExp2(0x604538,.0028)
  firmament(scene,clock)
  const ground=new T.Mesh(new T.PlaneGeometry(920,2400),new T.MeshBasicMaterial({color:0x261e17}))
  ground.rotation.x=-Math.PI/2;ground.position.y=-10;ground.layers.enable(2);scene.add(ground)
  for(let n=0;n<16;n++){
    const group=new T.Group(),center=192*n,offset=z=>road(center-z)-road(center),district=zone(4*n)
    const walls=new MeshBatch(offset,center),detail=new MeshBatch(offset,center),tarmac=new MeshBatch(offset,center)
    const dots=[]
    group.name=district.name
    deck(walls,tarmac,detail,n)
    if(n===0)garage(group,walls,detail,offset,tarmac)
    lights(walls,detail,offset,dots,n)
    if([0,1,2,3,5,7,10,11,12].includes(n)){
      const z=[1,5,10].includes(n)?0:n===0?-71:-36
      crossing(walls,detail,z,n===7||n===11?11.65:7.92,[0,5,1,10,15].includes(n)?.024:.244)
    }
    if([4,9,14].includes(n))viaduct(walls,detail,n)
    if([2,3,7,8,11,12].includes(n)){
      interchange(walls,detail,n,n===7||n===8?-1:1)
      if(n===2||n===3)interchange(walls,detail,n,-1)
    }
    walls.bake(group,carpet.walls,'Expressway structures')
    detail.bake(group,carpet.walls,'Fasteners and reflectors').userData.fine=true
    tarmac.bake(group,carpet.asphalt,'Worn tarmac')
    addFlares(group,dots,light)
    blocks(group,n,center,offset,district)
    trees(group,n,center,offset,district)
    signs(group,n,center,offset,district)
    streets(group,n,center,offset,district)
    const meshes=[]
    group.traverse(obj=>{
      if(obj.geometry){
        if(!obj.geometry.boundingBox)obj.geometry.computeBoundingBox()
        meshes.push(obj)
      }
    })
    tiles.push({group,meshes});scene.add(group)
  }
  function update(p){
    clock.value=p.time;streets.update?.(p.time);blocks.update?.(p.time);trees.update?.(p.time);carpet.update(p)
    const k=Math.round(p.s/192),x=road(p.s)
    for(let n=0;n<16;n++){
      const {group,meshes}=tiles[n],i=k+((n-k+8)&15)-8
      const v=i*192,z=p.s-v,az=Math.abs(z)
      group.visible=az<1024
      if(!group.visible)continue
      group.position.set(road(v)-x,0,z)
      for(const obj of meshes){
        const fine=obj.userData.fine
        if(fine)obj.visible=az<451
        const box=obj.geometry.boundingBox
        const layers=az<(fine?167:448)?probeFaces(box,group.position.x+obj.position.x-p.x,obj.position.y-probeHeight,z+obj.position.z,.6):0
        obj.layers.mask=1|layers
      }
    }
  }
  return {uniforms:carpet.uniforms,update,tiles}
}







