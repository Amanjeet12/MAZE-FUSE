import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from '../public/vendor/three.module.js'
import {Scene} from '../public/scene.mjs'
import {W,H} from '../public/engine.mjs'

// Use real Three.js scene objects, but substitute the canvas and renderer.
// These tests exercise JavaScript resource ownership, not GPU memory itself.
function makeScene(){
 const s=Object.create(Scene.prototype)
 Object.assign(s,{
  scene:new T.Scene(),renderer:{renderLists:{dispose(){}}},
  roundMaterials:new Set(),roundTextures:new Set(),
  field:[],objects:[],players:new Map(),bombs:new Map(),
  powers:new Map(),particles:[],flames:new Map()
 })
 return s
}
function game(theme='temple'){
 const field=Array(W*H).fill(1)
 field[W+1]=0;field[W+2]=2
 return {field,exit:W+1,theme,mode:'escape'}
}
function withCanvas(fn){
 const prior=Object.getOwnPropertyDescriptor(globalThis,'document')
 Object.defineProperty(globalThis,'document',{configurable:true,value:{
  createElement(){return {width:0,height:0,getContext(){return {fillRect(){},strokeRect(){}}}}}
 }})
 try{return fn()}finally{
  if(prior)Object.defineProperty(globalThis,'document',prior)
  else delete globalThis.document
 }
}
function countDisposals(resource){
 let count=0
 resource.addEventListener('dispose',()=>count++)
 return ()=>count
}

test('bombs, bot ears, pickups and portals share static geometry',()=>withCanvas(()=>{
 const s=makeScene()
 s.setup(game())
 const a=s.bomb({i:W+1}),b=s.bomb({i:W+2})
 assert.equal(a.children[2].geometry,b.children[2].geometry)
 const ear=(p)=>p.children.filter(o=>o.geometry?.type==='ConeGeometry')
 const e1=ear(s.actor({skin:0})),e2=ear(s.actor({skin:1}))
 assert.equal(e1.length,2)
 for(const o of [...e1,...e2])assert.equal(o.geometry,e1[0].geometry)
 const p1=s.power(W+1,3),p2=s.power(W+2,4)
 assert.deepEqual(p1.children.map(o=>o.geometry),p2.children.map(o=>o.geometry))
 const portal=s.exit.children[0].geometry, fuse=a.children[2].geometry
 const portalDisposed=countDisposals(portal),fuseDisposed=countDisposals(fuse)
 s.setup(game('neon'))
 assert.equal(s.exit.children[0].geometry,portal)
 assert.equal(s.bomb({i:W+1}).children[2].geometry,fuse)
 assert.equal(portalDisposed(),0)
 assert.equal(fuseDisposed(),0)
}))

test('restarting disposes every round-owned material and texture, including detached materials, exactly once',()=>withCanvas(()=>{
 const s=makeScene()
 s.setup(game())
 const removed=s.bomb({i:W+1})
 s.scene.add(removed);s.scene.remove(removed)
 const materials=[...s.roundMaterials],textures=[...s.roundTextures]
 assert.equal(textures.length,3)
 assert(materials.includes(removed.children[2].material))
 const counts=[...materials,...textures].map(countDisposals)
 s.setup(game('neon'))
 for(const count of counts)assert.equal(count(),1)
 assert.equal(s.roundTextures.size,3)
 for(const m of materials)assert(!s.roundMaterials.has(m))
 s.cleanupRound()
 for(const count of counts)assert.equal(count(),1)
 assert.equal(s.roundMaterials.size,0)
 assert.equal(s.roundTextures.size,0)
 assert.equal(s.scene.children.length,0)
}))

test('restarting disposes instanced meshes and old light shadow render targets',()=>withCanvas(()=>{
 const s=makeScene()
 s.setup(game())
 const batches=s.scene.children.filter(o=>o.isInstancedMesh)
 assert(batches.length>0)
 const instances=batches.map(countDisposals)
 const sun=s.scene.children.find(o=>o.isDirectionalLight)
 sun.shadow.map=new T.WebGLRenderTarget(64,64)
 sun.shadow.mapPass=new T.WebGLRenderTarget(64,64)
 const map=countDisposals(sun.shadow.map),pass=countDisposals(sun.shadow.mapPass)
 s.setup(game())
 for(const count of instances)assert.equal(count(),1)
 assert.equal(map(),1)
 assert.equal(pass(),1)
}))
