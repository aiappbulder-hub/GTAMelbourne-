import * as T from 'three'
import {grade,outer,rand,smooth} from './atlas.js'

// A metre-space lookup shared with the road. The mist follows the grade
// continuously, even if the observer is above the trees or inside the pass.
function elevationMap(){
 const data=new Uint8Array(2048*4)
 for(let i=0;i<2048;i++){
   const z=2*i-2047
   data[4*i]=Math.round(grade(780,z)*255/48)
   data[4*i+1]=Math.round(grade(-780,z)*255/48)
   data[4*i+2]=Math.round((outer(z,1)-700)*255/160)
   data[4*i+3]=Math.round(smooth(778,784,z)*smooth(837,831,z)*255)
 }
 const texture=new T.DataTexture(data,2048,1)
 texture.minFilter=texture.magFilter=T.LinearFilter
 texture.needsUpdate=true
 return texture
}
function airCells(){
 const rng=rand(5429),data=new Uint8Array(32**3)
 for(let i=0;i<data.length;i++)data[i]=Math.floor(256*rng())
 const texture=new T.Data3DTexture(data,32,32,32)
 texture.format=T.RedFormat
 texture.minFilter=texture.magFilter=T.LinearFilter
 texture.wrapS=texture.wrapT=texture.wrapR=T.RepeatWrapping
 texture.needsUpdate=true
 return texture
}

// Local single scattering. March the light's actual visibility through the
// canopy and street canyons. The longer range haze is handled by scene fog.
const vertexShader=`
 varying vec2 uvScreen;
 void main(){
   uvScreen=position.xy*.5+.5;
   gl_Position=vec4(position.xy,0.,1.);
 }`
const airVolume=`
 #include <packing>
 uniform sampler2D sunDepth,elevation;
 uniform mat4 lightProjection,eyeWorld;
 uniform vec3 sunDir,lamp;
 uniform float seconds,wind;
 vec2 pass(vec3 point){
   vec4 sampleData=texture2D(elevation,vec2(.5+point.z/4096.,.5));
   float h=48.*mix(sampleData.g,sampleData.r,step(0.,point.x))*smoothstep(590.,700.,abs(point.x));
   float tunnel=sampleData.a*(1.-smoothstep(6.,9.,abs(point.x-700.-160.*sampleData.b)));
   return vec2(point.y-h,tunnel*(1.-smoothstep(7.,9.,point.y-h)));
 }
 float airLight(vec3 pos){
   vec2 border=min(pos.xy,1.-pos.xy);
   float inside=smoothstep(0.,.076,min(border.x,border.y));
   float distanceToCaster=unpackRGBAToDepth(texture2D(sunDepth,pos.xy));
   return mix(.72,step(pos.z-.00014,distanceToCaster),inside);
 }
 `
const scatter=airVolume+`
 varying vec2 uvScreen;
 uniform sampler2D depthImage;
 uniform highp sampler3D cells;
 uniform vec4 lens;
 uniform vec3 haze;
 uniform float density,steps,pollen;
 void main(){
   vec3 slope=vec3((uvScreen*2.-1.)*lens.xy,-1.);
   vec3 ray=normalize(mat3(eyeWorld)*slope);
   float z=texture2D(depthImage,uvScreen).r;
   float d=lens.z*length(slope)/max(1.e-6,1.-z*(1.-lens.w));
   float stride=max(0.,min(d,86.)-1.35)/steps;
   vec3 observer=eyeWorld[3].xyz;
   float noise=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.005838))));
   vec3 pos=observer+ray*(1.35+stride*noise);
   vec3 delta=ray*stride;
   vec3 lightPos=(lightProjection*vec4(pos,1.)).xyz;
   vec3 lightStep=mat3(lightProjection)*delta;
   vec3 weatherDrift=vec3(-.68,.011,.34)*(seconds*wind);
   float transmission=1.,lit=0.,dust=0.;
   for(int i=0;i<24;i++){
     if(float(i)>=steps)break;
     vec2 local=pass(pos);
     float height=max(0.,local.x);
     vec3 field=(pos+weatherDrift)*vec3(.00184,.0088,.00136);
     float billow=texture(cells,field).r;
     float groundLayer=1./(1.+.106*height);
     float bank=smoothstep(.41,.83,billow)*groundLayer;
     float fog=.39/(1.+height*.019)+.44*groundLayer+1.14*bank;
     float visibility=airLight(lightPos)*(1.-local.y);
     float extinction=stride*density*fog*(1.-.92*local.y);
     float scatterWeight=transmission*extinction*(1.-.5*extinction);
     lit+=scatterWeight*visibility;
     dust+=scatterWeight*visibility*bank;
     transmission-=scatterWeight;
     pos+=delta; lightPos+=lightStep;
   }
   float cosine=max(0.,dot(ray,sunDir));
   float phase=.22+.85*pow(cosine,5.)+2.9*pow(cosine,38.);
   float opacity=1.-transmission;
   vec3 light=haze*.39*opacity+lamp*phase*lit;
   light+=vec3(1.,.81,.57)*lamp*dust*pollen*(.39+.7*cosine);
   gl_FragColor=vec4(light,opacity);
 }`
// Small suspended particles in a wrapping volume. Each particle belongs to
// the world, is shaded by the real sun map and vanishes before wrapping.
function airDust(uniforms){
 const rng=rand(1162),seeds=new Float32Array(1300*3)
 for(let i=0;i<seeds.length;i++)seeds[i]=rng()
 const geometry=new T.BufferGeometry()
 geometry.setAttribute('position',new T.BufferAttribute(seeds,3))
 const mat=new T.ShaderMaterial({
   uniforms,transparent:true,depthTest:false,depthWrite:false,blending:T.AdditiveBlending,
   vertexShader:airVolume+`
    uniform vec4 lens;
    uniform vec2 screenSize;
    uniform float pollen;
    varying float power,eyeDistance;
    void main(){
      vec3 span=vec3(32.,17.,32.),observer=eyeWorld[3].xyz;
      float seed=position.y*231.19;
      vec3 shift=seconds*wind*vec3(.68,-.011,-.34)+.17*sin(seed+seconds*vec3(.88,1.32,.63));
      vec3 offset=mod(position*span+shift-observer+.5*span,span)-.5*span;
      vec3 eye=offset*mat3(eyeWorld);
      eyeDistance=-eye.z;
      float range=length(offset);
      if(eyeDistance<1.5||range>15.||abs(offset.y)>8.){
        gl_Position=vec4(2.,2.,2.,1.);gl_PointSize=1.;power=0.;return;
      }
      vec3 p=offset+observer;
      vec2 local=pass(p);
      float light=airLight((lightProjection*vec4(p,1.)).xyz);
      float fade=smoothstep(1.5,3.,range)*(1.-smoothstep(8.,15.,range))*(1.-smoothstep(5.,8.,abs(offset.y)));
      float facing=max(0.,dot(offset/range,sunDir));
      power=pollen*light*fade*(.15+.34*facing)*(.3+.7*position.z)
        *smoothstep(.08,.54,local.x)*(1.-local.y);
      gl_Position=vec4(eye.xy/lens.xy,0.,eyeDistance);
      gl_PointSize=clamp((.006+.009*position.x)*screenSize.y/(2.*lens.y*eyeDistance),1.15,3.5);
    }`,
   fragmentShader:`
    uniform sampler2D depthImage;
    uniform vec2 screenSize;
    uniform vec4 lens;
    varying float power,eyeDistance;
    void main(){
      float z=texture2D(depthImage,gl_FragCoord.xy/screenSize).r;
      float surface=lens.z/max(1.e-6,1.-z*(1.-lens.w));
      float fade=smoothstep(0.,.24,surface-eyeDistance);
      vec2 delta=gl_PointCoord-.5;
      gl_FragColor=vec4(1.,.87,.62,power*fade*(1.-smoothstep(.006,.25,dot(delta,delta))));
    }`
 })
 const particles=new T.Points(geometry,mat)
 particles.frustumCulled=false
 return particles
}
// HDR lens scatter. Measure the light before decimation so a LED strip
// narrower than a sample interval can never slip between the taps.
const isolate=`
 varying vec2 uvScreen;
 uniform sampler2D frameImage,depthImage;
 uniform vec2 screenSize;
 uniform vec4 lens;
 uniform vec3 response;
 uniform float hazeRate;
 vec3 highlights(vec2 uv){
   vec3 c=max(texture2D(frameImage,uv).rgb,vec3(0.));
   float peak=max(c.r,max(c.g,c.b));
   float light=mix(peak,dot(c,vec3(.2126,.7152,.0722)),.22);
   float knee=response.y;
   float excess=light-response.x;
   float ramp=clamp(excess+knee,0.,2.*knee);
   float energy=max(excess,ramp*ramp/(4.*knee));
   // Attenuate at the light, not at the receiving pixel. A thin lamp
   // in front of the sky should cast an unbroken halo at its silhouette.
   float z=texture2D(depthImage,uv).r;
   float d=lens.z/max(1.e-7,1.-z*(1.-lens.w));
   float visibility=.065+.935/(1.+1.65*hazeRate*d);
   return c*(visibility*response.z*energy/(max(light,.001)*(1.+energy*.14)));
 }
 void main(){
   vec2 s=.5/screenSize;
   vec3 glow=highlights(uvScreen+s)+highlights(uvScreen-s)
            +highlights(uvScreen+vec2(s.x,-s.y))+highlights(uvScreen+vec2(-s.x,s.y));
   gl_FragColor=vec4(.25*glow,1.);
 }`
const spread=`
 varying vec2 uvScreen;
 uniform sampler2D source;
 uniform vec2 delta;
 void main(){
   vec2 q=vec2(delta.x,-delta.y);
   vec3 c=texture2D(source,uvScreen).rgb*4.;
   c+=texture2D(source,uvScreen-delta).rgb+texture2D(source,uvScreen+delta).rgb;
   c+=texture2D(source,uvScreen-q).rgb+texture2D(source,uvScreen+q).rgb;
   gl_FragColor=vec4(c*.125,1.);
 }`
const diffuse=`
 varying vec2 uvScreen;
 uniform sampler2D tight,nearGlow,mediumGlow,farGlow;
 uniform float scatterWidth;
 // Four bilinear reads approximate a 3x3 tent on each scale.
 vec3 tent(sampler2D image){
   vec2 h=.66/vec2(textureSize(image,0));
   vec2 k=vec2(-h.x,h.y);
   return .25*(texture2D(image,uvScreen+h).rgb+texture2D(image,uvScreen-h).rgb
             +texture2D(image,uvScreen+k).rgb+texture2D(image,uvScreen-k).rgb);
 }
 void main(){
   vec4 w=mix(vec4(.56,.25,.13,.06),vec4(.32,.28,.23,.17),scatterWidth);
   vec3 c=tent(tight)*w.x+tent(nearGlow)*w.y+tent(mediumGlow)*w.z+tent(farGlow)*w.w;
   gl_FragColor=vec4(c,1.);
 }`
const densities=[.0013,.00123,.00196,.0026,.00412,.00112]
// Linear threshold, knee, strength and wide-angle scatter per weather.
const blooms=[
 [.85,.37,.23,.49],[1.28,.53,.16,.02],[1.16,.54,.23,.22],
 [.68,.31,.28,.78],[.78,.38,.34,1],[.48,.24,.38,.54]
]
export function aerial(renderer,shared,output){
 const makeRT=()=>new T.WebGLRenderTarget(1,1,{type:T.HalfFloatType,depthBuffer:false})
 const air=makeRT(),levels=Array.from({length:5},makeRT),glow=makeRT()
 const u={depthImage:shared.depthImage,lens:shared.lens,lightProjection:{value:null},
    eyeWorld:{value:null},sunDepth:{value:null},sunDir:{value:new T.Vector3()},
    haze:{value:null},lamp:{value:new T.Color()},density:{value:0},seconds:{value:0},steps:{value:24},
    screenSize:shared.screenSize,cells:{value:airCells()},elevation:{value:elevationMap()},wind:{value:0},pollen:{value:0}}
 const motes=airDust(u)
 output.add(motes)
 shared.airDensity=u.density
 const bright={frameImage:shared.frameImage,depthImage:shared.depthImage,screenSize:shared.screenSize,
    lens:shared.lens,hazeRate:shared.hazeRate,response:{value:new T.Vector3()}}
 const down={source:{value:null},delta:{value:new T.Vector2()}}
 const combine={tight:{value:levels[1].texture},nearGlow:{value:levels[2].texture},
    mediumGlow:{value:levels[3].texture},farGlow:{value:levels[4].texture},scatterWidth:{value:0}}
 const shader=(uniforms,fragmentShader)=>new T.ShaderMaterial({uniforms,vertexShader,fragmentShader,depthTest:false,depthWrite:false})
 const rayPass=shader(u,scatter),extract=shader(bright,isolate),filter=shader(down,spread),resolve=shader(combine,diffuse)
 const scene=new T.Scene(),screen=new T.Mesh(new T.PlaneGeometry(2,2),rayPass)
 screen.frustumCulled=false;scene.add(screen)
 shared.mist={value:air.texture};shared.glow={value:glow.texture}
 return (cam,world,eye,sky,seconds,quality)=>{
   const w=Math.ceil(shared.screenSize.value.x/(quality===2?4:6)),h=Math.ceil(shared.screenSize.value.y/(quality===2?4:6))
   const sun=sky.sun
   u.eyeWorld.value=eye.matrixWorld
   u.lightProjection.value=sun.shadow.matrix
   u.sunDepth.value=sun.shadow.map.texture
   u.sunDir.value.subVectors(sun.position,sun.target.position).normalize()
   u.density.value=densities[sky.index]??.0012
   u.wind.value=[1.04,.48,.62,1.54,.39,.7][sky.index]??.5
   u.pollen.value=sky.index===1?1:sky.index===2?.72:0
   motes.visible=u.pollen.value>0&&!shared.cabin.value
   u.haze.value=world.fog.color
   u.lamp.value.copy(sun.color).multiplyScalar(sun.intensity*.245)
   u.seconds.value=seconds;u.steps.value=quality===2?24:13
   air.setSize(w,h)
   screen.material=rayPass
   renderer.setRenderTarget(air);renderer.render(scene,cam)
   if(shared.bloomStrength.value===0)return
   const [threshold,knee,strength,width]=blooms[sky.index]??blooms[0]
   bright.response.value.set(threshold,knee,strength)
   combine.scatterWidth.value=width
   let size=shared.screenSize.value,bw=size.x,bh=size.y
   for(let i=0;i<levels.length;i++){
     screen.material=i===0?extract:filter
     if(i){
       down.source.value=levels[i-1].texture
       down.delta.value.set(1.22/bw,1.22/bh)
     }
     bw=Math.ceil(bw/2);bh=Math.ceil(bh/2)
     levels[i].setSize(bw,bh)
     renderer.setRenderTarget(levels[i]);renderer.render(scene,cam)
   }
   glow.setSize(levels[1].width,levels[1].height)
   screen.material=resolve
   renderer.setRenderTarget(glow);renderer.render(scene,cam)
 }
}
