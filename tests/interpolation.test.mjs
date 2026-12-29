import { test } from 'node:test'
import assert from 'node:assert/strict'
import { W, H, STEP, createGame, controls, advance, interpolationAlpha, interpolatedPosition } from '../public/engine.mjs'

const near=(a,b,eps=1e-8)=>assert.ok(Math.abs(a-b)<eps,`Expected ${a} to equal ${b}`)
const player={id:'you',name:'Player',skin:0,bot:false}
function match(){
 const g=createGame([player],'classic','temple','escape',0)
 for(let i=0;i<W*H;i++)if(i%W!==0&&i%W!==W-1&&i>=W&&i<W*(H-1))g.field[i]=0
 advance(g,2400)
 return g
}
test('interpolation clamps alpha and handles an older player snapshot',()=>{
 const p={x:3,z:4,prevX:1,prevZ:2}
 assert.deepEqual(interpolatedPosition(p,0),{x:1,z:2})
 assert.deepEqual(interpolatedPosition(p,.5),{x:2,z:3})
 assert.deepEqual(interpolatedPosition(p,1),{x:3,z:4})
 assert.deepEqual(interpolatedPosition({x:3,z:4},.2),{x:3,z:4})
 assert.equal(interpolationAlpha({clock:100},90),0)
 assert.equal(interpolationAlpha({clock:100},120),.5)
 assert.equal(interpolationAlpha({clock:100},160),1)
 assert.equal(interpolationAlpha({clock:100},100,true),1)
})
for(const rate of [60,69,120,144]){
 test(`constant visual movement at ${rate} FPS across 25 Hz simulation ticks`,()=>{
  const g=match(),p=g.players[0]
  controls(g,p.id,{mx:0,mz:1,yaw:Math.PI/2,seq:1})
  let prev=null,prevTime=0
  for(let frame=0;frame<rate;frame++){
   const time=2448+frame*1000/rate
   advance(g,time)
   const view=interpolatedPosition(p,interpolationAlpha(g,time))
   if(prev!==null)near((view.x-prev)/(time-prevTime)*1000,2.25)
   prev=view.x;prevTime=time
  }
 })
}
test('stationary snapshot stabilizes after input is released',()=>{
 const g=match(),p=g.players[0]
 controls(g,p.id,{mx:0,mz:1,yaw:Math.PI/2,seq:1});advance(g,2640)
 controls(g,p.id,{mx:0,mz:0,yaw:Math.PI/2,seq:2});advance(g,2720)
 near(p.prevX,p.x);near(p.prevZ,p.z)
 assert.deepEqual(interpolatedPosition(p,.4),{x:p.x,z:p.z})
})
test('a delayed render keeps previous and current positions from consecutive simulation ticks',()=>{
 const g=match(),p=g.players[0]
 controls(g,p.id,{mx:0,mz:1,yaw:Math.PI/2,seq:1})
 advance(g,2700)
 near(p.x-p.prevX,2.25*STEP/1000)
 near(interpolationAlpha(g,2700),.5)
})
