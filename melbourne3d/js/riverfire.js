// A wholly fictional free-roam airshow effect. No gameplay damage, no new textures except a tiny glow,
// no physics objects or dynamic lights. Pooled effects scale down on mobile and stop when idle.
import * as THREE from 'three/webgpu';
import { QUALITY, POTATO } from './quality.js';
import { waterAt } from './waterways.js';
import { sharedAudioContext } from './audio-context.js';

export function createRiverfireFx(scene, cm) {
  const N = POTATO ? 28 : QUALITY === 'low' ? 48 : 80, items = [], shards = [], M = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3(), c = new THREE.Color();
  const glow = document.createElement('canvas'); glow.width=glow.height=64;
  const fg=glow.getContext('2d'), fgrad=fg.createRadialGradient(32,32,0,32,32,32);
  fgrad.addColorStop(0,'rgba(255,230,92,.94)'); fgrad.addColorStop(.24,'rgba(255,170,30,.88)'); fgrad.addColorStop(.55,'rgba(245,69,3,.55)'); fgrad.addColorStop(1,'rgba(230,25,0,0)'); fg.fillStyle=fgrad;fg.fillRect(0,0,64,64);
  const fireTex=new THREE.CanvasTexture(glow);fireTex.colorSpace=THREE.SRGBColorSpace;
  const face=new THREE.Matrix4(), up=new THREE.Vector3(0,1,0), eye=new THREE.Vector3(), euler=new THREE.Euler();
  const flame = new THREE.InstancedMesh(new THREE.PlaneGeometry(2,2), new THREE.MeshBasicNodeMaterial({ map:fireTex, color:0xffa85a, transparent: true, opacity: .77, depthWrite: false, blending: THREE.NormalBlending, toneMapped: false, side:THREE.DoubleSide }), N);
  flame.name = 'RiverfireFlame'; flame.frustumCulled = false; flame.count = 0; scene.add(flame);
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 32;
  const ctx = canvas.getContext('2d'), grad = ctx.createRadialGradient(16,16,0,16,16,16); grad.addColorStop(0,'rgba(255,164,55,.45)'); grad.addColorStop(1,'rgba(255,82,0,0)'); ctx.fillStyle = grad; ctx.fillRect(0,0,32,32);
  const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace;
  const reflection = new THREE.InstancedMesh(new THREE.PlaneGeometry(2,2).rotateX(-Math.PI/2), new THREE.MeshBasicNodeMaterial({ map: tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }), N);
  reflection.name = 'RiverfireWaterGlow'; reflection.count = 0; reflection.frustumCulled = false; scene.add(reflection);
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute([-.5,-.5,0,.5,-.35,0,-.1,.65,0],3)); geo.computeVertexNormals();
  const glass = new THREE.InstancedMesh(geo, new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, color: 0xd9eaff, transparent: true, opacity: .8, depthWrite: false }), 36);
  glass.name = 'RiverfireGlass'; glass.count = 0; glass.frustumCulled = false; scene.add(glass);
  const pane = new THREE.Mesh(new THREE.PlaneGeometry(3.3,2), new THREE.MeshBasicNodeMaterial({ color: 0x111b23, side: THREE.DoubleSide, transparent: true, opacity: .94, depthWrite: false })); pane.name = 'RiverfireBrokenWindow'; pane.visible = false; scene.add(pane);
  let active = false, emit = 0, cooldown = 0, paneLife = 0, audio = null, broken = 0;
  const play = (enabled) => {
    if (!audio && enabled) {
      const ac = sharedAudioContext(); if (!ac) return;
      const noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate), d = noise.getChannelData(0); for (let i=0;i<d.length;i++) d[i]=Math.random()*2-1;
      const src = ac.createBufferSource(), filter = ac.createBiquadFilter(), gain = ac.createGain(); src.buffer=noise; src.loop=true; filter.type='lowpass'; filter.frequency.value=450; gain.gain.value=0; src.connect(filter).connect(gain).connect(ac.destination); src.start(); audio={ac,gain};
    }
    if (audio) audio.gain.gain.setTargetAtTime(enabled ? .11 : 0, audio.ac.currentTime, .09);
  };
  // Temporary dark pane and glass-like confetti on a nearby *in-game* facade. Strictly decoration.
  function sparkle(p) {
    let best = null;
    for (const b of cm.nearColliders(p.x,p.z,150)) {
      const poly = b.polygon?.outer; if (!poly || b.maxY-b.minY<9) continue;
      for (let i=0;i<poly.length;i++) {
        const a=poly[i], z=poly[(i+1)%poly.length], dx=z.x-a.x, dz=z.z-a.z, len=Math.hypot(dx,dz); if(len<5) continue;
        const t=Math.max(.15,Math.min(.85,((p.x-a.x)*dx+(p.z-a.z)*dz)/(len*len))), x=a.x+t*dx, zz=a.z+t*dz, dist=Math.hypot(x-p.x,zz-p.z);
        if(dist>120 || (best && dist>=best.dist)) continue;
        const sign=((p.x-x)*dz-(p.z-zz)*dx)>=0?1:-1;
        best={x,z:zz,y:Math.max(b.minY+6,Math.min(b.maxY-2,p.y)),nx:sign*dz/len,nz:-sign*dx/len,dist};
      }
    }
    if(!best) return;
    const b=best; pane.position.set(b.x+b.nx*.16,b.y,b.z+b.nz*.16); pane.rotation.y=Math.atan2(b.nx,b.nz); pane.visible=true; paneLife=4; broken++;
    shards.length=0;
    for(let i=0;i<36;i++) shards.push({x:pane.position.x+(Math.random()-.5)*2.8*b.nz,y:b.y+(Math.random()-.5)*1.8,z:pane.position.z-(Math.random()-.5)*2.8*b.nx,vx:b.nx*(2+Math.random()*4)+(Math.random()-.5)*3,vz:b.nz*(2+Math.random()*4)+(Math.random()-.5)*3,vy:Math.random()*3,t:1+Math.random()*.6,spin:Math.random()*6});
  }
  function update(dt,p,burning,cam) {
    if (burning!==active) { active=burning; play(active); }
    if (!active && !items.length && !shards.length && paneLife<=0) return;
    cooldown=Math.max(0,cooldown-dt); paneLife=Math.max(0,paneLife-dt); pane.visible=paneLife>0;
    if(active) {
      emit+=dt;
      while(emit>=.035) { emit-=.035; if(items.length>=N)items.shift(); const x=p.x-Math.sin(p.heading)*6,z=p.z-Math.cos(p.heading)*6; items.push({x,y:p.y+1.45,z,wy:waterAt(x,z),t:0,life:1.45,r:.85+Math.random()*.4}); }
      if(cooldown===0 && waterAt(p.x,p.z)!==null){ sparkle(p); cooldown=2.2; }
    } else emit=0;
    let n=0, nr=0;
    for(let i=items.length-1;i>=0;i--){ const a=items[i]; a.t+=dt; if(a.t>=a.life){items.splice(i,1);continue;} const f=a.t/a.life, r=a.r*(1+f*2.8)*(1-f*.8);
      v.set(a.x,a.y+f*.7,a.z); s.set(r*1.6,r*.85,1); if(cam){eye.set(cam.x,cam.y,cam.z);q.setFromRotationMatrix(face.lookAt(eye,v,up));}else q.identity(); flame.setMatrixAt(n,M.compose(v,q,s)); c.setRGB(1,Math.max(.25,1-f*.65),Math.max(.12,1-f*.8)); flame.setColorAt(n++,c);
      const wy=a.wy; if(wy!==null){v.set(a.x,wy+.035,a.z);s.set(r*4.3,1,r*3);q.identity();reflection.setMatrixAt(nr++,M.compose(v,q,s));}
    }
    flame.count=n; reflection.count=nr; flame.instanceMatrix.needsUpdate=reflection.instanceMatrix.needsUpdate=true; if(flame.instanceColor)flame.instanceColor.needsUpdate=true;
    n=0; for(let i=shards.length-1;i>=0;i--){const a=shards[i];a.t-=dt;if(a.t<=0){shards.splice(i,1);continue;} a.x+=a.vx*dt;a.y+=a.vy*dt;a.z+=a.vz*dt;a.vy-=9*dt; v.set(a.x,a.y,a.z);q.setFromEuler(euler.set(a.spin*a.t,a.t*4,0));s.setScalar(.3*Math.min(1,a.t*2));glass.setMatrixAt(n++,M.compose(v,q,s));}glass.count=n;glass.instanceMatrix.needsUpdate=true;
  }
  return { update, get active(){return active;}, get flames(){return flame.count;}, get glass(){return glass.count;}, get broken(){return broken;} };
}
