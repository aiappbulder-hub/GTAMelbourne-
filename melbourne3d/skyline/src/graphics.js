import * as T from 'three'
import {createCameraMount} from './camera.js?v=2'
import {clamp,road,slope} from './drive.js'
import {createLens} from './lens.js'
import {firstFaceLayer,probeHeight} from './probe.js'

import {mobile as mobileBuild} from './touch.js'
const fragmentShader=`
precision highp float;
varying vec2 coord;
uniform sampler2D colorBuffer, zBuffer, lensMap;
uniform vec2 texel;
uniform mat4 unproject;
uniform mat4 previous;
uniform mat4 carLocal;
uniform float shutter;
uniform float gain;
uniform float quality;
uniform float edgeBlend;
uniform float impact;
uniform float rain,clock,cover;
float hash(vec2 p){
  vec3 v=fract(p.xyx*vec3(.123,.143,.157));
  v+=dot(v,v.yzx+32.27);
  return fract((v.x+v.y)*v.z);
}
// Small beads, attached to the chase lens. Disperse towards the edge under airflow.
vec3 beads(vec2 uv){
  vec2 xy=(uv-.5)*vec2(texel.y/texel.x,1.);
  vec2 q=mat2(.914,.406,-.406,.914)*xy*16.;
  vec2 id=floor(q);
  float n=hash(id+vec2(41.7,8.128));
  float age=fract(n*23.+clock*(.22+.57*hash(id.yx+7.82)));
  vec2 c=.156+.69*vec2(hash(id+vec2(4.23,19.5)),hash(id.yx-vec2(36.57,4.8)));
  c-=vec2(-.047,.134)*age*age*age;
  vec2 rel=mat2(.914,-.406,.406,.914)*(fract(q)-c);
  rel.y*=.75+.32*hash(id.yx*4.4)-.11*age;
  float radius=(.019+.124*n*n)*smoothstep(.0,.074,age)*(1.-smoothstep(.53,.91,age));
  float f=length(rel)/max(.0001,radius);
  float amount=(1.-smoothstep(.64,1.,f))*smoothstep(.087,.49,length(uv-.5))*step(hash(id+9.3),.27+.35*rain);
  return vec3(rel,amount*rain*(1.-cover*.92));
}
float lum(vec3 rgb){return dot(rgb,vec3(.299,.587,.114));}
// Edge detection uses perceptual contrast. Blend the original HDR samples
// before tone mapping, without smearing road texture or borrowing old frames.
float edgeLuma(vec3 rgb){return sqrt(clamp(lum(rgb),0.,1.));}
float edgeTap(vec2 uv){return edgeLuma(textureLod(colorBuffer,uv,0.).rgb);}
vec3 resolveEdge(vec2 uv){
  vec3 c=texture2D(colorBuffer,uv).rgb;
  vec2 x=vec2(texel.x,0.),y=vec2(0.,texel.y);
  float n=edgeTap(uv+y),s=edgeTap(uv-y),e=edgeTap(uv+x),w=edgeTap(uv-x),l=edgeLuma(c);
  float high=max(l,max(max(n,s),max(e,w)));
  float low=min(l,min(min(n,s),min(e,w)));
  float span=high-low;
  if(span<max(.029,high*.126))return c;
  float ne=edgeTap(uv+y+x),nw=edgeTap(uv+y-x),se=edgeTap(uv-y+x),sw=edgeTap(uv-y-x);
  float h=abs(nw+sw-2.*w)+2.*abs(n+s-2.*l)+abs(ne+se-2.*e);
  float v=abs(nw+ne-2.*n)+2.*abs(w+e-2.*l)+abs(sw+se-2.*s);
  bool horizontal=h>=v;
  float plus=horizontal?n:e,minus=horizontal?s:w;
  bool positive=abs(plus-l)>=abs(minus-l);
  float other=positive?plus:minus;
  vec2 normal=(horizontal?y:x)*(positive?1.:-1.);
  vec2 tangent=horizontal?x:y;
  vec2 mid=uv+.5*normal;
  float threshold=max(.007,.24*abs(other-l)),mean=.5*(other+l);
  // Locate the ends of a staircase on either side, stopping early at corners.
  float a=1.,b=1.;
  float la=edgeTap(mid-tangent)-mean,lb=edgeTap(mid+tangent)-mean;
  for(int i=0;i<3;i++){
    if(min(abs(la),abs(lb))>=threshold)break;
    float stride=i==0?1.5:i==1?2.:3.5;
    if(abs(la)<threshold){a+=stride;la=edgeTap(mid-a*tangent)-mean;}
    if(abs(lb)<threshold){b+=stride;lb=edgeTap(mid+b*tangent)-mean;}
  }
  if(abs(la)<threshold)a+=4.;
  if(abs(lb)<threshold)b+=4.;
  float nearEnd=a<=b?la:lb;
  float shift=(nearEnd*(l-mean)<0.)?.5-min(a,b)/(a+b):0.;
  float average=(2.*(n+s+e+w)+nw+ne+sw+se)/12.;
  float thin=smoothstep(0.,1.,abs(average-l)/span);
  shift=max(shift,.44*thin*thin);
  return mix(c,textureLod(colorBuffer,uv+normal*shift,0.).rgb,edgeBlend);
}
vec3 photo(vec2 uv){
  vec3 c=resolveEdge(uv);
  if(shutter<.01)return c;
  float depth=texture2D(zBuffer,uv).r;
  vec4 wp=unproject*vec4(uv*2.-1.,depth*2.-1.,1.);
  wp/=wp.w;
  vec3 local=(carLocal*wp).xyz;
  // Body, glass and wheels move with the camera rig. Only smear the passing world.
  if(abs(local.x)<1.085 && abs(local.z)<2.43 && local.y>.024 && local.y<1.51)return c;
  vec4 prev=previous*wp;
  vec2 motion=(uv-(.5+.5*prev.xy/max(prev.w,.1)))*shutter;
  float spd=length(motion);
  if(spd<texel.x*1.25)return c;
  motion*=min(1.,.062/spd);
  int count=quality>.5?9:5;
  float sum=1.;
  for(int i=1;i<=9;i++){
    if(i>count)break;
    vec2 tc=uv-motion*(float(i)/float(count)-.29);
    float z=texture2D(zBuffer,tc).r;
    float weight=step(depth-.0012,z);
    c+=weight*texture2D(colorBuffer,tc).rgb;sum+=weight;
  }
  return c/sum;
}
void main(){
  vec2 uv=coord;
  vec3 drop=rain>.01?beads(uv):vec3(0.);
  vec2 sourceUV=uv-drop.xy*drop.z*.15;
  vec3 c=max(photo(sourceUV),vec3(0.))*gain;
  if(quality>.5){
    vec2 tap=texel*1.56;
    float occ=textureLod(lensMap,sourceUV+tap,.0).a+textureLod(lensMap,sourceUV-tap,.0).a;
    tap.y*=-1.;
    occ+=textureLod(lensMap,sourceUV+tap,.0).a+textureLod(lensMap,sourceUV-tap,.0).a;
    c*=1.-.25*occ;
    vec3 warm=textureLod(lensMap,sourceUV,1.4).rgb*.085+textureLod(lensMap,sourceUV,3.6).rgb*.143;
    c+=warm*(1.28+rain*.39+cover*.45);
  }
  c+=drop.z*(.008+max(.0,drop.y-.55*drop.x)*.68);
  // Neutral mids, soft highlight shoulder. Keep the camera response stable in shadow.
  vec3 d=max(vec3(0.),c-.60);
  c=min(c,.60)+.40*d/(d+.40);
  c=pow(c,vec3(.491));
  float l=lum(c);
  c=mix(vec3(l),c,1.04-.093*rain);
  c=(c-.42)*(1.084+.064*rain)+.432;
  c+=mix(vec3(.003,.001,.003),vec3(-.022,.002,.027),rain)*(1.-l)+vec3(.012,.002,-.003)*l;
  c+=(hash(gl_FragCoord.xy)-.5)*.0039;
  vec2 rel=(uv-.5)*2.;
  float v=dot(rel,rel);
  c*=1.-.052*v*v;
  c+=impact*vec3(.225,.034,.009)*v;
  gl_FragColor=vec4(c,1.);
}`
export function createGraphics(canvas){
  const renderer=new T.WebGLRenderer({canvas,powerPreference:'high-performance',antialias:false,alpha:false,stencil:false})
  renderer.debug.onShaderError=(gl,program,vertex,fragment)=>{
    throw Error(['Failed to compile a graphics program.',gl.getProgramInfoLog(program),
      gl.getShaderInfoLog(vertex),gl.getShaderInfoLog(fragment)].filter(Boolean).join('\n'))
  }
  renderer.info.autoReset=false
  const scene=new T.Scene()
  const cam=new T.PerspectiveCamera(60,1,.075,1250)
  cam.layers.enable(1)
  const reflected=new T.PerspectiveCamera()
  const mirror=new T.WebGLRenderTarget(4,4,{type:renderer.extensions.has('EXT_color_buffer_float')?T.HalfFloatType:T.UnsignedByteType})
  const aim=new T.Vector3()
  // Capture the local street, traffic, sky and canopies. The shell is traced separately.
  const env=new T.WebGLCubeRenderTarget(384,{generateMipmaps:true,minFilter:T.LinearMipmapLinearFilter,
    type:renderer.extensions.has('EXT_color_buffer_float')?T.HalfFloatType:T.UnsignedByteType})
  const cube=new T.CubeCamera(.15,1150,env)
  cube.layers.set(2)
  // Three shares a single Layers instance across faces by default.
  cube.children.forEach((child,i)=>{
    child.layers=new T.Layers()
    child.layers.set(2)
    child.layers.enable(firstFaceLayer+i)
  })
  let probeT=-1,probeS=-100,probeRain=-1
  let surface,reflectionDetail=2
  const target=new T.WebGLRenderTarget(4,4,{type:renderer.extensions.has('EXT_color_buffer_float')?T.HalfFloatType:T.UnsignedByteType,
    depthTexture:new T.DepthTexture(4,4,T.UnsignedIntType)})
  const ctx=renderer.getContext()
  const counts=format=>Array.from(ctx.getInternalformatParameter(ctx.RENDERBUFFER,format,ctx.SAMPLES)||[])
  const depthSamples=counts(ctx.DEPTH_COMPONENT24)
  const supported=counts(target.texture.type===T.HalfFloatType?ctx.RGBA16F:ctx.RGBA8)
    .filter(n=>n>=2&&n<=4&&depthSamples.includes(n))
  let msaa=Math.max(0,...supported)
  const fastSamples=supported.includes(2)?2:msaa
  const checkedSamples=new Set()
  // The canvas blit is a full-screen quad. Coverage belongs on the offscreen
  // geometry target, with its own matching, resolvable depth attachment.
  function sizeTarget(w,h,samples){
    if(target.samples===samples&&target.width===w&&target.height===h)return
    if(target.samples!==samples){target.dispose();target.samples=samples}
    target.setSize(w,h)
    if(!samples)return
    renderer.setRenderTarget(target)
    const ready=ctx.checkFramebufferStatus(ctx.FRAMEBUFFER)===ctx.FRAMEBUFFER_COMPLETE
    renderer.setRenderTarget(null)
    if(!ready){
      target.dispose()
      target.samples=msaa=0
    }
  }
  const u={colorBuffer:{value:target.texture},zBuffer:{value:target.depthTexture},texel:{value:new T.Vector2()},edgeBlend:{value:1},
    unproject:{value:new T.Matrix4()},previous:{value:new T.Matrix4()},carLocal:{value:new T.Matrix4()},
    gain:{value:1},shutter:{value:0},quality:{value:1},impact:{value:0},rain:{value:0},clock:{value:0},cover:{value:0}}
  const pass=new T.Scene(),ortho=new T.OrthographicCamera(-1,1,1,-1,0,2)
  const lens=createLens(target,ortho)
  u.lensMap={value:lens.texture}
  const quad=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({uniforms:u,fragmentShader,
    vertexShader:'varying vec2 coord;void main(){coord=uv;gl_Position=vec4(position.xy,0.,1.);}',depthTest:false,depthWrite:false}))
  quad.frustumCulled=false;pass.add(quad)
  const lastVP=new T.Matrix4(),vp=new T.Matrix4(),travel=new T.Matrix4()
  function renderView(){
    if(surface)surface.multisample.value=target.samples>0?1:0
    renderer.setRenderTarget(target)
    renderer.render(scene,cam)
    if(u.quality.value>.5)lens.draw(renderer,cam)
    renderer.setRenderTarget(null)
    renderer.render(pass,ortho)
  }
  function checkResolve(){
    // Some Android drivers advertise an HDR sample count and report a
    // complete framebuffer, but silently resolve it to black. Check the
    // actual final image once per sample count, never in the driving loop.
    if(!mobileBuild||!target.samples||checkedSamples.has(target.samples))return
    checkedSamples.add(target.samples)
    const width=Math.min(32,ctx.drawingBufferWidth)
    const pixels=new Uint8Array(width*4)
    ctx.readPixels((ctx.drawingBufferWidth-width)>>1,ctx.drawingBufferHeight>>1,
      width,1,ctx.RGBA,ctx.UNSIGNED_BYTE,pixels)
    for(let i=0;i<pixels.length;i+=4){
      if(pixels[i]+pixels[i+1]+pixels[i+2]>15)return
    }
    msaa=0
    sizeTarget(target.width,target.height,0)
    u.edgeBlend.value=1
    renderView()
  }
  let prevS=0,reset=true
  function resize(scale=1,quality='Auto'){
    const ultra=quality==='Ultra',eco=quality==='Eco',high=quality==='High'
    const maxWidth=mobileBuild?(ultra?1920:high?1600:eco?1152:1440):2160
    const maxHeight=mobileBuild?maxWidth*9/16:1400
    const portrait=mobileBuild&&innerHeight>innerWidth
    const ratio=Math.min(mobileBuild?2.5:1.5,devicePixelRatio,
      (portrait?maxHeight:maxWidth)/innerWidth,(portrait?maxWidth:maxHeight)/innerHeight)
    const w=Math.max(2,Math.round(innerWidth*ratio*scale)),h=Math.max(2,Math.round(innerHeight*ratio*scale))
    reflectionDetail=eco||scale<.76?0:ultra||(!mobileBuild&&!high&&scale>=.98)?2:1
    reflectionDetail=eco?0:high?1:2
    const side=(mobileBuild?[96,160,256]:[128,256,384])[reflectionDetail]
    if(env.width!==side){env.setSize(side,side);probeT=-1}
    // On sustained overload keep the edge filter and live reflections but
    // avoid a multisample HDR resolve and full-screen lens pass on top.
    const constrained=quality==='Auto'&&scale<.76
    const samples=!msaa||eco||constrained||(mobileBuild&&scale<.79)?0:ultra||!mobileBuild&&scale>=.95?msaa:fastSamples
    sizeTarget(w,h,samples)
    u.edgeBlend.value=target.samples ? .55 : 1
    u.texel.value.set(1/w,1/h)
    lens.resize(w,h)
    const ratioM=mobileBuild?[.24,.35,.46][reflectionDetail]:(eco||constrained)?.255:ultra?.59:.46
    mirror.setSize(Math.max(2,Math.ceil(w*ratioM)),Math.max(2,Math.ceil(h*ratioM)))
    cam.aspect=innerWidth/innerHeight
    cam.updateProjectionMatrix()
    const outW=Math.round(innerWidth*ratio),outH=Math.round(innerHeight*ratio)
    if(canvas.width!==outW||canvas.height!==outH)renderer.setSize(outW,outH,false)
    u.quality.value=(!eco&&(!mobileBuild||scale>=.76||high||ultra))?1:0
    reset=true
  }
  const mount=createCameraMount(cam)
  function draw(p,car,dt,settings,home,rear=false,orbit=0,cars=[],alpha=1){
    mount(p,dt,settings,home,rear,orbit,cars,alpha)
    car.root.position.set(p.x,0,0)
    car.root.rotation.y=-Math.atan(slope(p.s))-p.yaw
    car.root.updateMatrixWorld()
    u.carLocal.value.copy(car.root.matrixWorld).invert()
    vp.multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse)
    u.unproject.value.copy(vp).invert()
    travel.makeTranslation(road(p.s)-road(prevS),0,prevS-p.s)
    u.previous.value.multiplyMatrices(lastVP,travel)
    u.shutter.value=reset||home||Math.abs(p.s-prevS)>10?0:(settings.blur+.48*p.boost)*clamp((p.speed-28)/26)*Math.min(3.6,.009/Math.max(.002,dt))
    u.gain.value=settings.exposure*(1+(p.flash||0)*(1-(p.cover||0)))
    u.rain.value=p.rain||0;u.clock.value=p.time;u.cover.value=p.cover||0
    u.impact.value=p.impact
    lastVP.copy(vp);prevS=p.s;reset=false
    renderer.info.reset()
    if(surface&&car.localSky){
      const freq=home?16:[12,24,60][reflectionDetail]
      // Don't let high speed override the low tier's update budget. Still
      // refresh immediately on teleports, restarts or a weather change.
      const maxTravel=reflectionDetail===0?18:mobileBuild?8:5.6
      if(probeT<0||p.time<probeT||p.time-probeT>=1/freq-.0005||Math.abs(p.s-probeS)>maxTravel||surface.rain.value!==probeRain){
        const traffic=scene.userData.trafficReflection
        if(traffic)traffic.value=null
        surface.capture.value=1
        cube.position.set(p.x,probeHeight,0)
        cube.update(renderer,scene)
        surface.capture.value=0
        probeT=p.time;probeS=p.s;probeRain=surface.rain.value
        car.localSky.value=env.texture
        if(traffic)traffic.value=env.texture
      }
    }
    if(p.rain>.01&&surface){
      reflected.position.copy(cam.position);reflected.position.y*=-1
      reflected.up.set(0,1,0).applyQuaternion(cam.quaternion);reflected.up.y*=-1
      cam.getWorldDirection(aim);aim.y*=-1
      reflected.lookAt(aim.add(reflected.position))
      reflected.projectionMatrix.copy(cam.projectionMatrix)
      reflected.projectionMatrixInverse.copy(cam.projectionMatrixInverse)
      surface.reflectionMap.value=null
      surface.mirroring.value=1
      // Road water already blurs the car. Skip the secondary shell bounce here.
      car.reflection?.update(0,cube.position)
      renderer.setRenderTarget(mirror)
      renderer.render(scene,reflected)
      surface.mirroring.value=0
      surface.frameSize.value.set(target.width,target.height)
      surface.reflectionMap.value=mirror.texture
    }
    car.reflection?.update(settings.rays===false?0:reflectionDetail,cube.position)
    renderView()
    checkResolve()
  }
  const gl=renderer.getContext(),gpu=gl.getExtension('WEBGL_debug_renderer_info')
  return {renderer,cam,scene,draw,resize,target,connectSurface(uniforms){surface=uniforms},cut(){reset=true;probeT=-1},gpu:gpu?gl.getParameter(gpu.UNMASKED_RENDERER_WEBGL):'WebGL 2'}
}




