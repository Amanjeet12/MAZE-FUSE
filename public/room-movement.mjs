// Network motion is presentation-only. The server owns collisions, pickups,
// bomb placement, elimination, and the actual game clock.
import {STEP,walkPlayer,canOccupy} from './engine.mjs'
export const ROOM_POLL_MS=67
export const MAX_PREDICTION_MS=300
const HISTORY_MS=1500
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v))
const mix=(a,b,t)=>a+(b-a)*t
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z)
const angleMix=(a,b,t)=>a+Math.atan2(Math.sin(b-a),Math.cos(b-a))*t
const inputOf=p=>({mx:p.mx||0,mz:p.mz||0,yaw:Number.isFinite(p.yaw)?p.yaw:0})
const poseOf=p=>({x:p.x,z:p.z,yaw:p.yaw,moving:false})
const isSame=(a,b)=>a&&a.mx===b.mx&&a.mz===b.mz&&a.yaw===b.yaw

// Replay recent local controls from a server snapshot up to the estimated
// server present. Work on a private pose and bomb grace copies, never on g.
export function predictLocalPose(anchor,history,now){
 if(!anchor)return null
 const {game,player,offset}=anchor
 const p={...player}
 const world={field:game.field,bombs:game.bombs.map(b=>({...b,grace:[...b.grace]}))}
 const from=Math.max(game.clock,game.start)-offset
 const until=Math.min(now,game.clock-offset+MAX_PREDICTION_MS,game.end-offset)
 if(!p.alive||game.winner!==null||until<=from)return {p,world}
 let cursor=from,idx=0,input=inputOf(player)
 while(idx<history.length&&history[idx].t<=cursor){input=history[idx].input;idx++}
 while(cursor<until-.001){
  while(idx<history.length&&history[idx].t<=cursor+.001){input=history[idx].input;idx++}
  const end=Math.min(until,cursor+STEP,history[idx]?.t??Infinity)
  if(end<=cursor){idx++;continue}
  walkPlayer(world,p,input,end-cursor,true)
  cursor=end
 }
 return {p,world}
}

function capture(game,previous=false){
 const players=new Map()
 for(const p of game.players){
  players.set(p.id,{x:previous?(p.prevX??p.x):p.x,z:previous?(p.prevZ??p.z):p.z,yaw:p.yaw,alive:p.alive})
 }
 return {clock:game.clock-(previous?STEP:0),players}
}
// Interpolate in server-clock space. If the buffer underruns, stop at the
// last real position instead of running blindly into a wall.
export function sampleRemote(buffer,time,id){
 if(!buffer.length)return null
 let left=buffer[0],right=buffer[0]
 for(const snapshot of buffer){
  if(snapshot.clock<=time)left=snapshot
  if(snapshot.clock>=time){right=snapshot;break}
  right=snapshot
 }
 const a=left.players.get(id),b=right.players.get(id)
 if(!a&&!b)return null
 if(!a||!b)return poseOf(a??b)
 if(!a.alive||!b.alive)return poseOf(b)
 const duration=right.clock-left.clock
 if(duration<=0)return poseOf(b)
 const alpha=clamp((time-left.clock)/duration,0,1)
 return {x:mix(a.x,b.x,alpha),z:mix(a.z,b.z,alpha),yaw:angleMix(a.yaw,b.yaw,alpha),moving:distance(a,b)>.001&&time<right.clock}
}

export class RoomMovement{
 constructor(){this.reset()}
 reset(){
  this.round=null;this.id=null;this.anchor=null;this.previousAnchor=null
  this.history=[];this.buffer=[];this.offset=null;this.delay=160
  this.gap=ROOM_POLL_MS;this.rtt=0;this.lastRemoteTime=-Infinity
  this.lastFrame=null;this.correction={x:0,z:0};this.local=null
 }
 ingest(game,id,{serverNow=game.clock,receivedAt,rtt=0}){
  if(!Number.isFinite(receivedAt))return false
  const p=game.players.find(p=>p.id===id)
  if(!p)return false
  const fresh=this.round!==game.start||this.id!==id
  if(fresh){this.reset();this.round=game.start;this.id=id}
  if(this.anchor&&game.clock<this.anchor.game.clock)return false
  const old=this.anchor
  // Map wall-clock server timestamps to the local monotonic animation clock.
  // RTT/2 is an estimate; filter normal network jitter and rebase on a reset.
  const sample=serverNow-receivedAt+clamp(Number.isFinite(rtt)?rtt:0,0,2000)/2
  if(this.offset===null||Math.abs(sample-this.offset)>1000){
   this.offset=sample
   if(old){this.buffer=[];this.lastRemoteTime=-Infinity;this.correction={x:0,z:0};this.history=[];this.previousAnchor=null}
  }else this.offset+=clamp(sample-this.offset,-30,30)*.18
  if(old&&receivedAt-old.receivedAt>500){
   this.buffer=[];this.lastRemoteTime=-Infinity;this.correction={x:0,z:0};this.previousAnchor=null
  }else if(old&&game.clock>old.game.clock){
   this.gap=mix(this.gap,clamp(receivedAt-old.receivedAt,40,400),.2)
   this.previousAnchor??=old
  }
  this.rtt=mix(this.rtt,clamp(Number.isFinite(rtt)?rtt:0,0,500),.2)
  const target=clamp(this.gap*2+this.rtt*.5,120,300)
  this.delay=mix(this.delay,target,.15)
  this.anchor={game,player:p,offset:this.offset,receivedAt}
  // The preceding physics tick is also present in every snapshot. It
  // preserves small corner turns better than interpolating a long chord.
  const last=this.buffer.at(-1)
  if(!last||game.clock-STEP>last.clock)this.buffer.push(capture(game,true))
  const frame=capture(game)
  if(this.buffer.at(-1)?.clock===frame.clock)this.buffer[this.buffer.length-1]=frame
  else this.buffer.push(frame)
  while(this.buffer.length>2&&(this.buffer.length>32||game.clock-this.buffer[0].clock>HISTORY_MS))this.buffer.shift()
  return true
 }
 record(input,t){
  const last=this.history.at(-1)
  if(!last||!isSame(last.input,input))this.history.push({t,input:{...input}})
  while(this.history.length>1&&(this.history[1].t<t-HISTORY_MS||this.history.length>512))this.history.shift()
 }
 sample(t,input,active=true){
  if(!this.anchor)return null
  const a=this.anchor,p=a.player
  const dt=this.lastFrame===null?0:clamp(t-this.lastFrame,0,100)
  if(this.lastFrame!==null&&t-this.lastFrame>500){
   this.history=[];this.previousAnchor=null;this.correction={x:0,z:0}
  }
  this.lastFrame=t
  const controls=active?input:{mx:0,mz:0,yaw:input.yaw}
  this.record(controls,t)
  const next=predictLocalPose(a,this.history,t)
  // Rebase when a snapshot arrives. Preserve visual continuity for small
  // errors, but do not hide large corrections, death, or a new round.
  if(this.previousAnchor){
   const prior=predictLocalPose(this.previousAnchor,this.history,t)
   const dx=prior.p.x-next.p.x,dz=prior.p.z-next.p.z
   this.previousAnchor=null
   const cx=this.correction.x+dx,cz=this.correction.z+dz
   if(p.alive&&Math.hypot(cx,cz)<.7){this.correction.x=cx;this.correction.z=cz}
   else this.correction={x:0,z:0}
  }
  const decay=Math.exp(-dt/95)
  this.correction.x*=decay;this.correction.z*=decay
  if(Math.hypot(this.correction.x,this.correction.z)<.001||!p.alive||a.game.winner!==null)this.correction={x:0,z:0}
  let x=next.p.x+this.correction.x,z=next.p.z+this.correction.z
  // Never use a visual correction that puts the local camera inside a wall
  // or a solid bomb. A hard server correction takes precedence over cosmetics.
  if(!canOccupy(next.world,next.p,x,z)){
   x=next.p.x;z=next.p.z;this.correction={x:0,z:0}
  }
  const moving=!!this.local&&Math.hypot(x-this.local.x,z-this.local.z)>.0005&&active&&p.alive
  this.local={x,z,yaw:input.yaw,moving}
  const latest=this.buffer.at(-1)?.clock??a.game.clock
  const renderClock=Math.min(latest,Math.max(this.lastRemoteTime,t+this.offset-this.delay))
  this.lastRemoteTime=renderClock
  const remote=new Map()
  for(const other of a.game.players)if(other.id!==this.id&&other.alive){
   const pose=sampleRemote(this.buffer,renderClock,other.id)
   if(pose)remote.set(other.id,pose)
  }
  return {local:this.local,remote,delay:this.delay,predictionAge:Math.max(0,t-a.receivedAt),correction:Math.hypot(this.correction.x,this.correction.z),renderClock}
 }
}
