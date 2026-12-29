import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from '../public/vendor/three.module.js'
import {FirstPersonHands, availableBombs, isLocalPlantEvent, plantPose, PLANT_DURATION, PLANT_RELEASE, REARM_DURATION, REARM_GRIP_TIME, renderWorldAndHands} from '../public/viewmodel.mjs'
import {createGame,plant} from '../public/engine.mjs'

const play={active:true,available:1,moving:false}
const empty={...play,available:0}
function tick(h,seconds,state,dt=1/60){
 while(seconds>1e-8){const step=Math.min(dt,seconds);h.update(step,state);seconds-=step}
 h.update(0,state)
}

test('successful player plant event triggers animation; rejected, bot and stale events do not',()=>{
 const game=createGame([{id:'user',name:'Explorer',skin:0,bot:false}], 'classic','temple','escape',1000)
 game.clock=game.start
 const player=game.players[0]
 assert.equal(availableBombs(game,player),1)
 assert.equal(plant(game,player),true)
 const event=game.events.at(-1)
 assert(isLocalPlantEvent(event,player,game.clock))
 assert.equal(availableBombs(game,player),0)
 assert.equal(plant(game,player),false)
 assert.equal(game.events.length,1)
 assert(!isLocalPlantEvent({...event,owner:'bot'},player,game.clock))
 assert(!isLocalPlantEvent(event,player,game.clock+601))
 assert(!isLocalPlantEvent(event,{...player,alive:false},game.clock))
 assert(!isLocalPlantEvent({...event,type:'blast'},player,game.clock))
})

test('plant animation has a smooth reach, a release, and a recovery',()=>{
 assert.equal(plantPose(0).reach,0)
 assert.equal(plantPose(0).held,true)
 assert(plantPose(PLANT_RELEASE-.01).reach>.9)
 assert.equal(plantPose(PLANT_RELEASE).held,false)
 assert.equal(plantPose(PLANT_RELEASE).reach,1)
 assert(plantPose(.28).spread>.5)
 assert.equal(plantPose(PLANT_DURATION).active,false)
})

test('hands lower and release the held bomb, stay empty, then rearm',()=>{
 const h=new FirstPersonHands()
 h.update(0,play)
 assert.equal(h.visible,true)
 assert.equal(h.heldBomb.visible,true)
 const originalY=h.root.position.y
 h.playPlant()
 h.update(0,empty)
 assert.equal(h.heldBomb.visible,true)
 tick(h,.12,empty)
 assert(h.root.position.y<originalY-.15)
 assert.equal(h.heldBomb.visible,true)
 tick(h,.10,empty)
 assert.equal(h.heldBomb.visible,false)
 assert(h.right.userData.skin.morphTargetInfluences[0]>0)
 tick(h,.36,empty)
 assert.equal(h.planting,false)
 assert.equal(h.heldBomb.visible,false)
 tick(h,.25,play)
 assert.equal(h.heldBomb.visible,true)
 assert(h.root.position.y<originalY-.15)
 tick(h,.20,play)
 assert(Math.abs(h.root.position.y-originalY)<.025)
})

test('multi-bomb capacity rearms after the animation and disabling resets the pose',()=>{
 const h=new FirstPersonHands()
 h.update(0,play)
 h.playPlant()
 tick(h,.24,play)
 assert.equal(h.heldBomb.visible,false)
 tick(h,.60,play)
 assert.equal(h.heldBomb.visible,true)
 h.playPlant()
 h.update(.05,play)
 h.update(0,{active:false,available:1,moving:false})
 assert.equal(h.visible,false)
 assert.equal(h.planting,false)
 assert.equal(h.heldBomb.visible,false)
 h.update(0,play)
 assert.equal(h.heldBomb.visible,true)
})

test('viewmodel remains a small fixed mesh set across placements and round resets',()=>{
 const h=new FirstPersonHands()
 const getMeshes=()=>{const result=[];h.scene.traverse(o=>{if(o.isMesh)result.push(o)});return result}
 const before=getMeshes()
 assert.equal(before.length,8)
 assert(before.every(o=>!o.castShadow))
 const geometries=before.map(o=>o.geometry)
 const count=geometries.reduce((n,g)=>n+g.index.count/3,0)
 assert(count<16000)
 assert.equal(h.left.userData.skin.geometry,h.right.userData.skin.geometry)
 assert.equal(h.left.userData.nails.geometry,h.right.userData.nails.geometry)
 assert.equal(h.right.userData.skin.geometry.morphAttributes.position.length,1)
 assert.equal(h.left.scale.x,-1)
 for(let i=0;i<30;i++){
  h.playPlant();tick(h,.7,empty);tick(h,.2,play)
  h.reset()
 }
 assert.deepEqual(getMeshes(),before)
 assert.deepEqual(getMeshes().map(o=>o.geometry),geometries)
})

test('hand and held bomb centers remain visible in landscape and portrait',()=>{
 const h=new FirstPersonHands()
 for(const [w,height] of [[1920,868],[1366,768],[390,844]]){
  h.resize(w,height);h.update(0,play)
  h.scene.updateMatrixWorld(true);h.camera.updateMatrixWorld(true)
  for(const obj of [h.left,h.right,h.heldBomb]){
   const p=obj.getWorldPosition(new T.Vector3()).project(h.camera)
   assert(Math.abs(p.x)<1)
   assert(p.y<-.2&&p.y>-.95)
  }
 }
})

test('world and first-person render passes share stats and clear depth only for hands',()=>{
 const h=new FirstPersonHands(),world=new T.Scene(),camera=new T.PerspectiveCamera()
 const calls=[]
 const renderer={autoClear:true,info:{reset(){calls.push('reset')}},
  render(s,c){calls.push([s,c,this.autoClear])},
  clearDepth(){calls.push('depth')}
 }
 h.update(0,play)
 renderWorldAndHands(renderer,world,camera,h)
 assert.deepEqual(calls,['reset',[world,camera,true],'depth',[h.scene,h.camera,false]])
 assert.equal(renderer.autoClear,true)
 calls.length=0;h.reset()
 renderWorldAndHands(renderer,world,camera,h)
 assert.deepEqual(calls,['reset',[world,camera,true]])
})

test('realistic model buffers and release targets are finite and share indexed geometry',()=>{
 const h=new FirstPersonHands()
 for(const mesh of [h.right.userData.skin,h.right.userData.nails]){
  const geo=mesh.geometry,p=geo.getAttribute('position'),m=geo.morphAttributes.position[0]
  assert.equal(m.count,p.count)
  assert(p.array.every(Number.isFinite))
  assert(m.array.every(Number.isFinite))
  assert(geo.morphAttributes.normal[0].array.every(Number.isFinite))
  assert(geo.index.array.every(index=>index<p.count))
  assert(m.array.some((v,i)=>Math.abs(v-p.array[i])>.003))
 }
})

// A coordinate-space regression would shift both entire palms outward.
// Measure actual indexed mesh vertices in the same space as the bomb.
test('resting skin of BOTH hands contacts the held bomb',()=>{
 const h=new FirstPersonHands();h.update(0,play)
 const radius=.225*.58
 const vertex=new T.Vector3()
 for(const hand of [h.left,h.right]){
  hand.updateMatrix()
  const positions=hand.userData.skin.geometry.getAttribute('position')
  let contact=0,closest=Infinity
  for(let i=0;i<positions.count;i++){
   vertex.fromBufferAttribute(positions,i).applyMatrix4(hand.matrix)
   const distance=vertex.distanceTo(h.heldBomb.position)
   closest=Math.min(closest,distance)
   if(Math.abs(distance-radius)<.012)contact++
  }
  assert(closest<=radius+.008,'hand must reach the bomb surface')
  assert(contact>20,'a real grip needs multiple skin vertices at the surface')
 }
})

test('the still wrist vertices do not teleport between Basis and Release',()=>{
 const h=new FirstPersonHands()
 for(const model of [h.right.userData.skin]){
  const geo=model.geometry,base=geo.getAttribute('position'),release=geo.morphAttributes.position[0]
  let count=0
  for(let i=0;i<base.count;i++){
   if(base.getY(i)<-.14){
    count++
    assert(Math.abs(base.getX(i)-release.getX(i))<.005)
    assert(Math.abs(base.getY(i)-release.getY(i))<.005)
   }
  }
  assert(count>10)
 }
})

test('bomb never floats between opening or closing hands, across frame rates',()=>{
 for(const hz of [30,60,144]){
  const h=new FirstPersonHands()
  const step=1/hz
  const check=()=>{
   if(h.heldBomb.visible){
    for(const hand of [h.left,h.right]){
     assert.equal(hand.userData.skin.morphTargetInfluences[0],0)
     assert.equal(hand.userData.nails.morphTargetInfluences[0],0)
     assert(Math.abs(Math.abs(hand.position.x)-.172)<.000001)
    }
    assert.deepEqual(h.heldBomb.position.toArray(),[0,.054,-.073])
   }
  }
  h.update(0,play);check()
  h.playPlant()
  for(let i=0;i<Math.ceil((PLANT_DURATION+.05)*hz);i++){h.update(step,empty);check()}
  assert.equal(h.heldBomb.visible,false)
  for(let i=0;i<Math.ceil((REARM_DURATION+.1)*hz);i++){
   h.update(step,play);check()
  }
  assert.equal(h.heldBomb.visible,true)
 }
})

test('rearming keeps bomb hidden while hands open and reveal happens below the screen',()=>{
 const h=new FirstPersonHands();h.update(0,empty)
 tick(h,.14,play)
 assert.equal(h.heldBomb.visible,false)
 assert(h.right.userData.skin.morphTargetInfluences[0]>0)
 tick(h,.08,play)
 assert.equal(h.heldBomb.visible,true)
 assert.equal(h.right.userData.skin.morphTargetInfluences[0],0)
 assert(h.root.position.y<-.65)
 tick(h,.2,play)
 assert(h.root.position.y>-.32)
})
