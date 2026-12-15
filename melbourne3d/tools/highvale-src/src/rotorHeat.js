// Approximate thermal response for gameplay. Two thermal masses per axle:
// the swept surface responds first, the hub stores heat between stops.
// Surface and core are rises above ambient in game-scaled units.
import {clamp,smooth} from './atlas.js'

function axle(){return {surface:0,core:0}}

// Incandescence starts as a dim deep red. Keep the orange end of the
// curve for repeated high-energy stops and leave normal driving unlit.
export function tintRotor(color,value){
  const radiance=smooth(.20,1,value)**2
  color.setRGB(2.45*radiance,.32*radiance**2,.027*radiance**3)
  return radiance>.00001
}
function exchange(a,energy,dt,air,capacity){
  const skin=a.surface+energy/capacity
  const mean=(skin+4*a.core)/5
  const difference=(skin-a.core)*Math.exp(-dt*.185)
  const radiation=.022*(skin/750)**3
  a.surface=Math.max(0,(mean+.8*difference)*Math.exp(-dt*(air+radiation)))
  a.core=Math.max(0,(mean-.2*difference)*Math.exp(-dt*air*.55))
}

export function stepRotorHeat(c,dt,previousSpeed,rain=0){
  if(!(dt>0))return
  const from=Math.abs(previousSpeed),to=Math.abs(c.speed)
  const speed=(from+to)*.5
  const load=c.braking?clamp(c.brakeLoad||0):0
  const hand=!!c.handbrake
  if(!c.rotors&&(!(load||hand)||speed<.2))return
  const r=c.rotors??={front:axle(),rear:axle(),handTime:0}
  r.handTime=hand?r.handTime+dt:0
  const mass=c.tune?.mass||1500
  const bias=c.brakeBias||.62
  // Account for tyre work, brake assist and axle bias before a collision can
  // change vehicle speed. Coasting, shifting and pure lateral slip add no heat.
  const work=Math.max(0,from-to)*mass*speed
  const brakingForce=Math.abs(c.frontAxle?.fx||0)+Math.abs(c.rearAxle?.fx||0)
                      +mass*load*(c.tune?.brakeAssist||0)
  const pedal=load?Math.min(work,dt*speed*brakingForce,dt*speed*mass*23*load):0
  // A handbrake pull slows the rear rotors. Once locked, sliding tyres
  // dissipate the remaining energy, not stationary discs.
  const lock=hand?Math.exp(-r.handTime/.29):0
  const rearWork=lock*mass*6.8*dt*speed*smooth(.3,6,speed)
  const cooling=.017+.056*clamp(speed/60)+.061*clamp(rain)
  const size=(mass/1500)**.78
  exchange(r.front,pedal*bias,dt,cooling,1610*size)
  exchange(r.rear,pedal*(1-bias)+rearWork,dt,cooling,1300*size)
  r.f=clamp(r.front.surface/860)
  r.r=clamp(r.rear.surface/860)
  c.heat=Math.max(r.f,r.r)
}
