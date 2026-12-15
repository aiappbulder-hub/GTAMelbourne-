// Integrate device counts before applying pitch limits. A coalesced high-DPI
// swipe must have the same result as the equivalent stream of short events.
export function mouseLook(api,isPlaying,notice,onUnlock){
  let dx=0,dy=0,leftX=0,leftY=0,drag=false,request=0,awaiting=false
  function reset(){
    dx=dy=leftX=leftY=0
    drag=false
  }
  function cancel(){
    reset()
    request++
    awaiting=false
  }
  async function acquire(){
    if(api.qa||!isPlaying()||awaiting||document.pointerLockElement)return
    const token=++request
    awaiting=true
    try{
      const el=document.body
      try{
        await el.requestPointerLock({unadjustedMovement:true})
      }catch(err){
        if(token!==request||!isPlaying()||document.pointerLockElement)return
        await el.requestPointerLock()
      }
    }catch{
      if(token===request&&isPlaying())notice('Click in the game to capture the mouse')
    }finally{
      if(token===request)awaiting=false
    }
  }
  window.addEventListener('mousedown',e=>{
    if(!isPlaying()||document.pointerLockElement||e.button!==0)return
    reset()
    drag=true
    acquire()
  })
  window.addEventListener('mouseup',()=>{drag=false})
  window.addEventListener('blur',cancel)
  window.addEventListener('mousemove',e=>{
    if(!isPlaying()||(!drag&&!document.pointerLockElement))return
    // Ignore invalid/raw absolute-axis sentinel values, per axis. Zero
    // events must not cancel a swipe or postpone camera auto-return.
    if(Number.isFinite(e.movementX)&&Math.abs(e.movementX)<32767)dx+=e.movementX
    if(Number.isFinite(e.movementY)&&Math.abs(e.movementY)<32767)dy+=e.movementY
  })
  document.addEventListener('pointerlockchange',()=>{
    cancel()
    if(document.pointerLockElement){
      if(!isPlaying())document.exitPointerLock()
    }else if(isPlaying())onUnlock()
  })
  function stepLook(dt){
    if(!isPlaying()||!(dt>0))return
    if(!dx&&!dy&&!leftX&&!leftY)return
    // Clamp the outstanding angular distance, not individual packets.
    // A reversal should take effect on the very next simulation frame.
    const k=.00162*api.settings.sensitivity
    if(dx*leftX<0)leftX=0
    if(dy*leftY<0)leftY=0
    const retain=Math.max(2.4,Math.min(5.6,dt*230))
    leftX=Math.max(-retain/k,Math.min(retain/k,leftX+dx))
    leftY=Math.max(-1.98/k,Math.min(1.98/k,leftY+dy))
    dx=dy=0
    const len=Math.hypot(leftX,leftY)
    if(!len)return
    const weight=len<.06?1:Math.min(1-Math.exp(-dt/.012),Math.min(.63,dt*26)/(k*len))
    const x=leftX*weight,y=leftY*weight
    leftX-=x;leftY-=y
    api.game.look(x,y,api.time)
  }
  return {stepLook,acquire,cancel,reset}
}
