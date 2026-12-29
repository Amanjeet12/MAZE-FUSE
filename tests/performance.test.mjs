import test from 'node:test'
import assert from 'node:assert/strict'
import {percentile,summarizeFrames,Diagnostics} from '../public/performance.mjs'
import {createApp} from '../server/index.mjs'

test('percentile ignores invalid values and works with empty data',()=>{
 assert.equal(percentile([4,2,1,3,NaN],.95),4)
 assert.equal(percentile([4,2,1,3],.5),2)
 assert.equal(percentile([], .99),null)
})

test('frame timing distinguishes average FPS from stutters',()=>{
 const frames=Array.from({length:100},(_,i)=>({frameMs:i===99?80:10,simulation:2,drawCalls:75}))
 const s=summarizeFrames(frames)
 assert.equal(s.frames,100)
 assert.equal(s.averageFps,93.46)
 assert.equal(s.low1PercentFps,12.5)
 assert.equal(s.frameMs.p95,10)
 assert.equal(s.frameMs.max,80)
 assert.equal(s.over20msPercent,1)
 assert.equal(s.over33ms,1)
 assert.equal(s.over50ms,1)
 assert.equal(s.stages.simulation.mean,2)
 assert.equal(s.drawCalls.mean,75)
 assert.equal(s.stages.effects,null)
})

test('missing and invalid frame timing is excluded',()=>{
 const s=summarizeFrames([{frameMs:0},{frameMs:-1},{frameMs:NaN}])
 assert.equal(s.frames,0)
 assert.equal(s.averageFps,null)
 assert.equal(s.frameMs,null)
})

test('diagnostics excludes paused intervals and completes a report',()=>{
 const locationDescriptor=Object.getOwnPropertyDescriptor(globalThis,'location')
 const ratioDescriptor=Object.getOwnPropertyDescriptor(globalThis,'devicePixelRatio')
 Object.defineProperty(globalThis,'location',{configurable:true,value:{search:''}})
 Object.defineProperty(globalThis,'devicePixelRatio',{configurable:true,value:1})
 try{
  const renderer={
   getContext:()=>({getExtension:()=>null}),
   info:{render:{calls:12,triangles:240},memory:{geometries:3,textures:4}},
   domElement:{width:1280,height:720},getPixelRatio:()=>1,
  }
  const d=new Diagnostics(renderer)
  assert.equal(d.begin(0),null)
  d.enabled=true
  d.toggleRecord()
  d.end(d.begin(10),{moving:true,bombs:0,flames:0,online:false,bots:0,hudRefreshed:true})
  d.end(d.begin(26),{moving:false,bombs:1,flames:0,online:false,bots:0,hudRefreshed:false})
  d.skip()
  d.end(d.begin(10000),{moving:false,bombs:0,flames:0,online:false,bots:0,hudRefreshed:false})
  d.begin(10016)
  d.sync(20,true)
  d.finish('Test')
  assert.equal(d.report.summary.frames,2)
  assert.equal(d.report.summary.frameMs.max,16)
  assert.equal(d.report.byScenario.moving.frames,1)
  assert.equal(d.report.byScenario.idle.frames,1)
  assert.equal(d.report.network.rtt.meanMs,20)
  assert.equal(d.report.gpu.supported,false)
 }finally{
  if(locationDescriptor)Object.defineProperty(globalThis,'location',locationDescriptor);else delete globalThis.location
  if(ratioDescriptor)Object.defineProperty(globalThis,'devicePixelRatio',ratioDescriptor);else delete globalThis.devicePixelRatio
 }
})

test('performance module is served and wired into client script',async t=>{
 const server=createApp()
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
 t.after(()=>new Promise(resolve=>server.close(resolve)))
 const base='http://127.0.0.1:'+server.address().port
 const response=await fetch(base+'/performance.mjs')
 assert.equal(response.status,200)
 assert.match(response.headers.get('content-type'),/javascript/)
 assert.match(await response.text(),/export class Diagnostics/)
 const client=await fetch(base+'/client.mjs')
 assert.match(await client.text(),/import.*Diagnostics.*performance\.mjs/)
})
