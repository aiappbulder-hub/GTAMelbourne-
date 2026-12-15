import * as T from 'three'
import {atmosphere,uniformSky} from './weather.js'
import {ageAtlas} from './patina.js'
import {slope} from './drive.js'

const vert=`
attribute vec3 tint;
varying vec3 world,base,N,xyz;
void main(){
  base=tint;
  world=(modelMatrix*vec4(position,1.)).xyz;
  N=normal;xyz=vec3(uv.x,position.y,uv.y);
  gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
}`
const light=uniformSky+`
varying vec3 world,base,N,xyz;
uniform sampler2D ages,tarmac,cement,fineNormal,puddle,waterNormal,reflectionMap;
uniform float mirroring,rain,clock,runningLights; uniform vec2 frameSize;
uniform float carX,heading,brake,capture;
float sat(float v){return clamp(v,0.,1.);}
float sq(float v){return v*v;}
float line(float d,float size,float aa){return 1.-smoothstep(size-aa,size+aa,abs(d));}
vec3 haze(vec3 c,float dist){return mix(c,horizon,1.-exp(-sq(mistRate*dist)));}
vec2 local(){
  vec2 o=world.xz-vec2(carX,0.);
  return mat2(cos(heading),-sin(heading),sin(heading),cos(heading))*o;
}
float beam(vec2 q){
  float w=abs(q.x),l=-q.y;
  return runningLights*(1.-smoothstep(1.6+.15*l,3.2+.35*l,w))*smoothstep(1.8,5.,l)*(1.-smoothstep(17.,42.,l));
}
`
export async function surface(){
  const tx=async file=>{
    const t=await new T.TextureLoader().loadAsync('assets/world/'+file)
    t.wrapT=t.wrapS=T.RepeatWrapping;t.anisotropy=8
    return t
  }
  const [tarmac,cement,fineNormal,puddle,waterNormal]=await Promise.all(['asphalt.jpg','concrete.jpg','asphalt-n.png','wet-puddles-roughness.jpg','wet-puddles-normal.jpg'].map(tx))
  const u={...atmosphere,ages:{value:ageAtlas()},fineNormal:{value:fineNormal},puddle:{value:puddle},waterNormal:{value:waterNormal},
    runningLights:{value:0},clock:{value:0},mirroring:{value:0},reflectionMap:{value:null},frameSize:{value:new T.Vector2()},tarmac:{value:tarmac},cement:{value:cement},carX:{value:0},heading:{value:0},brake:{value:0},capture:{value:0},multisample:{value:0},rain:{value:0}}
  const shader=(fs)=>new T.ShaderMaterial({uniforms:u,vertexShader:vert,fragmentShader:light+fs,side:T.DoubleSide})
  const asphalt=shader(`void main(){
    if(mirroring>.5)discard;
    float x=xyz.x,z=xyz.z,dist=distance(cameraPosition,world);
    float d=mod(z,32.)-16.;
    vec2 st=vec2(x,z);
    vec2 gritN=texture2D(fineNormal,st*.375).rg-.5;
    float grain=texture2D(tarmac,st/(16./3.)).g+dot(gritN,vec2(.41,.62));
    float blotch=texture2D(cement,st*vec2(.23,.033203125)).r;
    float coarse=texture2D(tarmac,st*.0625+.23).r;
    float grit=clamp(-.06+2.36*grain+coarse*.34+(blotch-.52)*.78,.29,1.55);
    vec3 scars=texture2D(ages,st*.0625+vec2(.051*sin(xyz.z*.02454369),0.)).rgb;
    vec3 dust=texture2D(ages,st*vec2(.145,.03125)+.36).rgb;
    float lane=mod(x,3.7)-1.85;
    float wear=exp(-sq((abs(lane)-.83)/.42));
    float rim=abs(x);
    float aa=max(.012,fwidth(x)*.55);
    float dash=line(mod(z,12.)-6.,2.12,max(.018,fwidth(z)*.55));
    float markings=max(line(rim-7.56,.114,aa),line(1.85-abs(lane),.083,aa)*dash*step(rim,6.8));
    float joint=line(abs(mod(z,48.)-24.),.037,max(.012,fwidth(z)*.55));
    float cats=line(abs(mod(z,12.)-2.),.093,max(.02,fwidth(z)))*line(abs(lane)-1.65,.044,aa);
    vec3 road=vec3(.177,.162,.148)*grit*(1.-.16*wear)*(1.-joint*.73);
    road*=1.-.66*smoothstep(7.7,9.26,rim);
    if(rim>9.2){markings=0.;cats=0.;road=vec3(.188,.18,.168)*grit;}
    float chips=smoothstep(.095,.42,dust.r*.61+scars.r*.31+gritN.x*.43);
    road=mix(road,vec3(.65,.62,.528)*(.59+grain),markings*chips*(1.-smoothstep(85.,238.,dist)));
    float oldRepair=smoothstep(.59,.63,scars.r*.34+dust.r*.66)*.26;
    road*=clamp(1.+.35*(scars.r-.5)-oldRepair-.82*scars.b,.115,1.32);
    road*=1.-.27*exp(-sq((rim-7.96)*2.8))*(.5+dust.g);
    float lights=exp(-sq(d*.095)-sq((rim-6.48)*.145));
    vec3 sun=vec3(.255,.186,.13)+vec3(1.15,.77,.44)*lights;
    vec2 q=local();
    float edge=smoothstep(6.8,7.95,abs(x+1.16));
    sun=mix(sun,sun*.16+vec3(1.44,1.4,1.36)*(1.-edge*.45),day);
    sun+=flash*vec3(.65,.78,1.);
    float hi=beam(q);
    sun+=hi*vec3(1.27,1.35,1.52)*(.59+.35*exp(-sq((abs(q.x)-.95)/1.31)));
    vec3 rgb=sun*road+cats*vec3(1.34,.98,.56)*exp(-.015*dist);
    vec3 view=normalize(cameraPosition-world);
    float lobe=0.;
    for(int j=-1;j<=1;j++){
      float dz=d+32.*float(j);
      for(int k=-1;k<=1;k+=2){ vec3 h=normalize(view+normalize(vec3(6.5*float(k)-x,8.15,dz)));
      lobe+=pow(max(h.y,0.),33.)*(1.-smoothstep(17.,47.9,abs(dz)))/(1.+.0019*dz*dz);}
    }
    rgb+=vec3(.295,.194,.114)*lobe*(.38+grain*1.48+wear*.16);
    float tail=exp(-sq((abs(q.x)-.73)/.54)-sq((q.y-2.4)/1.9))*smoothstep(1.6,2.25,q.y);
    rgb+=runningLights*vec3(.28,.001,.001)*tail*(.48+brake*2.3)*grit;
    if(capture<.5){
      float shade=exp(-pow(abs(q.x)/1.14,4.)-pow(abs(q.y)/2.44,6.));
      float wheels=exp(-sq((abs(q.x)-.929)/.259)-sq((min(abs(q.y-1.28),abs(q.y+1.436)))/.325));
      rgb*=1.-sat(.98*shade+.47*wheels);
      if(rain>.01){
        float depth=texture2D(puddle,st*.125).r;
        float film=1.-smoothstep(.18,.76,depth);
        vec2 slope=texture2D(waterNormal,st*.125).rg-.5;
        vec2 reflection=gl_FragCoord.xy/frameSize;
        reflection.x=1.-reflection.x;
        float flick=sin(clock*5.+z*.9+x*3.);
        reflection+=vec2(.029,.093)*(slope+gritN*.68+.018*flick)*(1.-smoothstep(2.,54.,dist));
        vec2 blur=vec2(.001,.0039)*(1.1-film);
        vec3 bright=texture2D(reflectionMap,reflection).rgb*.54+.23*(texture2D(reflectionMap,reflection+blur).rgb+texture2D(reflectionMap,reflection-blur).rgb);
        float amount=clamp(.117+.33*film+.32*pow(1.-abs(view.y),3.),.09,.79)*sqrt(rain)*(1.-markings*.7);
        rgb=mix(rgb*(1.-.37*rain),bright,amount*(1.-shade));
      }
    }
    gl_FragColor=vec4(haze(rgb,dist),1.);
  }`)
  const walls=shader(`void main(){
    if(mirroring>.5&&world.y<.003)discard;
    float d=distance(cameraPosition,world);
    float c=mod(xyz.z,32.)-16.;
    float rim=abs(xyz.x);
    vec3 n=normalize(N);
    vec2 st=abs(n.y)>.68?xyz.xz:(abs(n.x)>.6?xyz.zy:xyz.xy);
    float grain=texture2D(cement,st*.245).r;
    vec3 dirt=texture2D(ages,st*.140625+vec2(.136*sin(xyz.z*.01227185),.24)).rgb;
    vec3 crust=texture2D(ages,st*vec2(.39453125,.702)+.41).rgb;
    float grit=mix(.35+grain*.97+(dirt.r-.5)*.48,1.,smoothstep(65.,290.,d));
    float pool=exp(-sq(c*.097)-sq((rim-6.5)*.071));
    vec3 illumination=vec3(.34,.238,.164)+vec3(1.12,.78,.42)*pool;
    illumination+=vec3(.88,.97,1.13)*beam(local())*(1.-smoothstep(.25,1.23,xyz.y));
    illumination=mix(illumination,vec3(1.44,1.49,1.56),day)+flash;
    float face=.73-.33*n.y+.14*n.x;
    vec3 color=base*grit*illumination*face*(.62+.38*smoothstep(-8.,.45,world.y));
    float level=mod(world.y+1.5,4.);
    float vertical=1.-abs(n.y);
    float curb=step(abs(rim-9.46),.51)*(1.-smoothstep(.6,1.1,world.y));
    float foot=exp(-5.*max(0.,world.y))*curb;
    float drip=vertical*max(dirt.g*.73,crust.g*.41);
    float aged=smoothstep(.48,.75,crust.r*.6+dirt.r*.43);
    float seam=abs(mod(xyz.z+4.,8.)-4.);
    float rust=aged*(.226+.95*drip);
    rust+=.69*curb*exp(-sq(seam*8.))*smoothstep(.14,.95,crust.r);
    rust+=curb*exp(-sq((world.y-.72)*19.))*(.15+.22*dirt.r)*(.12+dirt.g);
    float streak=drip*(.5+.57*dirt.r)*(.4+vertical*.54);
    float damp=smoothstep(.8,1.62,world.y)*exp(-1.4*level)*vertical;
    color*=max(.19,1.-foot*.82-.32*streak-dirt.b*.79-.28*damp);
    color=mix(color,color*vec3(.8,.36,.141),sat(rust*1.48));
    if(base.r>1.01||base.b>1.01)color=base;
    gl_FragColor=vec4(haze(color,d),1.);
  }`)
  return {uniforms:u,asphalt,walls,update(p){
    u.runningLights.value=p.lights?1:0;u.clock.value=p.time;u.rain.value=p.rain||0;u.carX.value=p.x;u.heading.value=p.yaw+Math.atan(slope(p.s));u.brake.value=Math.max(p.brake,p.hand)
  }}
}

// Store linear albedos and unbent lane coordinates next to the curved positions.
// Road, rails and expansion joints sample the identical two-metre centreline.
export class MeshBatch {
  constructor(offset,center){
    this.offset=offset;this.center=center
    this.pos=[];this.uv=[];this.rgb=[];this.index=[]
  }
  face(a,b,c,d,color){
    let i=this.pos.length/3
    for(const v of [a,b,c,d]){
      const [x,y,z]=v
      this.pos.push(x+this.offset(z),y,z);this.uv.push(x,this.center-z);this.rgb.push(...color)
    }
    this.index.push(i,i+1,i+2,i,i+2,i+3)
  }
  box(x,y,z,w,h,l,col,dx=0,dy=0){
    const x0=x-w/2,x1=x+w/2,y1=y+h,z0=z-l/2,z1=z+l/2
    const a=[x0,y,z0],b=[x1,y,z0],c=[x1+dx,y+dy,z1],d=[x0+dx,y+dy,z1]
    const e=[x0,y1,z0],f=[x1,y1,z0],g=[x1+dx,y1+dy,z1],k=[x0+dx,y1+dy,z1]
    this.face(a,d,c,b,col);this.face(e,f,g,k,col)
    this.face(a,b,f,e,col);this.face(d,k,g,c,col)
    this.face(a,e,k,d,col);this.face(b,c,g,f,col)
  }
  bar(a,b,w,col,depth=w){
    const u=new T.Vector3(...a),v=new T.Vector3(...b)
    const t=v.clone().sub(u).normalize()
    const k=new T.Vector3(0,1,0)
    if(Math.abs(t.y)>.92)k.set(0,0,1)
    const r=t.clone().cross(k).normalize(),s=t.clone().cross(r)
    const ring=p=>[[-1,-1],[-1,1],[1,1],[1,-1]].map(([i,j])=>p.clone().addScaledVector(r,w*i*.5).addScaledVector(s,depth*j*.5).toArray())
    const lo=ring(u),hi=ring(v)
    for(let i=0;i<4;i++)this.face(lo[i],hi[i],hi[(i+1)%4],lo[(i+1)%4],col)
    this.face(...lo,col);this.face(...hi.reverse(),col)
  }
  bake(group,material,name){
    if(!this.pos.length)return
    const geo=new T.BufferGeometry()
    geo.setAttribute('position',new T.Float32BufferAttribute(this.pos,3))
    geo.setAttribute('tint',new T.Float32BufferAttribute(this.rgb,3))
    geo.setAttribute('uv',new T.Float32BufferAttribute(this.uv,2))
    geo.setIndex(this.index);geo.computeVertexNormals();geo.computeBoundingBox()
    const m=new T.Mesh(geo,material);m.name=name;group.add(m)
    return m
  }
}









