import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {cp,mkdtemp,mkdir,readFile,rm} from 'node:fs/promises'
import path from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import vm from 'node:vm'
import {PlayerStats} from '../public/player-stats.mjs'
import * as engine from '../public/engine.mjs'

const file=await readFile(new URL('../public/client.mjs',import.meta.url),'utf8')
const info={nickname:'Explorer',layout:'maze',theme:'christmas',game_mode:'escape',online:false}
const flush=()=>new Promise(resolve=>setImmediate(resolve))

test('default scheduler calls browser-style timers with the correct receiver',()=>{
 const originalSet=globalThis.setInterval,originalClear=globalThis.clearInterval
 const calls=[]
 globalThis.setInterval=function(fn,period){
  if(this!==globalThis)throw new TypeError('Illegal invocation')
  calls.push(['set',period]);return 42
 }
 globalThis.clearInterval=function(id){
  if(this!==globalThis)throw new TypeError('Illegal invocation')
  calls.push(['clear',id])
 }
 try{
  const p=new PlayerStats({uuid:randomUUID,send:()=>{}})
  p.prepare(info);p.activity(true)
  assert.equal(p.timer,42,'a failed receiver would leave the heartbeat absent')
  p.activity(false);p.activity(true);p.finish()
  assert.deepEqual(calls,[['set',45000],['clear',42],['set',45000],['clear',42]])
 }finally{globalThis.setInterval=originalSet;globalThis.clearInterval=originalClear}
})

test('timer scheduling, cleanup and fetch failures never escape analytics',async()=>{
 const events=[]
 const p=new PlayerStats({uuid:randomUUID,interval(){throw new Error('Scheduler blocked')},clear(){throw new Error('Timer blocked')},send(payload){events.push(payload.status);return Promise.reject(new Error('Network offline'))}})
 p.prepare(info)
 assert.doesNotThrow(()=>p.activity(true));assert.equal(p.timer,null)
 assert.doesNotThrow(()=>p.activity(false));p.activity(true);p.timer=123
 assert.doesNotThrow(()=>p.finish('quit'));await flush()
 assert.deepEqual(events,['active','paused','active','ended'])
})

// Exercise exactly the optional bridge source used in the browser client.
const bridgeSource=file.slice(file.indexOf('function createOptionalPlayerStats('),file.indexOf('// END optional analytics bridge'))
const makeBridge=vm.runInNewContext('('+bridgeSource+')')
function choice(){return {checked:false,disabled:false,addEventListener(type,fn){this[type]=fn}}}
test('optional module missing or failing is not a game startup dependency',async()=>{
 assert(!/^import\s+.*from\s+['"]\.\/player-stats\.mjs['"]/m.test(file))
 const input=choice(),warnings=[]
 const api=makeBridge({choice:input,load:()=>Promise.reject(new Error('Missing module')),warn:e=>warnings.push(e)})
 assert.doesNotThrow(()=>{api.prepare(info);api.activity(true)})
 await flush()
 assert.equal(warnings.length,1);assert(input.disabled)
 assert.doesNotThrow(()=>{api.activity(false);api.finish('quit');api.prepare(info);api.activity(true)})
 assert.equal(warnings.length,1)
})

test('late analytics initialization receives active round once; repeated frames do not resend',async()=>{
 let complete
 const loaded=new Promise(resolve=>complete=resolve),events=[]
 const api=makeBridge({choice:choice(),load:()=>loaded,warn:e=>assert.fail(e)})
 api.prepare(info);api.activity(true)
 class Stub {
  setEnabled(v){events.push('enable:'+v)}
  prepare(){events.push('prepare')}
  activity(v){events.push('active:'+v)}
  finish(){events.push('finish')}
 }
 complete({PlayerStats:Stub});await flush()
 for(let i=0;i<200;i++)api.activity(true)
 api.activity(false);api.activity(false);api.finish('quit')
 assert.deepEqual(events,['enable:true','prepare','active:true','active:false','finish'])
})

// Run the actual game client and engine through startup, countdown, active
// frames and pause/resume with stubs for WebGL/DOM only. Throw in analytics on
// the first active frame to ensure requestAnimationFrame remains scheduled.
test('game render loop survives an analytics exception at first playable frame',async()=>{
 let clock=100000,renderCount=0,activeCalls=0
 const raf=[],warnings=[],elements=new Map(),storage=new Map()
 const map={dataset:{layout:'maze',theme:'christmas'},querySelector:()=>element('mapCanvas'),classList:{toggle(){}}}
 function element(id){
  if(!elements.has(id))elements.set(id,{value:'',hidden:false,open:false,dataset:{},width:160,height:100,addEventListener(){},setAttribute(){},getContext(){return new Proxy({},{get:(o,k)=>o[k]??(()=>{})})}})
  return elements.get(id)
 }
 const doc={hidden:false,pointerLockElement:null,body:element('body'),getElementById:element,querySelector:()=>map,querySelectorAll:s=>s==='.map'?[map]:[],addEventListener(){}}
 class Scene{
  constructor(){this.renderer={getPixelRatio:()=>1,domElement:element('canvas')};this.camera={position:{set(){}},rotation:{set(){}}}}
  setGraphicsTier(){}
  setup(g,theme=g.theme){this.theme=theme}
  prewarm(){return Promise.resolve()}
  render(){renderCount++}
 }
 class GraphicsQuality{constructor(mode){this.mode=mode;this.tier='medium'}observe(){return false}reset(){}}
 class GraphicsMenu{setMode(){}close(){}}
 class Diagnostics{constructor(){this.active=false}begin(){return null}skip(){}}
 class RoomMovement{reset(){}}
 class SpatialAudio{setMuted(v){this.muted=v}stopAll(){}unlock(){}tone(){}update(){}}
 class RoomVoice{leave(){}detach(){}}
 class VoicePanel{mount(){}}
 class CharacterPicker{}
 class Audio{constructor(){this.paused=true}play(){this.paused=false;return Promise.resolve()}pause(){this.paused=true}}
 class FakeDate extends Date{static now(){return clock}}
 class BrokenStats{
  setEnabled(){}
  prepare(){}
  activity(active){if(active){activeCalls++;throw new TypeError('Illegal invocation')}}
  finish(){}
  stopTimer(){}
 }
 const ctx=vm.createContext({...engine,Scene,GraphicsQuality,GraphicsMenu,Diagnostics,RoomMovement,SpatialAudio,RoomVoice,VoicePanel,CharacterPicker,Audio,URL,
  document:doc,window:{addEventListener(){}},localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)},
  matchMedia:()=>({matches:true}),performance:{now:()=>clock},Date:FakeDate,
  location:{hash:'',origin:'http://localhost:5173',pathname:'/'},
  console:{warn:(...args)=>warnings.push(args),log(){}},
  qualityLabel:t=>t,validQuality:()=>true,characterId:()=> 'bomber',isChristmas:t=>t==='christmas',
  christmasMapColors:{wall:'#aaa',crate:'#bbb',floor:'#ccc'},loadStatsModule:()=>Promise.resolve({PlayerStats:BrokenStats}),
  requestAnimationFrame:fn=>{raf.push(fn);return raf.length},setTimeout:()=>1,clearTimeout(){},clearInterval(){},
  isLocalPlantEvent:()=>false,
 })
 ctx.window.localStorage=ctx.localStorage
 // Module import/export syntax is supplied by this harness. Everything else
 // (including actual frame(), setGame(), local(), pause()) is unmodified.
 const source=file.replace(/^import .*\n/gm,'').replaceAll('import.meta.url',"'http://localhost:5173/client.mjs'").replace("load=()=>import('./player-stats.mjs')","load=()=>loadStatsModule()")
 vm.runInContext(source,ctx,{filename:'client.mjs'})
 await flush()
 assert(raf.length>0);assert.equal(vm.runInContext('screen',ctx),'menu')
 element('escape').onclick()
 for(let i=0;i<100;i++){
  clock+=40;const callbacks=raf.splice(0);assert(callbacks.length>0,'animation loop must remain scheduled')
  callbacks.forEach(fn=>fn(clock));await flush()
 }
 assert.equal(activeCalls,1);assert.equal(warnings.length,1)
 assert(renderCount>20);assert.equal(vm.runInContext('screen',ctx),'game')
 const before=vm.runInContext('g.clock',ctx)
 element('pauseBtn').onclick();assert.equal(vm.runInContext('paused',ctx),true)
 element('resume').onclick();assert.equal(vm.runInContext('paused',ctx),false)
 clock+=40;raf.splice(0).forEach(fn=>fn(clock))
 assert(vm.runInContext('g.clock',ctx)>before)
})

test('server can serve the game and create rooms even if stats server files are missing',async t=>{
 const root=fileURLToPath(new URL('../',import.meta.url)),temp=await mkdtemp(path.join(root,'.optional-stats-test-'))
 let app
 t.after(async()=>{if(app)await new Promise(resolve=>app.io.close(resolve));await rm(temp,{recursive:true,force:true})})
 await cp(path.join(root,'server'),path.join(temp,'server'),{recursive:true})
 await rm(path.join(temp,'server','player-stats.mjs'))
 await mkdir(path.join(temp,'public'))
 for(const name of ['engine.mjs','enemy-ai.mjs','characters.mjs','arena-config.mjs','play.html'])await cp(path.join(root,'public',name),path.join(temp,'public',name))
 const {createApp}=await import(pathToFileURL(path.join(temp,'server','index.mjs')).href)
 app=createApp({feedbackOptions:{env:{},store:null}})
 await new Promise(resolve=>app.listen(0,'127.0.0.1',resolve))
 const base='http://127.0.0.1:'+app.address().port
 assert.equal((await fetch(base+'/')).status,200)
 assert.equal((await fetch(base+'/api/player-stats/admin')).status,503)
 const response=await fetch(base+'/api/room',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'create',token:randomUUID()})})
 assert.equal(response.status,200);assert.equal((await response.json()).code.length,6)
})
