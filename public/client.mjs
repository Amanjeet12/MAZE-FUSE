import {W,H,cell,center,colors,createGame,controls,advance,makeField,interpolationAlpha} from './engine.mjs'
import {Scene} from './scene.mjs'
import {RoomMovement,ROOM_POLL_MS} from './room-movement.mjs'
import {RoomSocket} from './room-socket.mjs'
import {characterId,characterInfo,characterColor} from './characters.mjs'
import {CharacterPicker} from './character-picker.mjs'
import {RoomVoice} from './room-voice.mjs'
import {VoicePanel} from './voice-panel.mjs'
import {GraphicsQuality,validQuality,qualityLabel} from './graphics-quality.mjs'
import {GraphicsMenu} from './graphics-menu.mjs'
import {isChristmas,christmasMapColors} from './christmas-theme.mjs'
import {arenaName,roomEntry} from './arena-config.mjs'
import {SpatialAudio} from './spatial-audio.mjs'
import {Diagnostics} from './performance.mjs'
import {isLocalPlantEvent} from './viewmodel.mjs'
const $=id=>document.getElementById(id)
const touch=matchMedia('(pointer:coarse)').matches
// BEGIN optional analytics bridge
// The game must start and continue if analytics is missing, blocked, or broken.
// Do not await the optional import or let telemetry errors reach the frame loop.
function createOptionalPlayerStats({choice,storage,load=()=>import('./player-stats.mjs'),warn=error=>console.warn('Player stats unavailable; gameplay continues.',error)}={}){
 let impl=null,round=null,active=false,enabled=false,failed=false
 function unavailable(error){
  if(failed)return
  failed=true
  const previous=impl;impl=null
  try{previous?.stopTimer()}catch{}
  if(choice){choice.checked=false;choice.disabled=true;choice.title='Player statistics unavailable; gameplay is unaffected.'}
  try{warn(error)}catch{}
 }
 function call(method,args){
  if(!impl||failed)return
  try{
   const result=impl[method](...args)
   if(result&&typeof result.then==='function')Promise.resolve(result).catch(unavailable)
  }catch(error){unavailable(error)}
 }
 function persist(){
  try{
   storage?.setItem('maze-fuse-stats-enabled',enabled?'on':'off')
   if(!enabled)storage?.removeItem('maze-fuse-stats-guest')
  }catch{}
 }
 const facade={
  prepare(info){round=info;active=false;call('prepare',[info])},
  activity(value){
   value=!!value
   if(active===value)return
   active=value;call('activity',[value])
  },
  finish(outcome,score){round=null;active=false;call('finish',[outcome,score])}
 }
 // Older cached HTML or a missing preference control is safe: no stats.
 if(!choice)return facade
 try{enabled=storage?.getItem('maze-fuse-stats-enabled')!=='off'}catch{enabled=true}
 choice.checked=enabled
 choice.addEventListener('change',()=>{
  enabled=choice.checked;persist();call('setEnabled',[enabled])
  if(enabled&&round){call('prepare',[round]);if(active)call('activity',[true])}
 })
 Promise.resolve().then(load).then(({PlayerStats})=>{
  if(failed)return
  const instance=new PlayerStats({storage})
  impl=instance;call('setEnabled',[enabled])
  if(round){call('prepare',[round]);if(active)call('activity',[true])}
 }).catch(unavailable)
 return facade
}
// END optional analytics bridge
let statsStorage
try{statsStorage=window.localStorage}catch{}
const playerStats=createOptionalPlayerStats({choice:$('playerStatsChoice'),storage:statsStorage})
let savedQuality='auto'
try{const v=localStorage.getItem('maze-fuse-graphics');if(validQuality(v))savedQuality=v}catch{}
let scene
try{scene=new Scene($('world'),savedQuality==='auto'?'medium':savedQuality)}catch(e){$('world').style.background='#243e39';$('toast').hidden=false;$('toast').textContent='WebGL 2 is required. Use a current browser with hardware acceleration.';for(const id of ['solo','escape','create','join'])$(id).disabled=true;throw e}
document.body.dataset.feedbackWebgl2='true'
const diagnostics=new Diagnostics(scene.renderer)
const roomMotion=new RoomMovement()
let networkView=null
const graphics=new GraphicsQuality(savedQuality,(tier,mode)=>{
 scene.setGraphicsTier(tier)
 syncGraphicsUI()
})
const graphicsMenu=new GraphicsMenu(document,mode=>{
 graphics.setMode(mode,performance.now())
 try{localStorage.setItem('maze-fuse-graphics',graphics.mode)}catch{}
})
function syncGraphicsUI(){
 document.body.dataset.feedbackGraphicsTier=graphics.tier
 const text=qualityLabel(graphics.tier)+' · render '+scene.renderer.getPixelRatio().toFixed(2)+'×'
 graphicsMenu.setMode(graphics.mode)
 for(const el of document.querySelectorAll('[data-graphics-status]'))el.textContent=text
}
syncGraphicsUI()
window.addEventListener('resize',syncGraphicsUI)
const initialMap=document.querySelector('.map.active')
let layout=initialMap.dataset.layout,theme=initialMap.dataset.theme,screen='menu',g=null,meId='you',mode='battle',room=null,paused=false,finished=false,yaw=0,pitch=0,seq=0,drops=0,roundStamp=0,lastTick=performance.now(),lastStep=Date.now(),eventId=0
let loadingRound=null,lastPreview=-Infinity,lastStat=0,toastTimer=0,lockWanted=false,drag=null,busy=false
const keys=new Set(),held=new Set()
let transport=null,inputTimer=0,pingTimer=0,roomActionBusy=false,lastLobbyInput=-Infinity
let selectedCharacter='bomber',pendingRoomAction=null
try{selectedCharacter=characterId(localStorage.getItem('maze-fuse-character'))}catch{}
const audio=new SpatialAudio()
const voice=new RoomVoice({audioContainer:$('voiceAudio'),onChange:current=>{
 scene.voiceSpeaking=current.speaking
 voicePanel.paint()
}})
const voicePanel=new VoicePanel(voice)
function syncVoicePanel(){
 voicePanel.mount(!room?null:screen==='lobby'?'voiceLobbySlot':screen==='game'?(paused||finished?'voicePauseSlot':'voiceHudSlot'):null,screen==='game'&&!paused&&!finished)
}
try{const saved=localStorage.getItem('maze-fuse-voice-volume');if(saved!==null)voice.setVolume(Number(saved))}catch{}
$('voiceVolume').addEventListener('change',()=>{try{localStorage.setItem('maze-fuse-voice-volume',String(voice.volume))}catch{}})
const christmasMusic=new Audio(new URL('./christmas-music.wav',import.meta.url))
christmasMusic.loop=true;christmasMusic.volume=.3
let musicRequested=false
function syncChristmasMusic(){
 const playing=screen==='game'&&!paused&&!finished&&!document.hidden&&!audio.muted&&isChristmas(scene.theme)
 if(!playing){if(!christmasMusic.paused)christmasMusic.pause();musicRequested=false;return}
 if(!musicRequested){musicRequested=true;christmasMusic.play().catch(()=>{})}
}
try{audio.setMuted(localStorage.getItem('maze-fuse-muted')==='true')}catch{}
function soundLabel(){
 $('soundToggle').textContent=audio.muted?'Sound: off':'Sound: on'
 $('soundToggle').setAttribute('aria-pressed',String(!audio.muted))
}
function toggleSound(){
 audio.setMuted(!audio.muted);audio.unlock();soundLabel();syncChristmasMusic()
 try{localStorage.setItem('maze-fuse-muted',String(audio.muted))}catch{}
}
$('soundToggle').onclick=toggleSound;soundLabel()
window.addEventListener('pointerdown',()=>{audio.unlock();if(christmasMusic.paused)musicRequested=false;syncChristmasMusic()},{capture:true,passive:true})
window.addEventListener('keydown',()=>{audio.unlock();if(christmasMusic.paused)musicRequested=false;syncChristmasMusic()},{capture:true})
const name=()=>($('name').value.trim()||'Explorer').slice(0,14)
try{$('name').value=localStorage.getItem('maze-fuse-name')||''}catch{}
function saveName(){try{localStorage.setItem('maze-fuse-name',name())}catch{}}
function toast(msg){clearTimeout(toastTimer);$('toast').textContent=msg;$('toast').hidden=false;toastTimer=setTimeout(()=>$('toast').hidden=true,2600)}
function cancelWarmup(){
 if(loadingRound)clearTimeout(loadingRound.timeout)
 loadingRound=null;$('graphicsLoading').hidden=true
}
function show(view){
 if(view!=='game')playerStats.finish('quit')
 if(view!=='menu'&&$('feedbackDialog')?.open)$('feedbackDialog').close()
 graphicsMenu.close()
 if(view!=='game')cancelWarmup()
 screen=view;for(const id of ['menu','lobby','hud'])$(id).hidden=(id==='hud'?view!=='game':id!==view)
 $('joinBox').hidden=true;$('characterPicker').hidden=true;$('menu').inert=false;$('roundMenu').hidden=true;syncChristmasMusic();syncVoicePanel()
}
function preview(){
 audio.stopAll()
 g=createGame([{id:'demo',name:'Explorer',skin:0,bot:false}],layout,theme,'escape',Date.now())
 scene.setup(g,theme);document.body.dataset.theme=scene.theme;meId='demo';eventId=0
}
function mapDraw(canvas,field,theme,p=null,game=null){
 const c=canvas.getContext('2d'),w=canvas.width/W,h=canvas.height/H
 c.clearRect(0,0,canvas.width,canvas.height)
 field.forEach((v,i)=>{
  const x=i%W*w,y=Math.floor(i/W)*h
  c.fillStyle=isChristmas(theme)?(v===1?christmasMapColors.wall:v===2?christmasMapColors.crate:christmasMapColors.floor):v===1?(theme==='neon'?'#45638d':'#657f6c'):v===2?(theme==='neon'?'#b47b4c':'#ae804c'):'#192e2d'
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
 b.onclick=()=>{
  document.querySelectorAll('.map').forEach(a=>{a.classList.toggle('active',a===b);a.setAttribute('aria-pressed',String(a===b))})
  if(layout===b.dataset.layout&&theme===b.dataset.theme)return
  layout=b.dataset.layout;theme=b.dataset.theme;preview()
 }
}
preview()
function readInput(){
 const on=(...xs)=>xs.some(x=>keys.has(x)||held.has(x))
 return {mx:Number(on('KeyD','right'))-Number(on('KeyA','left')),mz:Number(on('KeyW','ArrowUp','up'))-Number(on('KeyS','ArrowDown','down')),yaw}
}
function getInput(){return {...readInput(),seq:++seq,drop:drops}}
function clearRoomMotion(){roomMotion.reset();networkView=null}
function freeze(){keys.clear();held.clear();drag=null}
// In solo play the countdown starts after best-effort shader compilation.
 // Online play keeps the server's original countdown and authoritative clock.
function warmupRound(game,p){
 cancelWarmup();graphics.reset()
 if(room){
  try{Promise.resolve(scene.prewarm(game,p)).catch(error=>console.warn('Graphics warm-up unavailable',error))}
  catch(error){console.warn('Graphics warm-up unavailable',error)}
  return
 }
 const pending={game,timeout:null};loadingRound=pending;$('graphicsLoading').hidden=false
 const complete=()=>{
  if(loadingRound!==pending||g!==game||screen!=='game')return
  clearTimeout(pending.timeout);loadingRound=null;$('graphicsLoading').hidden=true
  const now=Date.now(),shift=Math.max(0,now-game.clock)
  game.clock+=shift;game.start+=shift;game.end+=shift
  for(const a of game.players)if(a.bot)a.aiAt+=shift
  roundStamp=game.start;lastStep=now;lastTick=performance.now();graphics.reset();freeze()
 }
 // A timeout prevents a hung shader compile from trapping the user.
 // Two animation callbacks allow the loading overlay to paint first.
 pending.timeout=setTimeout(complete,3000)
 requestAnimationFrame(()=>requestAnimationFrame(()=>{
  if(loadingRound!==pending)return
  try{Promise.resolve(scene.prewarm(game,p)).catch(error=>console.warn('Graphics warm-up unavailable',error)).finally(complete)}
  catch(error){console.warn('Graphics warm-up unavailable',error);complete()}
 }))
}
function setGame(newGame,id){
 const fresh=roundStamp!==newGame.start||screen!=='game'
 g=newGame;meId=id;mode=g.mode
 if(fresh){
  audio.stopAll()
  roundStamp=g.start;eventId=0;paused=false;finished=false;drops=0;freeze()
  const p=g.players.find(p=>p.id===id)||g.players[0]
  playerStats.prepare({nickname:p.name,layout:g.layout,theme:g.theme,game_mode:g.mode,online:!!room})
  yaw=p.yaw;pitch=0;scene.setup(g);document.body.dataset.theme=scene.theme;scene.camera.position.set(p.x,.83,p.z);scene.camera.rotation.set(0,-yaw,0);audio.update(scene.camera,g.field);show('game')
  warmupRound(g,p)
  syncChristmasMusic()
  $('mission').textContent=g.mode==='escape'?'FIND THE GREEN EXIT':'LAST PLAYER STANDING'
  $('helpLine').textContent=touch?'Swipe to look · Tap BOMB to drop': 'WASD Move · Mouse / drag Look · Space Drop bomb · Esc Menu'
  if(room&&!document.pointerLockElement&&!touch)toast('Click the arena to capture the mouse. You can also drag to look.')
 }
}
function local(escape=false){
 if(busy)return
 saveName();room=null;clearRoomMotion();mode=escape?'escape':'battle'
 const players=[{id:'you',name:name(),skin:0,bot:false}]
 if(!escape)for(let j=1;j<4;j++)players.push({id:'bot'+j,name:['','Frost Bomber','Ice Runner','Gift Mimic'][j],skin:j,bot:true})
 setGame(createGame(players,layout,theme,mode,Date.now()),'you');enterPointer();try{audio.tone('plant')}catch{}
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
 if(screen!=='game'||finished||loadingRound)return
 paused=true;playerStats.activity(false);graphics.reset();freeze();unlock();audio.stopAll();syncChristmasMusic()
 $('roundMenu').hidden=false;$('resultLabel').textContent='';$('resultTitle').textContent=room?'Match menu':'Paused';$('resultDesc').textContent=room?'The battle continues online.':'Resume when you are ready.'
 $('resume').hidden=false;$('again').hidden=true;$('backLobby').hidden=true;syncVoicePanel()
}
function resume(){
 graphicsMenu.close()
 audio.unlock();paused=false;graphics.reset();$('roundMenu').hidden=true;syncChristmasMusic();syncVoicePanel();enterPointer()
}
function drop(){if(screen==='game'&&!loadingRound&&!paused&&!finished&&g.clock>=g.start&&(!room||transport?.ready)){drops++}}
function result(){
 if(finished)return;finished=true;freeze();unlock();syncChristmasMusic()
 const p=g.players.find(p=>p.id===meId),won=g.winner===meId
 playerStats.finish(won?'win':g.mode==='escape'||g.result==='eliminated'?'loss':g.winner===''?'draw':'loss',p)
 $('resultLabel').textContent=g.mode==='escape'?'ESCAPE MODE':'MATCH COMPLETE'
 $('resultTitle').textContent=won?(g.mode==='escape'?'You escaped!':'Victory!'):g.winner===''?(g.result==='timeout'?'Time’s up':g.mode==='escape'?'Knocked out':'Draw'):(g.players.find(p=>p.id===g.winner)?.name||'Opponent')+' wins'
 $('resultDesc').textContent='Crates broken: '+(p?.broken||0)+'  ·  Knockouts: '+(p?.frags||0)
 $('roundMenu').hidden=false;$('resume').hidden=true;$('again').hidden=!!room&&room.players[0]?.id!==meId;$('backLobby').hidden=!room||room.players[0]?.id!==meId
 if(room&&room.players[0]?.id!==meId)$('resultDesc').textContent+=' · Waiting for host'
 syncVoicePanel()
}
function retire(){
 voice.detach()
 const old=room,previous=transport;transport=null;room=null;clearRoomMotion();clearInterval(inputTimer);clearInterval(pingTimer);roomActionBusy=false;freeze();unlock();paused=finished=false;show('menu');preview()
 if(previous){
  if(old&&previous.ready)previous.action({action:'leave',code:old.code}).catch(()=>{}).finally(()=>previous.close())
  else previous.close()
 }
}
function lobbyView(){
 audio.stopAll();clearRoomMotion();show('lobby');g=null;$('codeShow').textContent=room.code
 $('roomArena').textContent='Arena: '+arenaName(room.layout,room.theme)
 $('members').replaceChildren()
 for(let i=0;i<4;i++){
  const p=room.players[i],div=document.createElement('div'),title=document.createElement('b'),status=document.createElement('span')
  div.className='member';title.textContent=p?.name||(room.bots?'Bot slot':'Waiting…');status.textContent=p?(p.id===room.me?'YOU ':'')+(i===0?'HOST':'PLAYER'):(room.bots?'BOT':'OPEN')
  if(p){
   title.style.color=colors[p.skin]
   const info=document.createElement('div'),model=document.createElement('small'),swatch=document.createElement('i')
   info.className='member-details';swatch.className='character-swatch';swatch.style.background=characterColor(p.characterId,p.variant)
   model.append(swatch,document.createTextNode(characterInfo(p.characterId).name))
   info.append(title,model);div.append(info,status)
  }else div.append(title,status)
  $('members').append(div)
 }
 const host=room.players[0]?.id===room.me
 $('bots').hidden=!host;$('bots').textContent='Bots '+(room.bots?'ON':'OFF');$('start').hidden=!host;$('start').disabled=!room.bots&&room.players.length<2
}
function accept(r,timing={receivedAt:performance.now(),rtt:0}){
 if(!room||room.code!==r.code||r.rev<room.rev)return
 room=r;voice.updateMembers(r.players)
 if(r.game){
  if(roundStamp!==r.game.start||screen!=='game')networkView=null
  roomMotion.ingest(r.game,r.me,{...timing,serverNow:r.now})
  setGame(r.game,r.me)
 }else lobbyView()
}
function startRoomTimers(){
 clearInterval(inputTimer);clearInterval(pingTimer);lastLobbyInput=-Infinity
 inputTimer=setInterval(()=>{
  if(!room||!transport?.ready)return
  const now=performance.now(),active=screen==='game'&&!finished
  if(!active&&now-lastLobbyInput<750)return
  lastLobbyInput=now
  const c=getInput();if(paused||finished||document.hidden){c.mx=c.mz=0}
  transport.input({round:g?.start,...c})
 },ROOM_POLL_MS)
 pingTimer=setInterval(()=>{
  if(room&&screen==='game'&&transport?.ready)transport.ping((elapsed,ok)=>diagnostics.networkPing(elapsed,ok))
 },1000)
}
async function connect(action){
 if(busy)return;busy=true;saveName()
 let candidate
 try{
  candidate=new RoomSocket({token:crypto.randomUUID(),
   onState:(r,timing)=>{
    if(transport!==candidate||room?.code!==r.code)return
    if(screen==='game')diagnostics.networkSnapshot()
    accept(r,timing)
   },
   onStatus:(status,result)=>{
    if(transport!==candidate||!room)return
    if(status==='disconnected'){
     voice.suspend();freeze();clearRoomMotion();diagnostics.networkPing(0,false);toast('Connection lost. Reconnecting to room…')
    }else if(status==='restored'){
     // Never replay stale movement or bomb presses from a broken connection.
     freeze();clearRoomMotion()
     const p=result.state.game?.players.find(p=>p.id===result.state.me)
     if(p){seq=Math.max(seq,p.lastSeq);drops=p.lastDrop}
     accept(result.state,result.timing);voice.restore();toast('Reconnected to room')
    }
   },
   onExpired:message=>{if(transport===candidate){retire();toast(message)}}
  })
  transport=candidate
  const {state:r,timing}=await candidate.enter(roomEntry({action,code:$('roomCode').value.toUpperCase(),name:name(),layout,theme,characterId:selectedCharacter}))
  if(transport!==candidate)return
  clearRoomMotion();room=r;voice.attach(candidate,r);accept(r,timing);startRoomTimers()
 }catch(e){candidate?.close();if(transport===candidate)transport=null;toast(e.message||'Could not connect')}
 finally{busy=false}
}
async function roomAction(action){
 if(!room||!transport||roomActionBusy)return
 const old=room.code,connection=transport;roomActionBusy=true
 try{const {state:r,timing}=await connection.action({action,code:old});if(transport===connection&&room?.code===old)accept(r,timing)}catch(e){toast(e.message)}
 finally{if(transport===connection)roomActionBusy=false}
}
$('solo').onclick=()=>local(false);$('escape').onclick=()=>local(true)
const characterPicker=new CharacterPicker({gameScene:scene,selected:selectedCharacter,onSelect:id=>{
 selectedCharacter=id
 try{localStorage.setItem('maze-fuse-character',id)}catch{}
}})
function chooseCharacter(action){
 if(busy)return
 pendingRoomAction=action;$('joinBox').hidden=true;$('menu').inert=true;characterPicker.open(action)
}
$('create').onclick=()=>chooseCharacter('create')
$('join').onclick=()=>{if(!busy){$('joinBox').hidden=false;$('roomCode').focus()}}
$('cancelJoin').onclick=()=>$('joinBox').hidden=true
$('joinForm').onsubmit=e=>{e.preventDefault();chooseCharacter('join')}
$('cancelCharacter').onclick=()=>{
 if(busy)return
 $('characterPicker').hidden=true;$('menu').inert=false
 if(pendingRoomAction==='join'){$('joinBox').hidden=false;$('roomCode').focus()}
 else $('create').focus()
 pendingRoomAction=null
}
$('confirmCharacter').onclick=async()=>{
 if(busy||!pendingRoomAction)return
 characterPicker.setBusy(true)
 try{await connect(pendingRoomAction)}finally{characterPicker.setBusy(false)}
}
$('start').onclick=()=>roomAction('start');$('bots').onclick=()=>roomAction('bots')
$('leave').onclick=retire;$('quit').onclick=retire;$('pauseBtn').onclick=pause;$('resume').onclick=resume
$('again').onclick=()=>room?roomAction('start'):local(mode==='escape')
$('backLobby').onclick=()=>roomAction('lobby')
$('copy').onclick=async()=>{const link=location.origin+location.pathname+'#'+room.code;try{await navigator.clipboard.writeText(link);toast('Invite link copied')}catch{prompt('Copy invite link',link)}}
if(/^#[A-Z0-9]{6}$/i.test(location.hash)){$('roomCode').value=location.hash.slice(1).toUpperCase();$('joinBox').hidden=false}
document.addEventListener('visibilitychange',()=>{graphics.reset();if(document.hidden){playerStats.activity(false);freeze();diagnostics.skip();audio.stopAll()}syncChristmasMusic()})
window.addEventListener('pagehide',event=>{if(event.persisted)playerStats.activity(false);else playerStats.finish('quit');voice.leave()})
window.addEventListener('keydown',e=>{
 if(e.target?.closest?.('#voiceWidget')&&e.code!=='Escape')return
 if(!e.repeat&&room&&screen==='game'&&e.code==='KeyV'){
  e.preventDefault();if(!voice.wanted)voice.join();else voice.toggleMic();return
 }
 // Diagnostics controls remain available on the pause/results screen.
 if(!e.repeat&&screen==='game'){
  if(e.code==='KeyM'){e.preventDefault();toggleSound();return}
  if(e.code==='KeyP'){e.preventDefault();diagnostics.toggle();return}
  if(diagnostics.active&&e.code==='KeyR'){e.preventDefault();diagnostics.toggleRecord();return}
  if(diagnostics.active&&e.code==='KeyJ'){e.preventDefault();diagnostics.download();return}
 }
 if(screen!=='game'||loadingRound)return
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
document.addEventListener('mousemove',e=>{if(document.pointerLockElement&&screen==='game'&&!loadingRound&&!paused&&!finished)look(e.movementX,e.movementY)})
canvas.addEventListener('pointerdown',e=>{
 if(screen!=='game'||loadingRound||paused||finished)return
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
 const mapPlayer=room&&networkView?.local?{...p,...networkView.local}:p
 mapDraw($('minimap'),g.field,scene.theme,mapPlayer,g)
}
function frame(t){
 syncChristmasMusic()
 const dt=Math.max(0,Math.min(.075,(t-lastTick)/1000));lastTick=t;const now=Date.now()
 const inPlay=screen==='game'&&!!g&&!loadingRound&&!document.hidden&&!paused&&!finished&&g.clock>=g.start
 const qualityChanged=graphics.observe(t,inPlay)
 if(loadingRound){
  if(diagnostics.active)diagnostics.skip()
  lastStep=now;requestAnimationFrame(frame);return
 }
 // Idle menu preview is decorative and uses a lower update rate; gameplay
 // is still rendered on every animation callback with unchanged interpolation.
 if(screen==='menu'&&g&&!document.hidden&&t-lastPreview>=1000/30-1){lastPreview=t;scene.render(g,g.players[0],0,0,t,dt,true)}
 if(screen==='game'&&g){
  const profile=inPlay?diagnostics.begin(t):null
  if(!profile&&diagnostics.active)diagnostics.skip()
  let mark=profile?performance.now():0,explosions=0
  let p=g.players.find(p=>p.id===meId)
  playerStats.activity(!!(inPlay&&p?.alive&&(!room||transport?.ready)))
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
  networkView=room&&p?roomMotion.sample(t,readInput(),!!transport?.ready&&!paused&&!finished&&!document.hidden&&p.alive):null
  if(profile){profile.simulation=performance.now()-mark;mark=performance.now()}
  if(g.winner!==null)result()
  for(const ev of g.events)if(ev.id>eventId){
   eventId=ev.id
   if(profile&&ev.type==='blast')explosions++
   // Authoritative successful placement only. Rejected requests and bots do
   // not animate the local hands; skip stale events following a reconnect.
   if(!paused&&!finished&&isLocalPlantEvent(ev,p,g.clock))scene.playPlant()
   // Do not replay historical events on reconnect. A fresh winning/KO blast
   // still plays even if it ended the round; the existing menu may be visible.
   const age=g.clock-ev.t
   if(age>=0&&age<650){
    if(ev.type==='blast'||ev.type==='crate')scene.burst(g,ev)
    if(!paused&&!document.hidden)try{
     if(ev.type==='blast')audio.blast(ev.cell,g.field)
     if(ev.type==='plant')audio.tone('plant',ev.cell,g.field)
     if(ev.type==='pickup'&&ev.owner===meId)audio.tone('pickup')
    }catch(error){console.warn('Game sound unavailable',error);audio.setMuted(true);soundLabel();syncChristmasMusic()}
   }
  }
  // Solo retains fixed-tick interpolation; room cameras use predicted poses
  // and peers use timestamped interpolation rather than chasing snapshots.
  const alpha=room?null:interpolationAlpha(g,now,paused||finished)
  if(profile)profile.effects=performance.now()-mark
  if(p){scene.render(g,p,yaw,pitch,t,dt,false,alpha,profile,!paused&&!finished,networkView);audio.update(scene.camera,g.field)}
  if(profile)mark=performance.now()
  const hudRefreshed=t-lastStat>80
  if(hudRefreshed){lastStat=t;stats()}
  if(profile){
   profile.hud=performance.now()-mark
   diagnostics.end(profile,{
    moving:networkView?networkView.local.moving:!!p&&(p.mx!==0||p.mz!==0),handsVisible:scene.hands.visible,planting:scene.hands.planting,
    cameraYaw:yaw,cameraPitch:pitch,cameraX:scene.camera.position.x,cameraZ:scene.camera.position.z,
    bombs:g.bombs.length,flames:g.flames.length,explosions,particles:scene.particleCount,
    bots:g.players.filter(p=>p.bot&&p.alive).length,online:!!room,transport:room?'socket.io':null,layout:g.layout,theme:scene.theme,mode:g.mode,hudRefreshed,graphicsMode:graphics.mode,graphicsTier:graphics.tier,qualityChanged,
    pixelRatio:scene.renderer.getPixelRatio(),shadowSize:scene.graphics.shadowSize,shadowHz:scene.graphics.shadowHz,shadowUpdated:scene.shadowUpdated,particleDensity:scene.graphics.particles,
    interpolationDelayMs:networkView?.delay??null,predictionAgeMs:networkView?.predictionAge??null,predictionCorrection:networkView?.correction??null
   })
  }
 }else if(diagnostics.active)diagnostics.skip()
 lastStep=now;requestAnimationFrame(frame)
}
requestAnimationFrame(frame)
