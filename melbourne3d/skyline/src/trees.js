import * as T from 'three'
import {atmosphere} from './weather.js'

const verges = new Set([0, 1, 5, 6, 10, 13, 15])
const ground = -1
const tau = 2 * Math.PI
function random(n) {
  return () => ((n = (Math.imul(n, 1664525) + 1013904223) >>> 0) / 4294967296)
}

async function foliage(clock) {
  const loader = new T.TextureLoader().setPath('assets/world/')
  const [broad, conifers, grasses] = await Promise.all(
    ['canopy.png', 'tree-impostors.webp', 'grass.webp'].map(name => loader.loadAsync(name))
  )
  // Generate alpha-weighted mipmaps. The atlas padding then contributes no
  // colour to filtered tips, even against a near-black sky.
  for (const map of [broad, conifers, grasses]) {
    map.premultiplyAlpha = true
    map.anisotropy = 2
  }
  const msaa = {value: 0}
  const mat = new T.ShaderMaterial({
    name: 'Avenue | sodium and moonlit leaves',
    uniforms: {...atmosphere, clock, msaa, broad: {value:broad}, conifers: {value:conifers}, grasses: {value:grasses}},
    side: T.DoubleSide, alphaToCoverage: true,
    vertexShader: `
      uniform float clock,cloudiness;
      attribute vec3 paint;
      attribute vec4 sway;
      varying vec2 tile;
      varying vec3 light;
      varying vec3 sight;
      flat varying float sheet;
      void main(){
        vec3 p=position;
        float phase=sway.y;
        float breeze=smoothstep(.56,.96,cloudiness);
        float gust=(sin(.89*clock+phase)+.37*sin(1.86*clock+1.35*phase))*(1.+.34*breeze);
        float flutter=sin(dot(p,vec3(1.8,.86,1.42))+3.73*clock);
        p.xz+=vec2(gust,.58*gust+.28*sin(1.44*clock+phase))*sway.z;
        p.xz+=vec2(.52,1.)*flutter*sway.w;
        p.y-=abs(gust)*sway.w*.24;
        sheet=sway.x;
        tile=uv;
        light=paint;
        sight=(modelMatrix*vec4(p,1.)).xyz-cameraPosition;
        gl_Position=projectionMatrix*(modelViewMatrix*vec4(p,1.));
      }`,
    fragmentShader: `
      uniform sampler2D broad,conifers,grasses;
      uniform float msaa,day,cloudiness,flash,mistRate;
      uniform vec3 horizon;
      varying vec2 tile;
      varying vec3 light;
      varying vec3 sight;
      flat varying float sheet;
      void main(){
        float d2=dot(sight,sight);
        vec4 t=sheet<.5 ? texture2D(broad,tile) :
               sheet<1.5 ? texture2D(conifers,tile) : texture2D(grasses,tile);
        float edge=sheet<.5?.46:sheet<1.5?.36:.43;
        edge-=.18*smoothstep(625.,16400.,d2);
        float band=min(edge*.76,.53*fwidth(t.a));
        float coverage=1.;
        if(sheet>=0.){
          if(msaa>.5){
            float w=max(.07,band);
            coverage=smoothstep(edge-w,edge+w,t.a);
            if(coverage<.012) discard;
          }else if(t.a<edge) discard;
        }
        vec3 c=t.rgb/max(.035,t.a);
        vec3 tint=mix(vec3(dot(c,vec3(.37,.52,.11))),c,.31);
        vec3 rgb=(tint*tint+.008)*light;
        // As daylight returns, the natural leaf pigment outweighs the
        // sodium pools. Cloud cover flattens the direct-sun contrast.
        float sunlight=1.-.45*cloudiness;
        float shade=clamp(light.r*.61+.38,.39,1.42);
        vec3 pigment=mix(vec3(dot(c,vec3(.33,.54,.13))),c,.84);
        vec3 daylight=(pigment*pigment+.008)*shade*(.86+1.37*sunlight);
        rgb=mix(rgb,daylight,day);
        rgb+=flash*daylight*vec3(.52,.65,.93);
        float mist=1.-exp(-mistRate*mistRate*d2);
        gl_FragColor=vec4(mix(rgb,horizon,mist),coverage);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  })
  mat.onBeforeRender = renderer => {
    msaa.value = renderer.getRenderTarget()?.samples ? 1 : 0
  }
  return mat
}

// Coordinates below are local to a single planted strip. Apart from wind,
// the strip never changes. All trees, shrubs and grasses share one draw call.
class Planting {
  constructor(center, offset, side, seed) {
    this.center = center
    this.offset = offset
    this.side = side
    this.rand = random(seed)
    this.pos = []
    this.tint = []
    this.sway = []
    this.uv = []
    this.index = []
  }

  // Bake the lamp distance at each vertex using the actual road spacing.
  vertex(tree, x, h, z, u, v, sheet, shade, flutter) {
    const posX = tree.x + x, posZ = tree.z + z
    const y = ground + h
    const dist = this.center - posZ
    const dz = dist - 32*Math.floor(dist/32) - 16
    const dx = Math.abs(posX-this.offset(posZ)) - 6.5
    const lamp = Math.exp(-((dx*.083)**2+(dz*.096)**2+((y-8.15)*.122)**2))
    const fill = .44 + .27*Math.min(1, Math.max(0, h/8))
    const k = tree.brightness * shade
    this.tint.push(
      k*(fill + 2.42*lamp)*tree.hue,
      k*(.66*fill + 1.26*lamp),
      k*(.41*fill + .51*lamp)
    )
    this.pos.push(posX, y, posZ)
    const fraction = Math.max(0,h/tree.height)
    this.sway.push(sheet, tree.phase, tree.flex*fraction*fraction, fraction*flutter)
    this.uv.push(u,v)
  }

  // A shallow convex fold gives the light a rounded gradient across each
  // crown. Mapping bark to a solid stem keeps the roots in one fixed place.
  card(tree, sheet, cell, height, width, azimuth, base, cut, shade, detail=false) {
    const nx = detail ? 4 : 1, ny = detail ? 3 : 1
    const dx = Math.cos(azimuth), dz = Math.sin(azimuth)
    const cols = sheet===0 ? 2 : sheet===1 ? 9 : 1
    const rows = sheet===0 ? 2 : sheet===1 ? 3 : 1
    const shiftX = cell%cols, shiftY = rows-1-Math.floor(cell/cols)
    const inset = sheet===1 ? .014 : .004
    const flip = this.rand() < .5
    const first = this.pos.length/3
    const amplitude = sheet===2 ? .074 : sheet===1 ? .019 : .041
    for (let j=0;j<=ny;j++) {
      const f=j/ny
      const v=(shiftY + cut + (1-cut-inset)*f)/rows
      for (let i=0;i<=nx;i++) {
        const q=i/nx, along=(q-.5)*width
        const bend=detail ? along*along/width*.47*(.27+f) : 0
        const x=along*dx-bend*dz, z=along*dz+bend*dx
        const u=(shiftX+inset+(flip?1-q:q)*(1-2*inset))/cols
        const shadeY=sheet===2 ? .22+.78*f : .51+.56*f
        this.vertex(tree,x,base+f*height,z,u,v,sheet,shade*shadeY,amplitude)
        if (i&&j) {
          const c=first+j*(nx+1)+i, a=c-nx-2
          this.index.push(a,a+1,c,a,c,c-1)
        }
      }
    }
  }

  // Tapered trunk and forks use the continuous centre strip of the oak bark.
  limb(tree, start, end, root, tip, sides=5) {
    const first = this.pos.length/3
    for (let i=0;i<=sides;i++) {
      const theta=i*tau/sides, x=Math.cos(theta), z=Math.sin(theta)
      const u=.25+.011*x, shade=.74-.31*x*this.side+.084*z
      this.vertex(tree,start[0]+root*x,start[1],start[2]+root*z,u,.524,-1,shade,0)
      this.vertex(tree,end[0]+tip*x,end[1],end[2]+tip*z,u,.607,-1,shade*1.29,0)
      if (i) {
        const a=first+2*i-2
        this.index.push(a,a+1,a+2,a+2,a+1,a+3)
      }
    }
  }

  at(depth,z,height,brightness,flex) {
    return {
      x: this.offset(z)+depth*this.side, z, height,
      phase: (this.center-z)*.13 + depth*.43 + this.rand()*.41,
      brightness, flex, hue:.84+.37*this.rand()
    }
  }

  broadleaf(depth,z,h,hero) {
    const r=this.rand
    const tree=this.at(depth,z,h,.83+r()*.51,h*.012)
    const width=h*(.82+.23*r()), cell=Math.floor(r()*4)
    const a=r()*Math.PI
    if (hero) {
      const girth=h*(.018+.008*r())
      const fork=[(r()-.5)*girth,h*.207,(r()-.5)*girth]
      this.limb(tree,[0,-.09,0],fork,1.37*girth,.83*girth,7)
      this.limb(tree,fork,[0,h*.56,0],.84*girth,.32*girth,6)
      for (let j=0;j<4;j++) {
        const az=a+j*tau/4, spread=width*(.14+.118*r())
        this.limb(tree,fork,[spread*Math.cos(az),h*(.43+.1*r()),spread*Math.sin(az)],.54*girth,.13*girth)
      }
    }
    const cut=hero?.162:.021
    const sheets=hero?3:2
    for (let j=0;j<sheets;j++) {
      const id=j===0 ? cell : (cell+j)%4
      const height=h*(1-cut)*(j===0?1:.89+.12*r())
      this.card(tree,0,id,height,width*(j===0?1:.79+.18*r()),a+j*Math.PI/sheets,
        h*(cut-.028),cut,j===0?1.07:.82+r()*.16,hero)
    }
  }

  smallTree(depth,z,h) {
    const r=this.rand
    const tree=this.at(depth,z,h,.47+r()*.32,h*.013)
    const species=Math.floor(r()*4), a=r()*Math.PI
    const w=h*(species<3?.58:.45)
    for (let j=0;j<2;j++) {
      const cell=species*3+Math.floor(r()*3)
      this.card(tree,1,cell,h,w,a+j*Math.PI/2,-.034*h,.012,.92)
    }
  }

  hedge(depth,z,h) {
    const tree=this.at(depth,z,h,.78+this.rand()*.71,h*.019)
    const a=this.rand()*Math.PI
    for (let j=0;j<2;j++) {
      this.card(tree,0,j===0?3:1,h,h*(1.5+this.rand()*.6),a+j*Math.PI/2,-.06,.283,1)
    }
  }

  grass(depth,z,h) {
    const tree=this.at(depth,z,h,.26+this.rand()*.18,h*.055)
    const a=this.rand()*Math.PI
    for (let j=0;j<2;j++) this.card(tree,2,0,h,h*(1.1+.44*this.rand()),a+j*Math.PI/2,-.047,.01,1)
  }

  mesh(mat) {
    const g=new T.BufferGeometry()
    g.setIndex(this.index)
    for (const [id,items,size] of [['position',this.pos,3],['uv',this.uv,2],['paint',this.tint,3],['sway',this.sway,4]]) {
      g.setAttribute(id,new T.Float32BufferAttribute(items,size))
    }
    g.computeBoundingBox()
    g.boundingBox.expandByScalar(.53)
    g.computeBoundingSphere()
    g.boundingSphere.radius+=.53
    const mesh=new T.Mesh(g,mat)
    mesh.name=this.side<0?'West promenade':'East promenade'
    return mesh
  }
}

export async function createTrees() {
  const clock={value:0}, mat=await foliage(clock)
  function plant(group,n,center,offset,district) {
    if (!verges.has(n)) return
    const crossing=({0:-71,1:0,5:0,10:0})[n]
    const clear=(z,radius)=>Math.abs(z)<96-radius&&(crossing===undefined||Math.abs(z-crossing)>10+radius)
    for (const side of [-1,1]) {
      const strip=new Planting(center,offset,side,(n+13)*31973+side*717)
      const r=strip.rand
      if(n===0&&side>0) {
        // The rest area occupies x=9..25, z=0..88. Plant the verge behind
        // the railing and keep the ramp, garage roof and flyover clear.
        for(let z=6;z<91;z+=11.7) {
          strip.broadleaf(29.9+r()*1.1,z,7.3+r()*2.9,true)
          strip.smallTree(31+r(),z+4,5.1+r()*2.4)
        }
        for(let z=3;z<93;z+=3.25) {
          strip.hedge(28.8+r()*.65,z,2.23+r()*.87)
          strip.grass(27.56+r()*.51,z,.83+r()*.53)
        }
        for(let z=-6;z>-51;z-=12) {
          strip.broadleaf(19.8+2.1*r(),z,6.2+2.6*r(),true)
          strip.smallTree(26.6+3*r(),z-2,7.4+2.8*r())
        }
        for(let z=-3;z>-52;z-=2.9) {
          strip.hedge(18+r(),z,1.94+r()*.74)
          strip.grass(16.93+r(),z,.7+r()*.84)
        }
        group.add(strip.mesh(mat))
        continue
      }
      // Keep sight lines open toward the skyline on the right at the start.
      const avenue=(n===0||n===1||n===15)
      const hero=avenue&&side<0
      const open=avenue&&side>0
      const count=hero?13:open?5:10
      for (let i=0;i<count;i++) {
        const z=192*(i+.29+r()*.42)/count-96
        const h=hero?12+5.7*r():open?4.3+4*r():8.1+5.2*r()
        if(clear(z,h*.58)) strip.broadleaf(18.5+4.4*r(),z,h,hero||(!open&&i%3===1))
      }
      for (let i=0;i<16;i++) {
        const z=i*12-91+r()*3
        if(clear(z,5)&&(!open||r()<.48)) strip.smallTree(26.7+4.3*r(),z,(open?4:7.9)+4.9*r())
      }
      for (let i=0;i<56;i++) {
        const z=192*(i+.16+.58*r())/56-96
        if(!clear(z,4.5)) continue
        const patch=.5+.5*Math.sin((center-z)*.14+side)
        const h=1.36+.86*patch+1.09*r()
        strip.hedge(15.1+1.8*r(),z,h)
        if(r()<.44)strip.hedge(18+4.6*r(),z+.45,1.2+2.02*r())
      }
      for (let i=0;i<147;i++) {
        const z=192*(i+r())/147-96
        if(clear(z,1.5)) strip.grass(13.35+r()*1.52,z,.71+r()*.95)
      }
      group.add(strip.mesh(mat))
    }
  }
  plant.update=seconds=>{clock.value=seconds}
  return plant
}

