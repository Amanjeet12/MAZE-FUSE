import {W,H,cell,center,colors,createGame,controls,advance,makeField,interpolationAlpha} from './engine.mjs'
import {Scene} from './scene.mjs'
import {Diagnostics} from './performance.mjs'
import {isLocalPlantEvent} from './viewmodel.mjs'
const $=id=>document.getElementById(id)
const touch=matchMedia('(pointer:coarse)').matches
let scene
try{scene=new Scene($('world'))}catch(e){$('world').style.background='#243e39';$('toast').hidden=false;$('toast').textContent='WebGL 2 is required. Use a current browser with hardware acceleration.';for(const id of ['solo','escape','create','join'])$(id).disabled=true;throw e}
const diagnostics=new Diagnostics(scene.renderer)
let layout='classic',theme='temple',screen='menu',g=null,meId='you',mode='battle',room=null,paused=false,finished=false,yaw=0,pitch=0,seq=0,drops=0,onlineBusy=false,roundStamp=0,lastTick=performance.now(),lastStep=Date.now(),eventId=0
let lastStat=0,pollTimer=0,toastTimer=0,lockWanted=false,drag=null,roundNonce=0,busy=false
const token=crypto.randomUUID(),keys=new Set(),held=new Set()
let audio
const name=()=>($('name').value.trim()||'Explorer').slice(0,14)
try{$('name').value=localStorage.getItem('maze-fuse-name')||''}catch{}
function saveName(){try{localStorage.setItem('maze-fuse-name',name())}catch{}}
function sound(kind){
 try{
  audio??=new AudioContext();if(audio.state==='suspended')audio.resume().catch(()=>{})
  const t=audio.currentTime,osc=audio.createOscillator(),gain=audio.createGain()
  osc.type=kind==='blast'?'sawtooth':'sine';osc.frequency.setValueAtTime(kind==='blast'?125:kind==='pickup'?540:310,t);osc.frequency.exponentialRampToValueAtTime(kind==='blast'?30:kind==='pickup'?900:180,t+.15)
  gain.gain.setValueAtTime(kind==='blast'?.055:.032,t);gain.gain.exponentialRampToValueAtTime(.0001,t+.23);osc.connect(gain).connect(audio.destination);osc.start();osc.stop(t+.24)
 }catch{}
}
function toast(msg){clearTimeout(toastTimer);$('toast').textContent=msg;$('toast').hidden=false;toastTimer=setTimeout(()=>$('toast').hidden=true,2600)}
function show(view){
 screen=view;for(const id of ['menu','lobby','hud'])$(id).hidden=(id==='hud'?view!=='game':id!==view)
 $('joinBox').hidden=true;$('roundMenu').hidden=true
}
function preview(){
 g=createGame([{id:'demo',name:'Explorer',skin:0,bot:false}],layout,theme,'escape',Date.now())
 scene.setup(g);meId='demo';eventId=0
}
function mapDraw(canvas,field,theme,p=null,game=null){
 const c=canvas.getContext('2d'),w=canvas.width/W,h=canvas.height/H
 c.clearRect(0,0,canvas.width,canvas.height)
 field.forEach((v,i)=>{
  const x=i%W*w,y=Math.floor(i/W)*h
  c.fillStyle=v===1?(theme==='neon'?'#45638d':'#657f6c'):v===2?(theme==='neon'?'#b47b4c':'#ae804c'):'#192e2d'
  if(v>2)c.fillStyle=['#6eeaf5','#ffb766','#6afca7'][v-3]
  c.fillRect(x+.6,y+.6,w-1.2,h-1.2)
 })
 if(!game)return
 for(const b of game.bombs){const [x,z]=center(b.i);c.fillStyle='#ffce61';c.beginPath();c.arc(x*w,z*h,Math.min(w,h)*.23,0,Math.PI*2);c.fill()}
 for(const f of game.flames){c.fillStyle='#f45b38';c.fillRect(f.i%W*w,Math.floor(f.i/W)*h,w,h)}
 if(game.mode==='escape'){const [x,z]=center(game.exit);c.fillStyle='#7bffc4';c.fillRect(x*w-w*.29,z*h-h*.29,w*.58,h*.58)}
 if(p){
  c.save();c.translate(p.x*w,p.z*h);c.rotate(p.yaw);c.fillStyle='#fff';c.shadowColor='#000';c.shadowBlur=3
  c.beginPath();c.moveTo(0,-h*.58);c.lineTo(-w*.36,h*.36);c.lineTo(w*.36,h*.36);c.closePath();c.fill();c.restore()
 }
}
for(const b of document.querySelectorAll('.map')){
 mapDraw(b.querySelector('canvas'),makeField(b.dataset.layout),b.dataset.theme)
 b.onclick=()=>{document.querySelectorAll('.map').forEach(a=>a.classList.toggle('active',a===b));layout=b.dataset.layout;theme=b.dataset.theme;preview()}
}
preview()
function getInput(){
 const on=(...xs)=>xs.some(x=>keys.has(x)||held.has(x))
 return {mx:Number(on('KeyD','right'))-Number(on('KeyA','left')),mz:Number(on('KeyW','ArrowUp','up'))-Number(on('KeyS','ArrowDown','down')),yaw,seq:++seq,drop:drops}
}
function freeze(){keys.clear();held.clear();drag=null}
function setGame(newGame,id){
 const fresh=roundStamp!==newGame.start||screen!=='game'
 g=newGame;meId=id;mode=g.mode
 if(fresh){
  roundStamp=g.start;eventId=0;paused=false;finished=false;drops=0;freeze()
  const p=g.players.find(p=>p.id===id)||g.players[0]
  yaw=p.yaw;pitch=0;scene.setup(g);scene.camera.position.set(p.x,.83,p.z);show('game')
  $('mission').textContent=g.mode==='escape'?'FIND THE GREEN EXIT':'LAST PLAYER STANDING'
  $('helpLine').textContent=touch?'Swipe to look · Tap BOMB to drop': 'WASD Move · Mouse / drag Look · Space Drop bomb · Esc Menu'
  if(room&&!document.pointerLockElement&&!touch)toast('Click the arena to capture the mouse. You can also drag to look.')
 }
}
function local(escape=false){
 saveName();room=null;mode=escape?'escape':'battle';roundNonce++
 const players=[{id:'you',name:name(),skin:0,bot:false}]
 if(!escape)for(let j=1;j<4;j++)players.push({id:'bot'+j,name:['','Spark','Bolt','Echo'][j],skin:j,bot:true})
 setGame(createGame(players,layout,theme,mode,Date.now()),'you');enterPointer();sound('plant')
}
function enterPointer(){
 if(touch)return
 const canvas=scene.renderer.domElement
 if(document.pointerLockElement||!canvas.requestPointerLock)return
 lockWanted=true
 try{const r=canvas.requestPointerLock();if(r?.catch)r.catch(()=>{lockWanted=false;toast('Mouse look via drag enabled. Use Left/Right arrows to turn.')})}catch{lockWanted=false}
}
function unlock(){lockWanted=false;if(document.pointerLockElement)document.exitPointerLock()}
function pause(){
 if(screen!=='game'||finished)return
 paused=true;freeze();unlock()
 $('roundMenu').hidden=false;$('resultLabel').textContent='';$('resultTitle').textContent=room?'Match menu':'Paused';$('resultDesc').textContent=room?'The battle continues online.':'Resume when you are ready.'
 $('resume').hidden=false;$('again').hidden=true;$('backLobby').hidden=true
}
function resume(){
 paused=false;$('roundMenu').hidden=true;enterPointer()
}
function drop(){if(screen==='game'&&!paused&&!finished&&g.clock>=g.start){drops++}}
function result(){
 if(finished)return;finished=true;freeze();unlock()
 const p=g.players.find(p=>p.id===meId),won=g.winner===meId
 $('resultLabel').textContent=g.mode==='escape'?'ESCAPE MODE':'MATCH COMPLETE'
 $('resultTitle').textContent=won?(g.mode==='escape'?'You escaped!':'Victory!'):g.winner===''?(g.result==='timeout'?'Time’s up':g.mode==='escape'?'Knocked out':'Draw'):(g.players.find(p=>p.id===g.winner)?.name||'Opponent')+' wins'
 $('resultDesc').textContent='Crates broken: '+(p?.broken||0)+'  ·  Knockouts: '+(p?.frags||0)
 $('roundMenu').hidden=false;$('resume').hidden=true;$('again').hidden=!!room&&room.players[0]?.id!==meId;$('backLobby').hidden=!room||room.players[0]?.id!==meId
 if(room&&room.players[0]?.id!==meId)$('resultDesc').textContent+=' · Waiting for host'
}
function retire(){
 const old=room;room=null;roundNonce++;clearTimeout(pollTimer);onlineBusy=false;freeze();unlock();paused=finished=false;show('menu');preview()
 if(old)request({action:'leave',code:old.code}).catch(()=>{})
}
async function request(data){
 const response=await fetch('/api/room',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({token,...data}),signal:AbortSignal.timeout(6000)})
 const value=await response.json()
 if(value.error)throw new Error(value.error)
 return value
}
function lobbyView(){
 show('lobby');g=null;$('codeShow').textContent=room.code
 $('members').replaceChildren()
 for(let i=0;i<4;i++){
  const p=room.players[i],div=document.createElement('div'),title=document.createElement('b'),status=document.createElement('span')
  div.className='member';title.textContent=p?.name||(room.bots?'Bot slot':'Waiting…');status.textContent=p?(p.id===room.me?'YOU ':'')+(i===0?'HOST':'PLAYER'):(room.bots?'BOT':'OPEN')
  if(p)title.style.color=colors[p.skin];div.append(title,status);$('members').append(div)
 }
 const host=room.players[0]?.id===room.me
 $('bots').hidden=!host;$('bots').textContent='Bots '+(room.bots?'ON':'OFF');$('start').hidden=!host;$('start').disabled=!room.bots&&room.players.length<2
}
function accept(r){
 if(!room||room.code!==r.code||r.rev<room.rev)return
 room=r
 if(r.game)setGame(r.game,r.me)
 else lobbyView()
}
async function poll(nonce){
 if(!room||nonce!==roundNonce)return
 if(onlineBusy){pollTimer=setTimeout(()=>poll(nonce),110);return}
 onlineBusy=true
 const localRoom=room
 let netStart=null
 try{
  const c=getInput();if(paused||finished){c.mx=c.mz=0}
  if(diagnostics.active&&screen==='game')netStart=performance.now()
  const r=await request({action:'sync',code:localRoom.code,round:g?.start,...c})
  if(nonce===roundNonce){
   if(netStart!==null)diagnostics.sync(performance.now()-netStart,true)
   netStart=null
   accept(r)
  }
 }catch(e){if(nonce===roundNonce){if(netStart!==null)diagnostics.sync(performance.now()-netStart,false);if(/expired|missing/.test(e.message)){retire();toast(e.message);return}toast('Reconnecting to room…')}}
 finally{if(nonce===roundNonce){onlineBusy=false;pollTimer=setTimeout(()=>poll(nonce),screen==='game'&&!finished?100:750)}}
}
async function connect(action){
 if(busy)return;busy=true;saveName()
 try{
  const r=await request({action,code:$('roomCode').value.toUpperCase(),name:name(),layout,theme})
  roundNonce++;room=r;accept(r);poll(roundNonce)
 }catch(e){toast(e.message||'Could not connect')}
 finally{busy=false}
}
async function roomAction(action){
 if(!room)return
 const old=room.code
 try{const r=await request({action,code:old});if(room?.code===old)accept(r)}catch(e){toast(e.message)}
}
$('solo').onclick=()=>local(false);$('escape').onclick=()=>local(true)
$('create').onclick=()=>connect('create');$('join').onclick=()=>{$('joinBox').hidden=false;$('roomCode').focus()}
$('cancelJoin').onclick=()=>$('joinBox').hidden=true
$('joinForm').onsubmit=e=>{e.preventDefault();connect('join')}
$('start').onclick=()=>roomAction('start');$('bots').onclick=()=>roomAction('bots')
$('leave').onclick=retire;$('quit').onclick=retire;$('pauseBtn').onclick=pause;$('resume').onclick=resume
$('again').onclick=()=>room?roomAction('start'):local(mode==='escape')
$('backLobby').onclick=()=>roomAction('lobby')
$('copy').onclick=async()=>{const link=location.origin+location.pathname+'#'+room.code;try{await navigator.clipboard.writeText(link);toast('Invite link copied')}catch{prompt('Copy invite link',link)}}
if(/^#[A-Z0-9]{6}$/i.test(location.hash)){$('roomCode').value=location.hash.slice(1).toUpperCase();$('joinBox').hidden=false}
document.addEventListener('visibilitychange',()=>{if(document.hidden)diagnostics.skip()})
window.addEventListener('keydown',e=>{
 // Diagnostics controls remain available on the pause/results screen.
 if(!e.repeat&&screen==='game'){
  if(e.code==='KeyP'){e.preventDefault();diagnostics.toggle();return}
  if(diagnostics.active&&e.code==='KeyR'){e.preventDefault();diagnostics.toggleRecord();return}
  if(diagnostics.active&&e.code==='KeyJ'){e.preventDefault();diagnostics.download();return}
 }
 if(screen!=='game')return
 if(e.code==='Escape'){if(!finished){if(!paused)pause();else resume()}return}
 if(paused||finished)return
 if(['Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','KeyW','KeyA','KeyS','KeyD'].includes(e.code))e.preventDefault()
 keys.add(e.code)
 if(e.code==='Space'&&!e.repeat)drop()
})
window.addEventListener('keyup',e=>keys.delete(e.code))
window.addEventListener('blur',()=>{if(screen==='game')freeze()})
document.addEventListener('pointerlockchange',()=>{
 if(document.pointerLockElement){lockWanted=true}
 else if(lockWanted){lockWanted=false;if(screen==='game'&&!finished&&!paused)pause()}
})
document.addEventListener('pointerlockerror',()=>{lockWanted=false})
const canvas=scene.renderer.domElement
function look(dx,dy){yaw=(yaw+dx*.0032)%(Math.PI*2);pitch=Math.max(-1.23,Math.min(1.23,pitch-dy*.0027))}
document.addEventListener('mousemove',e=>{if(document.pointerLockElement&&screen==='game'&&!paused&&!finished)look(e.movementX,e.movementY)})
canvas.addEventListener('pointerdown',e=>{
 if(screen!=='game'||paused||finished)return
 if(!touch&&e.pointerType==='mouse'&&!document.pointerLockElement)enterPointer()
 if(!document.pointerLockElement){drag={x:e.clientX,y:e.clientY,id:e.pointerId};canvas.setPointerCapture(e.pointerId)}
})
canvas.addEventListener('pointermove',e=>{if(drag?.id===e.pointerId&&!document.pointerLockElement){look(e.clientX-drag.x,e.clientY-drag.y);drag.x=e.clientX;drag.y=e.clientY}})
canvas.addEventListener('lostpointercapture',()=>drag=null)
for(const b of document.querySelectorAll('[data-move]')){
 b.onpointerdown=e=>{e.preventDefault();b.setPointerCapture(e.pointerId);held.add(b.dataset.move)}
 b.onlostpointercapture=()=>held.delete(b.dataset.move)
}
$('dropBtn').onpointerdown=e=>{e.preventDefault();drop()}
function stats(){
 if(!g)return
 const p=g.players.find(p=>p.id===meId)
 if(!p)return
 let remaining=Math.max(0,Math.min(115,Math.ceil((g.end-g.clock)/1000)))
 $('time').textContent=Math.floor(remaining/60)+':'+String(remaining%60).padStart(2,'0')
 $('alive').textContent=g.players.filter(p=>p.alive).length+'/'+g.players.length
 $('bombStat').textContent=Math.max(0,p.capacity-g.bombs.filter(b=>b.owner===p.id).length)+'/'+p.capacity
 $('rangeStat').textContent=p.range;$('speedStat').textContent=p.speed+1
 const count=Math.ceil((g.start-g.clock)/1000);$('countdown').textContent=count>0?count:''
 $('notice').textContent=!p.alive&&!finished?'Eliminated · spectating':g.mode==='escape'?'Locate the green exit':''
 mapDraw($('minimap'),g.field,g.theme,p,g)
}
function frame(t){
 const dt=Math.min(.075,(t-lastTick)/1000);lastTick=t;const now=Date.now()
 if(screen==='menu'&&g){scene.render(g,g.players[0],0,0,t,dt,true)}
 if(screen==='game'&&g){
  const profile=(!document.hidden&&!paused&&!finished&&g.clock>=g.start)?diagnostics.begin(t):null
  if(!profile&&diagnostics.active)diagnostics.skip()
  let mark=profile?performance.now():0,explosions=0
  let p=g.players.find(p=>p.id===meId)
  if(!paused&&!finished){
   if(keys.has('ArrowLeft'))yaw-=dt*1.65
   if(keys.has('ArrowRight'))yaw+=dt*1.65
  }
  if(!room&&!finished){
   if(paused){
    let change=now-lastStep;g.clock+=change;g.start+=change;g.end+=change;for(const b of g.bombs)b.until+=change;for(const f of g.flames)f.until+=change;for(const a of g.players)a.aiAt+=change
   }else{
    controls(g,meId,getInput())
    advance(g,now)
    if(!p?.alive&&g.winner===null){g.winner='';g.result='eliminated'}
   }
  }
  if(profile){profile.simulation=performance.now()-mark;mark=performance.now()}
  if(g.winner!==null)result()
  for(const ev of g.events)if(ev.id>eventId){
   eventId=ev.id
   if(profile&&ev.type==='blast')explosions++
   // Authoritative successful placement only. Rejected requests and bots do
   // not animate the local hands; skip stale events following a reconnect.
   if(!paused&&!finished&&isLocalPlantEvent(ev,p,g.clock)){
    scene.playPlant();sound('plant')
   }
   if(ev.type==='blast'||ev.type==='crate')scene.burst(ev.cell,ev.type)
   if(ev.type==='blast'||(ev.type==='pickup'&&ev.owner===meId))sound(ev.type)
  }
  // Solo games share the same clock as the renderer. Online snapshots have
  // their own server clock, so retain the separate network smoothing path.
  const alpha=room?null:interpolationAlpha(g,now,paused||finished)
  if(profile)profile.effects=performance.now()-mark
  if(p)scene.render(g,p,yaw,pitch,t,dt,false,alpha,profile,!paused&&!finished)
  if(profile)mark=performance.now()
  const hudRefreshed=t-lastStat>80
  if(hudRefreshed){lastStat=t;stats()}
  if(profile){
   profile.hud=performance.now()-mark
   diagnostics.end(profile,{
    moving:!!p&&(p.mx!==0||p.mz!==0),handsVisible:scene.hands.visible,planting:scene.hands.planting,
    cameraYaw:yaw,cameraPitch:pitch,cameraX:scene.camera.position.x,cameraZ:scene.camera.position.z,
    bombs:g.bombs.length,flames:g.flames.length,explosions,particles:scene.particles.length,
    bots:g.players.filter(p=>p.bot&&p.alive).length,online:!!room,layout:g.layout,theme:g.theme,mode:g.mode,hudRefreshed
   })
  }
 }else if(diagnostics.active)diagnostics.skip()
 lastStep=now;requestAnimationFrame(frame)
}
requestAnimationFrame(frame)
