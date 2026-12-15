import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'

export const webPack=true

export async function loadM8(){
  const loader=new GLTFLoader()
  const folder=new URL('../assets/bmw/',import.meta.url)
  if(!webPack)return loader.loadAsync(new URL('m8.glb',folder).href)

  const response=await fetch(new URL('m8.glb.gz',folder))
  if(!response.ok)throw new Error('BMW M8 download failed ('+response.status+')')
  // Some CDNs mark .gz as Content-Encoding: gzip and the browser decodes it.
  // Inspect the first byte without buffering the entire compressed file.
  const reader=response.body.getReader()
  const first=await reader.read()
  if(first.done)throw new Error('BMW M8 download is empty')
  const stream=new ReadableStream({
    start(controller){controller.enqueue(first.value)},
    async pull(controller){
      const chunk=await reader.read()
      if(chunk.done)controller.close()
      else controller.enqueue(chunk.value)
    },
    cancel(reason){return reader.cancel(reason)}
  })
  const data=first.value[0]===0x1f?stream.pipeThrough(new DecompressionStream('gzip')):stream
  return loader.parseAsync(await new Response(data).arrayBuffer(),folder.href)
}
