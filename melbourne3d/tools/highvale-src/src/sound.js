// Highvale, Morax Hub. Stereo cross-plane bank synthesizer adapted from the
// user's local Graveline project. No third-party recordings or sample packs.
export function v8Signal(rate) {
  const tau=2*Math.PI,N=4096
  const sat=x=>x/(1+Math.abs(x))
  const cap=x=>Math.min(1,Math.max(0,x))
  const decay=t=>Math.exp(-1/(t*rate))
  const pole=f=>1-Math.exp(-tau*f/rate)
  let random=0x1e0fb5c9
  function noise() {
    random^=random<<13;random^=random>>>17;random^=random<<5
    return random/2147483648
  }
  function lp(cutoff) {
    let y=0
    const alpha=pole(cutoff)
    return x=>y+=alpha*(x-y)
  }
  function cavity(cutoff,q) {
    const w=tau*Math.min(rate*.4,cutoff)/rate,alpha=Math.sin(w)/(2*q)
    const a=alpha/(1+alpha),b=2*Math.cos(w)/(1+alpha),c=(alpha-1)/(1+alpha)
    let u=0,v=0,y=0,z=0
    return x=>{
      const out=a*(x-v)+b*y+c*z
      v=u;u=x;z=y;y=out
      return out
    }
  }
  function delay(t) {
    const data=new Float32Array(Math.round(t*rate))
    let cursor=0
    return x=>{
      const y=data[cursor]
      data[cursor++]=x
      if(cursor===data.length)cursor=0
      return y
    }
  }
  // A cross-plane V8 repeats every two crank revolutions. Compute the sum
  // and difference of the banks for independent exhaust and intake response.
  const bank=[-1,1,-1,1,1,-1,1,-1], power=[1,.91,1.11,1,.947,1.08,.89,1.04]
  const main=new Float32Array(N), side=new Float32Array(N), growl=new Float32Array(N)
  const idleCycle=new Float32Array(N)
  for(let j=0;j<N;j++){
    const r=j/N*tau
    // One exhaust event. Harmonics carry the idle on small speakers too.
    idleCycle[j]=.69*Math.sin(r)+.43*Math.sin(2*r-.55)+.28*Math.sin(3*r-1.4)+
      .143*Math.sin(4*r-.17)+.092*Math.sin(6*r+.8)+.045*Math.sin(9*r)
    main[j]=.67*Math.sin(r*8)+.42*Math.sin(r*4+.4)+.22*Math.sin(r*16+1.7)+.11*Math.sin(r*24-.52)
    side[j]=.43*Math.sin(r*3+.3)+.29*Math.sin(r*5)+.14*Math.sin(r*11)+.16*Math.sin(r*7-.46)
    growl[j]=.38*Math.sin(r*12-.82)+.17*Math.sin(r*10)+.31*Math.sin(r*16+1.52)+
      .13*Math.sin(r*21)+.17*Math.sin(r*27-.2)+.09*Math.sin(r*32)+.048*Math.sin(r*39-1.2)
  }
  const rumble=cavity(93,1.5),caseTone=cavity(168,1.4),can=cavity(342,2.1),intake=cavity(623,1.9)
  const valves=cavity(1340,2),intakeAir=cavity(2160,1.1),lowPipe=lp(1220),highPipe=lp(3570)
  const roughIdle=lp(12),removeDC=lp(28),collector=delay(.00341),pipe=delay(.00527)
  const diff=cavity(430,1.4),pedal=cavity(72,1.8),rubber=cavity(745,3.1)
  const roadL=cavity(645,1.44),roadR=cavity(772,1.66),tread=lp(272),stones=cavity(2130,1.14)
  const gust=lp(3.8),airL=lp(783),airR=lp(864),body=lp(148),sway=lp(96)
  const deckLow=cavity(61,1.18),deckHigh=cavity(218,1.87)
  const inL=lp(588),inR=lp(598),glassL=lp(2710),glassR=lp(2720)
  const roadsideL=delay(.058),roadsideR=delay(.072),slapL=lp(1875),slapR=lp(2063)
  const leftWind=cavity(3140,1.6),rightWind=cavity(3280,1.8)
  const slow=1-decay(.06),fast=1-decay(.014),smooth=1-decay(.035),view=1-decay(.145)
  const discharge=decay(.00085),pebbleDecay=decay(.0032),thumpDecay=decay(.041),hitDecay=decay(.18)
  let rpm=750,speed=0,throttle=0,drift=0,gravel=0,enclosed=0,boost=0,lean=0,bridge=0
  let phase=0,firing=-1,shock=0,pop=0,leftPulse=0,rightPulse=0
  let idleMix=0,idleWave=0,flutter=0
  const idleBody=cavity(173,1.28),idleBreath=lp(2.2)
  let gear=1,impact=0,collision=0,pebble=0,stonePan=0,distance=0,plank=0,rev=0,thud=0
  let frame=new Float32Array(14)
  frame[0]=750
  function set(f){
    frame=f
    if(f[7]!==gear){
      shock=.36+.64*throttle
      if(f[7]>gear&&throttle>.55)pop=.44*throttle
      gear=f[7]
    }
    if(f[8]>impact+.07)collision=Math.max(collision,f[8])
    impact=f[8]
  }
  function render(l,r){
    const f=frame
    const idleRpm=f[12]||850,events=f[13]||8
    for(let i=0;i<l.length;i++){
      rpm+=fast*(f[0]-rpm);throttle+=smooth*(f[1]-throttle);speed+=smooth*(f[2]-speed)
      drift+=smooth*(f[3]-drift);gravel+=slow*(f[4]-gravel);enclosed+=view*(f[5]-enclosed)
      boost+=smooth*(f[6]-boost);lean+=slow*(f[9]-lean);bridge+=slow*(f[10]-bridge)
      const a=noise(),b=noise(),c=noise(),load=throttle*(1-.78*f[11])
      const energy=cap((rpm-750)/5100), motion=cap(speed/29)
      const rough=roughIdle(a)
      const nearIdle=cap(1-(rpm-idleRpm-90)/780)*cap(1-2.25*throttle)
      idleMix+=slow*(nearIdle-idleMix)
      flutter=idleBreath(b)
      phase+=rpm*(1+rough*(.42-.36*energy)+idleMix*flutter*1.24)*N/(120*rate)
      if(phase>=N)phase-=N
      const which=(phase*8/N)|0
      if(which!==firing){
        firing=which
        const p=power[which]*(.96+.082*noise())
        if(bank[which]===-1)leftPulse+=p
        else rightPulse+=p
      }
      leftPulse*=discharge;rightPulse*=discharge
      const bursts=leftPulse+rightPulse
      const cyc=phase|0
      const delta=leftPulse-rightPulse
      const pulse=bursts+.33*delta+(a*.31+b*.12)*bursts
      const front=main[cyc]+.54*side[cyc]+.84*pulse
      const core=front-removeDC(front)
      const induction=growl[cyc]*(.08+.45*load+.44*energy)+pulse
      const low=lowPipe(.53*core+.67*rumble(core)+.47*caseTone(core)+.74*can(induction))
      const high=highPipe(.62*intake(induction)+.59*valves(pulse)+.27*induction+
        intakeAir((bursts+.08)*c)*(.19+.34*load))
      const motor=.58*low+.72*collector(low)+(.18+.67*energy+.3*load)*high+.28*pipe(high)
      const pulsePhase=(cyc*events)&(N-1)
      const note=idleCycle[pulsePhase]*(1+.21*side[cyc]+flutter*3)
      const warmth=idleBody(note+.6*pulse)
      idleWave=note*.108+warmth*.069+low*.061+high*.043
      const engine=sat(motor*(.55+.65*load+.45*energy))*(.24+.35*load+.23*energy)+
        idleWave*idleMix*(1+.27*enclosed)
      const width=(.38*delta+.11*side[cyc])*(.11+.055*load)
      rev=(rev+speed*17/rate)%1
      const gearTone=gear<0?.065*main[(rev*N)|0]*motion:0
      const event=pedal(a*(shock+.65*collision+pop))*2.74+diff(b*(.54*shock+collision+pop))
      shock*=thumpDecay;pop*=pebbleDecay;collision*=hitDecay
      const gain=cap(speed/11)*(.41+.59*motion)
      if(noise()>.999999-(.58+2.1*gravel)*speed/rate){
        pebble=.5+.5*noise();stonePan=noise()
      }
      pebble*=pebbleDecay
      const grain=stones(a)*pebble*gain*(.22+.47*gravel)
      const scrub=drift*gain
      const tyres=(.55*tread(a)+rubber(b)*scrub*1.4+sway(c)*.85)*gain*(.38+.29*gravel)
      const friction=.11*gain*(.45+gravel+1.6*drift)*(1-.55*bridge)
      const wind=(.019+.54*motion*motion+.22*cap((speed-32)/30))*(1+2.2*gust(c))
      const rush=body(c)*wind*1.4
      const slip=lean*drift*.52
      distance+=speed/rate
      if(distance>=1.15){distance-=1.15;plank=bridge}
      if(distance>=.767&&distance-speed/rate<.767)plank=.8*bridge
      plank*=thumpDecay
      thud=plank*gain*(a+1)+collision*b
      const boom=(2.1*deckLow(thud)+.85*deckHigh(thud))*(.78+.26*bridge)
      const mono=engine+event+tyres+gearTone+boom+rush
      const one=mono+width+(grain*(1-stonePan)+roadL(a)*friction)*(1-slip)+
        airL(a)*wind+leftWind(a)*boost*.22
      const two=mono-width+(grain*(1+stonePan)+roadR(b)*friction)*(1+slip)+
        airR(b)*wind+rightWind(b)*boost*.22
      const exteriorL=one+.113*slapL(roadsideL(two))
      const exteriorR=two+.125*slapR(roadsideR(one))
      const interiorL=.58*inL(one)+.091*glassL(one)
      const interiorR=.58*inR(two)+.091*glassR(two)
      l[i]=sat(1.68*(exteriorL+(interiorL-exteriorL)*enclosed))
      r[i]=sat(1.68*(exteriorR+(interiorR-exteriorR)*enclosed))
    }
  }
  return {set,render}
}

const unit=v=>Number.isFinite(v)?Math.max(0,Math.min(1,v)):0

const between=(a,b)=>a+(b-a)*Math.random()
const ramp=(param,value,t,d=.08)=>param.setTargetAtTime(value,t,d)
const ratios=[0,426,295,210,164,132,111,93,81]
const firingCount={turbo:6,supra:6,skyline:6,altezza:6,mpv:4,suv:4,delivery:4,
  centenario:12,katana:12,veneno:12,rosso:12}

export class Soundscape{
  constructor(){
    this.master=.72
    this.paused=false
    this.ratio=1;this.shift=0
    this.frame=new Float32Array(14)
    this.flare=0
    this.frame[0]=750
    this.birdIn=1.7;this.rainIn=.12;this.cityIn=3.6
    this.stride=.46;this.foot=-1;this.time=0
    this.bumpAt=-1
  }
  start(){
    const Context=globalThis.AudioContext||globalThis.webkitAudioContext
    if(!Context)return Promise.resolve(false)
    try{
      if(!this.ctx){
        const ctx=this.ctx=new Context({latencyHint:'interactive'})
        this.output=ctx.createGain()
        this.output.gain.value=0
        this.output.connect(ctx.destination)
        this.field=ctx.createGain()
        this.field.connect(this.output)
        this.motor=ctx.createGain()
        this.motor.gain.value=0
        this.motor.connect(this.output)
        this.ready=this.connect(ctx).catch(()=>false)
        // A shared stereo noise bed, played from different offsets and rates.
        this.noise=ctx.createBuffer(2,Math.ceil(ctx.sampleRate*4.79),ctx.sampleRate)
        for(let c=0;c<2;c++){
          const data=this.noise.getChannelData(c)
          for(let j=0;j<data.length;j++)data[j]=between(-1,1)
        }
        this.canopy=this.bed('lowpass',368,.67,.77)
        this.rustle=this.bed('bandpass',1900,.74,.83)
        this.showers=this.bed('bandpass',3100,.68,1)
        this.asphalt=this.bed('bandpass',237,.78,.66)
        this.cabin=this.bed('bandpass',481,1.21,.9)
        this.volume(this.master)
      }
      if(this.ctx.state!=='running'&&!this.paused)this.ctx.resume().catch(()=>{})
      return this.ready
    }catch{return Promise.resolve(false)}
  }
  async connect(ctx){
    if(ctx.audioWorklet&&globalThis.AudioWorkletNode){
      const source=`const v8Signal=${v8Signal.toString()};
        class MeridianV8 extends AudioWorkletProcessor{
          constructor(){
            super()
            this.engine=v8Signal(sampleRate)
            this.active=false
            this.port.onmessage=e=>{
              this.active=!!e.data
              if(this.active)this.engine.set(e.data)
            }
          }
          process(inputs,outputs){
            if(this.active)this.engine.render(outputs[0][0],outputs[0][1])
            return true
          }
        }
        registerProcessor('meridian-v8',MeridianV8)`
      const url=URL.createObjectURL(new Blob([source],{type:'text/javascript'}))
      try{
        await ctx.audioWorklet.addModule(url)
        const node=new AudioWorkletNode(ctx,'meridian-v8',{numberOfInputs:0,numberOfOutputs:1,outputChannelCount:[2]})
        node.connect(this.motor)
        this.send=f=>node.port.postMessage(f)
        this.engine=node
        return true
      }catch{ /* Older WebViews may not support worklets for local origins. */ }
      finally{URL.revokeObjectURL(url)}
    }
    const node=ctx.createScriptProcessor(2048,0,2),engine=v8Signal(ctx.sampleRate)
    let active=false
    this.send=f=>{active=!!f;if(f)engine.set(f)}
    node.onaudioprocess=e=>{
      if(active)engine.render(e.outputBuffer.getChannelData(0),e.outputBuffer.getChannelData(1))
    }
    node.connect(this.motor)
    this.engine=node
    return true
  }
  volume(value){
    this.master=unit(value)
    if(this.output)ramp(this.output.gain,this.paused?0:this.master,this.ctx.currentTime,.021)
  }
  pause(value){
    this.paused=!!value
    if(!this.ctx)return
    this.volume(this.master)
    clearTimeout(this.suspendTimer)
    if(this.paused){
      this.suspendTimer=setTimeout(()=>{
        if(this.paused&&this.ctx?.state==='running')this.ctx.suspend().catch(()=>{})
      },120)
    }else if(this.ctx.state!=='running')this.ctx.resume().catch(()=>{})
  }
  bed(type,freq,q,rate){
    const ctx=this.ctx,node=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),gain=ctx.createGain()
    node.buffer=this.noise;node.loop=true;node.playbackRate.value=rate
    filter.type=type;filter.frequency.value=freq;filter.Q.value=q;gain.gain.value=0
    node.connect(filter).connect(gain).connect(this.field)
    node.start(0,between(0,3))
    return gain.gain
  }
  // Start times share the Web Audio clock, not frame-dependent timeouts.
  envelope(src,delay,duration,loud,pan,attack){
    const ctx=this.ctx,g=ctx.createGain(),t=ctx.currentTime+delay
    g.gain.setValueAtTime(0,t)
    g.gain.linearRampToValueAtTime(loud,t+attack)
    g.gain.exponentialRampToValueAtTime(.000025,t+duration)
    src.connect(g)
    if(ctx.createStereoPanner){
      const stereo=ctx.createStereoPanner()
      stereo.pan.value=pan
      g.connect(stereo).connect(this.output)
    }else g.connect(this.output)
  }
  puff(delay,duration,hz,q,loud,pan=0,attack=.004){
    const ctx=this.ctx,src=ctx.createBufferSource(),filter=ctx.createBiquadFilter()
    src.buffer=this.noise;src.playbackRate.value=between(.84,1.13)
    filter.type='bandpass';filter.frequency.value=hz;filter.Q.value=q
    src.connect(filter)
    this.envelope(filter,delay,duration,loud,pan,attack)
    src.start(ctx.currentTime+delay,between(0,Math.max(0,4.75-duration*1.14)),duration*1.15)
  }
  note(delay,duration,from,to,loud,pan=0,attack=.006,curve=.86){
    const ctx=this.ctx,src=ctx.createOscillator(),t=ctx.currentTime+delay
    src.frequency.setValueAtTime(from,t)
    src.frequency.exponentialRampToValueAtTime(to,t+duration*curve)
    this.envelope(src,delay,duration,loud,pan,attack)
    src.start(t);src.stop(t+duration+.002)
  }
  exhaust(strength,main,inside=false){
    if(!this.ctx||this.paused||!this.noise)return
    const level=(main?.45:.24)*(.45+.55*unit(strength))*(inside?.54:1)
    const side=between(-.14,.14)
    this.puff(0,.061,inside?681:1640,.75,level,side,.0009)
    this.note(.001,.132,between(153,208),42,level*.37,side,.002,.55)
    this.puff(.005,.185,352,1.07,level*.67,-side,.0025)
    if(main)this.puff(.054,.164,572,.96,level*.21,side,.008)
  }
  cue(name){
    if(!this.ctx||this.paused)return
    if(name==='click'){
      this.note(0,.047,780,490,.056)
      this.puff(0,.044,2600,.8,.076)
    }else if(name==='enter'||name==='exit'){
      const start=name==='enter'
      const side=start?-.56:.53
      this.puff(0,.074,1710,2.1,.42,side)
      this.note(.029,.095,372,216,.09,side)
      this.puff(.035,.28,480,.52,.39,side)
      this.puff(.23,.2,215,1.27,.89,side)
      this.puff(.25,.089,2450,.8,.29,side)
      this.note(.235,.38,105,44,.32,side)
      this.note(.26,.27,146,116,.115,side)
      this.stride=.52
    }else if(name==='start'){
      this.puff(0,.49,530,.71,.48,.03,.053)
      this.note(.02,.5,42,136,.164,.06,.107)
      this.puff(.38,.23,221,1.6,.58)
    }else if(name==='stop'){
      this.note(0,.33,88,35,.13)
      this.puff(.09,.22,152,1.3,.37)
    }else if(name==='horn'){
      for(const f of [404,510]){
        this.note(0,.36,f,f*.993,.117,-.12,.018)
        this.note(0,.34,f*2,f*1.99,.052,-.12,.016)
      }
    }else if(name==='bump'&&this.time-this.bumpAt>.23){
      this.bumpAt=this.time;this.impact=1
      this.puff(0,.38,132,.7,1.35)
      this.note(0,.32,82,34,.31)
      this.puff(.014,.18,1690,1.2,.38)
      this.puff(.098,.22,396,.83,.6)
    }
  }
  step(grass,gravel,pace){
    const p=this.foot*= -1,pan=.22*p
    const k=between(.83,1.06)*(.73+.28*pace)
    this.note(0,.16,between(105,138),51,k*(grass?.042:.087),pan)
    this.puff(.004,.22,between(155,235),.71,.87*k,pan)
    this.puff(.067,.22,grass?890:gravel?765:470,.65,k*.33,pan,.021)
    if(gravel||grass){
      this.puff(.036,.25,grass?2600:3150,.95,(grass?.083:.137)*k,pan,.024)
      for(let j=0;j<(grass?3:6);j++){
        this.puff(.005+j*.022,between(.033,.073),between(1450,4100),2.3,between(.08,.18)*k,pan)
      }
    }else{
      this.puff(0,.082,1750,1.7,.25*k,pan)
      this.note(.052,.115,230,142,.037*k,pan)
    }
  }
  birds(night){
    const pan=between(-.92,.92),pitch=between(.78,1.23),level=between(.022,.046)
    const series=night?
      [[0,.082,3770,4010],[.11,.084,3850,3970],[.21,.078,3840,4070]]:
      Math.random()<.5?
        [[0,.24,2160,3320],[.21,.148,3040,2040],[.32,.19,2180,3670],[.58,.22,2910,2180]]:
        [[0,.42,1490,2690],[.38,.125,2270,1530],[.52,.137,2180,2960]]
    for(const [at,duration,from,to] of series)
      this.note(at,duration,from*pitch,to*pitch,level*(night?.32:1),pan,duration*.28,.54)
  }


  drive(dt,state,speed,gas,rain){
    const {inside,braking,grass,gravel}=state
    const driving=state.driving&&state.engine
    if(!this.send)return
    if(!driving&&!this.motorActive)return
    if(!!driving!==this.motorActive){
      this.motorActive=!!driving
      this.flare=driving&&speed<1?.94:0
      ramp(this.motor.gain,driving?.74:0,this.ctx.currentTime,driving?.115:.053)
      clearTimeout(this.stopTimer)
      if(!driving){
        this.stopTimer=setTimeout(()=>{if(!this.motorActive)this.send(null)},450)
        this.ratio=1
        return
      }
    }
    this.shift=Math.max(0,this.shift-dt)
    let ratio=this.ratio
    if(state.speed<-.18)ratio=-1
    else{
      if(ratio<1)ratio=1
      const rpm=speed*ratios[ratio]
      if(!this.shift){
        if(ratio<8&&rpm>3800+2510*gas)ratio++
        else if(ratio>1&&rpm<1590+1270*gas)ratio--
      }
    }
    if(ratio!==this.ratio)this.shift=.23
    this.ratio=ratio
    const target=Math.max(755+gas*875,speed*ratios[Math.abs(ratio)]+gas*360)
    const f=this.frame
    const idle=state.tune?.idle||850
    this.flare=Math.max(0,this.flare-dt)
    const catchRpm=this.flare>0?idle+520*this.flare**2*(1-gas):540
    f[0]=Math.min(state.tune?.limit||7400,Math.max(state.rpm||target,catchRpm))
    f[1]=gas
    f[2]=Math.min(120,speed)
    f[3]=unit(speed/19)*Math.max(braking?.61:0,unit(Math.abs(state.slip)/.62))
    f[4]=gravel?.84:grass?.51:.12*rain
    f[5]=+!!inside
    f[6]=rain*.24+unit(state.nitroActive)*.94
    f[7]=state.gear||ratio
    f[8]=this.impact||0
    f[9]=Math.max(-1,Math.min(1,state.lateralG||0))
    f[11]=unit((state.shift??this.shift)*8)
    f[12]=idle
    f[13]=state.model?.startsWith('zhiguli')?4:firingCount[state.model]||8
    this.impact=0
    this.send(f)
  }
  update(dt,state){
    if(!this.ctx||this.paused)return
    const {driving,inside,grass,gravel,city,braking}=state
    const gas=unit(+state.gas),night=unit(+state.night),rain=unit(+state.rain)
    const wind=unit((state.wind??.55)/1.55),speed=Math.abs(state.speed||0)
    this.time+=dt
    this.drive(dt,state,speed,gas,rain)
    if(!driving&&speed>.28){
      this.stride+=dt*speed/(.73+unit(speed/5)*.68)
      if(this.stride>=1){this.stride%=1;this.step(grass,gravel,unit(speed/5))}
    }
    const now=this.ctx.currentTime
    const inCar=driving&&inside
    const breeze=.87+.11*Math.sin(.72*this.time)+.15*Math.cos(.47*this.time)
    const traffic=city?1-.48*night:.12
    const idling=driving&&state.engine?(1-unit(gas*3))*(1-unit(speed/7)):0
    ramp(this.field.gain,(inCar?.43:1)*(1-.38*idling),now,.21)
    ramp(this.canopy,(.229+.34*wind)*breeze,now,.35)
    ramp(this.rustle,(.025+.052*wind)*breeze*(city?.5:1),now,.38)
    ramp(this.showers,rain*.19,now,.27)
    ramp(this.asphalt,traffic*(.16+.15*rain),now,.54)
    ramp(this.cabin,inCar?.12*rain:0,now,.17)
    if(braking&&driving&&speed>2&&!this.wasBraking){
      this.puff(0,.36,3560,5,.094)
      this.note(0,.26,between(1140,1650),795,.019)
    }
    this.wasBraking=!!braking
    if((this.birdIn-=dt)<=0){
      if(rain<.46&&speed<13&&!inCar&&(!city||Math.random()<.25))this.birds(night>.57)
      this.birdIn=between(2.5,8.3)
    }
    if((this.rainIn-=dt)<=0){
      if(rain>.07){
        const p=between(-.89,.89)
        this.puff(0,.073,inCar?1250:3200,2.41,.133*rain,p)
        this.note(0,.05,between(820,1590),485,.013*rain,p)
      }
      this.rainIn=between(.051,.173)/Math.max(.25,rain)
    }
    if((this.cityIn-=dt)<=0){
      if(city&&speed<9&&!inCar){
        const pan=between(-.75,.75)
        this.puff(0,2.45,443,1.06,.28,pan,.68)
        this.note(0,2.02,122,87,.039,pan,.74)
      }
      this.cityIn=between(6.2,13.8)
    }
  }
}

