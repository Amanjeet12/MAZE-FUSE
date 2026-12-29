import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from '../public/vendor/three.module.js'
import {GraphicsQuality,GRAPHICS_PRESETS,effectivePixelRatio,ShadowRefresh} from '../public/graphics-quality.mjs'
import {Scene} from '../public/scene.mjs'
import {ExplosionEffects,FX_LIMITS} from '../public/explosion-effects.mjs'
import {Diagnostics} from '../public/performance.mjs'
import {createGame,W} from '../public/engine.mjs'
import {createApp} from '../server/index.mjs'

test('quality presets respect native screen density and reduce rendering area',()=>{
 assert.deepEqual(['low','medium','high'].map(t=>effectivePixelRatio(t,1.25)),[.75,1,1.25])
 assert.equal(effectivePixelRatio('high',1),1)
 assert.equal(effectivePixelRatio('medium',NaN),1)
 assert(Math.abs(1-(effectivePixelRatio('medium',1.25)/effectivePixelRatio('high',1.25))**2-.36)<1e-12) // mathematically 36%, within float rounding
 assert.deepEqual(['low','medium','high'].map(t=>GRAPHICS_PRESETS[t].shadowSize),[512,512,1024])
})
function feed(controller,from,to,step){
 for(let t=from;t<=to;t+=step)controller.observe(t,true)
}
test('Auto reduces tier after sustained frame pressure, not a single slow frame',()=>{
 const changes=[],q=new GraphicsQuality('auto',(tier,mode)=>changes.push([tier,mode]))
 feed(q,0,3000,16.667)
 q.observe(3100)
 feed(q,3117,6000,16.667)
 assert.equal(q.tier,'medium')
 feed(q,6025,14000,25)
 assert.equal(q.tier,'low')
 assert.deepEqual(changes,[['low','auto']])
})
test('quality upgrade requires sustained headroom and manual settings never adapt',()=>{
 const q=new GraphicsQuality('low')
 feed(q,0,30000,8)
 assert.equal(q.tier,'low')
 q.setMode('auto',30000)
 feed(q,30008,41000,8);assert.equal(q.tier,'low')
 feed(q,41008,44000,8);assert.equal(q.tier,'medium')
 q.setMode('high',45000)
 feed(q,45025,70000,25)
 assert.equal(q.tier,'high')
 assert.equal(q.setMode('invalid',70000),false)
})
test('paused and background intervals do not contribute to auto adaptation',()=>{
 const q=new GraphicsQuality('auto')
 feed(q,0,3000,25)
 q.observe(3025,false);q.observe(50000,false)
 feed(q,50025,52000,25)
 assert.equal(q.tier,'medium')
 feed(q,52025,56000,25)
 assert.equal(q.tier,'low')
})
test('shadow refresh is dirty-driven and dynamic updates follow a bounded cadence',()=>{
 const s=new ShadowRefresh(20)
 assert(s.take(0,false))
 assert(!s.take(1000,false))
 assert(s.take(1000,true))
 assert(!s.take(1020,true))
 assert(!s.take(1049,true))
 assert(s.take(1050,true))
 s.request();assert(s.take(1051,false))
 s.setRate(10);assert(!s.take(1150,true));assert(s.take(1151,true))
})
test('changing quality disposes old shadow targets only when size changes',()=>{
 const s=Object.create(Scene.prototype),sun=new T.DirectionalLight()
 const counts={target:0,pass:0,depth:0,pixels:0}
 let ratio=1.25
 s.sun=sun;s.graphicsTier='high';s.graphics=GRAPHICS_PRESETS.high
 s.shadowRefresh=new ShadowRefresh(30)
 s.renderer={getPixelRatio:()=>ratio,setPixelRatio(v){ratio=v;counts.pixels++}}
 const original=Object.getOwnPropertyDescriptor(globalThis,'devicePixelRatio')
 Object.defineProperty(globalThis,'devicePixelRatio',{configurable:true,value:1.25})
 try{
  sun.shadow.mapSize.set(1024,1024)
  const target=new T.WebGLRenderTarget(1024,1024)
  target.depthTexture=new T.DepthTexture(1024,1024)
  target.addEventListener('dispose',()=>counts.target++)
  target.depthTexture.addEventListener('dispose',()=>counts.depth++)
  sun.shadow.map=target;sun.shadow.mapPass=new T.WebGLRenderTarget(1024,1024)
  sun.shadow.mapPass.addEventListener('dispose',()=>counts.pass++)
  assert(s.setGraphicsTier('medium'))
  assert.deepEqual(counts,{target:1,pass:1,depth:1,pixels:1})
  assert.equal(sun.shadow.map,null);assert.equal(sun.shadow.mapPass,null)
  assert.equal(sun.shadow.mapSize.x,512);assert.equal(ratio,1)
  assert(s.shadowRefresh.take(0,false))
  assert(!s.setGraphicsTier('medium'));assert.equal(counts.pixels,1)
  const newTarget=new T.WebGLRenderTarget(512,512);sun.shadow.map=newTarget
  assert(s.setGraphicsTier('low'));assert.equal(sun.shadow.map,newTarget)
  assert.equal(sun.shadow.mapSize.x,512);assert.equal(ratio,.75)
  assert.equal(counts.target,1)
  sun.dispose()
 }finally{
  if(original)Object.defineProperty(globalThis,'devicePixelRatio',original);else delete globalThis.devicePixelRatio
 }
})
test('reduced particle quality limits new particles, preserves flash and lets existing particles expire',()=>{
 const world=new T.Scene(),fx=new ExplosionEffects(world)
 const g=createGame([{id:'you',name:'You',skin:0}],'classic','temple','escape',0)
 g.field.fill(0);const i=W+3
 fx.setQuality(.5)
 for(let j=0;j<100;j++){fx.blast(g,{cell:i,tiles:[i,i+1,i+2]});fx.crate(i);fx.fuse(3.5,1.5)}
 assert(fx.fire.count<=Math.ceil(FX_LIMITS.fire*.5))
 assert(fx.smoke.count<=Math.ceil(FX_LIMITS.smoke*.5))
 assert(fx.debris.count<=Math.ceil(FX_LIMITS.debris*.5))
 const count=fx.count;fx.setQuality(.25);assert.equal(fx.count,count)
 const cam=new T.PerspectiveCamera();fx.update(.02,cam,g.field);assert(fx.light.intensity>0)
 for(let n=0;n<160;n++)fx.update(1/60,cam,g.field)
 assert.equal(fx.count,0);assert.equal(fx.light.intensity,0)
 fx.dispose()
})
test('prewarm compiles temporary bomb and pickup examples with world materials without rendering them',async()=>{
 const s=Object.create(Scene.prototype)
 s.scene=new T.Scene();s.camera=new T.PerspectiveCamera()
 s.hands={scene:new T.Scene(),camera:new T.PerspectiveCamera()}
 s.players=new Map()
 const groups=[]
 s.bomb=()=>new T.Group()
 s.power=()=>new T.Group()
 s.actor=()=>new T.Group()
 s.renderer={compileAsync(scene,camera){groups.push([scene,camera,scene.children.length]);return Promise.resolve()}}
 const g=createGame([{id:'you',name:'You',skin:0},{id:'bot',name:'Bot',skin:1,bot:true}],'classic','temple','battle',0)
 const copy=structuredClone(g)
 await s.prewarm(g,g.players[0])
 assert.equal(groups.length,2);assert.equal(groups[0][0],s.scene);assert.equal(groups[1][0],s.hands.scene)
 assert.equal(groups[0][2],2) // one real actor, plus the temporary sample group
 assert.equal(s.scene.children.length,1);assert.equal(s.players.size,1)
 assert.deepEqual(g,copy)
})
test('world render requests a shadow pass on a crate edit even between scheduled refreshes',()=>{
 const scene=Object.create(Scene.prototype)
 const renderFlags=[]
 Object.assign(scene,{scene:new T.Scene(),camera:new T.PerspectiveCamera(),renderTarget:new T.Vector3(),players:new Map(),bombs:new Map(),field:[],objects:[],
  shadowRefresh:new ShadowRefresh(20),renderer:{shadowMap:{needsUpdate:false},info:{reset(){}},render(){renderFlags.push(this.shadowMap.needsUpdate);this.shadowMap.needsUpdate=false}},hands:{update(){},visible:false}})
 const g=createGame([{id:'you',name:'You',skin:0}],'classic','temple','escape',0)
 const p=g.players[0]
 const i=W+3;g.field.fill(0);g.field[i]=2
 scene.field=g.field.slice();scene.tileParts=new Map()
 scene.render(g,p,0,0,0,.016,false,1)
 scene.render(g,p,0,0,16,.016,false,1)
 g.field[i]=0
 scene.render(g,p,0,0,32,.016,false,1)
 scene.render(g,p,0,0,48,.016,false,1)
 assert.deepEqual(renderFlags,[true,false,true,false])
})
test('diagnostics supplies per-tier summaries and shadow redraw counts',()=>{
 const original=Object.getOwnPropertyDescriptor(globalThis,'location')
 const ratioDescriptor=Object.getOwnPropertyDescriptor(globalThis,'devicePixelRatio')
 Object.defineProperty(globalThis,'location',{configurable:true,value:{search:''}})
 Object.defineProperty(globalThis,'devicePixelRatio',{configurable:true,value:1.25})
 try{
  const r={getContext:()=>({getExtension:()=>null}),info:{render:{calls:2,triangles:10},memory:{geometries:3,textures:2}},domElement:{width:800,height:600},getPixelRatio:()=>.75}
  const d=new Diagnostics(r);d.enabled=true;d.toggleRecord()
  d.end(d.begin(0),{graphicsTier:'medium',graphicsMode:'auto',pixelRatio:1,shadowUpdated:true})
  d.end(d.begin(20),{graphicsTier:'low',graphicsMode:'auto',pixelRatio:.75,qualityChanged:true,shadowSize:512,shadowUpdated:false})
  d.begin(40);d.finish('Test')
  assert.equal(d.report.graphics.initialTier,'medium');assert.equal(d.report.graphics.finalTier,'low')
  assert.equal(d.report.graphics.byTier.medium.frames,1);assert.equal(d.report.graphics.byTier.low.frames,1)
  assert.equal(d.report.graphics.shadowUpdatedFrames,1);assert.equal(d.report.graphics.qualityChanges.length,1)
 }finally{
  if(original)Object.defineProperty(globalThis,'location',original);else delete globalThis.location
  if(ratioDescriptor)Object.defineProperty(globalThis,'devicePixelRatio',ratioDescriptor);else delete globalThis.devicePixelRatio
 }
})
test('graphics update is available from the game server and both menus contain selectors',async t=>{
 const server=createApp();await new Promise(r=>server.listen(0,'127.0.0.1',r))
 t.after(()=>new Promise(r=>server.close(r)))
 const base='http://127.0.0.1:'+server.address().port
 const res=await fetch(base+'/graphics-quality.mjs');assert.equal(res.status,200)
 assert.match(await res.text(),/export class GraphicsQuality/)
 const html=await (await fetch(base+'/')).text()
 assert.equal((html.match(/data-graphics-quality/g)||[]).length,2)
 assert.match(html,/id="graphicsLoading"/)
})
