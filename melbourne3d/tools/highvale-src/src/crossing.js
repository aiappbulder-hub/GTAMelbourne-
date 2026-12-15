import * as T from 'three'
import {bend,outer,shore,river,riverWidth,waterY,rand,grade} from './atlas.js'
import {tile,surveyMap} from './ground.js'
import {buttresses} from './buttress.js'
import {makeRiver} from './river.js'
import {weatherFixture} from './streets.js'

const up=new T.Vector3(0,1,0)
export async function constructPass(scene,W){
 const [stone,bump,wood]=await Promise.all([tile('concrete.jpg'),tile('rock_face_03_nor_gl.jpg',true),tile('basalt.webp')])
 const [strata,relief,survey]=await Promise.all([tile('strata.webp'),tile('strata-relief.webp',true),surveyMap()])
 buttresses(scene,W,strata,relief,wood,survey)
 const metal=weatherFixture(new T.MeshStandardMaterial({roughness:.58,metalness:.34}),1)
 const concrete=weatherFixture(new T.MeshStandardMaterial({map:stone,roughness:.91,bumpMap:stone,bumpScale:.084}),2)
 const timber=weatherFixture(new T.MeshStandardMaterial({roughness:.87}),3)
 const glass=new T.MeshStandardMaterial({roughness:.16,metalness:.69,envMapIntensity:1.35})
 const emission=new T.MeshBasicMaterial({toneMapped:false})
 const cube=new T.BoxGeometry(),tube=new T.CylinderGeometry(.5,.5,1,9)
 const obj=new T.Object3D(),buckets=new Map()
 let region='Depot'
 function add(geo,m,x,y,z,w,h,d,color,q){
   obj.position.set(x,y,z);obj.scale.set(w,h,d);obj.rotation.set(0,0,0)
   if(q)obj.quaternion.copy(q)
   obj.updateMatrix()
   const k=region+'-'+geo.id+'-'+m.id
   if(!buckets.has(k))buckets.set(k,{geo,m,label:region,items:[]})
   buckets.get(k).items.push([obj.matrix.clone(),new T.Color(color)])
 }
 function box(x,y,z,w,h,d,col,m=metal){add(cube,m,x,y,z,w,h,d,col)}
 function beam(a,b,w,d,col,m=metal,cyl=false){
   const v=new T.Vector3(b[0]-a[0],b[1]-a[1],b[2]-a[2])
   add(cyl?tube:cube,m,(a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2,w,v.length()+.007,d,col,new T.Quaternion().setFromUnitVectors(up,v.normalize()))
 }
 function wire(a,b,w,col){beam(a,b,w,w,col,metal,true)}
 const pale=0xb9ad96,oxide=0x694740,iron=0x343635,edge=0x82827a
 // A two-bay workshop beside the lodge, with fascia, glazing and slatted timber.
 box(37,2.22,1085.5,16,4.44,9.8,0xb9ada2,concrete)
 box(37,.23,1090.48,16.05,.46,.2,0xc1bfb6,concrete)
 box(37,4.54,1085.8,17.2,.28,11.9,0x333834)
 for(let n=0;n<81;n++){
   const x=29.05+n*.198
   box(x,2.22,1090.49,.178,4.31,.135,[0x855739,0x593d2e,0x694732,0x604534][n%4],timber)
   if(n%2===0)box(x,4.72,1085.68,.039,.074,11.45,0x414446)
 }
 for(const x of [33.16,40.84]){
   box(x,1.675,1090.62,6.94,3.35,.16,0x15191b)
   for(let j=0;j<14;j++){
     const y=.145+.228*j
     box(x,y,1090.725,6.65,.215,.07,0x454946)
     if(j===10||j===11)for(let k=0;k<6;k++)box(x+(k-2.5)*1.06,y,1090.77,.97,.19,.044,0x293c49,glass)
   }
   box(x,.79,1090.83,.42,.046,.116,0xb6aca0)
   for(const side of [-1,1]){
     box(x+side*3.39,1.69,1090.775,.113,3.37,.19,iron)
     box(x+side*3.21,.46,1091.21,.124,.92,.124,0xffb238)
     W.block(x+side*3.21,1091.21,.13,.13,0,1)
   }
   box(x,3.8,1090.91,2.3,.128,.36,iron)
   box(x,3.729,1090.928,2.04,.04,.255,0xffe5bb,emission)
 }
 box(37,.008,1092.71,16.2,.026,4.52,0xbcb6ae,concrete)
 for(let j=0;j<3;j++)box(29.5+j*7.5,.029,1092.98,.10,.009,3.76,0xecd6ae)
 for(let k=0;k<9;k++)box(9+k*2.3,.017,1102.3,1.14,.013,.09,0xb1a998)
 // Snow poles and a W-beam guardrail follow the elevation of each pass.
 const repairs=rand(8081)
 for(const s of [-1,1])for(const [lo,hi] of [[-1290,-418],[552,1445]]){
   region='Pass '+s+' '+lo
   for(let z=lo;z<hi;z+=4){
     // The cliff-side parapet replaces both the guardrail and its collider.
     if(s===1&&z>=588&&z<1160)continue
     const x=outer(z,s)+s*5.28,x2=outer(z+4,s)+s*5.28,y=grade(x,z),y2=grade(x2,z+4)
     const support=repairs()<.36?0x695746:0x66645c
     box(x,y+.37,z,.114,.94,.14,support)
     if(s===1&&z===584)box(x2,y2+.37,z+4,.114,.94,.14,support)
     const paint=repairs()<.19?0x766855:edge
     for(const dy of [.49,.685])beam([x-s*.06,y+dy,z],[x2-s*.06,y2+dy,z+4],.102,.134,paint)
     if((z-lo)%12===4){
       // A splice plate bridges both rail crests at the steel post.
       box(x-s*.134,y+.588,z,.052,.318,.254,repairs()<.55?0x74503c:0x6c685f)
       for(const h of [.499,.677])box(x-s*.167,y+h,z,.028,.047,.048,0x50493f)
     }
     if((z-lo)%20===0)box(x,y+.81,z,.173,.12,.13,0xffca72)
     W.block((x+x2)*.5,(z+z+4)*.5,.2,Math.hypot(4,x-x2),Math.atan2(x2-x,4),1.1)
   }
 }
 for(const [s,start,end] of [[0,188,372],[-1,208,396],[1,172,344]]){
   region='Raven bridge '+s
   const X=z=>s?outer(z,s):bend(z),r=s?5:5.94
   for(let z=start;z<end;z+=4){
     const u=X(z),v=X(z+4),mid=(u+v)/2
     const q=new T.Quaternion().setFromAxisAngle(up,Math.atan2(v-u,4))
     const len=Math.hypot(v-u,4)+.035
     add(cube,concrete,mid,-.367,z+2,2*r+.28,.665,len,0xb5b4af,q)
     for(const side of [-1,1]){
       const x=u+side*r,xx=v+side*r
       add(cube,metal,mid+side*(r-.86),-.972,z+2,.44,1.1,len,oxide,q)
       add(cube,concrete,mid+side*r,.163,z+2,.39,.411,len,0xccc1af,q)
       box(x,.756,z,.138,.9,.154,iron)
       for(const h of [.54,.81,1.135])beam([x,h,z],[xx,h,z+4],.094,h>1?.117:.056,h>1?edge:iron)
       W.block((x+xx)/2,z+2,.36,len,Math.atan2(v-u,4),1.34)
       if((z-start)%12===0)box(x,.943,z,.185,.18,.184,0xffbf63)
     }
     if(s && (z-start)%24===8){
       box(u,-1.49,z,2*r,.78,1.6,0xccc3b7,concrete)
       for(const side of [-1,1])box(u+side*3,-9,z,1.73,15.5,1.28,0xaea598,concrete)
     }
   }
   if(!s){
     // The two cable fans terminate outside the measured road envelope.
     for(const z of [234,326]){
       box(20,-1.1,z,16.6,1.14,4.2,pale,concrete)
       for(const side of [-1,1]){
         const x=20+side*7.12
         box(x,-7.65,z,2.57,15.5,4,0xc0bab0,concrete)
         box(x,-7.53,z,3.4,2.91,4.8,0x878278,concrete)
         beam([x,-.2,z],[20+side*5.99,33.45,z],1.63,2.16,0xddd6ca,concrete)
         beam([x-side*.35,1,z+1.11],[20+side*5.72,33.42,z+1.11],.21,.15,0x928a78)
         box(20+side*6,33.53,z,1.76,.27,2.31,iron)
         box(20+side*6,33.81,z,.27,.31,.27,0xff5a38,emission)
         for(let k=0;k<8;k++)for(const axis of [-1,1]){
           const at=z+axis*(10+k*4.9)
           const ax=20+side*(6.43-.047*k),endX=20+side*6.15
           wire([ax,19.5+1.8*k,z],[endX,.06,at],.106,0xbab7af)
           box(endX,.39,at,.34,.82,.76,iron)
         }
       }
       for(const h of [12.3,29.4])box(20,h,z,12.45,1.04,1.65,pale,concrete)
     }
   }
 }
 for(const {geo,m,items,label} of buckets.values()){
   const mesh=new T.InstancedMesh(geo,m,items.length)
   for(let i=0;i<items.length;i++){mesh.setMatrixAt(i,items[i][0]);mesh.setColorAt(i,items[i][1])}
   mesh.castShadow=mesh.receiveShadow=true;mesh.name=label;mesh.computeBoundingSphere();scene.add(mesh)
 }
 return makeRiver(scene,W,bump,wood)
}
