// Frame samples cover ~750 ms each. Never react to a single slow frame,
// and wait longer to recover detail than to back off under sustained load.
export function graphics(settings){
 let slow=0,fast=0,step=0
 const clear=()=>{slow=fast=0}
 function sample(fps){
   if(!settings.autoGraphics||fps<=0||!Number.isFinite(fps)){clear();return false}
   const target=settings.fpsLimit
   slow=fps<target*.79?slow+1:0
   fast=fps>=target*.955?fast+1:0
   const next=slow>=3?Math.min(4,step+1):fast>=10?Math.max(0,step-1):step
   if(next===step)return false
   clear();step=next
   return true
 }
 return {
   sample,clear,reset(){step=0;clear()},
   get scale(){return settings.renderScale*(settings.autoGraphics?1-step*.09:1)},
   get reflections(){
     const base=settings.reflectionQuality<0?settings.quality:settings.reflectionQuality
     return settings.autoGraphics&&step>=2?Math.max(0,base-1):base
   },
   get shadowInterval(){
     const base=settings.shadowRate||1
     return settings.autoGraphics&&step>=3?Math.max(2,base):base
   }
 }
}
