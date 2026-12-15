import * as T from 'three'
// Adapted Riverbend look presets. Blend in linear colour before exposure.
export const skies={
  night:['Midnight',0,.21,0,0x604538,0x15151b,.0028],
  dawn:['Dawn',.39,.42,0,0xe5a387,0x536fac,.0034],
  midday:['Midday',1,.21,0,0xc6dcea,0x427fc6,.00255],
  overcast:['Overcast',.47,.77,0,0xaababf,0x526472,.00375],
  goldenDrizzle:['Golden drizzle',.61,.83,.43,0xfab666,0x796e72,.0035],
  sunsetRain:['Sunset rain',.38,.82,.53,0xf78e66,0x614f75,.0039],
  dusk:['Dusk',.17,.46,0,0xb48083,0x202753,.0031],
  storm:['Thunderstorm',.086,.96,.90,0x465064,0x131a2b,.0042]
}
export const atmosphere={day:{value:0},cloudiness:{value:.21},horizon:{value:new T.Color(0x604538)},zenith:{value:new T.Color(0x15151b)},flash:{value:0},mistRate:{value:.0028}}
export const uniformSky='uniform float day,cloudiness,flash,mistRate;uniform vec3 horizon,zenith;'
const c=new T.Color()
export function weather(p,selection,scene){
  const t=p.time,cycle=['night','dawn','midday','overcast','goldenDrizzle','sunsetRain','dusk','storm']
  const i=Math.floor(t/62)%8
  let a=skies[selection]||skies[cycle[i]],b=skies[selection]||skies[cycle[(i+1)%8]]
  const k=T.MathUtils.smoothstep(t%62,49,62)
  const mix=j=>a[j]+(b[j]-a[j])*k
  atmosphere.day.value=p.day=mix(1)
  atmosphere.cloudiness.value=mix(2)
  p.rain=mix(3)
  p.wet=p.rain
  atmosphere.mistRate.value=scene.fog.density=mix(6)
  atmosphere.horizon.value.set(a[4]).lerp(c.set(b[4]),k)
  atmosphere.zenith.value.set(a[5]).lerp(c.set(b[5]),k)
  scene.fog.color.copy(atmosphere.horizon.value)
  let f=(t+8.6)%13.9
  p.flash=atmosphere.flash.value=p.rain>.72?(.96*Math.exp(-26*f)+(f>.149?.55*Math.exp(-13*(f-.15)):0)):0
  return k>.5?b[0]:a[0]
}

