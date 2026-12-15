import * as T from 'three'

// Outer bright portions measured on the hero lenses, in chassis metres.
// Rows are [head x,y,z, half-width, tail x,y,z, half-width]. The stock
// head/tail centres are often recessed bulbs, or the centre of a light bar.
const emitters={
  altezza:   [.69,.53,-2.01,.081, .539,.611,2.162,.067],
  mpv:       [.773,.80,-1.93,.063, .737,1.07,2.046,.081],
  suv:       [.761,.879,-1.93,.063, .737,1.15,2.046,.081],
  delivery:  [1.047,.831,-3.526,.045, .747,.735,3.531,.049],
  centenario:[.748,.54,-2.03,.085, .732,.697,2.24,.096],
  katana:    [.713,.47,-1.83,.076, .708,.674,2.02,.087],
  m8:        [.738,.57,-2.10,.084, .676,.756,2.195,.097],
  turbo:     [.736,.658,-1.78,.074, .558,.777,2.04,.098],
  escalade:  [.85,.89,-2.34,.075, .782,1.38,2.43,.069],
  rosso:     [.813,.547,-1.73,.066, .795,.703,2.144,.055],
  supra:     [.61,.642,-2.02,.091, .504,.857,2.105,.076],
  gtr:       [.602,.61,-2.04,.088, .641,.783,2.15,.066],
  skyline:   [.681,.672,-2.05,.079, .674,.86,2.18,.072],
  furai:     [.855,.521,-1.87,.081, .782,.542,2.112,.092],
  veneno:    [.925,.529,-1.87,.071, .77,.686,2.136,.092],
  mustang:   [.71,.555,-2.03,.082, .69,.67,2.167,.073],
  mclaren:   [.735,.563,-1.856,.071, .677,.751,1.91,.082],
  velora:    [.697,.419,-2.277,.088, .757,.722,2.028,.088],
  raijin:    [.721,.686,-2.19,.089, .767,.854,2.298,.086],
  tachyon:   [.829,.512,-1.90,.078, .855,.726,1.713,.08]
}

// Share the lens draw call. The light follows panel curvature, is occluded
// by bodywork, and respects the existing glass and reflection treatments.
function bindLens(material,uniforms,m8,frame){
  const shade=material.onBeforeCompile,key=material.customProgramCacheKey()
  material.customProgramCacheKey=()=>key+(m8?'.indicatorM8':frame?'.indicatorLocal':'.indicator')
  material.onBeforeCompile=function(shader,renderer){
    shade.call(this,shader,renderer)
    Object.assign(shader.uniforms,uniforms)
    // The M8 GLB is Z-up and sits on a 37.3 mm mounting offset.
    if(frame){
      shader.uniforms.lightFrame={value:frame}
      shader.vertexShader='uniform mat4 lightFrame;\n'+shader.vertexShader
    }
    const local=m8?'vec3(position.x,position.z+.0373,-position.y)':frame?'(lightFrame*vec4(position,1.)).xyz':'position'
    shader.vertexShader='varying vec3 signalPoint;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>','#include <begin_vertex>\n signalPoint='+local+';')
    shader.fragmentShader='varying vec3 signalPoint; uniform float signalSide; uniform vec4 signalFront,signalRear;\n'+
      shader.fragmentShader.replace('#include <opaque_fragment>',`
        if(signalSide*signalPoint.x>0.){
          vec4 lensSpot=signalPoint.z<0.?signalFront:signalRear;
          vec3 delta=vec3(abs(signalPoint.x),signalPoint.yz)-lensSpot.xyz;
          float radius=length(delta.xy/vec2(lensSpot.w,.056));
          float lampMask=(1.-smoothstep(.66,1.,radius))*(1.-smoothstep(.13,.31,abs(delta.z)));
          outgoingLight=mix(outgoingLight,vec3(4.,.76,.022),lampMask);
          diffuseColor.a=max(diffuseColor.a,lampMask*.87);
        }
        #include <opaque_fragment>
      `)
  }
  material.needsUpdate=true
}

export function indicators(root){
  const signalSide={value:0},front=new T.Vector4(),rear=new T.Vector4()
  const uniforms={signalSide,signalFront:{value:front},signalRear:{value:rear}}
  const bound=new WeakSet()
  let current
  function bind(mat,m8=false,frame){
    if(!mat||bound.has(mat))return
    bindLens(mat,uniforms,m8,frame)
    bound.add(mat)
  }
  function select(spec){
    const pair=emitters[spec.name]
    if(pair){
      front.fromArray(pair);rear.fromArray(pair,4)
    }else{
      // Classic lamps are added to the imported shell in fleet.classicBody.
      const [x,y,z]=spec.head,[tx,ty,tz]=spec.tail
      front.set(x+(spec.name==='zhiguli-red'?.042:.075),y,z,.041)
      rear.set(tx>.6?.75:.608,ty,tz+.012,.024)
    }
    if(spec.cockpit){
      for(const name of ['Object_13','Object_15','Object_16']){
        const mat=root.getObjectByName(name)?.material
        if(Array.isArray(mat))mat.forEach(m=>bind(m,true))
        else bind(mat,true)
      }
    }else{
      const body=root.getObjectByName(spec.label)
      // The root shares the model label, so find the actual child assembly.
      let assembly
      body?.traverse(o=>{if(o!==root&&o.name===spec.label)assembly=o})
      if(!assembly)return
      assembly.updateWorldMatrix(true,true)
      const inverse=assembly.matrixWorld.clone().invert()
      assembly.traverse(o=>{
        if(!o.isMesh)return
        if(!Array.isArray(o.material)){
          if(['head','tail','stop','lens'].includes(o.material.userData.role))
            bind(o.material,false,inverse.clone().multiply(o.matrixWorld))
          return
        }
        if(o!==assembly)return
        // Head, tail, native amber, stop cluster, clear and smoked lenses.
        o.material.forEach((mat,index)=>{
          const role=mat?.userData?.role??index
          if([5,6,7,8,13,20,21].includes(role))bind(mat)
        })
      })
    }
    current=spec
  }
  let started=0,lastSide=0
  return function update(spec,state){
    if(spec!==current){select(spec);lastSide=0}
    const side=state.indicator||0
    if(side!==lastSide){started=state.time;lastSide=side}
    signalSide.value=side&&(state.time-started)%.68<.34?side:0
    return signalSide.value
  }
}
