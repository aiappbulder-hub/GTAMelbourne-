import * as T from 'three'
import {atmosphere,uniformSky} from './weather.js'

export function firmament(scene,clock){
  const mat=new T.ShaderMaterial({
    uniforms:{clock,...atmosphere},depthWrite:false,side:T.BackSide,
    vertexShader:`varying vec3 dir;
    void main(){
      dir=position;
      vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);
      gl_Position=p.xyww;
    }`,
    fragmentShader:uniformSky+`varying vec3 dir;uniform float clock;
    float hash(vec2 p){
      vec3 h=fract(p.xyx*vec3(.1031,.11369,.13787));h+=dot(h,h.yzx+19.19);return fract((h.x+h.y)*h.z);
    }
    float noise(vec2 x){
      vec2 b=floor(x),t=fract(x);t=t*t*(3.-2.*t);
      return mix(mix(hash(b),hash(b+vec2(1,0)),t.x),mix(hash(b+vec2(0,1)),hash(b+1.),t.x),t.y);
    }
    float cloud(vec2 p){
      mat2 m=mat2(1.8,1.1,-1.1,1.8);
      return .54*noise(p)+.26*noise(m*p)+.14*noise(m*m*p)+.06*noise(m*m*m*p);
    }
    void main(){
      vec3 d=normalize(dir), moon=normalize(vec3(.554,.208,-1.));
      float h=max(d.y,0.);
      vec3 col=mix(vec3(.103,.061,.026),vec3(.0035,.0049,.0051),1.-exp(-h*10.8));
      vec2 sp=d.xy/(.67+abs(d.z))*288.;
      float star=hash(floor(sp));
      float point=1.-smoothstep(.008,.23,length(fract(sp)-.5));
      col+=point*smoothstep(.985,1.,star)*.79*smoothstep(.02,.32,h);
      vec2 co=d.xz/(.07+h)*vec2(1.6,2.7)+vec2(.006*clock,0.);
      float mist=cloud(co);
      col+=smoothstep(.47,.80,mist)*vec3(.029,.017,.011)*exp(-2.*h);
      float r=length(d-moon);
      col+=vec3(1.,.81,.61)*(.33*exp(-31.*r)+.055*exp(-6.*r));
      if(r<.041){
        vec2 v=(d-moon).xy*91.;
        float maria=cloud(v+4.2)*.76+.24*cloud(v*3.7);
        col+=mix(vec3(.53,.42,.40),vec3(2.8,2.45,2.21),smoothstep(.36,.68,maria))*(1.-smoothstep(.032,.035,r));
      }
      float overcast=smoothstep(.21,.95,cloudiness);
      float sunDistance=length(d-normalize(vec3(-.48,.14+day*.53,-1.)));
      vec3 sky=mix(horizon,zenith,1.-exp(-h*4.));
      float cover=smoothstep(.71-cloudiness*.43,.83-cloudiness*.39,mist);
      sky+=vec3(1.,.82,.53)*(3.*exp(-sunDistance*12.)+9.*(1.-smoothstep(.021,.025,sunDistance)))*(1.-overcast);
      sky=mix(sky,mix(vec3(.93,.9,.84),horizon,.64)*(.33+mist)*(.19+day),cover*.78);
      col=mix(col,sky,max(smoothstep(.0,.34,day),overcast*.91));
      col+=flash*vec3(.81,.88,1.)*(.31+mist);
      gl_FragColor=vec4(col,1.);
    }`
  })
  const sky=new T.Mesh(new T.SphereGeometry(1,36,18),mat)
  sky.frustumCulled=false;sky.layers.enable(2);sky.renderOrder=100
  scene.add(sky)
}




