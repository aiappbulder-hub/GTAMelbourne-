import * as T from 'three'
import {outer,grade} from './atlas.js'

const from=780,to=835,radius=5.22,spring=2.7
const axis=z=>outer(z,1)
const halfArc=radius*Math.PI*.5

// Continuous metric coordinates around the vault. The paired lights and
// the road shader both use a 5 m pitch with the first pair at z = 782.5.
function liningMaterial(concrete){
  const m=new T.MeshLambertMaterial({map:concrete,side:T.DoubleSide,vertexColors:true})
  m.onBeforeCompile=s=>{
    s.vertexShader='attribute vec3 boreData; varying vec3 vBore;\n'+s.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nvBore=boreData;')
    s.fragmentShader='varying vec3 vBore;\n'+s.fragmentShader.replace('#include <map_fragment>',`
      float along=vBore.x;
      float arc=abs(vBore.y);
      float role=vBore.z;
      vec2 p=vMapUv;
      float h=10.9-arc;
      float depth=min(along,55.-along);
      float edge=1.-smoothstep(-.2,9.6,depth);
      float ring=abs(mod(along+2.5,5.)-2.5);
      float dz=2.5-ring;
      float aa=clamp(fwidth(along),.001,.12);
      vec3 aggregate=texture2D(map,p*vec2(.2,.241)).rgb;
      float grit=texture2D(map,p.yx*vec2(.087,.46)+.31).g;
      float streak=texture2D(map,p*vec2(.77,.044)+.09).r;
      float grime=smoothstep(.135,.263,streak*.66+grit*.34);
      float chip=smoothstep(.027,.16,aggregate.g);
      float joints=1.-smoothstep(.006,.012+aa,ring);
      float jointStain=1.-smoothstep(.015,.45+aa,ring);
      float tie=length(vec2(abs(mod(along,2.5)-1.25)-.96,abs(mod(arc,1.04)-.52)-.343));
      float holes=(1.-smoothstep(.017,.029+aa,tie))*(1.-smoothstep(.012,.06,aa));
      vec3 finish=vec3(dot(aggregate,vec3(.25,.62,.13)))*vec3(1.14,1.105,1.055);
      finish*=(.58+.41*grime+.89*grit)*(.89+.14*chip);
      if(role<.5){
        // Soot high in the crown and moisture under the construction joints.
        finish*=.74+.26*smoothstep(.13,3.5,arc);
        finish*=1.-.58*joints-.19*jointStain*(1.22-grime)-.57*holes;
        float enamel=smoothstep(.70,.735,h);
        finish*=mix(vec3(.19,.218,.24),vec3(1.),enamel);
        float band=1.-smoothstep(.042,.057+fwidth(h),abs(h-1.10));
        finish=mix(finish,vec3(.68,.333,.035),band*chip*.87);
        finish*=.48+.52*smoothstep(.10,.54,h);
      }else if(role<1.5){
        float cut=abs(mod(arc+.627,1.254)-.627);
        finish*=1.-.54*(1.-smoothstep(.006,.019+fwidth(arc),cut));
        float hazard=step(.4,h)*step(h,2.38)*step(.105,p.y)*step(p.y,.785);
        float stripe=smoothstep(.46,.53,fract((h+p.y*.83)/.56));
        finish=mix(finish,mix(vec3(.028),vec3(.89,.493,.056),stripe),hazard*chip*.93);
      }else{
        finish*=vec3(.62,.65,.67)*(1.-.68*joints);
        float safety=1.-smoothstep(.019,.036+fwidth(p.y),abs(p.y-.103));
        finish=mix(finish,vec3(.72,.67,.52),safety*chip);
      }
      diffuseColor.rgb*=finish;
      // Occlude skylight in the bore, preserving direct light at both mouths.
      float daylight=role>.5&&role<1.5?1.:mix(.083,1.,edge);
      diffuseColor.rgb*=daylight;
      float da=arc-4.035;
      float lamp=1./(.24+da*da+pow(max(0.,dz-.63),2.));
      float wallLight=(.115+.50*exp(-.41*dz*dz))*smoothstep(5.,8.,arc);
      vec3 warm=vec3(1.,.641,.336);
      float intensity=.68*lamp+wallLight+.136*exp(-.24*dz*dz);
      intensity*=1.-smoothstep(-.1,.78,-depth);
      vec3 boreEmission=finish*(warm*intensity+vec3(.076,.092,.116));
    `).replace('#include <emissivemap_fragment>',`
      #include <emissivemap_fragment>
      totalEmissiveRadiance+=boreEmission;
    `)
  }
  return m
}

// Accumulate the curved walls, metalwork and luminous inserts in three meshes.
// All contact points sample the same axis and grade, including lamp brackets.
function bundle(scene,name,material,lit=false){
  const xyz=[],rgb=[],idx=[],data=[],uv=[]
  function grid(n,k,at){
    const start=xyz.length/3
    for(let j=0;j<=k;j++)for(let i=0;i<=n;i++){
      const [x,y,z,color,a=0,b=0,u=0,v=0]=at(i,j)
      const center=axis(z)
      xyz.push(center+x,grade(center,z)+y,z)
      if(Array.isArray(color))rgb.push(...color)
      else rgb.push(color,color,color)
      if(lit){
        data.push(z-from,a,b)
        uv.push(u,v)
      }
      if(i&&j){
        const end=start+i+j*(n+1)
        idx.push(end-n-2,end-n-1,end,end-n-2,end,end-1)
      }
    }
  }
  function finish(){
    const g=new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute(xyz,3))
    g.setAttribute('color',new T.Float32BufferAttribute(rgb,3))
    if(lit){
      g.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
      g.setAttribute('boreData',new T.Float32BufferAttribute(data,3))
    }
    g.setIndex(idx)
    g.computeVertexNormals()
    g.computeBoundingSphere()
    const o=new T.Mesh(g,material)
    o.name='Kestrel / '+name
    o.receiveShadow=lit
    scene.add(o)
  }
  return {grid,finish}
}

const segments=48
function profile(i,r){
  const side=i>segments*.5+1?1:-1
  if(i===0||i===segments+2)return [side*r,-.36,side*(halfArc+spring+.36)]
  const a=((i-1)/segments-.5)*Math.PI
  return [r*Math.sin(a),spring+r*Math.cos(a),radius*a]
}

function shell(stone,W){
  stone.grid(segments+2,to-from,(i,j)=>{
    const [x,y,arc]=profile(i,radius)
    return [x,y,from+j,1,arc,0,j,arc]
  })
  // Bevelled portals project beyond the raw cut. A narrow recessed reveal
  // separates the arched voussoirs from the outer concrete weather lip.
  const contour=[[radius,0,1],[radius,.62,1],[5.26,.74,1],[5.34,.82,1.04],
    [5.41,.82,.93],[5.435,.786,.46],[5.47,.786,.5],[5.497,.851,1.12],
    [6.08,.851,1.04],[6.21,.746,1.12],[6.24,.67,.94],[6.24,-.42,.72]]
  for(const [z,d] of [[from,-1],[to,1]])for(let k=1;k<contour.length;k++){
    stone.grid(segments+2,1,(i,j)=>{
      const [r,out,c]=contour[k-1+j]
      const [x,y,arc]=profile(i,r)
      return [x,y,z+out*d,c,arc,1,arc,r-radius]
    })
  }
  const edge=[[4.38,-.29,.53],[4.38,.163,.76],[4.41,.195,1.28],
    [4.61,.195,1.08],[4.62,.182,.76],[5.29,.202,.60]]
  for(const side of [-1,1]){
    for(let k=1;k<edge.length;k++){
      stone.grid(57,1,(i,j)=>{
        const [x,y,c]=edge[k-1+j],z=from-1+i
        return [side*x,y,z,c,halfArc+spring-y,2,z-from,x-4.38]
      })
    }
    for(const z of [from-1,to+1]){
      stone.grid(1,1,(i,j)=>[side*(4.38+i*.91),j?.183:-.29,z,.65,10.7,2,z-from,i*.91])
    }
    for(let i=from-1;i<to+1;i+=3){
      const dx=axis(i+3)-axis(i),yaw=Math.atan2(dx,3),len=Math.hypot(dx,3)
      const x=(axis(i)+axis(i+3))*.5
      W.block(x+side*4.80,i+1.5,.80,len+.2,yaw,.20)
      W.block(x+side*5.33,i+1.5,.28,len+.2,yaw,8)
    }
  }
}

const faces=[[0,1,2],[0,2,1],[2,1,0]]
function box(batch,x,y,z,w,h,d,color,angle=0){
  const c=Math.cos(angle),s=Math.sin(angle),size=[w,h,d]
  for(const [u,v,t] of faces)for(const sign of [-1,1]){
    batch.grid(1,1,(i,j)=>{
      const p=[0,0,0]
      p[u]=(i-.5)*size[u];p[v]=(j-.5)*size[v];p[t]=sign*.5*size[t]
      return [x+c*p[0]-s*p[1],y+s*p[0]+c*p[1],z+p[2],color]
    })
  }
}
function equipment(iron,glow){
  const steel=[.094,.11,.128],rubber=[.019,.022,.026]
  const bronze=[.205,.15,.109],galvanised=[.28,.291,.293]
  for(const side of [-1,1]){
    const a=side*.773
    // Recessed armoured conduit and two support tracks run the full bore.
    for(const [angle,r,w,h] of [[a,5.132,.19,.14],[a+.047,5.159,.07,.09],[a-.047,5.159,.07,.09]]){
      for(const f of [-1,1])for(const top of [true,false]){
        iron.grid(55,1,(i,j)=>{
          const shift=top?(j-.5)*w:f*w*.5,dist=r+(top?f*h*.5:(j-.5)*h)
          return [Math.sin(angle)*dist+Math.cos(angle)*shift,
            spring+Math.cos(angle)*dist-Math.sin(angle)*shift,from+i,top?steel:rubber]
        })
      }
    }
    function lamp(batch,z,r,w,h,d,color){
      box(batch,Math.sin(a)*r,spring+Math.cos(a)*r,z,w,h,d,color,-a)
    }
    for(let i=0;i<11;i++){
      const z=from+2.5+i*5
      lamp(iron,z,5.004,.52,.164,1.61,rubber)
      lamp(iron,z,4.917,.463,.049,1.55,galvanised)
      lamp(glow,z,4.878,.365,.046,1.40,[5.8,3.48,1.51])
      for(const dz of [-.63,.63]){
        lamp(iron,z+dz,5.126,.66,.081,.092,galvanised)
        lamp(iron,z+dz,4.882,.414,.078,.032,bronze)
      }
      const block=side*5.158
      box(iron,block,.958,z,.126,.28,.14,rubber)
      box(glow,block,.999,z,.087,.108,.156,side<0?[1.88,.57,.085]:[1.95,1.67,.99])
      box(iron,side*5.153,2.38,z,.101,.216,.061,galvanised)
    }
    for(let i=from;i<to;i+=5){
      for(const y of [2.35,2.421]){
        box(iron,side*5.169,y,i+2.5,.061,.041,5,steel)
      }
      box(iron,side*4.611,.197,i+2.5,.206,.012,.67,rubber)
      for(let k=-4;k<=4;k++)box(iron,side*4.609,.206,i+2.5+.071*k,.19,.012,.027,steel)
    }
    for(const z of [790,825]){
      box(iron,side*5.114,1.57,z,.235,1.30,.762,steel)
      box(iron,side*4.99,1.57,z,.025,1.205,.68,[.42,.04,.018])
      box(iron,side*4.969,1.759,z,.027,.466,.492,rubber)
      box(iron,side*4.958,1.22,z+.24,.04,.208,.036,galvanised)
      box(glow,side*5.105,2.205,z,.188,.041,.412,[1.58,.226,.056])
    }
  }
}

export function concreteTunnel(scene,W,concrete){
  const stone=bundle(scene,'precast lining',liningMaterial(concrete),true)
  const iron=bundle(scene,'cable trays and brackets',new T.MeshStandardMaterial({
    vertexColors:true,metalness:.49,roughness:.52,side:T.DoubleSide
  }))
  const glow=bundle(scene,'sodium lamps and studs',new T.MeshBasicMaterial({
    vertexColors:true,side:T.DoubleSide
  }))
  shell(stone,W)
  equipment(iron,glow)
  stone.finish();iron.finish();glow.finish()
}
