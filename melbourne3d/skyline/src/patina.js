import * as T from 'three'
// World-space masks, packed once at startup. Red is exposed aggregate,
// green is drainage from joints, blue is irregular hairline fracturing.
export function ageAtlas(){
  let state=39133241
  const rng=()=>(state=Math.imul(1664525,state)+1013904223>>>0)/4294967296
  const n=1024,d=new Uint8Array(n*n*4)
  const c=document.createElement('canvas');c.width=c.height=n
  const ctx=c.getContext('2d')
  ctx.fillStyle='#000';ctx.fillRect(0,0,n,n)
  function fracture(x,y,a,len,width,depth){
    ctx.beginPath();ctx.moveTo(x,y)
    const branches=[]
    for(let i=0;i<len;i++){
      a+=.75*(rng()-.5)
      x+=5.43*Math.cos(a)+4*(rng()-.5)
      y+=5.43*Math.sin(a)+4*(rng()-.5)
      ctx.lineTo(x,y)
      if(depth>0&&rng()<.048)branches.push([x,y,a+Math.sign(rng()-.5)*.87])
    }
    for(const [w,opacity] of [[6,.08],[2,.33],[1,.69]]){
      ctx.lineWidth=w*width;ctx.strokeStyle='rgba(0,0,255,'+opacity+')';ctx.stroke()
    }
    for(const v of branches)fracture(...v,len*.32,width*.66,depth-1)
  }
  for(let i=0;i<14;i++)fracture(120+rng()*784,110+rng()*804,rng()*6.28,21+rng()*38,.43+rng()*.84,2)
  ctx.globalCompositeOperation='lighter'
  for(let i=0;i<132;i++){
    const x=rng()*n,w=1+37*rng()**4,amount=.11+.48*rng()
    for(let j=0;j<7;j++){
      const s=(.052+rng())*w,y=rng()*n
      for(let r=-1;r<=1;r++){
        const g=ctx.createLinearGradient(0,y+r*n-357,0,y+r*n+357)
        g.addColorStop(0,'black');g.addColorStop(.5,'rgba(0,255,0,'+amount+')');g.addColorStop(1,'black')
        ctx.fillStyle=g;ctx.fillRect(x+s*.7,y+r*n-357,s*.32+1,714)
      }
    }
  }
  const pixels=ctx.getImageData(0,0,n,n).data
  const height=new Float32Array(n*n)
  for(let unit=128;unit>=1;unit>>=1){
    const dim=n/unit,mask=dim-1
    const v=Float32Array.from({length:dim*dim},()=>rng()-.5)
    const strength=unit**.131
    for(let y=0,idx=0;y<n;y++){
      const k=y/unit|0,l=k*dim,m=((k+1)&mask)*dim,t=(y%unit)/unit
      for(let x=0;x<n;x++,idx++){
        const i=x/unit|0,j=(i+1)&mask,s=(x%unit)/unit
        height[idx]+=((v[l+i]*(1-s)+v[l+j]*s)*(1-t)+(v[m+i]*(1-s)+v[m+j]*s)*t)*strength
      }
    }
  }
  for(let i=0,j=0;i<n*n;i++,j+=4){
    d[j]=Math.max(0,Math.min(255,129+height[i]*46))
    d[j+1]=pixels[j+1];d[j+2]=pixels[j+2];d[j+3]=255
  }
  const map=new T.DataTexture(d,n,n);map.wrapS=map.wrapT=T.RepeatWrapping
  map.generateMipmaps=true;map.magFilter=T.LinearFilter;map.minFilter=T.LinearMipmapLinearFilter
  map.anisotropy=4;map.needsUpdate=true
  return map
}
