import {test} from 'node:test'
import assert from 'node:assert/strict'
import {W,H,STEP,cell,center,createGame,advance,predictEnemyHazards} from '../public/engine.mjs'
import {randomUUID} from 'node:crypto'
import {ENEMY_TYPES,enemySpeed} from '../public/enemy-ai.mjs'
import {enemyMaterials,makeEnemyModel,animateEnemyModel} from '../public/enemy-models.mjs'
import {createRoomService} from '../server/rooms.mjs'

const at=(x,z)=>x+z*W
const human={id:'human',name:'Human',skin:0}
const bot=(type,id=type)=>({id,name:id,bot:true,skin:1,enemyType:type})
function setPos(p,x,z){p.x=p.prevX=x+.5;p.z=p.prevZ=z+.5}
function fixture(type){
 const g=createGame([human,bot(type)],'classic','christmas','battle',0)
 g.field.fill(1)
 for(let z=1;z<H-1;z++)for(let x=1;x<W-1;x++)g.field[at(x,z)]=0
 g.clock=g.start;g.players[1].aiAt=g.clock
 setPos(g.players[0],12,10);setPos(g.players[1],3,3)
 return g
}
const tick=g=>advance(g,g.clock+STEP)

test('three solo enemies have stable distinct types and names; human escape has none',()=>{
 const g=createGame([human,...[1,2,3].map(i=>bot(undefined,'bot'+i))],'maze','christmas','battle',0)
 assert.deepEqual(g.players.slice(1).map(p=>p.enemyType),['frost','runner','mimic'])
 assert.deepEqual(g.players.slice(1).map(p=>p.name),Object.values(ENEMY_TYPES).map(t=>t.name))
 assert.equal(g.players[0].enemyType,undefined)
 assert(enemySpeed(g.players[2])>enemySpeed(g.players[1]))
 const escape=createGame([human],'maze','christmas','escape',0)
 assert.equal(escape.players.length,1);assert.equal(escape.players[0].enemyType,undefined)
})
test('room bot types are published in the authoritative synchronized game',()=>{
 let now=100000
 const rooms=createRoomService({now:()=>now})
 const token=randomUUID()
 const res=rooms.handle({token,action:'create',name:'Tester',theme:'christmas'})
 assert.equal(res.status,200)
 const start=rooms.handle({token,action:'start',code:res.body.code})
 assert.equal(start.status,200)
 const g=structuredClone(start.body.game)
 assert.deepEqual(g.players.filter(p=>p.bot).map(p=>p.enemyType),['frost','runner','mimic'])
 now+=3000
 const sync=rooms.handle({token,action:'sync',code:res.body.code,round:g.start,seq:1})
 assert.equal(sync.status,200)
 assert.deepEqual(sync.body.game.players.filter(p=>p.bot).map(p=>p.enemyType),['frost','runner','mimic'])
})
test('time-aware hazards predict chains, crate removal, and wall blocking without changing the game',()=>{
 const g=fixture('frost'),t=g.clock+400
 g.field[at(6,3)]=2;g.field[at(8,3)]=1
 g.bombs=[
  {i:at(2,3),range:3,until:t,owner:'human',grace:[]},
  {i:at(4,3),range:4,until:t+1200,owner:'frost',grace:[]},
  {i:at(7,3),range:2,until:t+800,owner:'human',grace:[]}
 ]
 const copy=structuredClone(g),s=predictEnemyHazards(g)
 assert.deepEqual(s.windows[at(6,3)][0],[t,t+440])
 assert.deepEqual(s.windows[at(5,3)].at(-1),[t+800,t+1240])
 assert.equal(s.windows[at(8,3)],undefined)
 assert(s.safe(at(7,3),g.clock,g.clock+400))
 assert(!s.safe(at(6,3),t,t+20))
 assert.deepEqual(g,copy)
})
test('Frost Bomber opens a blocked route and reaches safety before its own fuse',()=>{
 const g=fixture('frost'),p=g.players[1],crate=at(5,3)
 g.field[crate]=2
 tick(g)
 assert(g.bombs.some(b=>b.owner===p.id))
 assert.equal(p.enemyState,'escape')
 const first=g.bombs[0].until
 while(g.clock<first+520&&g.winner===null)tick(g)
 assert(p.alive);assert.notEqual(g.field[crate],2);assert(p.broken>=1)
})
test('bot refuses to plant when no predicted escape route exists',()=>{
 const g=fixture('frost'),p=g.players[1]
 g.field.fill(1);g.field[at(3,3)]=0;g.field[at(4,3)]=2;g.field[at(12,10)]=0
 for(let j=0;j<35;j++)tick(g)
 assert.equal(g.bombs.length,0);assert.equal(p.broken,0);assert(p.alive)
})
test('Gift Mimic stays still disguised until nearby visible opponent approaches, then wakes',()=>{
 const g=fixture('mimic'),p=g.players[1]
 for(let j=0;j<15;j++)tick(g)
 assert.equal(p.enemyState,'disguised');assert.equal(p.x,3.5);assert.equal(p.z,3.5)
 setPos(g.players[0],5,3);tick(g)
 assert.equal(p.enemyState,'revealing')
 for(let j=0;j<11;j++)tick(g)
 assert(!['disguised','revealing'].includes(p.enemyState))
 assert(Math.hypot(p.x-3.5,p.z-3.5)>0)
})
test('runner chases in fixed-size movement steps without crossing solid cells',()=>{
 const g=fixture('runner'),p=g.players[1]
 setPos(g.players[0],9,3)
 let moved=0
 for(let j=0;j<40&&g.winner===null;j++){
  const x=p.x,z=p.z;tick(g)
  const distance=Math.hypot(x-p.x,z-p.z)
  assert(Number.isFinite(distance));assert(distance<=enemySpeed(p)*STEP/1000+1e-8)
  assert(![1,2].includes(g.field[cell(p.x,p.z)]));moved+=distance
 }
 assert(moved>1)
})
test('all models reuse finite bounded mesh geometry and round-owned materials',()=>{
 const owned=[],materials=enemyMaterials({ownMaterial(m){owned.push(m);return m}})
 assert.equal(owned.length,2)
 for(const type of Object.keys(ENEMY_TYPES)){
  const p={enemyType:type,enemyState:'disguised',yaw:0}
  const a=makeEnemyModel(p,materials),b=makeEnemyModel(p,materials)
  const meshes=root=>{const m=[];root.traverse(o=>{if(o.isMesh)m.push(o)});return m}
  const am=meshes(a),bm=meshes(b)
  assert(am.length<=5)
  assert(am.reduce((n,m)=>n+m.geometry.index.count/3,0)<3500)
  am.forEach((m,j)=>{
   assert.equal(m.geometry,bm[j].geometry)
   assert(owned.includes(m.material))
   assert(m.geometry.attributes.position.array.every(Number.isFinite))
  })
  animateEnemyModel(a,p,.016,true)
  if(type==='mimic'){
   assert.equal(a.userData.lid.rotation.x,0)
   p.enemyState='revealing'
   for(let i=0;i<30;i++)animateEnemyModel(a,p,.016,true)
   assert(a.userData.lid.rotation.x>.9)
   p.enemyState='disguised'
   for(let i=0;i<75;i++)animateEnemyModel(a,p,.016,false)
   assert(a.userData.lid.rotation.x<.01)
  }
 }
 owned.forEach(m=>m.dispose())
})
