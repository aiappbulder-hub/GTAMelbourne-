import {roadNetwork,guidance,metres} from './navigation.js'
import {drivingLine} from './drivingLine.js'
import {river,riverWidth,clamp} from './atlas.js'

const arrows={
 ahead:'M12 21V3m-7 7 7-7 7 7',
 left:'M19 21v-8a5 5 0 0 0-5-5H3m6-6L3 8l6 6',
 right:'M5 21v-8a5 5 0 0 1 5-5h11m-6-6 6 6-6 6',
 uturn:'M19 21V9A7 7 0 0 0 5 9v9m-4-5 4 5 5-5',
 return:'M2 20l6-16m14 16L16 4m-4 1v3m0 5v6',
 finish:'M5 22V3c5-4 9 4 15 0v10c-6 4-10-4-15 0'
}
const words={ahead:'Continue',left:'Turn left',right:'Turn right',uturn:'Turn around',return:'Rejoin road',finish:'Destination'}
function stroke(ctx,color,width){
 ctx.lineJoin='round';ctx.lineCap='round';ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke()
}
function path(ctx,at,next,limit=Infinity){
 ctx.beginPath();ctx.moveTo(at.x,at.z)
 while(next[at.id]&&limit-->0){at=next[at.id];ctx.lineTo(at.x,at.z)}
}
function buildTile(net,world){
 const sheet=document.createElement('canvas')
 sheet.width=1200;sheet.height=1800
 const a=sheet.getContext('2d')
 a.setTransform(.5,0,0,.5,600,900)
 a.fillStyle='#132325';a.fillRect(-1200,-1800,2400,3600)
 a.fillStyle='#1c3032';a.fillRect(-512,-1380,1024,1063)
 a.fillStyle='#36474a'
 for(const b of world.buildings){
   a.save();a.translate(b.x,b.z);a.rotate(-b.yaw);a.fillRect(-b.w/2,-b.d/2,b.w,b.d);a.restore()
 }
 a.beginPath()
 for(const s of [1,-1])for(let x=-1200*s;x*s<=1200;x+=4*s)a.lineTo(x,river(x)+s*riverWidth(x))
 a.closePath();a.fillStyle='#285b70';a.fill()
 for(const {pts,kind} of net.roads){
   a.beginPath()
   for(const [x,z] of pts)a.lineTo(x,z)
   stroke(a,'#0f1d22',kind==='main'?16:12)
   stroke(a,kind==='main'?'#819999':'#587174',kind==='main'?11:8)
 }
 return sheet
}
function drawRoad(ctx,tile,api,plan,guide,driver){
 const {x,z,yaw,speed}=driver
 const scale=1.48-.48*clamp(Math.abs(speed)/56)
 ctx.save();ctx.translate(222,154);ctx.rotate(yaw);ctx.scale(scale,scale);ctx.translate(-x,-z)
 ctx.fillStyle='#132325';ctx.fillRect(x-360,z-360,720,720)
 ctx.drawImage(tile,-1200,-1800,2400,3600)
 path(ctx,guide.start,plan.next,140)
 stroke(ctx,'#31201a',11/scale);stroke(ctx,'#ffb559',7/scale)
 for(const v of api.traffic.all){
   if(Math.abs(v.x-x)>300||Math.abs(v.z-z)>300||v.parked&&!v.hailed)continue
   ctx.beginPath();ctx.arc(v.x,v.z,(v.hailed?7:3.8)/scale,0,Math.PI*2)
   ctx.fillStyle=v.hailed?'#65eaf2':'#e8f9f9';ctx.fill()
 }
 const end=plan.end
 ctx.beginPath();ctx.arc(end.x,end.z,9/scale,0,Math.PI*2)
 ctx.fillStyle='#ed9641';ctx.fill();stroke(ctx,'#fff7da',4/scale)
 ctx.restore()
 ctx.save();ctx.translate(222,154)
 ctx.beginPath();ctx.moveTo(0,-21);ctx.lineTo(14,14);ctx.lineTo(0,8);ctx.lineTo(-14,14)
 ctx.closePath();stroke(ctx,'#101c23',6);ctx.fillStyle='white';ctx.fill()
 ctx.restore()
}
export function routeHud(api,container,notice){
 const {game,world}=api
 container.insertAdjacentHTML('beforeend','<section id="guide" hidden><canvas width="444" height="222"></canvas><div class="turn"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path/></svg><strong></strong><span></span></div><div class="destination"><span></span><b></b></div></section>')
 const el=container.querySelector('#guide'),ctx=el.querySelector('canvas').getContext('2d')
 const arrow=el.querySelector('path'),label=el.querySelector('.turn span'),length=el.querySelector('strong')
 const goal=el.querySelector('.destination span'),total=el.querySelector('b')
 let network,plan,tile,elapsed=0,instruction
 const driver=()=>game.driving?game.car:game.walk
 const line=drivingLine(api)
 function clear(){
   plan=instruction=null;el.hidden=true
   line.visible=false
 }
 function start(index,point){
   network??=roadNetwork(world)
   const route=network.destination(index,point)
   if(!route)return false
   plan=route;instruction=null;goal.textContent=route.name
   tile??=buildTile(network,world)
   return true
 }
 function paint(ctx,scale){
   if(!plan)return
   const {x,z}=driver()
   path(ctx,network.nearest(x,z),plan.next)
   stroke(ctx,'#182325',9/scale);stroke(ctx,'#ffb559',5/scale)
   ctx.beginPath();ctx.arc(plan.end.x,plan.end.z,7/scale,0,Math.PI*2)
   ctx.fillStyle='#ffb559';ctx.fill();stroke(ctx,'#fff',2/scale)
 }
 function update(dt,hide){
   if(!plan)return
   const car=driver()
   line.visible=game.driving&&game.car.racingLine&&!hide
   elapsed+=dt
   if(!instruction||elapsed>=.066){
     instruction=guidance(network,plan,car)
     elapsed=0
     if(instruction.arrived){if(!hide)notice('Arrived   ·   '+plan.name);clear();return}
     line.update(plan,instruction)
     const {dir,distance}=instruction
     arrow.setAttribute('d',arrows[dir])
     label.textContent=words[dir]
     length.textContent=dir==='uturn'||distance<5?'Now':metres(distance)
     total.textContent=metres(instruction.total)
   }
   el.hidden=hide
   if(!hide)drawRoad(ctx,tile,api,plan,instruction,car)
 }
 return {start,update,clear,paint,get active(){return plan?.index??-1}}
}
