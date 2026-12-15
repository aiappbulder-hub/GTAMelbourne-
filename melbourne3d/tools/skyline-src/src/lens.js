import * as T from 'three'

// Screen-space contact darkening in alpha. RGB carries only lamp radiance.
// This pass runs once for the main image, outside the mirror and cube passes.
export function createLens(target,ortho){
  const half=new T.WebGLRenderTarget(2,2,{type:target.texture.type,depthBuffer:false,
    minFilter:T.LinearMipmapLinearFilter,generateMipmaps:true})
  const view={value:new T.Vector4()}
  const plane=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
    depthTest:false,depthWrite:false,
    uniforms:{source:{value:target.texture},zMap:{value:target.depthTexture},view},
    vertexShader:`
      varying vec2 coord;
      void main(){coord=uv;gl_Position=vec4(position.xy,0.,1.);}
    `,
    fragmentShader:`
      varying vec2 coord;
      uniform sampler2D source,zMap;
      uniform vec4 view;
      vec3 eye(vec2 uv){
        float z=view.z/(1.-textureLod(zMap,uv,0.).r*view.w);
        return vec3((uv*2.-1.)*view.xy,-1.)*z;
      }
      void main(){
        vec3 c=texture2D(source,coord).rgb;
        float intensity=max(max(c.r,c.g),c.b);
        vec3 glow=min(c,vec3(4.))*smoothstep(.71,1.34,intensity);
        vec3 p=eye(coord);
        vec3 normal=normalize(cross(dFdx(p),dFdy(p)));
        float occlusion=0.;
        if(p.z> -68.){
          float radius=clamp(-p.z*.049,.10,.69);
          vec2 uvR=radius/(-2.*p.z*view.xy);
          vec2 axis=vec2(.852,.524);
          for(int i=0;i<12;i++){
            float scale=(float(i)+1.)/12.;
            vec3 delta=eye(coord+uvR*axis*scale)-p;
            float d=max(.0001,length(delta));
            occlusion+=max(0.,dot(normal,delta)/d-.117)*(1.-smoothstep(.10,1.,d/radius))*smoothstep(.001,.012,d);
            axis=mat2(-.73737,.67549,-.67549,-.73737)*axis;
          }
          occlusion*=1.-smoothstep(34.,68.,-p.z);
        }
        gl_FragColor=vec4(glow,min(.48,occlusion*.095));
      }
    `
  }))
  plane.frustumCulled=false
  return {texture:half.texture,
    resize(w,h){half.setSize(Math.ceil(w/2),Math.ceil(h/2))},
    draw(renderer,camera){
      const f=camera.projectionMatrix.elements
      view.value.set(1/f[0],1/f[5],camera.near,1-camera.near/camera.far)
      renderer.setRenderTarget(half)
      renderer.render(plane,ortho)
    }
  }
}
