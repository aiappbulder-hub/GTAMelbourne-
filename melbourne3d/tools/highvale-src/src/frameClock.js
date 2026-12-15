// One render queue. WebView can occasionally withhold an animation callback
// for hundreds of ms even while the foreground document is visible.
export function frameClock(tick, playing, host=window){
  let raf=0,alarm=0,deadline=0
  function request(){
    if(!raf)raf=host.requestAnimationFrame(display)
  }
  function arm(){
    if(alarm)host.clearTimeout(alarm)
    alarm=0
    if(playing()&&!host.document.hidden){
      alarm=host.setTimeout(late,Math.max(1,deadline+3-host.performance.now()))
    }
  }
  function run(){
    if(host.document.hidden)return
    const now=host.performance.now()
    const next=tick(now)
    if(next!==deadline||!alarm){
      deadline=next
      arm()
    }
  }
  function display(){
    raf=0
    run()
    request()
  }
  function late(){
    alarm=0
    // Do not enqueue a second animation callback. Whichever path renders
    // first advances the shared deadline for both paths.
    if(playing()&&!host.document.hidden)run()
  }
  function visibility(){
    if(host.document.hidden){
      host.clearTimeout(alarm);alarm=0
    }else request()
  }
  host.document.addEventListener('visibilitychange',visibility)
  request()
  return ()=>{
    host.cancelAnimationFrame(raf)
    host.clearTimeout(alarm)
    host.document.removeEventListener('visibilitychange',visibility)
  }
}
