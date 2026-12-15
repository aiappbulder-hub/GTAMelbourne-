import * as T from 'three'
import {rand} from './atlas.js'

// Radiance panoramas use azimuth atan(z,x). The sun is higher in the pass
// than on the captured horizon, so render one disc at the shadow direction.
const peaks=[[.51235,.405],[.70870,.34],[.57371,.22089]]
const discs=[0,14,16,0,0,0]
const haze=[.92,.54,.85,1.65,2.5,.73]
// Threshold, extinction, indirect and sunward radiance (linear RGB).
// Keep the deck separate from the original sky, as in the UltraDrive presets.
const decks=[
 [.424,.61,[.24,.285,.35],[.84,.88,.93]],
 [.515,.81,[.166,.214,.325],[1.78,1.705,1.58]],
 [.529,.83,[.247,.164,.226],[2.82,1.49,.693]],
 [.353,.98,[.07,.08,.10],[.4,.44,.5]],
 [.402,.51,[.235,.266,.279],[.73,.73,.745]],
 [.492,.92,[.039,.052,.098],[.256,.232,.322]]
]

// Bake a small tile of periodic value noise once. One R8 volume is shared
// by all presets, the six reflection faces and the main camera.
function weatherVolume(){
 const size=128,values=new Float32Array(size**3),rng=rand(6074)
 let weight=1,sum=0
 for(let n=4;n<=64;n*=2){
   const grid=Float32Array.from({length:n**3},rng)
   const span=size/n,mask=n-1
   const smooth=t=>t*t*(3-2*t)
   const weights=Float32Array.from({length:span},(_,i)=>smooth(i/span))
   let k=0
   for(let z=0;z<size;z++){
     const iz=Math.floor(z/span),a=iz*n*n,b=((iz+1)&mask)*n*n,wz=weights[z%span]
     for(let y=0;y<size;y++){
       const iy=Math.floor(y/span),row=iy*n,next=((iy+1)&mask)*n,wy=weights[y%span]
       const line=x=>{
         const u=grid[a+row+x]*(1-wy)+grid[a+next+x]*wy
         const v=grid[b+row+x]*(1-wy)+grid[b+next+x]*wy
         return u+(v-u)*wz
       }
       let l=line(0)
       for(let col=0;col<n;col++){
         const r=line((col+1)&mask)
         for(let i=0;i<span;i++)values[k++]+=weight*(l+(r-l)*weights[i])
         l=r
       }
     }
   }
   sum+=weight;weight*=.578
 }
 const data=new Uint8Array(values.length)
 for(let i=0;i<values.length;i++)data[i]=Math.round(values[i]*255/sum)
 const tex=new T.Data3DTexture(data,size,size,size)
 tex.format=T.RedFormat
 tex.minFilter=tex.magFilter=T.LinearFilter
 tex.wrapS=tex.wrapT=tex.wrapR=T.RepeatWrapping
 tex.needsUpdate=true
 return tex
}
export function makeSky(scene,maps){
 const u={
   vapour:{value:weatherVolume()},airMass:{value:new T.Vector3()},
   skyShade:{value:new T.Vector3()},skyBright:{value:new T.Vector3()},
   dome:{value:maps[0]},axis:{value:new T.Vector2()},towards:{value:new T.Vector3()},
   horizonTint:{value:new T.Color()},strength:{value:1},discPower:{value:0},
   humidity:{value:1},clock:{value:0},sunTint:{value:new T.Color()},
   flash:{value:0},sunHalo:{value:new T.Vector3()}
 }
 const sky=new T.Mesh(new T.SphereGeometry(1,48,24),new T.ShaderMaterial({
   side:T.BackSide,depthWrite:false,uniforms:u,
   vertexShader:`
     varying vec3 skyDirection;
     void main(){
       skyDirection=position;
       vec4 projected=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);
       gl_Position=projected.xyww;
     }`,
   fragmentShader:`
     #include <common>
     varying vec3 skyDirection;
     uniform sampler2D dome;
     uniform highp sampler3D vapour;
     uniform vec3 airMass,skyShade,skyBright;
     uniform vec2 axis;
     uniform vec3 towards,horizonTint,sunTint;
     uniform float discPower,strength,humidity,clock,flash;
     uniform vec3 sunHalo;
     vec4 clouds(vec3 d,float phase){
       float fade=smoothstep(.036,.197,d.y);
       if(fade<=.001)return vec4(0.);
       // Slight curvature prevents horizon stretching. The sampling positions
       // are independent of the viewport, so the body and road see the same sky.
       float invHeight=inversesqrt(d.y*d.y+.012);
       vec3 wind=vec3(-.00093,.000046,.00025)*clock*airMass.z;
       vec3 base=vec3(.38,.49,.73)+wind;
       vec3 ray=d*invHeight*.194;
       vec3 sunStep=towards*vec3(.039,.067,.039);
       float thickness=airMass.y*min(3.3,invHeight);
       float transmission=1.;
       vec3 sum=vec3(0.);
       for(int i=0;i<10;i++){
         float h=(float(i)+.5)*.1;
         vec3 p=base+ray*(.89+.412*h);
         p.y+=.069*h;
         float n=textureLod(vapour,p,0.).r;
         float edge=.083*abs(h-.31)+.094*smoothstep(.67,1.,h);
         float detail=textureLod(vapour,p.zxy*4.77+wind*.57,0.).r-.5;
         float body=n+detail*.205-airMass.x-edge;
         if(body<-.029)continue;
         float density=smoothstep(-.029,.158,body);
         float shade=textureLod(vapour,p+sunStep,0.).r;
         float lighting=smoothstep(-.095,.136,n-shade+detail*.16+.089*h-.016);
         float silver=(1.-density)*(.24+.51*phase);
         vec3 light=mix(skyShade,skyBright,clamp(.82*lighting*lighting+.21*h+silver,0.,1.));
         float a=1.-exp(-density*thickness*.75);
         sum+=transmission*a*light;
         transmission*=1.-a;
         if(transmission<.018)break;
       }
       return vec4(sum,1.-transmission)*fade;
     }
     void main(){
       vec3 d=normalize(skyDirection);
       vec3 sampleDir=vec3(dot(d.xz,vec2(axis.x,-axis.y)),d.y,d.x*axis.y+d.z*axis.x);
       vec2 uv=equirectUv(sampleDir);
       uv.y=max(.501,uv.y);
       vec3 radiance=texture2D(dome,uv).rgb*strength;
       // Roll off the HDR's photographed solar hotspot before adding the
       // directional source. Keep sky texture and colour ratios intact.
       float peak=max(radiance.r,max(radiance.g,radiance.b));
       radiance*=min(1.,(2.9+.028*peak)/max(.001,peak));
       float edge=smoothstep(-.065,.23+humidity*.055,d.y);
       vec3 mist=horizonTint*(1.+.36*max(0.,d.y));
       vec3 sky=mix(mist,radiance,.23+.77*edge);
       float cosine=clamp(dot(d,towards),0.,1.);
       float separation=length(d-towards);
       float aa=clamp(fwidth(separation),.00035,.003);
       float disk=1.-smoothstep(sunHalo.x-aa,sunHalo.x+aa,separation);
       float glare=sunHalo.y*exp(-separation*separation*sunHalo.z);
       sky+=sunTint*(disk*discPower+glare)*smoothstep(-.08,.07,d.y);
       vec4 layer=clouds(d,pow(cosine,14.));
       sky=sky*(1.-layer.a)+layer.rgb;
       sky+=sunTint*glare*.65*layer.a*(1.-layer.a);
       sky+=vec3(.27,.326,.426)*flash*(.41+.59*layer.a);
       // In dense valley fog the horizon and the distant ridges receive
       // the same air light, including in the car's reflection probe.
       float bank=smoothstep(1.7,2.5,humidity)*(1.-smoothstep(.08,.65,d.y));
       sky=mix(sky,horizonTint,bank);
       gl_FragColor=vec4(sky,1.);
       #include <tonemapping_fragment>
       #include <colorspace_fragment>
     }`
 }))
 sky.frustumCulled=false;sky.renderOrder=900;sky.name='Highvale / cloud vault'
 scene.add(sky)
 return {select(p,i){
   const [az,elevation]=peaks[p.file],a=az-p.angle,c=Math.cos(elevation)
   u.dome.value=maps[p.file]
   const [cutoff,opacity,shade,bright]=decks[i]
   u.airMass.value.set(cutoff,opacity,p.wind)
   u.skyShade.value.fromArray(shade);u.skyBright.value.fromArray(bright)
   u.axis.value.set(Math.cos(p.angle),Math.sin(p.angle))
   u.towards.value.set(Math.cos(a)*c,Math.sin(elevation),Math.sin(a)*c)
   u.horizonTint.value.set(p.fog)
   u.sunTint.value.set(p.light)
   u.strength.value=p.sky;u.discPower.value=discs[i];u.humidity.value=haze[i]
   u.sunHalo.value.set(T.MathUtils.degToRad(i===2?.42:.45),i===1?.70:i===2?1.60:0,i===2?131:91)
   return u.towards.value
 },update(time,flash=0){u.clock.value=time;u.flash.value=flash}}
}
