import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from '../public/vendor/three.module.js'
import {Scene} from '../public/scene.mjs'
import {W,H,blastTiles,createGame} from '../public/engine.mjs'
import {CHRISTMAS,decoratedFaces,visualTheme,roomTheme} from '../public/christmas-theme.mjs'

function mockScene(){
 const s=Object.create(Scene.prototype)
 Object.assign(s,{scene:new T.Scene(),renderer:{renderLists:{dispose(){}}},
  roundMaterials:new Set(),roundTextures:new Set(),field:[],objects:[],
  players:new Map(),bombs:new Map(),powers:new Map()})
 return s
}
function withCanvas(fn){
 const prior=Object.getOwnPropertyDescriptor(globalThis,'document')
 const noop=()=>{},ctx=new Proxy({},{
  get(target,key){return target[key]??(key==='createLinearGradient'||key==='createRadialGradient'?()=>({addColorStop:noop}):noop)}
 })
 Object.defineProperty(globalThis,'document',{configurable:true,value:{createElement(){return {width:0,height:0,getContext(){return ctx}}}}})
 try{return fn()}finally{if(prior)Object.defineProperty(globalThis,'document',prior);else delete globalThis.document}
}
function fixture(){
 const g=createGame([{id:'you',name:'You',skin:0,bot:false}],'maze','temple','escape',0)
 g.field.fill(1)
 for(let x=1;x<W-1;x++)g.field[W+x]=0
 for(let z=1;z<H-1;z++)g.field[z*W+1]=0
 g.field[W+4]=2;g.field[W+10]=2
 return g
}
test('Christmas is a shared presentation theme and a local selection cannot override the room',()=>{
 assert.equal(roomTheme(CHRISTMAS),CHRISTMAS)
 assert.equal(roomTheme('neon'),'neon')
 assert.equal(visualTheme('temple',CHRISTMAS,true),'temple')
 assert.equal(visualTheme(CHRISTMAS,'neon',true),CHRISTMAS)
 assert.equal(visualTheme('neon',CHRISTMAS,true),'neon')
 assert.equal(visualTheme('temple',CHRISTMAS,false),'temple')
 assert.equal(visualTheme(CHRISTMAS,CHRISTMAS,false),CHRISTMAS)
})
test('scene setup never changes game state or blast paths and uses the same blocked tile keys',()=>withCanvas(()=>{
 const g=fixture(),before=structuredClone(g),expected=blastTiles(g,W+1,6),s=mockScene()
 s.setup(g,'temple');const original=[...s.tileParts.keys()]
 s.setup(g,CHRISTMAS)
 assert.deepEqual(g,before)
 assert.deepEqual(blastTiles(g,W+1,6),expected)
 assert.deepEqual([...s.tileParts.keys()],original)
 assert.equal(s.theme,CHRISTMAS)
 const gift=s.crate(W+4);gift.updateMatrixWorld(true)
 const bounds=new T.Box3().setFromObject(gift)
 assert(Math.abs(bounds.max.x-bounds.min.x)<=.86)
 assert(Math.abs(bounds.max.z-bounds.min.z)<=.86)
 s.cleanupRound()
}))
test('Christmas gifts disappear completely through the unchanged crate update path',()=>withCanvas(()=>{
 const g=fixture(),s=mockScene();s.setup(g,CHRISTMAS)
 const i=W+4,parts=s.tileParts.get(i)
 assert(parts.length>6)
 const matrix=new T.Matrix4()
 g.field[i]=3;s.updateTile(g,i)
 assert(!s.tileParts.has(i))
 for(const {batch,idx} of parts){
  batch.getMatrixAt(idx,matrix)
  const scale=new T.Vector3().setFromMatrixScale(matrix)
  assert.deepEqual(scale.toArray(),[0,0,0])
 }
 assert(s.objects[i]?.isGroup,'original power-up model replaces cleared gift')
 s.cleanupRound()
}))
test('garlands mount on wall faces bordering existing open or crate cells only',()=>{
 const g=fixture(),faces=decoratedFaces(g.field)
 assert(faces.length>0)
 for(const f of faces){
  assert.equal(g.field[f.i],1)
  const dx=Math.round(Math.sin(f.ry)),dz=Math.round(Math.cos(f.ry)),j=f.i+dx+dz*W
  assert.notEqual(g.field[j],1)
  assert(Number.isFinite(f.x)&&Number.isFinite(f.z))
 }
})
test('winter scenery has a small fixed batch count, no extra lights, and is removed on map changes',()=>withCanvas(()=>{
 const g=fixture(),s=mockScene();s.setup(g,'temple')
 const lights=s.scene.children.filter(o=>o.isLight).length
 s.setup(g,CHRISTMAS)
 assert.equal(s.scene.children.filter(o=>o.isLight).length,lights)
 const scenery=s.scene.children.filter(o=>o.name.startsWith('christmas-'))
 assert(scenery.length>0&&scenery.length<=18)
 assert.equal(scenery.filter(o=>o.name==='christmas-wall-garlands').length,1)
 assert(scenery.filter(o=>o.isInstancedMesh).every(o=>!o.castShadow))
 const watches=[...s.roundMaterials,...s.roundTextures,...scenery.filter(o=>o.isInstancedMesh)].map(o=>{let count=0;o.addEventListener('dispose',()=>count++);return ()=>count})
 s.setup(g,'neon')
 assert(!s.scene.children.some(o=>o.name.startsWith('christmas-')))
 watches.forEach(count=>assert.equal(count(),1))
 s.cleanupRound()
}))
test('rendering the authoritative game snapshot selects the correct scene theme without any menu override',()=>withCanvas(()=>{
 const s=mockScene()
 for(const theme of ['temple','neon',CHRISTMAS]){
  const g=fixture();g.theme=theme
  s.setup(g)
  assert.equal(s.theme,theme)
  assert.equal(s.scene.children.some(o=>o.name.startsWith('christmas-')),theme===CHRISTMAS)
 }
 s.cleanupRound()
}))
