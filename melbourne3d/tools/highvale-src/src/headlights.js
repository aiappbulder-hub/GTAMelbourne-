import * as T from 'three'

// Metres from the nose. The two pools overlap before the spot cones hit
// the pavement. Keep this map shared between the driver and all traffic.
export const reach=9.6
export const inset=.28
export const lampSpacing=spec=>spec.head?.[0]??spec.w*.335
let cookie
export function lowBeamMap(){
  if(cookie)return cookie
  const n=192,data=new Uint8Array(n*n*4)
  for(let y=0;y<n;y++){
    const d=(y+.5)*reach/n
    const near=T.MathUtils.smoothstep(d,0,.34)
    const falloff=1-T.MathUtils.smoothstep(d,1.18,reach)
    const spread=.46+.194*d
    for(let x=0;x<n;x++){
      const offset=Math.abs(((x+.5)/n-.5)*6)
      const axis=.68+.022*d
      const l=(offset-axis)/spread,r=(offset+axis)/spread
      const lobes=Math.exp(-l*l)+Math.exp(-r*r)
      const edges=1-T.MathUtils.smoothstep(offset,2.15,3)
      const a=(.79+.19*Math.exp(-d*d))*near*falloff*edges*lobes
      data.set([255,255,255,Math.round(255*Math.min(1,a))],4*(y*n+x))
    }
  }
  cookie=new T.DataTexture(data,n,n)
  cookie.magFilter=cookie.minFilter=T.LinearFilter
  cookie.needsUpdate=true
  return cookie
}

export function headlights(scene,root){
  const spots=[-1,1].map(side=>{
    // Keep both lights in the scene when disabled or capturing a probe.
    const light=new T.SpotLight(0xe2efff,0,58,.59,.72,1.42)
    light.name=side<0?'Low beam left':'Low beam right'
    scene.add(light,light.target)
    return light
  })
  const fill=new T.Mesh(new T.PlaneGeometry(1,reach),new T.MeshBasicMaterial({
    map:lowBeamMap(),color:0xd7e6ff,transparent:true,depthWrite:false,
    blending:T.AdditiveBlending,polygonOffset:true,polygonOffsetFactor:-1
  }))
  fill.name='Headlamp spill'
  fill.rotation.x=-Math.PI/2;fill.renderOrder=-1
  root.add(fill)
  return (spec,state)=>{
    const height=spec.head?.[1]??Math.min(.96,spec.h*.47)
    const front=spec.l*.5,offset=lampSpacing(spec),night=state.night||0
    fill.position.set(0,.017,-front+inset-reach*.5)
    fill.scale.x=6*offset/.68
    fill.visible=!!state.lights
    fill.material.opacity=.268+.055*night
    root.updateWorldMatrix(true,false)
    for(let i=0;i<2;i++){
      const x=i?offset:-offset,beam=spots[i]
      beam.position.set(x,height,-front-.012).applyMatrix4(root.matrixWorld)
      beam.target.position.set(x*1.28,-.61,-front-18).applyMatrix4(root.matrixWorld)
      beam.intensity=state.lights?(51+Math.pow(night,1.59)*385)*.5:0
    }
  }
}
