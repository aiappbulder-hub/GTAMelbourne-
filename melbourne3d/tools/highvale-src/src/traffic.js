// Local traffic meshes and wheel hardware adapted from Morax Hub's
// Slipstream and Grizzly. See assets/traffic/CREDITS.txt for attribution.
import * as T from 'three'
import {lowBeamMap,reach,inset,lampSpacing} from './headlights.js'
import {bindHistory} from './probeHistory.js'
import {fleet,loadFleet,wheelGeometry} from './fleet.js'
import {stepRotorHeat} from './rotorHeat.js'
import {bend,outer,mainWidth,avenues,streets,rand} from './atlas.js'

const P=Math.PI,limit=208
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x))
const smooth=t=>t*t*(3-2*t)

function surface(probe,map=null,rim=false){
  const material=new T.MeshStandardMaterial({
    map,roughness:.33,metalness:.32,side:T.DoubleSide,envMapIntensity:.91
  });
  material.customProgramCacheKey=()=>'highvale:traffic:coat';
  material.onBeforeCompile=shader=>{
    bindHistory(shader)
    shader.uniforms.trafficEnv=probe.map
    shader.uniforms.trafficProbe=probe.center
    shader.uniforms.captureOwner=probe.capture
    shader.uniforms.isRim={value:rim?1:0}
    shader.vertexShader=`
      attribute float panel;
      attribute vec4 pigment;
      attribute vec4 lighting;
      attribute float closeRig;
      uniform float captureOwner;
      varying vec3 vBase;
      varying vec3 vFlux;
      varying vec2 vFinish;
      varying float vPaintMap;
      varying float vCoverage;
      varying vec3 finishMask;
      varying float panelHeight;
      `+shader.vertexShader.replace('#include <begin_vertex>',`
        #include <begin_vertex>
        // Surface roughness and metalness are independent for every painted part.
        int k=int(panel+0.5);
        vCoverage=pigment.w;
        if(closeRig>0.&&captureOwner>=0.)vCoverage=closeRig==captureOwner?0.:1.;
        else if(closeRig>0.&&vCoverage<=-1.)vCoverage=0.;
        vBase=pigment.rgb;
        vFinish=vec2(.159,.63);
        vPaintMap=k==12||k==22||k==24?1.:0.;
        finishMask=vec3(k==1||k==12||k==22||k==23||k==24?1.:0.,k==2?1.:0.,k==4?1.:0.);
        panelHeight=position.y;
        vFlux=vec3(0.);
        if(k==2){vBase=vec3(.008,.016,.023);vFinish=vec2(.098,.07);}
        if(k==3){vBase=vec3(.010,.011,.013);vFinish=vec2(.66,0.);}
        if(k==4){vBase=vec3(.61,.614,.608);vFinish=vec2(.088,.965);}
        if(k==5){vBase=vec3(.071,.091,.109);vFlux=vec3(1.88,2.04,2.29)*min(lighting.x,1.);vFinish=vec2(.17,.28);}
        if(k==6||k==11||k==13){
          vBase=vec3(.205,.003,.006);vFinish=vec2(.16,.34);
          float dim=k==13?0.:k==11?.21:.53;
          vFlux=vec3(1.,.009,.003)*(dim*lighting.x+(k==11?.12:3.6)*lighting.y);
        }
        if(k==7||k==8){
          vBase=vec3(.193,.061,.004);
          vFlux=vec3(2.9,.723,.018)*(k==7?max(-lighting.z,0.):max(lighting.z,0.));
        }
        if(k==9){
          vBase=vec3(.054,.048,.045);vFinish=vec2(.46,.54);
          float glow=pow(smoothstep(.20,1.,lighting.w),2.);
          vFlux=vec3(2.45,.32*glow,.027*glow*glow)*glow;
        }
        if(k==12){vBase=vec3(1.);vFinish=vec2(.181,.39);}
        if(k==22){vBase=vec3(1.);vFinish=vec2(.235,.58);}
        if(k==23){vBase=vec3(1.,.51,.002);vFinish=vec2(.22,.43);}
        if(k==24){vBase*=8.75;vFinish=vec2(.235,.58);}
        if(k==14){vBase=vec3(.764,.738,.66);vFinish=vec2(.385,.115);}
        if(k==15){vBase=vec3(.002,.049,.217);vFinish=vec2(.41,.14);}
        if(k==16){vBase=vec3(.68,.7,.72);vFinish=vec2(.35,.21);}
        if(k==17){vBase=vec3(.54,.122,.003);vFlux=vec3(.72,.1,0.)*lighting.x;}
        if(k==18){vBase=vec3(.32,.34,.36);vFinish=vec2(.48,.19);}
        if(k==19){vBase=vec3(.009,.014,.018);vFinish=vec2(.143,.31);}
        // Contact occlusion along rocker panels and undersides.
        if(k!=9&&k!=4)vBase*=mix(.58,1.,smoothstep(.12,.65,position.y));
      `).replace('#include <project_vertex>',`
        #include <project_vertex>
        // Exclude the selected car from its own probe. A full detail car
        // still has a proxy for shadows, mirrors and other cars' reflections.
        if(closeRig>0.&&vCoverage==0.)gl_Position=vec4(2.,2.,2.,1.);
      `);
    shader.fragmentShader=`
      uniform samplerCube trafficEnv;
      uniform vec4 trafficProbe;
      uniform float isRim;
      varying vec3 finishMask;
      varying float panelHeight;
      varying vec3 vBase;
      varying vec3 vFlux;
      varying vec2 vFinish;
      varying float vPaintMap;
      varying float vCoverage;
      `+shader.fragmentShader
        .replace('#include <clipping_planes_fragment>',`
          #include <clipping_planes_fragment>
          if(vCoverage<1.){
            float noise=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
            if((noise<abs(vCoverage))!=(vCoverage>0.))discard;
          }
        `)
        .replace('#include <color_fragment>',`
          #include <color_fragment>
          diffuseColor.rgb = mix(vec3(1.),diffuseColor.rgb,vPaintMap)*vBase;
        `)
        .replace('#include <metalnessmap_fragment>',`
          #include <metalnessmap_fragment>
          metalnessFactor = vFinish.y;
          roughnessFactor = vFinish.x;
          totalEmissiveRadiance += vFlux;
        `).replace('#include <opaque_fragment>',`
          // The same local HDR capture lights every vehicle. While recording
          // the cube, traffic switches back to its ordinary PBR materials.
          float rangeToEye=length(vViewPosition);
          float nearCoat=(1.-smoothstep(45.,181.,rangeToEye))*trafficProbe.w;
          float polished=dot(finishMask,vec3(1.));
          vec3 eye=normalize(vViewPosition);
          vec3 ray=inverseTransformDirection(reflect(-eye,normal),viewMatrix);
          vec3 offset=cameraPosition-vViewPosition*mat3(viewMatrix)-trafficProbe.xyz;
          float spread=length(offset);
          vec3 lookup=normalize(ray+offset/(35.+spread*1.6));
          float footprint=max(length(dFdx(lookup)),length(dFdy(lookup)))*305.;
          if(nearCoat>.001&&polished>.5){
            float grazing=1.-clamp(dot(eye,normal),0.,1.);
            float mip=clamp(.5*log2(6.25+footprint*footprint),1.32,4.4)+.009*min(spread,80.);
            vec3 image=probeRadiance(trafficEnv,lookup,mip);
            image/=1.+dot(image,vec3(.213,.715,.072))*(.214-.121*finishMask.b);
            vec3 response;
            if(finishMask.r>.5){
              vec3 broad=probeRadiance(trafficEnv,ray,max(4.15,mip));
              broad/=1.+.28*dot(broad,vec3(.213,.715,.072));
              float skyward=smoothstep(-.21,.37,ray.y);
              vec3 color=totalDiffuse+reflectedLight.directSpecular+
                 reflectedLight.indirectSpecular*mix(.32,.51,skyward);
              color+=broad*diffuseColor.rgb*mix(.91,1.33,skyward);
              float fresnel=.071+.835*pow(grazing,4.15);
              response=mix(color,image,fresnel)*mix(.5,1.,smoothstep(.01,.44,panelHeight));
            }else if(finishMask.g>.5){
              response=mix(outgoingLight*.24,image*vec3(.86,.95,1.),.085+.79*pow(grazing,4.));
            }else{
              float reflectivity=mix(.61,.91,isRim)+.07*pow(grazing,2.5);
              response=mix(outgoingLight*.66,image*vec3(.94,.96,.98),reflectivity)
                       +reflectedLight.directSpecular*.76;
            }
            outgoingLight=mix(outgoingLight,response,nearCoat);
          }
          #include <opaque_fragment>
        `)
  }
  return material
}
function batch(scene,geometry,material,max,name){
  const mesh=new T.InstancedMesh(geometry,material,max);
  mesh.name=name;
  const pigment=new T.InstancedBufferAttribute(new Float32Array(4*max),4);
  const lighting=new T.InstancedBufferAttribute(new Float32Array(4*max),4);
  const closeRig=new T.InstancedBufferAttribute(new Float32Array(max),1);
  geometry.setAttribute('pigment',pigment);
  geometry.setAttribute('lighting',lighting);
  geometry.setAttribute('closeRig',closeRig);
  const streams=[mesh.instanceMatrix,pigment,lighting,closeRig]
  for(const attr of streams)attr.setUsage(T.DynamicDrawUsage);
  mesh.frustumCulled=true;
  mesh.count=0;
  mesh.receiveShadow=true;
  mesh.castShadow=name.endsWith("near");
  scene.add(mesh);
  return {mesh, begin(){mesh.count=0},add(matrix,c,lights,coverage=1,detail=null){
    const i=mesh.count++;
    mesh.setMatrixAt(i,matrix);
    closeRig.setX(i,detail?detail.root.id:0)
    pigment.setXYZW(i,c.paint.r,c.paint.g,c.paint.b,detail?-detail.coverage.value:coverage);
    lighting.setXYZW(i,lights,c.brake,c.blink,c.heat);
  },finish(){


    mesh.visible=!!mesh.count;
    if(mesh.count>0){
      // Explicit bounds for each moving batch, including the cube probe's views.
      mesh.computeBoundingSphere()
      for(const attr of streams){
        attr.clearUpdateRanges()
        attr.addUpdateRange(0,mesh.count*attr.itemSize)
        attr.needsUpdate=true
      }
    }
  }};
}
function contactShadow(scene){
  const geometry=new T.PlaneGeometry(1,1);geometry.rotateX(-P*.5);
  const n=64,bytes=new Uint8Array(n*n*4);
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    const u=(x+.5)*2/n-1,v=(y+.5)*2/n-1;
    const dist=(Math.abs(u)**4+Math.abs(v)**4)**.25;
    const i=(y*n+x)*4;
    bytes[i]=bytes[i+1]=bytes[i+2]=255;
    bytes[i+3]=Math.round(221*smooth(clamp((1-dist)/.474,0,1)));
  }
  const map=new T.DataTexture(bytes,n,n,T.RGBAFormat);
  map.magFilter=map.minFilter=T.LinearFilter;
  map.needsUpdate=true;
  const mesh=new T.InstancedMesh(geometry,new T.MeshBasicMaterial({
    map,color:0x100f13,transparent:true,opacity:.9,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2
  }),limit);
  mesh.name='Traffic / contact';
  mesh.count=0;
  mesh.frustumCulled=false;
  scene.add(mesh);return mesh;
}
// Use the same low-beam profile as the player with one instanced draw.
function spillLight(scene){
  const geometry=new T.PlaneGeometry(1,1);geometry.rotateX(-P*.5)
  const map=lowBeamMap()
  const mesh=new T.InstancedMesh(geometry,new T.MeshBasicMaterial({
    map,transparent:true,blending:T.AdditiveBlending,depthWrite:false,
    polygonOffset:true,polygonOffsetFactor:-1
  }),limit*2);
  mesh.name='Traffic / lights';
  mesh.frustumCulled=false;mesh.count=0
  mesh.setColorAt(0,new T.Color())
  scene.add(mesh)
  return mesh
}


// A closed loop is represented by arc length. The offset to the driver's
// left is computed before rounding each corner. No camera-relative spawning.
function loop(left,right,top,bottom,lane,reverse){
  const sign=reverse?-1:1
  const x1=z=>left(z)-sign*lane(z),x2=z=>right(z)+sign*Math.min(2,lane(z))
  const z1=top-2.1*sign,z2=bottom+2.1*sign
  const radius=reverse?5.7:9.2
  const pts=[],turns=[]
  function add(x,z){pts.push({x,z})}
  function corner(x,z,sx,sz){
    const horizontalFirst=sx*sz===-1
    const along=(sx===1?x1:x2)(z+sz*radius)
    const ax=horizontalFirst?x+sx*radius:along,az=horizontalFirst?z:z+sz*radius
    const bx=horizontalFirst?along:x+sx*radius,bz=horizontalFirst?z+sz*radius:z
    for(let i=0;i<=12;i++){
      const t=i/12,e=1-t
      if(i===6)turns.push(pts.length)
      add(ax*e*e+2*t*e*x+t*t*bx,az*e*e+2*t*e*z+t*t*bz)
    }
  }
  const n=Math.ceil((z2-z1-2*radius)/4)
  // Top left: arrive from +Z, leave towards +X.
  corner(x1(z1),z1,1,1)
  corner(x2(z1),z1,-1,1)
  for(let i=1;i<n;i++){
    const z=z1+radius+i*(z2-z1-2*radius)/n
    add(x2(z),z)
  }
  corner(x2(z2),z2,-1,-1)
  corner(x1(z2),z2,1,-1)
  for(let i=1;i<n;i++){
    const z=z2-radius-i*(z2-z1-2*radius)/n
    add(x1(z),z)
  }
  if(reverse){for(let k=0;k<turns.length;k++)turns[k]=pts.length-1-turns[k];pts.reverse()}
  pts.push({...pts[0]})
  let length=0
  pts[0].s=0
  for(let i=1;i<pts.length;i++){
    length+=Math.hypot(pts[i].x-pts[i-1].x,pts[i].z-pts[i-1].z)
    pts[i].s=length
  }
  const marks=turns.map(i=>pts[i].s)
  function sample(s,out){
    if(s<0)s+=length
    if(s>=length)s-=length
    let lo=0,hi=pts.length-1
    while(lo+1<hi){
      const m=(lo+hi)>>1
      if(pts[m].s<=s)lo=m;else hi=m
    }
    const a=pts[lo],b=pts[hi],t=(s-a.s)/(b.s-a.s)
    out.x=a.x+t*(b.x-a.x);out.z=a.z+t*(b.z-a.z)
  }
  const fore={},aft={}
  function pose(c){
    sample(c.s,c)
    sample(c.s+1.23,fore);sample(c.s-1.23,aft)
    c.yaw=Math.atan2(aft.x-fore.x,aft.z-fore.z)
    c.sin=Math.sin(c.yaw);c.cos=Math.cos(c.yaw)
    c.steer=clamp(Math.sin(Math.atan2(c.x-fore.x,c.z-fore.z)-c.yaw)*3.8,-.48,.48)
    c.turn=Infinity
    for(const s of marks){
      const d=s-c.s
      c.turn=Math.min(c.turn,d< -6?d+length:d)
    }
  }
  return {length,pose,reverse}
}

export function commuterFleet(world){
  const rng=rand(872314),parked=[],active=[]
  function auto(type,color){
    return {type,name:fleet[type].label,paint:new T.Color(color??fleet[type].paint),hailed:false,speed:0,blink:0,brake:0,heat:0,roll:0,steer:0}
  }
  function park(x,z,yaw,type,color,lot=false){
    const c=Math.cos(yaw),s=Math.sin(yaw)
    const r=fleet[type].w*.5,end=fleet[type].l*.5-r
    for(const k of [-end,0,end]){
      if(world.blocked(x+s*k,z+c*k,r)||overlaps(parked,x+s*k,z+c*k,r))return
    }
    // A parked vehicle can be shoved away. Its collider must travel with the body.
    parked.push({...auto(type,color),x,z,yaw,sin:s,cos:c,lot,parked:true})
  }
  // The green 911 occupies the departure bay. Every other model has a
  // physical stall with its nose towards the aisle. Leave the sign bay clear.
  park(13.45,1108.92,0,6,fleet[6].paint,true)
  for(const [i,type] of [4,5,20,13,14,11,12,9,19,10,21,22,0,1,2].entries()){
    const x=21.4+(i+(i>=12?1:0))*3.38
    park(x,1108.92,0,type,fleet[type].paint,true)
  }
  for(const [i,type] of [23,8,15,16,17,18,3].entries()){
    park(29.1+i*3.38,type===3?1093.14:1093.62,P,type,fleet[type].paint,true)
  }
  const parkedTypes=[0,1,2,6,8,10,11,12,15,16,17,18,19,21,22]
  const choose=()=>parkedTypes[Math.floor(rng()*parkedTypes.length)]
  // Consume the former palette draw so parked positions and routes stay stable.
  function stockPaint(type){rng();return fleet[type].paint}
  function parkedCar(x,z,yaw){
    const type=choose()
    park(x,z,yaw,type,stockPaint(type))
  }
  for(const x of avenues){
    if(!x)continue
    for(const z of streets.slice(0,-1)){
      if(rng()>.49)continue
      const side=rng()<.5?-1:1
      const streetX=x+side*4.08
      const start=z+23+56*rng()
      parkedCar(streetX,start,side<0?0:P)
      if(rng()<.32)parkedCar(streetX,start+6.65,side<0?0:P)
    }
  }
  for(const z of [-976,-592]){
    for(const x of avenues.slice(0,-1)){
      const side=rng()<.5?-1:1
      parkedCar(x+30+rng()*60,z+side*7.46,side<0?-P*.5:P*.5)
    }
  }
  function line(path,count,speed){
    const list=[]
    for(let j=0;j<count;j++){
      const type=(active.length*11+19)%fleet.length
      const c=auto(type,active.length<fleet.length||type===6?fleet[type].paint:stockPaint(type))
      c.path=path;c.id=active.length
      c.s=(j+.11+.75*rng())*path.length/count
      c.speed=c.cruise=speed*(.91+.15*rng())
      path.pose(c)
      list.push(c);active.push(c)
    }
    for(let j=0;j<count;j++)list[j].next=list[(j+1)%count]
  }
  for(const reverse of [false,true]){
    line(loop(bend,z=>outer(z,1),-1360,1520,z=>2.14+.16*(mainWidth(z)-5.35),reverse),19,17.8)
    for(const side of [-1,1]){
      const left=side<0?-360:120,right=side<0?-120:360
      // Parked cars sit 4.08 m off centre. Leave space for two wide bodies
      // on the kerb side and for the opposing lane through the turn.
      line(loop(()=>left,()=>right,-1232,-464,()=>1.53,reverse),10,10.3)
    }
  }
  const all=[...parked,...active],loose=new Set(),target={}
  // Claimed traffic cars are unlinked from their route so the next car
  // in the queue never waits for a ghost or divides by a zero headway.
  function take(v){
    if(!all.includes(v))return false
    if(v.path)for(const c of active)if(c.next===v)c.next=v.next
    for(const list of [all,active,parked]){
      const index=list.indexOf(v)
      if(index>=0)list.splice(index,1)
    }
    loose.delete(v)
    v.hailed=false
    return true
  }
  function leave({x,z,yaw,type,paint,nitro,rotors}){
    const v={...auto(type,paint),x,z,yaw,sin:Math.sin(yaw),cos:Math.cos(yaw),nitro,rotors,parked:true}
    all.push(v);parked.push(v);loose.add(v)
    return v
  }
  function closest(list,x,z,range,eligible){
    let best=null,d2=range*range
    for(const v of list){
      const dist=(v.x-x)**2+(v.z-z)**2
      if(dist<=d2&&!v.kick&&eligible(v)){best=v;d2=dist}
    }
    return best
  }
  function hail(x,z){
    // Prefer a car that can reach the pedestrian over one already departing.
    const approaching=v=>v.hailed||(x-v.x)*v.sin+(z-v.z)*v.cos<=0
    const v=closest(active,x,z,4.05,()=>true)??closest(active,x,z,95,approaching)??closest(active,x,z,95,()=>true)
    if(v){
      v.hailed=true;v.until=time+25
      const along=-(x-v.x)*v.sin-(z-v.z)*v.cos
      v.stop=v.s+Math.max(0,along-1.8)
    }
    return v
  }
  function near(x,z){
    return closest(all,x,z,4.05,v=>v.parked||v.speed<.32)
  }
  function overlaps(list,x,z,r,skip=null){
    for(const c of list){
      if(c===skip)continue
      const dx=x-c.x,dz=z-c.z
      if(Math.abs(dx)>4+r||Math.abs(dz)>4+r)continue
      const spec=fleet[c.type]
      const a=Math.max(0,Math.abs(c.cos*dx-c.sin*dz)-spec.w*.5)
      const b=Math.max(0,Math.abs(c.sin*dx+c.cos*dz)-spec.l*.5)
      if(a*a+b*b<=r*r)return true
    }
    return false
  }
  function blocked(x,z,r=.35){return overlaps(all,x,z,r)}
  // Match the player's three collision circles, including the rear swing
  // of a long vehicle whose nose has already passed the player.
  function touches(x,z,s,t,spec,p,r,end,sx,sz){
    for(let i=-1;i<=1;i++){
      const dx=p.x+i*end*sx-x,dz=p.z+i*end*sz-z
      const a=Math.max(0,Math.abs(t*dx-s*dz)-spec.w*.5)
      const b=Math.max(0,Math.abs(s*dx+t*dz)-spec.l*.5)
      if(a*a+b*b<=r*r)return true
    }
    return false
  }
  function move(c,dx,dz,dyaw,player){
    const yaw=c.yaw+dyaw,s=Math.sin(yaw),t=Math.cos(yaw),spec=fleet[c.type]
    const r=spec.w*.5,length=spec.l*.5-r
    for(let i=-1;i<=1;i++){
      const x=c.x+dx+i*length*s,z=c.z+dz+i*length*t
      if(world.blocked(x,z,r)||overlaps(all,x,z,r,c))return false
    }
    if(player&&Math.abs(c.x-player.x)<8&&Math.abs(c.z-player.z)<8){
      const radius=(player.width||2.056)*.5,end=(player.length||5.156)*.5-radius
      if(touches(c.x+dx,c.z+dz,s,t,spec,player,radius,end,Math.sin(player.yaw),Math.cos(player.yaw)))return false
    }
    c.x+=dx;c.z+=dz;c.yaw=yaw;c.sin=s;c.cos=t
    c.roll+=(s*dx+t*dz)/spec.r
    return true
  }
  function impact(x,z,yaw,vx,vz,halfW=1.028,end=1.55){
    const offsets=[-end,0,end]
    const s=Math.sin(yaw),t=Math.cos(yaw)
    let result=null
    for(const c of all){
      if(Math.abs(c.x-x)>8||Math.abs(c.z-z)>8)continue
      const spec=fleet[c.type],w=spec.w*.5,l=spec.l*.5
      let depth=0,nx=0,nz=0
      // Use exactly the three bumper circles from the controller. Project
      // the deepest contact onto the nearest face of the oriented NPC box.
      for(const k of offsets){
        const dx=x+s*k-c.x,dz=z+t*k-c.z
        const u=dx*c.cos-dz*c.sin,v=dx*c.sin+dz*c.cos
        let a=clamp(u,-w,w)-u,b=clamp(v,-l,l)-v
        const d=Math.hypot(a,b)
        if(d>halfW||halfW+.012-d<=depth)continue
        depth=halfW+.012-d
        if(d>.00001){a/=d;b/=d}
        else if(w-Math.abs(u)<l-Math.abs(v)){a=u<0?1:-1;depth+=w-Math.abs(u)}
        else {b=v<0?1:-1;depth+=l-Math.abs(v)}
        nx=a*c.cos+b*c.sin;nz=b*c.cos-a*c.sin
      }
      if(!depth)continue
      if(!c.kick){
        const speed=c.speed||0
        c.hailed=false
        c.kick={vx:-speed*c.sin,vz:-speed*c.cos,spin:0,lean:0,hop:0,age:1,delay:0}
        loose.add(c)
      }
      const k=c.kick,speed=Math.max(0,(vx-k.vx)*nx+(vz-k.vz)*nz)
      const impulse=k.age<.16?0:Math.min(37,speed*.89)
      const cross=(c.x-x)*nz-(c.z-z)*nx
      const side=Math.abs(cross)<.09?((c.id||0)%2?1:-1):Math.sign(cross)
      if(impulse>.05){
        // Off-centre contacts introduce angular momentum. Even a direct
        // hit loses traction and deflects slightly rather than rail-locking.
        const slip=side*clamp(impulse*.35-.3,0,9)
        k.vx+=nx*impulse+nz*slip;k.vz+=nz*impulse-nx*slip
        const limit=Math.max(1,Math.hypot(k.vx,k.vz)/32)
        k.vx/=limit;k.vz/=limit
        k.spin=clamp(impulse*(cross*.064+side*.049),-3.12,3.12)
        k.hop=Math.min(.34,impulse*.014)
        k.lean=side*Math.min(.18,impulse*.008)
        k.age=0
      }
      k.delay=1.1;c.speed=0;c.brake=1;c.blink=0;c.steer=0
      if(!move(c,nx*depth,nz*depth,0)){
        // Slide along obstructions rather than shoving a vehicle into a wall.
        const slide=side*Math.min(.35,depth)
        if(!move(c,nz*slide,-nx*slide,0))move(c,-nz*slide,nx*slide,0)
      }
      if(!result||impulse>result.impulse)result={nx,nz,speed,impulse}
    }
    return result
  }
  function slide(c,dt,player){
    const k=c.kick
    k.age+=dt;k.delay-=dt
    if(k.delay>0){
      const dx=k.vx*dt,dz=k.vz*dt,dyaw=k.spin*dt
      if(!move(c,dx,dz,dyaw,player)){
        if(!move(c,dx,0,0,player))k.vx*=-.19
        if(!move(c,0,dz,0,player))k.vz*=-.19
        k.spin*=-.23
      }
      const friction=Math.exp(-2.53*dt)
      k.vx*=friction;k.vz*=friction;k.spin*=friction
      return
    }
    if(c.parked){c.kick=null;c.brake=0;return}
    // Aim at a point slightly ahead of the old lane position. Advance the
    // route clock smoothly, then hand back only at an exact pose match.
    const old=c.s
    target.s=(old+3.4*dt)%c.path.length
    c.path.pose(target)
    const dx=target.x-c.x,dz=target.z-c.z,da=target.yaw-c.yaw
    const yaw=Math.atan2(Math.sin(da),Math.cos(da))
    const f=Math.min(1,6.6*dt/Math.max(.0001,Math.hypot(dx,dz)))
    if(!move(c,dx*f,dz*f,clamp(yaw,-1.5*dt,1.5*dt),player))return
    c.s=target.s
    if(f===1&&Math.abs(yaw)<=1.5*dt){
      c.speed=3.4;c.kick=null;loose.delete(c);c.path.pose(c)
    }
  }
  function forecast(c,dt){
    target.s=(c.s+(c.speed+2.68*dt)*dt)%c.path.length
    c.path.pose(target)
    return target
  }
  function step(dt,pos,player,rain=0){
    // When driving, the active position is the BMW centre, not a second pedestrian.
    const people=player&&pos&&pos.x===player.x&&pos.z===player.z?[player]:[player,pos]
    const sx=Math.sin(player?.yaw||0),sz=Math.cos(player?.yaw||0)
    for(const c of loose){
      if(c.rotors)stepRotorHeat(c,dt,c.speed,rain)
      for(let remaining=dt;c.kick&&remaining>0;remaining-=.016)slide(c,Math.min(.016,remaining),player)
    }
    for(const c of active){
      if(c.kick)continue
      const city=Math.abs(c.x)<515&&c.z< -310
      const next=c.next,headway=next===c?c.path.length:(next.s-c.s+c.path.length)%c.path.length
      const gap=(fleet[c.type].l+fleet[next.type].l)*.5+.56
      const speedLimit=city?10.35:c.cruise
      const turning=Math.sqrt(30+Math.max(0,c.turn-9)*7.9)
      let wanted=Math.min(speedLimit,turning,Math.sqrt(next.speed**2+Math.max(0,headway-gap-1.5)*7.5))
      if(headway<gap+1.5)wanted=0
      // The speed filter alone cannot stop an oncoming car in one tick.
      // Bound this tick's travel by the free space, including a stopped queue.
      let clearance=Math.max(0,headway-gap)
      const spec=fleet[c.type]
      let projected=null
      for(const obstacle of loose){
        const dx=obstacle.x-c.x,dz=obstacle.z-c.z
        if(Math.abs(dx)>41||Math.abs(dz)>41)continue
        const other=fleet[obstacle.type]
        const sin=Math.abs(c.cos*obstacle.sin-c.sin*obstacle.cos)
        const cos=Math.abs(c.cos*obstacle.cos+c.sin*obstacle.sin)
        const width=(spec.w+other.w*cos+other.l*sin)*.5+.08
        const ahead=-c.sin*dx-c.cos*dz
        if(Math.abs(dx)<10&&Math.abs(dz)<10){
          const p=projected??=forecast(c,dt)
          if(touches(p.x,p.z,p.sin,p.cos,spec,obstacle,other.w*.5,(other.l-other.w)*.5,obstacle.sin,obstacle.cos)){
            clearance=wanted=0
            break
          }
        }
        if(ahead<=0||Math.abs(c.cos*dx-c.sin*dz)>width)continue
        clearance=Math.min(clearance,Math.max(0,ahead-(spec.l+other.l*cos+other.w*sin)*.5-.52))
        wanted=Math.min(wanted,Math.sqrt(clearance*12))
      }
      for(const p of people){
        if(!p)continue
        const dx=p.x-c.x,dz=p.z-c.z
        if(Math.abs(dx)>49||Math.abs(dz)>49)continue
        if(Math.abs(dx)<10&&Math.abs(dz)<10){
          const q=projected??=forecast(c,dt)
          const r=p===player?(p.width||2.06)*.5:.307
          const end=p===player?(p.length||5)*.5-r:0
          if(touches(q.x,q.z,q.sin,q.cos,spec,p,r,end,sx,sz)){
            clearance=wanted=0
            break
          }
        }
        const ahead=-c.sin*dx-c.cos*dz,lateral=Math.abs(c.cos*dx-c.sin*dz)
        const width=p===player?(fleet[c.type].w+(p.width||2.06))*.5+.1+((p.length||5)-(p.width||2.06))*.5*Math.abs(c.cos*sx-c.sin*sz):1.39
        if(ahead<=0||lateral>width)continue
        const free=Math.max(0,ahead-(p===player?(fleet[c.type].l+(p.length||5))*.5+1.4:fleet[c.type].l*.5+1.62))
        clearance=Math.min(clearance,free)
        wanted=Math.min(wanted,Math.sqrt(free*11.3))
      }
      if(c.hailed){
        c.hailed=time<c.until
        if(c.hailed){
          const remaining=Math.max(0,c.stop-c.s)
          wanted=Math.min(wanted,Math.sqrt(remaining*16))
          clearance=Math.min(clearance,remaining)
        }
      }
      const filtered=c.speed+clamp(wanted-c.speed,-9*dt,2.68*dt)
      const nextSpeed=dt>0?Math.min(filtered,clearance/dt):filtered
      const decel=wanted<c.speed-.8||nextSpeed<filtered
      const delta=nextSpeed*dt
      c.brake+=(+(decel||nextSpeed<.1)-c.brake)*(1-Math.exp(-dt*11))
      c.blink=c.turn<24&&(c.s*.04+time)% .77<.35?(c.path.reverse?-1:1):0
      c.speed=nextSpeed
      if(c.hailed&&c.s+delta>=c.path.length)c.stop-=c.path.length
      c.s=(c.s+delta)%c.path.length
      c.roll-=delta/fleet[c.type].r
      c.path.pose(c)
    }
    time+=dt
  }
  let time=0
  return {step,blocked,impact,all,hail,near,take,park:leave,fleet}
}


export async function createTraffic(scene,world){
  const [data,{closeCars}]=await Promise.all([loadFleet(),import('./closeCars.js')])
  const fleetState=commuterFleet(world)
  const probe={map:{value:null},center:{value:new T.Vector4(0,0,0,0)},capture:{value:-1}}
  function setReflection(texture,pos){
    probe.map.value=texture
    probe.center.value.set(pos.x,pos.y,pos.z,texture?1:0)
  }
  const material=surface(probe),chrome=surface(probe,null,true),batches=[]
  function add(g,count,name,mat=material){
    const b=batch(scene,g,mat,count,'Traffic / '+name)
    batches.push(b);return b
  }
  const bodies=data.map(({near,mid,far,texture},i)=>{
    const id=fleet[i].name
    const finish=texture?surface(probe,texture):material
    return {a:add(near,limit,id+' near',finish),
      b:mid&&add(mid,limit,id+' mid',finish),c:add(far,limit,id+' far')}
  })
  const slope=new T.Euler()
  const rims=[add(wheelGeometry(false),limit*4,'Rims near',chrome),add(wheelGeometry(true),limit*4,'Rims mid',chrome),add(wheelGeometry(2),limit*4,'Rims far',chrome)]
  const shadow=contactShadow(scene),lights=spillLight(scene)
  const m=new T.Matrix4(),local=new T.Matrix4(),rotation=new T.Matrix4(),root=new T.Matrix4(),tint=new T.Color()
  let detail
  function connect(showroom){detail=closeCars(scene,showroom,probe.capture)}
  function update(dt,pos,car,night=0,camera=pos,level=1,walker=false,rain=0,eye=null){
    fleetState.step(dt,pos,car,rain)
    detail?.plan(fleetState.all,camera,walker,pos,eye)
    for(const b of batches)b.begin()
    shadow.count=lights.count=0
    for(const v of fleetState.all){
      const dist2=Math.min((v.x-pos.x)**2+(v.z-pos.z)**2,(v.x-camera.x)**2+(v.z-camera.z)**2)
      if(dist2>=744**2)continue
      const distance=Math.sqrt(dist2)
      // Keep the detailed car and its complementary body and wheel mask
      // together up to the end of the 100–125 m transition.
      const near=1-smooth(clamp((distance-125)/25,0,1))
      const body=1-smooth(clamp((distance-155)/45,0,1))
      const spec=fleet[v.type]
      const terrain=(v.kick||v.parked)&&world.floor?world.floor:world.height
      const y=terrain(v.x,v.z)+(v.lot?-.001:.002)
      const front=terrain(v.x+v.sin*spec.z[0],v.z+v.cos*spec.z[0])
      const rear=terrain(v.x+v.sin*spec.z[1],v.z+v.cos*spec.z[1])
      const right=terrain(v.x+v.cos,v.z-v.sin),left=terrain(v.x-v.cos,v.z+v.sin)
      slope.set(Math.atan2(front-rear,spec.wb),v.yaw,Math.atan2(right-left,2),'YXZ')
      root.makeRotationFromEuler(slope).setPosition(v.x,y,v.z)
      const light=v.parked?0:night
      if(body>0){
        const radius=Math.sqrt(body)
        local.makeScale(spec.w*1.44*radius,1,spec.l*1.24*radius).setPosition(0,.012,0)
        shadow.setMatrixAt(shadow.count++,m.multiplyMatrices(root,local))
      }
      if(light>.025&&distance<114){
        const strength=Math.sqrt(light)*(1-smooth(clamp((distance-78)/36,0,1)))
        local.makeScale(6*lampSpacing(spec)/.68,1,reach).setPosition(0,.019,-spec.l*.5+inset-reach*.5)
        lights.setMatrixAt(lights.count,m.multiplyMatrices(root,local))
        lights.setColorAt(lights.count++,tint.setRGB(.152*strength,.17*strength,.21*strength))
      }
      if(v.kick){
        const {age,lean,hop}=v.kick
        const bank=lean*Math.sin(age*10.8)*Math.exp(-4.1*age)
        const rise=hop*Math.sin(Math.min(1,age/.39)*P)
        root.multiply(rotation.makeRotationZ(bank))
        root.elements[13]+=rise+Math.abs(bank)*spec.w*.5
      }
      const close=near>0?detail?.place(v,root,light):null
      const coverage=body>0?-body:1-smooth(clamp((distance-520)/224,0,1))
      if(body<1){
        bodies[v.type].c.add(root,v,light,coverage)
      }

      const mid=near>0?-near:body
      const {a,b}=bodies[v.type]
      if(body>0&&(!b||near>0))a.add(root,v,light,b?near:body,close)
      if(body>0&&b&&near<1)b.add(root,v,light,mid)
      for(let axle=0;axle<2;axle++)for(const side of [-1,1]){
        local.makeRotationY((side<0?P:0)+(axle?0:v.steer))
        const radius=spec.radius[axle]
        local.multiply(rotation.makeRotationX(side*v.roll*spec.r/radius)).scale(tintScale.setScalar(radius))
        local.setPosition(side*spec.track[axle],radius,spec.z[axle])
        m.multiplyMatrices(root,local)
        if(near>0)rims[0].add(m,v,light,near,close)
        if(body>0&&near<1)rims[1].add(m,v,light,mid)
        if(body<1)rims[2].add(m,v,light,coverage)
      }
    }
    for(const b of batches)b.finish()
    for(const m of [shadow,lights]){
      m.visible=m.count>0
      if(!m.visible)continue
      m.instanceMatrix.needsUpdate=true
      if(m.instanceColor)m.instanceColor.needsUpdate=true
    }
  }
  const tintScale=new T.Vector3()
  return {update,setReflection,connect,get detail(){return detail},...fleetState}
}

