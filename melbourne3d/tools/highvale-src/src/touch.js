// Touch has its own input surface. It drives the same actions as the keyboard.
const shapes={
 pause:'M8 5v14M16 5v14',
 map:'M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15m6-12v15',
 reset:'M4 11a8 8 0 1 1 2 7M4 4v7h7',
 view:'M2 7h5l2-3h6l2 3h5v13H2zM16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
 left:'M15 5l-7 7 7 7',right:'M9 5l7 7-7 7',
 gas:'M5 12l7-6 7 6M5 19l7-6 7 6',brake:'M5 9h14M5 15h14',
 drift:'M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14M19 12a7 7 0 1 1-14 0 7 7 0 1 1 14 0M12 9v3m0 3h.01',
 boost:'M14 2 5 14h6l-1 8 9-12h-6z',
 engine:'M12 2v10m-5-7a9 9 0 1 0 10 0',
 seat:'M3 20v-9l6-7h11v16zM3 11h17m-6 4h3',
 hail:'M5 14V7a1.5 1.5 0 0 1 3 0v5-8a1.5 1.5 0 0 1 3 0v8-9a1.5 1.5 0 0 1 3 0v9-6a1.5 1.5 0 0 1 3 0v9l2-3q3-2 2 2l-5 7H8z',
 stick:'M12 5v14M5 12h14'
}
const svg=id=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+shapes[id]+'"/></svg>'
const storageKey='highvale.touch.1'
const clamp=(v,min,max)=>Math.max(min,Math.min(max,v))
const code={left:'KeyA',right:'KeyD',gas:'KeyW',brake:'KeyS',drift:'Space',boost:'ShiftLeft',engine:'KeyI',seat:'KeyF',hail:'KeyG'}
const label={left:'Steer left',right:'Steer right',gas:'Gas',brake:'Brake',drift:'Drift',boost:'Nitro',engine:'Start',seat:'Enter',hail:'Hail',stick:'Walk'}

// Screen edge, distance in from edge, height up from bottom, width and height.
const drive={left:[0,.58,.63,1,1],right:[0,1.74,.63,1,1],boost:[0,.59,1.78,.86,.86],
 brake:[1,1.7,.72,.91,1.18],gas:[1,.56,.85,1,1.48],drift:[1,1.7,1.94,.86,.86],
 engine:[.5,0,.69,1,1],seat:[.5,0,1.9,.86,.86]}
const driveWide={...drive,seat:[0,2.83,.63,.86,.86],engine:[1,2.79,.63,.86,.86]}
const walk={stick:[0,1.1,1.2,1.92,1.92],seat:[1,.78,.82,1.24,1.24],hail:[1,.76,2.06,.86,.86]}
export function buttonLayout(driving,w,h,custom={}){
 const wide=driving&&w>h&&w>=340
 const unit=Math.max(44,Math.min(86,w/(wide?7.35:5.84),h/2.56))
 const layout={}
 for(const [id,[anchor,x,y,a,b]] of Object.entries(wide?driveWide:driving?drive:walk)){
   const [cx,cy,size]=Array.isArray(custom[id])?custom[id]:[]
   const scale=Number.isFinite(size)?clamp(size,.72,1.6):1
   const width=Math.max(42,a*unit*scale),height=Math.max(42,b*unit*scale)
   layout[id]={
     x:clamp(Number.isFinite(cx)?cx*w:w*anchor+(anchor===1?-1:1)*x*unit,width/2,w-width/2),
     y:clamp(Number.isFinite(cy)?cy*h:h-y*unit,height/2,h-height/2),width,height,scale
   }
 }
 return layout
}

export function touchControls(api,openMenu){
 const game=api.game
 document.documentElement.classList.add('mobile')
 const root=document.createElement('section')
 root.id='touch';root.hidden=true
 const button=(id,title)=>'<button type="button" data-tool="'+id+'" aria-label="'+title+'">'+svg(id)+'</button>'
 root.innerHTML='<div class="touchBar">'+button('pause','Pause')+button('map','Map')+'<i></i>'+button('reset','Recover car or locate it')+button('view','Change view, hold for cockpit')+'</div>'+
   '<div id="touchField"></div><div class="touchEditor" hidden><button data-edit="switch"></button><button data-edit="smaller" aria-label="Smaller">−</button><output></output><button data-edit="larger" aria-label="Larger">+</button><button data-edit="reset">Reset</button><button data-edit="save">Done</button></div>'
 document.getElementById('app').append(root)
 const field=root.querySelector('#touchField'),bar=root.querySelector('.touchBar'),editor=root.querySelector('.touchEditor')
 const view=bar.querySelector('[data-tool="view"]'),output=editor.querySelector('output')
 const fingers=new Map(),buttons={}
 let layouts={},driving=null,selected,layout,editorDone=null,layoutId,look=null
 try{
   const saved=JSON.parse(localStorage.getItem(storageKey))
   if(saved&&typeof saved==='object'&&!Array.isArray(saved))layouts=saved
 }catch{}
 function place(){
   const w=field.clientWidth,h=field.clientHeight
   layoutId=(innerWidth>innerHeight?'wide':'tall')+(driving?'Drive':'Walk')
   if(!layouts[layoutId]||typeof layouts[layoutId]!=='object')layouts[layoutId]={}
   layout=buttonLayout(driving,w,h,layouts[layoutId])
   for(const [id,b] of Object.entries(layout)){
     const el=buttons[id]
     Object.assign(el.style,{left:b.x+'px',top:b.y+'px',width:b.width+'px',height:b.height+'px',fontSize:Math.min(b.width,b.height)+'px'})
     el.classList.toggle('selected',!!editorDone&&id===selected)
   }
   if(editorDone)output.textContent=Math.round(layout[selected].scale*100)+'%'
 }
 function build(mode){
   releaseAll()
   driving=mode;selected=mode?'gas':'stick'
   view.hidden=!mode
   field.replaceChildren()
   for(const id of Object.keys(mode?drive:walk)){
     const el=document.createElement('button')
     el.type='button';el.dataset.pad=id;el.ariaLabel=label[id]
     el.innerHTML=id==='stick'?'<i>'+svg(id)+'</i>':svg(id)+(['left','right'].includes(id)?'':'<span>'+label[id]+'</span>')
     field.append(el);buttons[id]=el
   }
   if(editorDone)editor.firstElementChild.textContent=mode?'Drive':'Walk'
   place()
 }
 function adjust(dx,dy,scale){
   const b=layout[selected],w=field.clientWidth,h=field.clientHeight
   layouts[layoutId][selected]=[clamp((b.x+dx)/w,0,1),clamp((b.y+dy)/h,0,1),scale??b.scale]
   place()
 }
 function done(){
   if(!editorDone)return
   try{localStorage.setItem(storageKey,JSON.stringify(layouts))}catch{}
   const callback=editorDone
   editorDone=null;editor.hidden=true;bar.hidden=false;root.classList.remove('editing')
   hide();callback()
 }
 function edit(callback){
   root.hidden=false;editorDone=callback;editor.hidden=false;bar.hidden=true;root.classList.add('editing')
   build(true)
 }
 function editAction(e){
   switch(e.target.dataset.edit){
     case 'save':done();break
     case 'reset':layouts[layoutId]={};place();break
     case 'switch':build(!driving);break
     case 'smaller':adjust(0,0,layout[selected].scale-.1);break
     case 'larger':adjust(0,0,layout[selected].scale+.1);break
   }
 }
 // The browser can send a synthetic click to a newly revealed Back button,
 // or skip the click following a drag. Use pointer events for touch actions.
 root.addEventListener('touchstart',e=>e.preventDefault(),{passive:false})
 editor.onpointerdown=e=>{if(e.button===0){e.preventDefault();e.stopPropagation();editAction(e)}}
 editor.onclick=e=>{if(!e.detail)editAction(e)}
 const tap=k=>{game.key(k,true);game.key(k,false)}
 function joystick(e){
   const stick=buttons.stick.getBoundingClientRect()
   const x=(e.clientX-stick.left)/stick.width-.5,y=(e.clientY-stick.top)/stick.height-.5
   const d=Math.hypot(x,y),s=1/Math.max(.32,d)
   buttons.stick.firstChild.style.transform='translate('+x*s*66+'%,'+y*s*66+'%)'
   for(const [key,on] of [['KeyA',x<-.095],['KeyD',x>.095],['KeyW',y<-.095],['KeyS',y>.095],['ShiftLeft',d>.32]])game.key(key,on)
 }
 function release(id,cancel=true){
   const f=fingers.get(id)
   if(!f)return
   fingers.delete(id);clearTimeout(f.timer)
   f.button?.classList.remove('held')
   if(f.id==='look')look=null
   if(editorDone)return
   if(f.id==='view'&&!cancel&&!f.long)tap('KeyC')
   if(f.id==='stick'){
     buttons.stick.firstChild.style.transform=''
     for(const k of ['KeyW','KeyS','KeyA','KeyD','ShiftLeft'])game.key(k,false)
   }else if(code[f.id])game.key(code[f.id],false)
 }
 function releaseAll(){for(const id of fingers.keys())release(id)}
 function hide(){releaseAll();root.hidden=true;driving=null}
 root.addEventListener('pointerdown',e=>{
   if(editor.contains(e.target)||e.button!==0)return
   e.preventDefault()
   const button=e.target.closest('button')
   const id=button?.dataset.pad||button?.dataset.tool||'look'
   if(editorDone&&(!button||fingers.size))return
   if(id==='pause'||id==='map'){openMenu(id==='map'?'map':'root');return}
   if(id==='reset'){tap('KeyR');return}
   for(const f of fingers.values())if(f.id===id)return
   root.setPointerCapture(e.pointerId)
   const f={button,id,x:e.clientX,y:e.clientY}
   fingers.set(e.pointerId,f)
   if(editorDone){selected=id;place();return}
   button?.classList.add('held')
   if(id==='look')look=e.pointerId
   else if(id==='view')f.timer=setTimeout(()=>{f.long=true;tap('KeyJ')},440)
   else if(id==='stick')joystick(e)
   else game.key(code[id],true)
 })
 root.addEventListener('pointermove',e=>{
   const f=fingers.get(e.pointerId)
   if(!f)return
   const dx=e.clientX-f.x,dy=e.clientY-f.y
   f.x=e.clientX;f.y=e.clientY
   if(editorDone)adjust(dx,dy)
   else if(f.id==='stick')joystick(e)
   else if(look===e.pointerId){
     const sensitivity=1840/Math.max(530,innerWidth)
     game.look(dx*sensitivity,dy*sensitivity,api.time)
   }
 })
 root.addEventListener('pointerup',e=>release(e.pointerId,false))
 for(const event of ['pointercancel','lostpointercapture'])root.addEventListener(event,e=>release(e.pointerId))
 root.addEventListener('contextmenu',e=>e.preventDefault())
 window.addEventListener('resize',()=>{if(!root.hidden){releaseAll();place()}})
 window.addEventListener('blur',releaseAll)
 document.addEventListener('visibilitychange',()=>{if(document.hidden&&!root.hidden&&!editorDone)openMenu('root')})
 function sync(near){
   if(editorDone)return
   if(root.hidden)root.hidden=false
   if(driving!==game.driving)build(game.driving)
   const slow=Math.abs(game.car.speed)<=1.8
   const seatHidden=driving?!slow:!near
   if(buttons.seat.hidden!==seatHidden)buttons.seat.hidden=seatHidden
   if(driving){
     if(buttons.engine.hidden===slow)buttons.engine.hidden=!slow
     const title=game.car.engine?'Stop':'Start'
     if(buttons.engine.ariaLabel!==title)buttons.engine.ariaLabel=buttons.engine.lastChild.textContent=title
     if(buttons.seat.ariaLabel!=='Exit')buttons.seat.ariaLabel=buttons.seat.lastChild.textContent='Exit'
   }
 }
 return {edit,done,hide,sync,get editing(){return !!editorDone}}
}
