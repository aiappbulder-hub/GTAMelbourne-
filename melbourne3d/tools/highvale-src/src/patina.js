import * as T from 'three'

// Shared scans. Keep spatial masks separate from the photographed surface.
export const scans={}
export async function loadScans(){
  const loader=new T.TextureLoader()
  await Promise.all(['rusty_metal','weathered_planks','worn_plaster_wall','park_dirt'].map(async id=>{
    const src=new URL('../assets/env/'+id+'.jpg',import.meta.url)
    const texture=await loader.loadAsync(src.href)
    texture.wrapS=texture.wrapT=T.RepeatWrapping
    texture.anisotropy=4
    texture.colorSpace=T.SRGBColorSpace
    scans[id]={value:texture}
  }))
}
