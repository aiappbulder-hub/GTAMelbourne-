import * as T from 'three'
import {atmosphere,uniformSky} from './weather.js'

// Pavement sits one storey below the service level and two below the deck.
// All dimensions in metres. Tile-local geometry is uploaded just once.
const ground = -10.16, TAU = Math.PI*2
function generator(seed){
  return ()=>{ seed = (Math.imul(seed,1664525)+1013904223)>>>0; return seed / 4294967296 }
}
const grey = [.142,.092,.063], lintel = [.093,.059,.039], dark = [.022,.016,.015]
const gold = [1.22,.643,.32], white = [1.94,1.418,.997], red = [4.12,.098,.025]
const tint = (rgb,k)=>[rgb[0]*k,rgb[1]*k,rgb[2]*k]
const paneWidth = [2.36,2.13,3.18,1.96,2.69,2.65,2.28]
const floorH = [3.62,3.44,3.11,3.76,3.42,3.81,3.49]

// A layered texture keeps mipmaps separate, including at glancing angles.
// Curtain wall, masonry, hotel, mirrored offices, condos, garage and Art Deco.
function cladding(){
  const W=512,H=1024,layers=8
  const pixels=new Uint8Array(W*H*4*layers),rand=generator(941221)
  const paper=document.createElement('canvas')
  paper.width=W; paper.height=H
  const c=paper.getContext('2d',{willReadFrequently:true})
  const fill=(x,y,w,h,color)=>{c.fillStyle=color; c.fillRect(x,y,w,h)}
  const facades=['#513e33','#875941','#825938','#343332','#6e4b40','#a68b75','#845334']
  const illumination=['#ffce8b','#ffddab','#fff1de','#ffbf82','#ffe3bc','#c5e0f6','#ffb167']
  const blinds=['#513530','#443438','#45312b','#3d3637','#302d30','#45312a','#4a3d37']
  const capture=i=>{
    // WebGL layers do not inherit a CanvasTexture's vertical flip.
    const src=c.getImageData(0,0,W,H).data
    for(let y=0;y<H;y++) pixels.set(src.subarray(y*4*W,(y+1)*4*W),(i*H+H-1-y)*4*W)
  }
  for(let i=0;i<7;i++){
    fill(0,0,W,H,facades[i])
    const m=[1,6,3,1,5,2,4][i],t=[5,12,5,2,10,13,6][i],b=[15,15,12,8,18,15,10][i]
    const span=32-2*m,h=64-b-t
    for(let j=0;j<16;j++){
      let hot=false, temp, lastShade
      const level=rand(), occupancy=[.38,.25,.36,.21,.34,.89,.28][i]
      const event=level>.87 && (i===0||i===3||i===6)
      for(let u=0;u<16;u++){
        const x=u*32,y=j*64,px=x+m,py=y+t
        if(u===0||rand()<([.40,.83,.75,.37,.74,.16,.53][i])){
          hot=event||rand()<occupancy*(.48+level*.99)
          temp=hot?illumination[(rand()*7)|0]:blinds[(rand()*7)|0]
          lastShade=hot?.05+.52*rand():.12+.45*rand()
        }
        fill(x,y,32,64,'rgba(13,10,14,'+(.09+rand()*.23)+')')
        fill(px-1,py-2,span+2,h+3,'#140f0e')
        fill(px,py,span,h,temp)
        fill(px,py,span,h,'rgba(20,11,7,'+lastShade+')')
        if(hot){
          fill(px,py,span,h*.35,'#fff0bd48')
          fill(px+2,py+4,span-4,2,'#fff9e0aa')
          // Vary the silhouette of furniture and blinds behind the glass.
          if(rand()<.68)fill(px+1,py+h-9,span*.7,9,'#30232368')
          if(rand()<.48)fill(px+(rand()*6|0),py+h-15,6,14,'#241a2188')
          if(rand()<.22)fill(px+span-6,py,5,h,'#260d095f')
          if(i!==5&&rand()<.51){
            const drop=h*(.13+.8*rand())|0
            fill(px,py,span,drop,'#38221d8b')
            for(let k=0;k<drop;k+=3)fill(px,py+k,span,1,'#fdddab58')
          }
        }else{
          fill(px,py,span,h*.67,'#2f353a43')
          fill(px,py+h*.76,span,h*.24,'#c9764d25')
        }
        fill(px,py,span,3,'#110e124f')
        fill(px,py,2,h,'#180f0e80')
        if(i!==5)fill(x+15,py,2,h,'#24181aca')
        if(i===1||i===6)fill(px,py+10,span,2,'#281e1cce')
        if(i===2||i===4){
          fill(x,y+42,32,2,'#2b2020')
          fill(x,y+42,32,1,'#ca9772')
          for(let k=1;k<32;k+=5)fill(x+k,y+44,1,11,'#251c1cb0')
          fill(x,y+54,32,3,'#342224')
        }
        if(i===6||i===1)fill(x,y,2,64,'#fac99044')
        fill(x,y+63,32,1,'#291f1da8')
        fill(x,y+59,32,1,'#f7c7a348')
        if(i===5||i===0||i===3)fill(x,y+64-b,32,2,'#211a197d')
      }
    }
    capture(i)
  }
  // Fictional rooftop signs in the final layer.
  const signs=['MORAX','  N O V A  ','月 星 百 貨 店','東   港   銀   行','S O R A','有  明  電  工','LUMEN','SKY  //  07']
  const panels=['#242533','#24151d','#6a2222','#233652','#795481','#542029','#355270','#774734']
  fill(0,0,W,H,'#11151e')
  for(let j=0;j<8;j++){
    const y=j*128
    fill(1,y+2,510,124,panels[j])
    fill(4,y+7,504,2,'#ffffffa4')
    fill(4,y+120,504,1,'#ffffff9f')
    c.font='bold 72px "Yu Gothic","Microsoft YaHei","Segoe UI",sans-serif'
    c.textAlign='center'; c.textBaseline='middle'
    c.fillStyle=j%3===0?'#ffc57b':'#fff4e6'
    c.fillText(signs[j],256,y+61,448)
  }
  capture(7)
  const texture=new T.DataArrayTexture(pixels,W,H,layers)
  texture.colorSpace=T.SRGBColorSpace
  texture.wrapS=texture.wrapT=T.RepeatWrapping
  texture.magFilter=T.LinearFilter
  texture.minFilter=T.LinearMipmapLinearFilter
  texture.anisotropy=2; texture.generateMipmaps=true; texture.needsUpdate=true
  return texture
}

function facadeMaterial(clock){
  const uniforms=T.UniformsUtils.clone(T.UniformsLib.fog)
  Object.assign(uniforms,atmosphere);uniforms.blocks={value:cladding()}; uniforms.uTime=clock
  return new T.ShaderMaterial({
    name:'Lakefront | windows, bronze and glass',side:T.DoubleSide,fog:true,uniforms,
    vertexShader:`
      #include <fog_pars_vertex>
      attribute vec4 coat;
      varying vec4 vCoat;
      varying vec2 vTile;
      varying vec3 vLocal;
      varying vec3 vSight;
      void main(){
        vCoat=coat;
        vTile=uv;
        vLocal=position;
        vSight=cameraPosition-(modelMatrix*vec4(position,1.)).xyz;
        vec4 mvPosition=modelViewMatrix*vec4(position,1.);
        gl_Position=projectionMatrix*mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader:uniformSky+`
      #include <fog_pars_fragment>
      uniform highp sampler2DArray blocks;
      uniform float uTime;
      varying vec4 vCoat;
      varying vec2 vTile;
      varying vec3 vLocal, vSight;
      void main(){
        vec3 rgb=vCoat.rgb;
        float sheet=vCoat.a;
        if(sheet>-.5){
          vec3 tex=texture(blocks,vec3(vTile,sheet)).rgb;
          if(sheet<6.5){
            // Broken specular reflections of the illuminated urban horizon.
            vec3 N=normalize(cross(dFdx(vLocal),dFdy(vLocal)));
            vec3 eye=normalize(vSight);
            float fres=pow(1.-min(1.,abs(dot(eye,N))),3.);
            vec3 r=reflect(-eye,N);
            float a=dot(r.xz,vec2(4.1,6.7));
            float sky=max(0.,1.-abs(r.y+.17)*3.6);
            float glints=.50+.25*sin(a*4.8)+.24*sin(a*10.7);
            float lift=smoothstep(-1.,5.,vLocal.y);
            float shadow=exp2(-abs(vLocal.y+1.)*.071);
            vec3 bounce=vec3(.051,.024,.009)*shadow;
            float glass=1.-smoothstep(.05,.41,tex.r);
            vec3 city=vec3(.118,.083,.055)*sky*glints;
            vec3 window=vec3(.14,.111,.086)*fres*.62+city*(.41+fres);
            float sparkle=sin(14.*floor(vTile.x*16.)+5.*floor(vTile.y*16.)+.544*uTime);
            vec3 dark=tex*rgb*(.91+.12*lift+.075*sparkle)+glass*(bounce+window);
            vec3 skyTint=mix(horizon,zenith,smoothstep(-.4,.7,r.y));
            vec3 daylight=vec3(.06,.07,.08)+skyTint*glass*(.28+.55*fres)+tex*.176+rgb*.065;
            daylight*=.71+.37*abs(dot(N,normalize(vec3(.45,.67,.35))));
            rgb=mix(dark,daylight,smoothstep(.0,.94,day))+flash*daylight;
          }else{
            float scan=sin(1.12*uTime+.059*vLocal.y+vTile.x*3.4);
            rgb*=tex*(1.+.099*scan);
          }
        }else if(sheet< -1.5){
          rgb*=.117+.883*pow(max(0.,sin(3.3*uTime+.41*vLocal.x)),6.);
        }
        gl_FragColor=vec4(rgb,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`
  })
}

function footprint(x,z,w,d,cut=0){
  const a=x-w*.5, b=x+w*.5, c=z-d*.5, f=z+d*.5
  return cut>0?[[a+cut,f],[b-cut,f],[b,f-cut],[b,c+cut],[b-cut,c],[a+cut,c],[a,c+cut],[a,f-cut]]
              :[[a,f],[b,f],[b,c],[a,c]]
}
function oval(x,z,w,d,segments=18){
  return Array.from({length:segments},(_,i)=>[x+.5*w*Math.sin(TAU*i/segments),z+.5*d*Math.cos(TAU*i/segments)])
}
class Block {
  constructor(){
    this.pos=[];this.uv=[];this.color=[];this.indices=[]
  }
  face(a,b,c,d,rgb,s=-1,uv=[0,0,1,1],top=rgb){
    const k=this.pos.length/3
    this.pos.push(...a,...b,...c,...d)
    const [u,v,r,t]=uv
    this.uv.push(u,v,r,v,r,t,u,t)
    this.color.push(...rgb,s,...rgb,s,...top,s,...top,s)
    this.indices.push(k,k+1,k+2,k,k+2,k+3)
  }
  // Convex hipped and stepped footprints with separate roof caps.
  prism(foot,y,h,rgb,s=-1,roof=foot,dampen=1){
    const count=foot.length,ht=y+h
    let u=(Math.round(foot[0][1]+Math.abs(y))%16)/16
    const v=(Math.round(foot[0][0]*2.31)%16)/16
    for(let j=0;j<count;j++){
      const next=(j+1)%count
      const [x,z]=foot[j],[X,Z]=foot[next],[a,b]=roof[j],[c,d]=roof[next]
      const w=Math.hypot(X-x,Z-z)
      const strength=.893+.13*(X-x)/w+.149*(Z-z)/w
      const color=tint(rgb,strength)
      const u2=s<0?1:u+Math.max(1,Math.round(w/paneWidth[s]))/16
      const v2=s<0?1:v+Math.max(1,Math.round(h/floorH[s]))/16
      this.face([x,y,z],[X,y,Z],[c,ht,d],[a,ht,b],tint(color,dampen),s,[u,v,u2,v2],color)
      u=u2
    }
    const k=this.pos.length/3,cap=s>=0?dark:tint(rgb,.68)
    for(const [x,z] of roof){
      this.pos.push(x,ht,z);this.uv.push(0,0);this.color.push(...cap,-1)
    }
    for(let i=1;i<count-1;i++)this.indices.push(k,k+i,k+i+1)
  }
  box(x,y,z,w,h,d,rgb,s=-1,cut=0,dampen=1){
    const foot=footprint(x,z,w,d,cut)
    this.prism(foot,y,h,rgb,s,foot,dampen)
  }
  // A wrapped belt is open at both horizontal edges. Its host block seals it.
  ribbon(x,y,z,w,h,d,c,cut=0){
    const foot=footprint(x,z,w,d,cut)
    for(let i=0;i<foot.length;i++){
      const [a,b]=foot[i], [p,q]=foot[(i+1)%foot.length]
      this.face([a,y,b],[p,y,q],[p,y+h,q],[a,y+h,b],tint(c,i%2?.82:1))
    }
  }
  commit(group,mat,name){
    if(!this.pos.length)return
    const g=new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute(this.pos,3))
    g.setAttribute('uv',new T.Float32BufferAttribute(this.uv,2))
    g.setAttribute('coat',new T.Float32BufferAttribute(this.color,4))
    g.setIndex(this.indices);g.computeBoundingBox();g.computeBoundingSphere()
    const mesh=new T.Mesh(g,mat)
    mesh.name=name
    group.add(mesh)
  }
}

const bodyPalette=[
  [.72,.67,.61],[.638,.484,.409],[.782,.591,.463],[.437,.561,.613],
  [.729,.631,.589],[.837,.788,.68],[.752,.609,.504]
]
function sign(b,x,y,z,w,d,id,side){
  const width=Math.min(17,d*.79),h=width*.25,xx=x-side*w*.38
  for(const j of [-1,1])b.box(xx,y,z+j*.4*width,.25,1.58,.27,dark)
  b.box(xx,y+1.34,z,.62,h+.21,width+.3,dark)
  const near=xx-side*.326, a=z-side*width*.5, f=z+side*width*.5
  b.face([near,y+1.45,a],[near,y+1.45,f],[near,y+1.45+h,f],[near,y+1.45+h,a],[2.71,2.42,2.38],7,[0,(7-id+.018)/8,1,(8-id-.018)/8])
}
function mast(b,x,y,z,h){
  b.box(x,y,z,.52,h*.38,.52,grey)
  b.box(x,y+h*.38,z,.19,h*.62,.19,[.285,.231,.212])
  b.box(x,y+h,z,.45,.37,.45,red,-2)
}
function rooftop(b,x,y,z,w,d,r,level){
  const xs=x+.09*w, zs=z-d*.074
  b.box(xs,y,zs,.391*w,2.41,.42*d,lintel)
  b.box(xs,y+2.41,zs,.4*w,.23,.43*d,grey)
  if(level>43&&r()>.57)mast(b,xs,y+2.64,zs,5+r()*12)
  if(level<72){
    const spread=Math.min(d*.225,5)
    for(let i=-1;i<=1;i++){
      const xx=x-.288*w,zz=z+i*spread
      b.box(xx,y,zz,w*.18,1.51,2.62,grey)
      b.box(xx,y+1.51,zz,w*.191,.164,2.79,lintel)
      b.box(xx,y+.32,zz+1.325,w*.14,.91,.064,dark)
    }
  }
}

// A full-height pedestal keeps the loading docks and service floors under
// the arcade. The exposed facade has a luminous fascia and recessed retail.
function podium(b,x,z,w,d,top,side,r){
  b.box(x,ground,z,w,top-ground,d,[.56,.486,.41],5,0,.53)
  b.ribbon(x,top-.67,z,w+.114,.57,d+.114,grey)
  b.ribbon(x,top-.168,z,w+.15,.124,d+.15,tint(white,.48))
  b.ribbon(x,top-.881,z,w+.25,.245,d+.25,lintel)
  for(let j=-1;j<=1;j++){
    const xx=x-side*w*.5,zz=z+j*d*.39
    b.box(xx,ground,zz,.49,top-ground,.65,grey)
  }
  b.box(x-side*(w*.5+.27),-4.4,z,.99,.34,d*.91,lintel)
  b.box(x-side*(w*.5+.79),-4.37,z,.121,.106,d*.895,tint(gold,.65))
  if(r()>.76)b.ribbon(x,top-3.76,z,w+.16,.32,d+.16,grey)
}
function slab(b,x,z,w,d,h,r,side,near){
  const floors=Math.max(4,Math.floor((h-ground)/3.64))
  const k=floors<=6&&r()>.53?5:[0,1,2,3,4,6][r()*6|0]
  const tinting=tint(bodyPalette[k],.67+r()*.51)
  const ht=floorH[k], y0=(near||r()>.48)?ground+3*ht:ground
  if(y0>ground){
    podium(b,x,z,w,d,y0,side,r)
    x+=w*side*.041;w*=.835;d*=.86
  }
  const y1=y0+ht*Math.max(1,floors-(y0>ground?3:0))
  const cut=k===4||k===6?Math.min(w,d)*.138:0
  b.box(x,y0,z,w,y1-y0,d,tinting,k,cut,.736)
  const line=tint(grey,.413+r())
  if(k===5||k===4||k===2){
    const inter=k===2&&r()>.52?2:1
    for(let i=y0+ht-.367;i<y1;i+=ht*inter){
      b.ribbon(x,i,z,w+.31,.361,d+.31,line,cut)
      if(k===5)b.ribbon(x,i-.164,z,w+.322,.13,d+.322,tint(white,.39))
    }
  }else if(k===1||k===6){
    const xx=x-side*(w*.5-.154), front=(d-2*cut)*.455
    for(let j=-2;j<=2;j++){
      b.box(xx,y0,z+.50*front*j,.62,y1-y0,.394,line)
    }
  }else{
    for(let j=-1;j<=1;j+=2){
      const xx=x-side*w*.498
      b.box(xx,y0,z+d*.473*j,.65,y1-y0,.811,line)
    }
  }
  b.box(x,y1,z,w+.59,.568,d+.59,line,-1,cut)
  if(r()>.53)b.ribbon(x,y1-.337,z,w+.279,.208,d+.279,r()>.5?gold:white,cut)
  const top=y1+.568
  rooftop(b,x,top,z,w,d,r,y1)
  if(y1<58&&r()>.556)sign(b,x,top,z,w,d,r()*8|0,side)
}

function drum(b,x,z,w,d,h,r,side){
  const base=ground+4*3.24
  podium(b,x,z,w,d,base,side,r)
  w*=.819;d*=.843
  const k=r()<.56?0:4, tinting=tint(bodyPalette[k],.88+r()*.42)
  const ring=oval(x,z,w,d)
  const ht=floorH[k],count=Math.max(4,Math.round((h-base)/ht)),top=base+count*ht
  b.prism(ring,base,top-base,tinting,k,ring,.7)
  const hoop=oval(x,z,w+.76,d+.76)
  for(let j=1;j<count;j+=k===0?3:2){
    const yy=base+ht*j
    b.prism(hoop,yy-.426,.396,lintel)
  }
  b.prism(hoop,top,.349,grey)
  b.prism(ring,top+.349,.282,white)
  b.prism(oval(x,z,w*.756,d*.756),top+.631,4.752,tinting,0)
  b.prism(oval(x,z,w*.779,d*.779),top+5.383,.516,grey)
  b.prism(oval(x,z,w*.54,d*.54),top+5.899,2.656,lintel)
  if(r()>.45)mast(b,x,top+8.555,z,7)
}

// Stainless trims catch the lights up the shoulders of the landmark tower.
function crown(b,x,z,w,d,h,r,side,landmark){
  const base=ground+(landmark?19.7:12.65)
  const segments=landmark?3:2
  podium(b,x,z,w,d,base,side,r)
  let y=base
  w*=.932; d*=.92
  const copper=[.243,.148,.09]
  const variation=r()>.75?3:6
  for(let i=0;i<segments;i++){
    const k=i===0?variation:i===segments-1?6:0
    const rise=(h-base)*(segments===3?[.37,.26,.37][i]:[.618,.382][i])
    const fillet=Math.min(w,d)*.092
    b.box(x,y,z,w,rise,d,tint(bodyPalette[k],i===segments-1?.686:1.07),k,fillet,.734)
    const steps=Math.floor(rise/(i===segments-1?9:3.84))
    for(let m=1;m<=steps;m++){
      const beacon=i!==segments-1 && (landmark||m%3===0)
      if(beacon)b.ribbon(x,y+rise*m/steps-.436,z,w+.55,.314,d+.55,tint(white,.517),fillet)
    }
    for(const u of [-1,1])for(const v of [-1,1]){
      const xx=x+u*(w*.5-.51*fillet),zz=z+v*(d*.5-.51*fillet)
      b.box(xx,y,zz,.72,rise,.72,copper)
      if(landmark||i===segments-1)b.box(xx+u*.345,y,zz+v*.345,.179,rise,.179,landmark?tint(white,.76):gold)
    }
    y+=rise
    b.box(x,y,z,w+.465,.612,d+.465,grey,-1,fillet)
    b.ribbon(x,y+.211,z,w+.58,.172,d+.58,gold,fillet)
    y+=.612
    w*=.796;d*=.764
  }
  const cut=Math.min(w,d)*.206
  b.box(x,y,z,w,2.44,d,tint(white,1.41),-1,cut)
  b.box(x,y+2.44,z,w+.225,.418,d+.225,grey,-1,cut)
  for(let j=0;j<3;j++){
    const k=.87-j*.171
    b.box(x,y+2.858+1.106*j,z,w*k,1.106,d*k,j===1?copper:tint(white,.81),-1,cut*k)
  }
  mast(b,x,y+6.176,z,6.47)
}

function clocktower(b,x,z,w,d,side,r){
  const stone=[.41,.276,.193],lit=[.726,.437,.208]
  const y=2.04
  podium(b,x+side*.169*w,z,.64*w,d,y,side,r)
  b.box(x+side*.169*w,y,z,.62*w,5,d,[.71,.655,.595],5)
  b.box(x+side*.169*w,y+5,z,.63*w,.495,d+.29,grey)
  const xx=x-side*.287*w, ww=.32*w,dd=Math.min(11,d*.42)
  const cap=57
  b.prism(footprint(xx,z,ww+1.79,dd+1.63,.45),ground,cap-ground,stone,-1,footprint(xx,z,ww,dd,.45),.47)
  for(const j of [-1,1]){
    // Recess the central shaft between two faceted buttresses.
    const front=z+j*(.5*dd+.05)
    const a=xx-ww*.5,bx=xx+ww*.5
    b.face([a-.34,-1,front+j*.73],[bx+.34,-1,front+j*.73],[xx+.067,cap-9,front+j*.199],[xx-.067,cap-9,front+j*.199],[.149,.077,.035],-1,undefined,stone)
    for(let i=0;i<11;i++)b.box(xx+.342*ww,33+i*1.55,front+j*(.291-i*.018),.245,.76,.288,tint(white,1.1))
    b.box(xx,cap-3.48,front+j*.138,2.78,2.78,.407,lintel)
    for(let i=0;i<12;i++){
      const a=i*TAU/12
      b.box(xx+1.117*Math.cos(a),cap-2.175+1.117*Math.sin(a),front+j*.36,.21,.21,.132,tint(white,2))
    }
    b.box(xx,cap-2.034,front+j*.358,.134,.877,.156,lit)
    b.box(xx+.306,cap-2.155,front+j*.358,.714,.116,.154,lit)
    b.box(xx+j*ww*.51,cap-.526,z,.21,.43,.21,white)
  }
  b.box(xx,cap,z,ww+.714,.563,dd+.527,stone,-1,.51)
  b.prism(footprint(xx,z,ww,dd),cap+.563,1.26,stone,-1,footprint(xx,z,ww*.33,dd*.33))
  b.box(xx,cap+1.823,z,.37,.25,.37,red,-2)
}


// A city block has reserved footprints in three depth bands. Solve their
// lateral bounds along the curve so road and building corners never meet.
const bands=[[37,85],[89,134],[138,185]]
function plot(offset,side,row,z,d,r){
  let low=Infinity,high=-Infinity
  for(let i=0;i<=8;i++){
    const x=side*offset(z+d*(i*.125-.5))
    low=Math.min(low,x);high=Math.max(high,x)
  }
  const edge=bands[row][0]+high+1.68
  const room=bands[row][1]+low-1.48-edge
  const w=room*(.695+r()*.261)
  return [side*(edge+.5*w+(room-w)*r()),w]
}
function districtBlock(b,n,side,offset,kind){
  const r=generator((n+1)*311527+side*32651)
  const density={park:.41,bridge:.35,port:.54,city:.92}[kind]??.69
  const metropolitan=kind==='city'
  for(let row=0;row<3;row++)for(let i=0;i<4;i++){
    const d=25+r()*15
    const z=72-i*48+(r()-.5)*5.5
    const [x,w]=plot(offset,side,row,z,d,r)
    if(side>0){
      if(n===1&&row===1&&i===2){
        crown(b,x,z,w*.798,d*.802,54.5,r,side,true)
        continue
      }
      if(n===2&&row===0&&i===3){
        clocktower(b,x,z,w,d,side,r)
        continue
      }
      if(n===3&&row===1&&i===2){
        drum(b,x,z,w,d,48,r,side)
        continue
      }
      if(n===3&&row===2&&i===3){
        crown(b,x,z,w,d,82,r,side,false)
        continue
      }
    }
    const park=kind==='park'
    if((n===0||n===1)&&side<0&&row<2) continue
    if(park&&side<0&&row===0)continue
    if(kind==='bridge'&&(row===0||row===1&&n%2===0)) continue
    if(n===2&&side>0&&row===0&&i<3)continue
    const odds=density+.089*row+(side>0?.103:-.078)
    if(r()>odds)continue
    let h=7+row*12+Math.pow(r(),1.3)*([34,59,82][row])*(metropolitan?.96:.62)
    if(n===0||n===1&&side>0&&i<3)h=6+r()*9+row*4
    if(n===1&&side>0&&i===3)h=Math.min(h,19+row*8)
    if(n===2&&side>0&&i!==3)h=Math.min(23,h*.63)
    if((n===2||n===3||n===10||n===11)&&side<0)h=Math.min(h,7+r()*14)
    if(kind==='port'&&row===0)h=5+r()*10
    const type=r()
    if(h>46&&type<.33)crown(b,x,z,w,d,h,r,side,false)
    else if(h>=24&&type>.77)drum(b,x,z,w,d,h,r,side)
    else slab(b,x,z,w,d,h,r,side,row===0)
  }
}

// A handful of asynchronous sky shells. Particle positions, intensities and
// trails are analytic functions of time, independent of frame rate and travel.
function fireworksMaterial(clock){
  return new T.ShaderMaterial({
    name:'Riverfront | chrysanthemum shells',uniforms:{uTime:clock},
    depthWrite:false,transparent:true,blending:T.AdditiveBlending,
    vertexShader:`
      uniform float uTime;
      attribute vec4 speed;
      attribute vec4 light;
      varying vec4 particle;
      void main(){
        float age=mod(uTime+speed.w,8.64);
        float flight=max(0.,age-.93);
        float spread=1.-exp(-1.66*flight);
        float launch=clamp(age/.93,0.,1.);
        vec3 p=position+speed.xyz*spread;
        p.y-=4.57*flight*flight+(1.-launch)*(1.-.18*launch)*position.y;
        p.x+=4.*flight;
        vec4 view=modelViewMatrix*vec4(p,1.);
        gl_Position=projectionMatrix*view;
        float dist=length(view.xyz);
        float live=1.-smoothstep(1.09,2.48,flight);
        float sparkle=.682+.29*sin(22.*flight+speed.z*6.);
        float fade=exp2(-dist*dist*.0000044);
        float luminosity=live*sparkle*light.a*fade;
        if(age<.93)luminosity*=step(15.5,speed.x)*.23;
        gl_PointSize=clamp((790.-flight*95.)/max(1.,dist),1.,8.);
        if(luminosity<.005)gl_Position=vec4(5.,5.,5.,1.);
        particle=vec4(light.rgb,luminosity);
      }`,
    fragmentShader:`
      varying vec4 particle;
      void main(){
        float r=length(gl_PointCoord-.5);
        gl_FragColor=vec4(particle.rgb,particle.a*(1.-smoothstep(.02,.49,r)));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  })
}

function fireworks(group,material,n,offset){
  const g=new T.BufferGeometry(),r=generator(41563+n*49)
  const pos=[],speeds=[],colors=[]
  const palette=[[3.5,1.29,.55],[1.1,1.83,3.5],[3.1,1.27,1.71],[2.76,2.31,1.79]]
  for(let i=0;i<4;i++){
    const z=-42+28*i
    const y=69+r()*26,x=offset(z)-95-r()*27
    const rgb=palette[(i+n)%4]
    const phase=i*2.16+r()*.89
    for(let k=0;k<116;k++){
      const az=TAU*r(),cy=r()*2-1,sy=Math.sqrt(1-cy*cy)
      const radius=(i%2?25:22)*(.61+.39*r())
      for(let j=0;j<3;j++){
        pos.push(x,y,z)
        speeds.push(radius*sy*Math.cos(az),cy*radius,radius*sy*Math.sin(az),phase-j*.044)
        colors.push(...rgb,[1,.55,.21][j])
      }
    }
  }
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  g.setAttribute('speed',new T.Float32BufferAttribute(speeds,4))
  g.setAttribute('light',new T.Float32BufferAttribute(colors,4))
  g.computeBoundingBox()
  g.boundingBox.expandByScalar(37)
  g.boundingBox.min.y=0
  g.boundingSphere=g.boundingBox.getBoundingSphere(new T.Sphere())
  const mesh=new T.Points(g,material)
  mesh.name='Riverfront | festival'
  group.add(mesh)
}

export async function skyline(){
  const clock={value:0}, stone=facadeMaterial(clock), festival=fireworksMaterial(clock)
  function build(group,n,center,offset,district){
    for(const side of [-1,1]){
      const block=new Block()
      districtBlock(block,n,side,offset,district?.kind??district)
      block.commit(group,stone,side<0?'Western blocks':'Eastern blocks')
    }
    if(n===3||n===11)fireworks(group,festival,n,offset)
  }
  build.update=t=>{clock.value=t}
  return build
}




