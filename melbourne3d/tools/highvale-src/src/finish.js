import {isMobile} from './mobileQuality.js'
import * as T from 'three'
import {aerial} from './air.js'

// UltraDrive day/rain profiles, ordered like climate.skies. The WebGL
// renderer has its own exposure and ACES shoulder. Retain the donor's
// relative shadow/highlight balance and soften its contrast accordingly.
// shadow tint, highlight tint, saturation, contrast, toe, lift, vignette
const film=[
 [[.93,.99,1.07],[1.05,1.015,.95],1.10,1.20,.00,.000,.30],
 [[.94,.98,1.06],[1.08,1.03,.94],1.12,1.22,.35,.001,.18],
 [[.92,.97,1.08],[1.10,1.02,.88],1.12,1.30,.60,.0015,.34],
 [[.93,.99,1.07],[1.05,1.015,.95],.85,1.25,.00,.000,.40],
 [[.95,.98,1.06],[1.08,1.00,.90],1.04,1.20,.40,.001,.20],
 [[.90,.98,1.14],[1.04,1.00,.94],1.00,1.20,.85,.005,.40]
]

// Screen-space contact shading. Keep the interface separate from the HDR image.
export function finish(renderer){
 const gl=renderer.getContext(),size=new T.Vector2()
 const scene=new T.Scene(),cam=new T.Camera()
 const options=gl.getInternalformatParameter(gl.RENDERBUFFER,gl.RGBA16F,gl.SAMPLES)
 const samples=Array.from(options||[]).filter(n=>n>0&&n<=4)
 const msaa=samples.length?(isMobile?Math.min(...samples):Math.max(...samples)):0
 const hdr=!!msaa||renderer.extensions.has('EXT_color_buffer_float')||renderer.extensions.has('EXT_color_buffer_half_float')
 const depth=new T.DepthTexture(1,1,T.UnsignedIntType)
 const target=new T.WebGLRenderTarget(1,1,{type:T.HalfFloatType,samples:msaa,depthTexture:depth})
 const speedTarget=new T.Vector3(),sunView=new T.Vector3()
 let recipe=-1,eco=false
 const u={
   frameImage:{value:target.texture},depthImage:{value:depth},lens:{value:new T.Vector4()},
   screenSize:{value:size},velocity:{value:0},cabin:{value:0},nitrous:{value:0},
   viewToCar:{value:new T.Matrix4()},focusUV:{value:new T.Vector2()},taps:{value:10},
   darkTint:{value:new T.Vector3()},lightTint:{value:new T.Vector3()},
   emulsion:{value:new T.Vector4()},vignette:{value:.3},dropStrength:{value:0},
   sunScreen:{value:new T.Vector3()},clock:{value:0},hazeRate:{value:0},bloomStrength:{value:1}
 }
 const atmosphere=aerial(renderer,u,scene)
 const mat=new T.ShaderMaterial({
    uniforms:u,depthTest:false,depthWrite:false,
    vertexShader:`
      varying vec2 uvScreen;
      uniform sampler2D frameImage,depthImage;
      uniform vec3 sunScreen;
      uniform vec2 screenSize;
      varying float sunVisible;
      // Only four vertices sample the sun. Depth excludes buildings and
      // the tunnel roof, while the radiance test handles cloud occlusion.
      float openSky(vec2 p){
        float z=textureLod(depthImage,p,0.).r;
        float hot=textureLod(frameImage,p,0.).r;
        return step(.999998,z)*smoothstep(2.6,8.,hot);
      }
      void main(){
        uvScreen=position.xy*.5+.5;
        sunVisible=0.;
        if(sunScreen.z>0.){
          vec2 p=sunScreen.xy;
          vec2 q=vec2(screenSize.y/screenSize.x,1.)*.003;
          sunVisible=sunScreen.z*(openSky(p)*.36+.16*(openSky(p+q)+openSky(p-q)
            +openSky(p+vec2(q.x,-q.y))+openSky(p+vec2(-q.x,q.y))));
        }
        gl_Position=vec4(position.xy,0.,1.);
      }`,
    fragmentShader:`
      varying vec2 uvScreen;
      uniform sampler2D frameImage,depthImage,mist,glow;
      uniform vec4 lens;
      uniform vec2 screenSize;
      uniform float velocity,cabin,nitrous,airDensity;
      uniform int taps;
      uniform vec2 focusUV;
      uniform mat4 viewToCar;
      uniform vec3 darkTint,lightTint,sunScreen;
      uniform vec4 emulsion;
      uniform float vignette,dropStrength,clock,bloomStrength;
      varying float sunVisible;
      const vec3 luma=vec3(.2126,.7152,.0722);
      // Unity DrivingLens, with bottom-origin UV and lower rain opacity.
      float dropHash(vec2 p){
        return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);
      }
      vec2 beads(vec2 uv,float grid,float seed){
        vec2 st=vec2(uv.x*screenSize.x/screenSize.y,1.-uv.y)*grid;
        vec2 cell=floor(st);
        float a=dropHash(cell+seed),b=dropHash(cell.yx+seed+15.1);
        float t=fract(clock*(.065+.09*a)+b);
        vec2 q=fract(st)-vec2(.23+.52*a,.1+.74*t*t);
        q*=vec2(1.,.22*t-1.)/(.028+.09*b);
        return q*(1.-smoothstep(.3,1.,length(q)))*smoothstep(0.,.2,t)
             *(1.-smoothstep(.79,1.,t))*step(.57,a);
      }
      vec3 gradeScene(vec3 color){
        float level=dot(color,luma);
        vec3 split=mix(darkTint,vec3(1.),smoothstep(0.,.30,level));
        color*=split*mix(vec3(1.),lightTint,smoothstep(.35,1.80,level));
        color=max(vec3(0.),mix(vec3(dot(color,luma)),color,emulsion.x));
        // Contrast about middle grey. Roll off below the pivot to keep
        // readable wheel wells and lamp housings in deep shade.
        float grey=max(.0001,dot(color,luma));
        float toe=mix(1.,smoothstep(.004,.18,grey),emulsion.z);
        color*=pow(grey/.18,(emulsion.y-1.)*toe);
        return color+darkTint*emulsion.w*(1.-smoothstep(0.,.1,grey));
      }
      // As in Hanami, mask the moving chassis by reconstructing each
      // visible surface in body coordinates, including the widebody wing.
      bool body(vec3 p){
        vec3 q=(viewToCar*vec4(p,1.)).xyz;
        return abs(q.x)<1.19&&abs(q.z)<2.61&&q.y>-.006&&q.y<1.62;
      }
      vec3 point(vec2 coord){
        float z=texture2D(depthImage,coord).r;
        float d=lens.z/max(1.e-7,1.-z*(1.-lens.w));
        return vec3((coord*2.-1.)*lens.xy,-1.)*d;
      }
      float contacts(vec2 uv,vec3 p){
        vec3 n=normalize(cross(dFdx(p),dFdy(p)));
        float blend=1.-smoothstep(29.,85.,-p.z);
        if(blend<.01)return 1.;
        float radius=min(.84,-p.z*.104);
        vec2 extent=radius/(-p.z*2.*lens.xy);
        float v=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.005838))))*6.2832;
        vec2 offset=vec2(cos(v),sin(v));
        float occ=0.;
        for(int i=0;i<14;i++){
          offset=mat2(-.7373689,.67549,-.67549,-.7373689)*offset;
          float s=(float(i)+.74)/14.;
          vec3 d=point(uv+offset*extent*s*s)-p;
          float dist=max(.0001,length(d));
          float fade=1.-smoothstep(.04,1.,dist/radius);
          occ+=max(0.,dot(n,d)/dist-.075)*fade*smoothstep(.00038,.003,dist/radius);
        }
        return max(.49,1.-occ*(.127-.046*cabin)*blend);
      }
      void main(){
        vec2 uv=uvScreen;
        if(dropStrength>.001){
          vec2 distortion=beads(uv,19.,2.7)+.48*beads(uv+vec2(.017,.035),31.,7.5);
          uv+=distortion*dropStrength*.012*vec2(screenSize.y/screenSize.x,1.);
        }
        vec3 p=point(uv);
        vec3 col=texture2D(frameImage,uv).rgb;
        float shade=contacts(uv,p);
        vec2 radial=uv-focusUV;
        vec2 metric=radial*vec2(screenSize.x/screenSize.y,radial.y<0.?.54:1.);
        float amount=velocity*smoothstep(.154,.75,length(metric));
        amount*=1.-smoothstep(35.,160.,-p.z);
        if(amount>.003&&!body(p)&&(cabin<.5||-p.z>1.65)){
          vec2 delta=radial*(.093*amount);
          float jitter=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
          vec3 acc=col*1.27;
          float weights=1.27;
          for(int i=0;i<10;i++){
            if(i>=taps)break;
            float t=(float(i)+fract(jitter+float(i)*.61803399))/float(taps)-.38;
            vec2 tap=uv+t*delta;
            vec3 v=point(tap);
            if(body(v)||(cabin>.5&&-v.z<1.65))continue;
            float weight=1.-.54*abs(t);
            vec3 sampleColor=textureLod(frameImage,tap,0.).rgb;
            acc+=sampleColor*weight*(1.+.14*nitrous*smoothstep(.72,2.,max(sampleColor.r,sampleColor.b)));
            weights+=weight;
          }
          col=mix(col,acc/weights,smoothstep(.0,.21,amount));
        }
        col*=shade;
        // Restrict the reduced-resolution scattering to the actual depth
        // at silhouettes and to the air outside the windscreen.
        vec4 air=texture2D(mist,uv);
        float reach=max(0.,length(p)-1.35);
        float limit=airDensity*reach*1.56;
        air*=min(1.,limit/max(.0001,air.a))*smoothstep(1.4,3.2+cabin,-p.z);
        col=col*(1.-air.a)+air.rgb;
        if(bloomStrength>0.)col+=texture2D(glow,uv).rgb*bloomStrength;
        if(sunVisible>.001){
          vec2 aspect=vec2(screenSize.x/screenSize.y,1.);
          vec2 ray=(uv-sunScreen.xy)*aspect;
          float core=dot(ray,ray);
          float halo=.28/(1.+core*290.);
          float streak=.18*exp(-abs(ray.y)*279.-abs(ray.x)*9.);
          vec2 ghost=(uv-.5+.58*(sunScreen.xy-.5))*aspect;
          col+=sunVisible*(vec3(1.,.79,.54)*(halo+streak)
             +vec3(.029,.048,.064)*exp(-dot(ghost,ghost)*145.));
        }
        gl_FragColor=vec4(gradeScene(col),1.);
        #include <tonemapping_fragment>
        // Optical falloff belongs to the resolved scene, never the HUD.
        float edge=1.6*length(uvScreen-.5);
        gl_FragColor.rgb*=1.-smoothstep(.62,1.,edge)*(vignette+.029*nitrous);
        #include <colorspace_fragment>
        // Sub-code-value dither keeps the slow fog gradients continuous.
        float dither=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5;
        gl_FragColor.rgb=clamp(gl_FragColor.rgb+dither/255.,0.,1.);
      }`
 })
 const quad=new T.Mesh(new T.PlaneGeometry(2,2),mat)
 quad.frustumCulled=false;scene.add(quad)
 // Eco shares linear shader variants with High and Ultra. Only the small
 // resolve shader needs a different program when the preset changes.
 const simple=new T.Scene()
 const copy=new T.Mesh(quad.geometry,new T.ShaderMaterial({
   uniforms:{source:u.frameImage},depthTest:false,depthWrite:false,
   vertexShader:`varying vec2 st;void main(){st=uv;gl_Position=vec4(position.xy,0.,1.);}`,
   fragmentShader:`varying vec2 st;uniform sampler2D source;
     void main(){
       gl_FragColor=vec4(texture2D(source,st).rgb,1.);
       #include <tonemapping_fragment>
       #include <colorspace_fragment>
     }`
 }))
 copy.frustumCulled=false
 simple.add(copy)
 return (world,eye,game,quality,sky,time,vehicle,blur=1,bloom=1)=>{
   const bypass=quality===0||!hdr
   if(eco!==bypass){
     renderer.domElement.toggleAttribute('data-optical-falloff',bypass)
     eco=bypass
   }
   if(!hdr){
     renderer.render(world,eye)
     return
   }
   renderer.getDrawingBufferSize(size)
   target.setSize(size.x,size.y)
   if(bypass){
     renderer.setRenderTarget(target)
     renderer.render(world,eye)
     renderer.setRenderTarget(null)
     renderer.render(simple,cam)
     return
   }
   const proj=eye.projectionMatrix.elements
   u.lens.value.set(1/proj[0],1/proj[5],eye.near,eye.near/eye.far)
   if(recipe!==sky.index){
     recipe=sky.index
     const [low,high,saturation,contrast,toe,lift,edge]=film[recipe]??film[0]
     u.darkTint.value.fromArray(low)
     u.lightTint.value.fromArray(high)
     u.emulsion.value.set(1+(saturation-1)*.78,1+(contrast-1)*.59,.43+toe*.57,lift+.0013)
     u.vignette.value=.095+edge*.89
   }
   u.clock.value=time
   u.bloomStrength.value=bloom
   u.hazeRate.value=world.fog.density
   u.dropStrength.value=sky.index===3?(game.inside?.87:.66):0
   const state=game.car,boost=game.driving?(state.nitroActive||0):0
   const velocity=T.MathUtils.smoothstep(Math.abs(state.speed)*3.6,150,225)
   u.velocity.value=game.driving?blur*Math.min(1.25,velocity+.76*boost):0
   u.nitrous.value=boost
   u.taps.value=quality===2?10:6
   u.cabin.value=game.inside?1:0
   renderer.setRenderTarget(target)
   renderer.render(world,eye)
   const sun=u.sunScreen.value
   sun.z=0
   if(recipe===1||recipe===2){
     sunView.subVectors(sky.sun.position,sky.sun.target.position).transformDirection(eye.matrixWorldInverse)
     if(sunView.z<-.1){
       sun.x=.5-.5*proj[0]*sunView.x/sunView.z
       sun.y=.5-.5*proj[5]*sunView.y/sunView.z
       const border=Math.min(sun.x,1-sun.x,sun.y,1-sun.y)
       sun.z=T.MathUtils.smoothstep(border,.006,.09)*(recipe===1?.35:1)
     }
   }
   u.viewToCar.value.copy(vehicle.root.matrixWorld).invert().multiply(eye.matrixWorld)
   speedTarget.set(0,.62,-63).applyMatrix4(vehicle.root.matrixWorld).project(eye)
   u.focusUV.value.set(.5+T.MathUtils.clamp(speedTarget.x*.5,-.28,.28),.5+T.MathUtils.clamp(speedTarget.y*.5,-.17,.18))
   atmosphere(cam,world,eye,sky,time,quality)
   renderer.setRenderTarget(null)
   renderer.render(scene,cam)
 }
}
