import * as T from 'three'
import {clamp} from './drive.js'

const ease=x=>{const t=clamp(x);return t*t*(3-2*t)}
export function jetIntensity({exhaustPower:power,exhaustTime:t,speed}){
  if(!power||t<0||t>.48||speed<2)return 0
  const length=.12+.20*power
  const burst=ease(t/.014)*(1-ease((t-length*.43)/(.57*length)))
  const pop=power<.65?.55*Math.max(0,1-Math.abs(t-.278)/.041,1-Math.abs(t-.394)/.026):0
  return power*Math.max(burst,pop)
}

// Two volumes fixed to the measured lips, rendered in a single draw.
// Integrate density through each jet from the current eye, including side views.
export function createExhaust(body){
  const geometry=new T.InstancedBufferGeometry().copy(new T.BoxGeometry(.192,.205,.58).translate(0,.01,.29))
  geometry.instanceCount=2
  geometry.setAttribute('pipe',new T.InstancedBufferAttribute(new Float32Array([
     -.056,.442,2.37,0,
      .056,.442,2.37,1
  ]),4))
  const uniforms={power:{value:0},clock:{value:0}}
  const jets=new T.Mesh(geometry,new T.ShaderMaterial({
    uniforms,depthWrite:false,transparent:true,blending:T.AdditiveBlending,
    vertexShader:`
      attribute vec4 pipe;
      varying vec3 entry,eye;
      varying float index;
      void main(){
        entry=position;
        index=pipe.w;
        eye=(inverse(modelMatrix)*vec4(cameraPosition,1.)).xyz-pipe.xyz;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position+pipe.xyz,1.);
      }`,
    fragmentShader:`
      varying vec3 entry,eye;
      varying float index;
      uniform float clock,power;
      void main(){
        float phase=index*9.21+clock*51.;
        float powerNow=power*(.87+.09*sin(phase)+.04*sin(phase*2.87));
        float extent=.066+.50*powerNow;
        vec3 ray=normalize(entry-eye);
        vec3 bound=mix(vec3(-.096,-.0925,0.),vec3(.096,.1125,.58),step(vec3(.0),ray));
        vec3 t=(bound-entry)/(ray+vec3(.0000001));
        float stride=max(0.,min(t.x,min(t.y,t.z)))/20.;
        vec3 energy=vec3(.0);
        for(int i=0;i<20;i++){
          vec3 p=entry+ray*stride*(float(i)+.5);
          float u=p.z/extent;
          if(u>=1.)continue;
          float angle=phase-24.*p.z;
          vec2 path=vec2(.013*sin(angle)+.009*cos(1.84*angle),.014*cos(angle*.8)+.024*u)*u;
          path.y+=p.z*.01408;
          vec2 q=p.xy-path;
          float turbulence=sin(angle*2.3+q.x*93.)*cos(q.y*87.+angle);
          float radius=(.032+.011*sin(8.6*u)+u*.014*turbulence)*(1.-.76*u*u);
          float r=length(q)/max(.003,radius);
          float core=1.-smoothstep(.13,.96,r);
          float edge=1.-smoothstep(.56,1.65,r);
          vec3 base=mix(vec3(.115,.32,1.68),vec3(1.85,.43,.035),smoothstep(.04,.47,u));
          base=mix(base,vec3(1.6,.12,.004),smoothstep(.58,.99,u));
          energy+=(base*edge+vec3(1.52,1.32,.81)*core*(1.-u))*
             (.86+.19*turbulence)*(1.-smoothstep(.45,.99,u))*stride;
        }
        gl_FragColor=vec4(energy*(7.5+4.*powerNow)*smoothstep(.0,.19,powerNow),1.);
      }`
  }))
  jets.name='Twin central exhaust jets'
  jets.frustumCulled=false
  jets.visible=false
  jets.renderOrder=3
  body.add(jets)
  return (p,home)=>{
    const level=home?0:Math.max(jetIntensity(p),p.boost*.74)
    jets.visible=level>.01
    uniforms.power.value=level
    uniforms.clock.value=p.time
    return level
  }
}

