// Keep a small set of sizes so little variations around 60 FPS don't keep
// reallocating the colour, depth, mirror and bloom targets.
const sizes=[1,.92,.84,.76,.68,.60]
export function createFrameBudget(){
  let tier=0,elapsed=0,frames=0,headroom=0
  let time=0
  const retryAt=new Float64Array(sizes.length)
  const cooldown=new Float64Array(sizes.length)
  function reset(full=false){
    elapsed=frames=headroom=0
    if(full){
      tier=time=0
      retryAt.fill(0)
      cooldown.fill(0)
    }
  }
  function sample(seconds){
    time+=seconds
    elapsed+=seconds
    frames++
    if(elapsed<1)return
    const fps=frames/elapsed
    if(fps>=38&&elapsed<2.3)return
    elapsed=frames=0
    // React quickly to sustained overload. Rebuild at a higher resolution
    // only after three healthy windows, not after a single easy stretch.
    // The highest desktop tier also switches to a larger reflection map.
    // Remember which tier was too expensive rather than bouncing straight
    // back to it when the previous, cheaper tier can just sustain 60 FPS.
    if(fps<50&&tier<sizes.length-1){
      cooldown[tier]=Math.min(120,cooldown[tier]*2||30)
      retryAt[tier]=time+cooldown[tier]
    }
    const canRaise=tier>0&&(time>=retryAt[tier-1]||fps>=80)
    headroom=canRaise&&fps>58?headroom+1:0
    const next=fps<50?Math.min(sizes.length-1,tier+(fps<33?2:1)):
      headroom>=3?Math.max(0,tier-1):tier
    if(next===tier)return
    tier=next
    headroom=0
    return sizes[tier]
  }
  return {reset,sample}
}
