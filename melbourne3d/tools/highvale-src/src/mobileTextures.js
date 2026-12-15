import {isMobile} from './mobileQuality.js'

// All three loaders (traffic, native rigs, M8) share two decode slots.
// Hold a slot until the oversized bitmaps for that car have been released.
const waiting=[]
let active=0,limited=isMobile
export function configureMobileTextures(quality){
  limited=isMobile&&quality!==2
}

export function loadVehicleAsset(load){
  if(!isMobile)return load()
  return new Promise((resolve,reject)=>{
    async function run(){
      active++
      try{resolve(await load())}
      catch(error){reject(error)}
      finally{active--;waiting.shift()?.()}
    }
    if(active<2)run()
    else waiting.push(run)
  })
}

// Track the shared image, not the material. Lamp maps, tyre normals and
// cloned liveries can have several Texture objects referencing one Source.
const channels=['map','normalMap','metalnessMap','roughnessMap','aoMap','alphaMap','emissiveMap',
  'clearcoatMap','clearcoatNormalMap','clearcoatRoughnessMap','specularColorMap','specularIntensityMap']

function collect(roots){
  const images=new Map(),materials=new Set()
  function add(texture,cap){
    if(!texture?.isTexture||texture.isCanvasTexture||texture.isDataTexture||
      texture.isCompressedTexture||texture.isRenderTargetTexture)return
    const image=texture.image
    if(!image?.width||!image.height)return
    let entry=images.get(image)
    if(!entry){entry={cap,textures:new Set()};images.set(image,entry)}
    entry.cap=Math.max(entry.cap,cap)
    entry.textures.add(texture)
  }
  function visit(node){
    if(!node.material)return
    for(const material of Array.isArray(node.material)?node.material:[node.material]){
      if(!material||materials.has(material))continue
      materials.add(material)
      const paint=material.userData?.role==='paint'||/paint|livery|skin|wrap/i.test(material.name)
      for(const key of channels)add(material[key],key==='map'&&paint?2048:1024)
    }
  }
  for(const root of roots){
    if(root?.isTexture)add(root,1024)
    else root?.traverse(visit)
  }
  return images
}

async function resizeImage(image,cap){
  const scale=cap/Math.max(image.width,image.height)
  const width=Math.max(1,Math.round(image.width*scale))
  const height=Math.max(1,Math.round(image.height*scale))
  if(typeof createImageBitmap==='function'){
    try{
      const bitmap=await createImageBitmap(image,{resizeWidth:width,resizeHeight:height,
        resizeQuality:'high',premultiplyAlpha:'none',colorSpaceConversion:'none'})
      if(bitmap.width===width&&bitmap.height===height)return bitmap
      bitmap.close()
    }catch{} // Older WebKit versions do not implement bitmap resize options.
  }
  const canvas=document.createElement('canvas')
  canvas.width=width;canvas.height=height
  const ctx=canvas.getContext('2d')
  if(!ctx)return image
  ctx.imageSmoothingQuality='high'
  ctx.drawImage(image,0,0,width,height)
  return canvas
}

async function shrink(images){
  for(const [image,{textures,cap}] of images){
    if(Math.max(image.width,image.height)<=cap)continue
    const small=await resizeImage(image,cap)
    if(small===image)continue
    for(const texture of textures){
      texture.image=small
      texture.needsUpdate=true
    }
    image.close?.()
  }
}

export async function prepareVehicleMaps(...roots){
  if(limited)await shrink(collect(roots))
}

export async function prepareMobileTextures(renderer,scene,showroom,samples,quality){
  if(!isMobile)return
  const roots=[showroom.m8?.root,...showroom.models,...samples]
  for(const rig of showroom.originals){
    if(rig)roots.push(rig.body,...rig.wheels,...(rig.brakes||[]))
  }
  for(const node of scene.children)if(node.name.startsWith('Traffic / '))roots.push(node)
  const images=collect(roots)
  if(quality!==2)await shrink(images)
  // Upload once during loading. Keep Three's original samplers and UV
  // transforms intact for both driving and parked copies.
  for(const {textures} of images.values())for(const texture of textures)renderer.initTexture(texture)
}
