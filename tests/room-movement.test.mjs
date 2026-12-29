import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {W,H,STEP,createGame,controls,advance,cell,canOccupy} from '../public/engine.mjs'
import {RoomMovement,predictLocalPose,sampleRemote,MAX_PREDICTION_MS} from '../public/room-movement.mjs'
import {createRoomService} from '../server/rooms.mjs'
const epoch=1770000000000
const motion={mx:0,mz:1,yaw:Math.PI/2},still={mx:0,mz:0,yaw:0}
const near=(a,b,e=1e-6)=>assert.ok(Math.abs(a-b)<e,`${a} != ${b}`)
function game(){
 const g=createGame([{id:'me',name:'Me',skin:0},{id:'other',name:'Other',skin:1}],'classic','temple','battle',epoch)
 g.field.fill(1)
 for(let z=1;z<H-1;z++)for(let x=1;x<W-1;x++)g.field[z*W+x]=0
 g.clock=g.start
 g.players[0].x=g.players[0].prevX=1.5;g.players[0].z=g.players[0].prevZ=1.5
 g.players[1].x=g.players[1].prevX=3.5;g.players[1].z=g.players[1].prevZ=3.5
 return g
}
function ingest(m,g,at,rtt=0){
 return m.ingest(structuredClone(g),'me',{serverNow:g.clock,receivedAt:at,rtt})
}
test('local room prediction moves at render rate without waiting for a packet',()=>{
 for(const fps of [60,120,144]){
  const g=game(),m=new RoomMovement();ingest(m,g,0)
  const before=structuredClone(g)
  let prior=m.sample(0,motion).local
  for(let i=1;i<=Math.floor(.20*fps);i++){
   const result=m.sample(i*1000/fps,motion).local
   near(result.x-prior.x,2.25/fps,1e-5);near(result.z,1.5);prior=result
  }
  const x=prior.x
  m.sample(200,still)
  near(m.sample(210,still).local.x,m.sample(220,still).local.x)
  assert(prior.x>1.5)
  assert.deepEqual(g,before)
 }
})
test('prediction stops at a wall and never picks up items or changes authoritative bombs',()=>{
 const g=game(),p=g.players[0]
 p.x=1.5;p.z=1.5
 g.field[W+2]=1
 const copy=structuredClone(g),a={game:g,player:p,offset:g.clock,receivedAt:0}
 const r=predictLocalPose(a,[{t:0,input:motion}],300)
 assert(r.p.x<=1.77+1e-8);assert(canOccupy(r.world,r.p,r.p.x,r.p.z))
 assert.deepEqual(g,copy)
 g.field[W+2]=3
 g.bombs=[{i:W+2,owner:'other',range:2,until:g.clock+400,grace:[]}]
 const copy2=structuredClone(g)
 const rb=predictLocalPose(a,[{t:0,input:motion}],300)
 assert(rb.p.x<=1.77+1e-8);assert.deepEqual(g,copy2)
 g.bombs=[]
 g.players[0].x=1.95
 const copy3=structuredClone(g),rp=predictLocalPose(a,[{t:0,input:motion}],200)
 assert(rp.p.x>2);assert.equal(rp.p.capacity,p.capacity);assert.equal(g.field[W+2],3)
 assert.deepEqual(g,copy3)
})
test('prediction stops after a bounded network stall and clears on fresh rounds',()=>{
 const g=game(),m=new RoomMovement();ingest(m,g,0)
 m.sample(0,motion)
 const cap=m.sample(MAX_PREDICTION_MS,motion).local.x
 near(m.sample(420,motion).local.x,cap)
 const again=game();again.start+=4000;again.clock=again.start;again.end+=4000
 ingest(m,again,500)
 near(m.sample(500,still).local.x,1.5)
 assert.equal(m.buffer.length,2)
})
test('remote sampling interpolates position and wraps angle without extrapolation',()=>{
 const a={clock:100,players:new Map([['other',{x:1,z:3,yaw:Math.PI-.1,alive:true}]])}
 const b={clock:200,players:new Map([['other',{x:2,z:4,yaw:-Math.PI+.1,alive:true}]])}
 let p=sampleRemote([a,b],150,'other')
 near(p.x,1.5);near(p.z,3.5);near(Math.abs(p.yaw),Math.PI)
 assert(p.moving)
 p=sampleRemote([a,b],250,'other');near(p.x,2);assert(!p.moving)
})
test('remote interpolation remains monotonic through irregular snapshot delivery',()=>{
 const g=game(),m=new RoomMovement()
 ingest(m,g,0)
 let next=80,last=null,intervals=[80,60,100,80],i=0
 for(let t=0;t<=1000;t+=5){
  if(t>=next){
   const step=Math.floor(t/STEP)*STEP,other=g.players[1]
   g.clock=g.start+step;other.x=3.5+step*.00225;other.prevX=other.x-STEP*.00225
   ingest(m,g,t);next+=intervals[++i%intervals.length]
  }
  const s=m.sample(t,still),x=s.remote.get('other').x
  if(last!==null){assert(x>=last-1e-8);assert(x-last<.035)}
  last=x
 }
 assert(last>5.2)
})
test('small correction does not snap the local pose; elimination remains authoritative',()=>{
 const g=game(),m=new RoomMovement();ingest(m,g,0)
 m.sample(0,motion);const before=m.sample(100,motion).local.x
 g.clock+=80;g.players[0].x+=.09;g.players[0].prevX=g.players[0].x
 ingest(m,g,100,40)
 const next=m.sample(101,motion)
 assert(Math.abs(next.local.x-before)<.06)
 assert(next.correction>0)
 g.clock+=40;g.players[0].alive=false
 ingest(m,g,140)
 near(m.sample(145,motion).local.x,g.players[0].x)
})
test('room ticks advance independently, and a new input is never applied to elapsed ticks',()=>{
 let clock=epoch
 const rooms=createRoomService({now:()=>clock}),token=randomUUID(),token2=randomUUID()
 const req=(token,d)=>{const r=rooms.handle({token,...d});assert.equal(r.status,200,JSON.stringify(r.body));return r.body}
 const room=req(token,{action:'create'}),code=room.code
 req(token2,{action:'join',code})
 const start=req(token,{action:'start',code})
 const round=start.game.start
 const p=start.game.players.find(p=>p.id===room.me),x=p.x,z=p.z,yaw=p.yaw
 clock=round+80
 const first=req(token,{action:'sync',code,round,seq:1,mx:0,mz:1,yaw})
 near(first.game.players.find(p=>p.id===room.me).x,x)
 near(first.game.players.find(p=>p.id===room.me).z,z)
 clock+=STEP;rooms.tick()
 const moved=req(token2,{action:'sync',code,round,seq:1}).game.players.find(p=>p.id===room.me)
 assert(Math.hypot(moved.x-x,moved.z-z)>.01)
 clock+=STEP;req(token,{action:'sync',code,round,seq:2,mx:0,mz:0,yaw,drop:1})
 clock+=STEP;rooms.tick()
 const bomb=req(token2,{action:'sync',code,round,seq:2}).game.bombs.find(b=>b.owner===room.me)
 assert(bomb)
})
