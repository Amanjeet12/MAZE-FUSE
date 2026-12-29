import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from '../public/vendor/three.module.js'
import {W,H,createGame,plant,advance,blastTiles,center} from '../public/engine.mjs'
import {FX_LIMITS,ExplosionEffects,effectTiles} from '../public/explosion-effects.mjs'
import {SpatialAudio,wallOcclusion,occlusionSettings,MAX_VOICES} from '../public/spatial-audio.mjs'
import {createApp} from '../server/index.mjs'

const makeGame=()=>createGame([{id:'you',name:'You',skin:0,bot:false}],'classic','temple','escape',0)
test('blast event records exact pre-destruction tiles, including terminal crate',()=>{
 const g=makeGame();g.field.fill(0);g.field[W+4]=2;g.field[2*W+1]=1
 g.players[0].range=6;g.clock=g.start;const p=g.players[0]
 assert(plant(g,p));const expected=blastTiles(g,W+1,6)
 advance(g,g.clock+2400)
 const blast=g.events.find(e=>e.type==='blast')
 assert.deepEqual(blast.tiles,expected);assert.deepEqual(effectTiles(g,blast),expected)
 assert(!blast.tiles.includes(W+5));assert(!blast.tiles.includes(2*W+1))
 assert.notEqual(g.field[W+4],2)
})
test('older server fallback stays on active blast rays and stops at gaps',()=>{
 const g=makeGame();g.field.fill(0)
 const i=W+2;g.flames=[i,i+1,i+3,i+W,i+W+1].map(i=>({i,owner:'you'}))
 assert.deepEqual(effectTiles(g,{cell:i,owner:'you'}),[i,i+1,i+W])
})
test('particles stay within hard caps during simultaneous explosions and fully expire',()=>{
 const g=makeGame(),scene=new T.Scene(),fx=new ExplosionEffects(scene),cam=new T.PerspectiveCamera()
 g.field.fill(0);const cell=W*4+4
 const ev={cell,tiles:blastTiles(g,cell,6),owner:'you'}
 for(let i=0;i<100;i++){fx.blast(g,ev);fx.crate(cell);fx.fuse(4.5,4.5)}
 assert.equal(fx.fire.count,FX_LIMITS.fire);assert.equal(fx.smoke.count,FX_LIMITS.smoke);assert.equal(fx.debris.count,FX_LIMITS.debris)
 fx.update(.05,cam,g.field)
 assert(fx.count<=Object.values(FX_LIMITS).reduce((a,b)=>a+b,0));assert(fx.light.intensity>0)
 for(let i=0;i<160;i++)fx.update(1/60,cam,g.field)
 assert.equal(fx.count,0);assert.equal(fx.light.intensity,0);assert(!fx.fire.mesh.visible&&!fx.smoke.mesh.visible&&!fx.debris.mesh.visible)
 const resources=[fx.fire.mesh.geometry,fx.fire.mesh.material,fx.smoke.mesh.geometry,fx.smoke.mesh.material,fx.debris.mesh.geometry,fx.debris.mesh.material]
 const counts=resources.map(o=>{let n=0;o.addEventListener('dispose',()=>n++);return ()=>n})
 fx.dispose();assert.equal(scene.children.length,0);counts.forEach(count=>assert.equal(count(),1))
})
test('visual shake never changes camera position and respects reduced motion',()=>{
 const scene=new T.Scene(),fx=new ExplosionEffects(scene),g=makeGame(),cam=new T.PerspectiveCamera()
 const i=W+1;const [x,z]=center(i);cam.position.set(x,.83,z)
 fx.blast(g,{cell:i,tiles:[i]});fx.update(.016,cam,g.field,false)
 assert.equal(cam.rotation.x,0);assert.deepEqual(cam.position.toArray(),[x,.83,z])
 fx.blast(g,{cell:i,tiles:[i]});fx.update(.016,cam,g.field,true)
 assert(Math.abs(cam.rotation.x)<=.022);assert.deepEqual(cam.position.toArray(),[x,.83,z]);fx.dispose()
})
test('wall occlusion counts distinct barriers and reduces gain and high frequencies',()=>{
 const f=Array(W*H).fill(0)
 assert.equal(wallOcclusion(f,1.5,1.5,6.5,1.5),0)
 f[W+2]=1;f[W+4]=2;f[W+6]=1
 assert.equal(wallOcclusion(f,1.5,1.5,6.5,1.5),2)
 assert(occlusionSettings(2).gain<occlusionSettings(1).gain)
 assert(occlusionSettings(2).cutoff<occlusionSettings(1).cutoff)
})
const param=()=>({value:0,setTargetAtTime(v){this.value=v},setValueAtTime(v){this.value=v},exponentialRampToValueAtTime(v){this.value=v}})
function node(){
 return {connect(n){return n},disconnect(){this.disconnected=true},
 gain:param(),frequency:param(),Q:param(),positionX:param(),positionY:param(),positionZ:param(),
 start(){this.started=true},stop(){this.stopped=true}}
}
function fakeContext(){
 const listener={...node(),forwardX:param(),forwardY:param(),forwardZ:param(),upX:param(),upY:param(),upZ:param()}
 return {state:'running',currentTime:0,listener,createBufferSource:node,createOscillator:node,createGain:node,createBiquadFilter:node,createPanner:node}
}
test('positional audio uses HRTF, rotates with the camera, occludes voices, and limits overlapping sounds',()=>{
 const audio=new SpatialAudio();audio.context=fakeContext();audio.master=node();audio.buffer={duration:3}
 const field=Array(W*H).fill(0),camera=new T.PerspectiveCamera()
 camera.position.set(1.5,.83,1.5);audio.update(camera,field)
 assert(Math.abs(audio.context.listener.forwardZ.value+1)<1e-6)
 camera.rotation.y=-Math.PI/2;audio.update(camera,field)
 assert(Math.abs(audio.context.listener.forwardX.value-1)<1e-6)
 const origin=W+4;field[W+3]=1
 assert(audio.blast(origin,field));const first=[...audio.voices][0]
 assert.equal(first.panner.panningModel,'HRTF');assert.equal(first.panner.distanceModel,'inverse');assert.equal(first.panner.positionX.value,4.5)
 assert.equal(first.walls,1);assert.equal(first.filter.frequency.value,2400)
 field[W+3]=0;audio.context.currentTime=.2;audio.update(camera,field);assert.equal(first.walls,0);assert.equal(first.filter.frequency.value,20000)
 for(let i=0;i<20;i++)audio.blast(origin,field)
 assert.equal(audio.voices.size,MAX_VOICES);assert(first.source.stopped&&first.source.disconnected)
 audio.setMuted(true);assert.equal(audio.voices.size,0);assert(!audio.blast(origin,field))
})
test('mp3 is served with the proper MIME type and actual encoded bytes',async()=>{
 const server=createApp();await new Promise(r=>server.listen(0,'127.0.0.1',r))
 try{
  const res=await fetch('http://127.0.0.1:'+server.address().port+'/audio/blast.mp3')
  assert.equal(res.status,200);assert.equal(res.headers.get('content-type'),'audio/mpeg');assert((await res.arrayBuffer()).byteLength>1000)
 }finally{await new Promise(r=>server.close(r))}
})
