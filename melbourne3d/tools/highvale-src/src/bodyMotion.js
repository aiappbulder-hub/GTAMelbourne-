// Approximate the sprung body separately from tyre rotation. The unladen
// position of each wheel is calibrated by the rig. These are deflections
// around that rest pose, not an extra offset applied to the tyre contacts.
// UltraDrive spring, bump, rebound and anti-roll rates in N/m and N s/m.
const touring=[42000,2400,4300,12500,46000,2600,4600,6500]
const sport=[56000,3000,5200,15000,61000,3200,5500,9000]
const coupe=[50000,2700,4600,12000,60000,3100,5200,9000]
const rates={turbo:coupe,velora:[36000,2100,3700,10500,38000,2200,3900,6000],
    mclaren:sport,rosso:sport,furai:sport,gtr:coupe,centenario:sport,veneno:sport,katana:sport}
const limit=(v,a)=>Math.min(a,Math.max(-a,v))

export function sprungBody(){
  const travel=new Float64Array(4),speed=new Float64Array(4)
  let last
  function reset(){travel.fill(0);speed.fill(0)}
  function update(dt,c,group){
    if(c.model!==last||!c.engine||!dt||dt>.15){reset();last=c.model}
    if(c.engine&&dt>0&&dt<=.15&&c.tune){
      const rate=rates[c.model]??touring
      const mass=c.tune.mass,scale=Math.max(.8,mass/1550)
      const accel=limit(c.longitudinalG,1.9),turn=limit(c.lateralG,1.8)
      const gravity=mass*9.81
      const transfer=gravity*c.cgHeight*accel/c.base
      const rollMoment=gravity*(c.cgHeight-.1)*turn
      const steps=Math.ceil(dt*120),h=dt/steps
      for(let axle=0;axle<2;axle++){
        const k=axle*4,j=axle*2
        const longitudinal=(axle?-1:1)*transfer*.5
        const fraction=(axle?c.toFront:c.toRear)/c.base
        const side=rollMoment*fraction/(2*c.track[axle])
        for(let step=0;step<steps;step++){
          const bar=rate[k+3]*(travel[j]-travel[j+1])*scale
          for(let i=j;i<=j+1;i++){
            const load=longitudinal+(i===j?1:-1)*(side-bar)
            const damp=rate[k+(speed[i]<0?1:2)]
            const f=load-(rate[k]*travel[i]+damp*speed[i])*scale
            speed[i]+=f*h/(mass*.25)
            travel[i]=limit(travel[i]+speed[i]*h,.065)
          }
        }
      }
    }
    const front=(travel[0]+travel[1])*.5,rear=(travel[2]+travel[3])*.5
    const roll=(travel[1]-travel[0]+travel[3]-travel[2])*.25
    group.position.y=(front+rear)*.5
    group.rotation.x=limit((front-rear)/(c.base||2.6),.028)
    group.rotation.z=limit(roll/(c.track?.[0]||.8),.042)
  }
  return {update,reset}
}
