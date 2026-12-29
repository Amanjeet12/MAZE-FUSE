// Shared, deterministic grid-search machinery for solo and server-side bots.
// All bomb footprints come from the existing arcade game blastTiles function.
export const ENEMY_TYPES=Object.freeze({
 frost:Object.freeze({name:'Frost Bomber',speed:1.84,perception:6.7,decision:280,cooldown:1150,chase:1.65,pickup:7,crate:6}),
 runner:Object.freeze({name:'Ice Runner',speed:2.40,perception:8,decision:200,cooldown:1800,chase:2.7,pickup:5,crate:3.5}),
 mimic:Object.freeze({name:'Gift Mimic',speed:1.92,perception:5.8,decision:300,cooldown:1350,chase:2,pickup:6,crate:4.5})
})
const TYPES=Object.keys(ENEMY_TYPES)
export const enemyTypeFor=(ordinal,requested)=>Object.hasOwn(ENEMY_TYPES,requested)?requested:TYPES[ordinal%TYPES.length]
export const enemySpeed=p=>(ENEMY_TYPES[p.enemyType]??ENEMY_TYPES.frost).speed+(p.speed||0)*.14
const MARGIN=70
const MAX_ROUTE=13
const SLEEP_MS=4500
const REHIDE_MS=7600
const REVEAL_MS=250
const noRoute=Object.freeze([])

export function createEnemyController({W,H,STEP,cell,center,blastTiles,plant,move}){
 const N=W*H
 const neighbors=Array.from({length:N},(_,i)=>{
  const x=i%W,z=Math.floor(i/W),out=[]
  if(x<W-1)out.push(i+1)
  if(x>0)out.push(i-1)
  if(z<H-1)out.push(i+W)
  if(z>0)out.push(i-W)
  return out
 })
 const brains=new WeakMap(),schedules=new WeakMap()
 const manhattan=(a,b)=>Math.abs(a%W-b%W)+Math.abs(Math.floor(a/W)-Math.floor(b/W))
 const cx=i=>i%W+.5,cz=i=>Math.floor(i/W)+.5
 const walkable=(g,i)=>i>=0&&i<N&&g.field[i]!==1&&g.field[i]!==2

 // Predict only in-game blast cells and their active time windows. Simulate
 // crate removal and chain effects in the same ordering as the game engine.
 function buildSchedule(g,extra=null){
  const windows=Array(N),solidBombs=new Set(g.bombs.map(b=>b.i))
  const field=g.field.slice(),virtual={field},bombs=g.bombs.map(b=>({i:b.i,range:b.range,until:b.until}))
  if(extra){bombs.push({...extra});solidBombs.add(extra.i)}
  let until=g.clock
  function add(i,start,end){
   if(i<0||i>=N||end<g.clock)return
   ;(windows[i]??=[]).push([start,end])
   until=Math.max(until,end)
  }
  for(const f of g.flames)add(f.i,g.clock,f.until)
  while(bombs.length){
   let earliest=Infinity
   for(const b of bombs)earliest=Math.min(earliest,b.until)
   const t=g.clock+Math.max(0,Math.ceil((earliest-g.clock)/STEP))*STEP
   // Multiple bombs due on a single tick use array order, just like advance().
   const index=bombs.findIndex(b=>b.until<=t)
   const b=bombs.splice(index,1)[0]
   for(const i of blastTiles(virtual,b.i,b.range)){
    add(i,t,t+440)
    if(field[i]===2||field[i]>=3)field[i]=0
    for(const chain of bombs)if(chain.i===i)chain.until=Math.min(chain.until,t)
   }
  }
  const safe=(i,from,to)=>!windows[i]?.some(([start,end])=>start-MARGIN<=to&&end+MARGIN>=from)
  return {windows,solidBombs,until,safe}
 }
 // Share the predicted windows across bots; revision on a plant, blast, pickup
 // or other authoritative event invalidates it. Clock gaps also invalidate it.
 function schedule(g){
  let cached=schedules.get(g)
  if(cached&&cached.rev===g.eventSeq&&cached.bombs===g.bombs.length&&cached.clock+STEP>=g.clock&&cached.clock<=g.clock){
   cached.clock=g.clock;return cached.value
  }
  const value=buildSchedule(g)
  schedules.set(g,{rev:g.eventSeq,bombs:g.bombs.length,clock:g.clock,value})
  return value
 }
 function brainFor(g,p){
  let b=brains.get(p)
  if(!b){
   b={route:[],next:0,known:-1,memoryUntil:0,sleepUntil:g.clock+SLEEP_MS,
    revealUntil:0,rehideAt:g.clock+REHIDE_MS,nextPlantAt:0,lastClock:g.clock,
    lastSchedule:null,stuck:0,visits:new Uint8Array(N),
    parent:new Int16Array(N),distance:new Uint8Array(N),arrival:new Float64Array(N),queue:new Int16Array(N)}
   brains.set(p,b)
  }
  // Local pause advances the wall clock but not the simulation. Preserve
  // private behaviour timers, in addition to p.aiAt (already shifted by UI).
  if(g.clock>b.lastClock+STEP*2){
   const offset=g.clock-b.lastClock-STEP
   for(const k of ['memoryUntil','sleepUntil','revealUntil','rehideAt','nextPlantAt'])if(b[k]>b.lastClock)b[k]+=offset
  }
  b.lastClock=g.clock
  return b
 }
 function lineClear(g,p,q){
  const dx=q.x-p.x,dz=q.z-p.z,steps=Math.ceil(Math.hypot(dx,dz)*5)
  for(let j=1;j<steps;j++){
   const i=cell(p.x+dx*j/steps,p.z+dz*j/steps)
   if(!walkable(g,i))return false
  }
  return true
 }
 function perceive(g,p,b,cfg){
  let nearest=null,nearDistance=Infinity,seen=null,seenDistance=Infinity
  for(const q of g.players)if(q.alive&&q!==p){
   const d=Math.hypot(q.x-p.x,q.z-p.z)
   if(d<nearDistance){nearest=q;nearDistance=d}
   if(d<seenDistance&&d<=cfg.perception&&lineClear(g,p,q)){seen=q;seenDistance=d}
  }
  if(seen){b.known=cell(seen.x,seen.z);b.memoryUntil=g.clock+3500}
  else if(b.memoryUntil<g.clock){
   // Nearby game sounds give a coarse search target, not omniscient tracking.
   b.known=-1
   const i=cell(p.x,p.z)
   for(let j=g.events.length-1;j>=0;j--){
    const ev=g.events[j]
    if(g.clock-ev.t>1050)break
    if((ev.type==='plant'||ev.type==='blast')&&ev.owner!==p.id&&manhattan(i,ev.cell)<=7){
     b.known=ev.cell;b.memoryUntil=g.clock+2100;break
    }
   }
  }
  return {seen,nearest,nearDistance,seenDistance,goal:b.known}
 }
 function canStep(g,i,s){
  return walkable(g,i)&&!s.solidBombs.has(i)
 }
 // Time-aware single-arrival grid search, deliberately bounded. No traversal
 // through crates or through any still-present bomb cell. Waiting is not
 // searched as a separate action; the safe-route search is conservative.
 function search(g,p,b,s,score,maxDepth=MAX_ROUTE){
  const start=cell(p.x,p.z),speed=enemySpeed(p),now=g.clock
  if(start<0||start>=N)return noRoute
  const {parent,distance,arrival,queue}=b
  parent.fill(-2);parent[start]=-1;distance[start]=0;arrival[start]=now
  queue[0]=start;let head=0,tail=1,best=-1,bestValue=-Infinity
  while(head<tail){
   const i=queue[head++],d=distance[i],at=arrival[i],v=score(i,d,at)
   if(v>bestValue){bestValue=v;best=i}
   if(d>=maxDepth)continue
   for(const j of neighbors[i]){
    if(parent[j]!==-2||!canStep(g,j,s))continue
    const travel=d===0?Math.max(STEP,Math.hypot(cx(j)-p.x,cz(j)-p.z)/speed*1000):1000/speed
    // The player cylinder overlaps both cells around their shared boundary.
    // Allow movement to leave a threatened tile before the blast arrives.
    if(!s.safe(i,at,at+travel*.76)||!s.safe(j,at+travel*.24,at+travel+MARGIN))continue
    parent[j]=i;distance[j]=d+1;arrival[j]=at+travel;queue[tail++]=j
   }
  }
  if(best===-1||best===start)return noRoute
  const result=[]
  for(let at=best;at!==start;at=parent[at])result.push(at)
  result.reverse();return result
 }
 function escapePath(g,p,b,s){
  const start=cell(p.x,p.z)
  // Stay in a cell which remains safe through all predicted current blasts.
  return search(g,p,b,s,(i,d,at)=>i!==start&&s.safe(i,at,Math.max(at+300,s.until+100))?100-d:-Infinity,9)
 }
 function normalPath(g,p,b,s,cfg,perception){
  const start=cell(p.x,p.z),goal=perception.goal
  return search(g,p,b,s,(i,d,at)=>{
   if(i===start||!s.safe(i,at,at+420))return -Infinity
   const item=g.field[i]>=3
   let crates=0;for(const n of neighbors[i])if(g.field[n]===2)crates++
   const approach=goal>=0?cfg.chase*(manhattan(start,goal)-manhattan(i,goal)):0
   // Slight exploration bias against repeatedly retreating to the same cell.
   return approach+(item?cfg.pickup:0)+Math.min(crates,2)*cfg.crate-d*.68-Math.min(b.visits[i],8)*.46+(goal<0?Math.min(d,5)*.35:0)
  })
 }
 function assign(p,b,path,state){
  b.route=path;b.next=0;p.target=path[0]??-1;p.enemyState=state
 }
 function nextWaypoint(p,b){
  b.next++;p.target=b.route[b.next]??-1
 }
 function atTarget(p){return p.target>=0&&Math.hypot(p.x-cx(p.target),p.z-cz(p.target))<.026}
 function remainingSafe(g,p,s){
  if(p.target<0)return true
  const i=cell(p.x,p.z),j=p.target
  if(i!==j&&!neighbors[i]?.includes(j))return false
  if(j!==i&&!canStep(g,j,s))return false
  const duration=Math.max(STEP,Math.hypot(p.x-cx(j),p.z-cz(j))/enemySpeed(p)*1000)
  return s.safe(i,g.clock,g.clock+duration*(i===j?1:.76))&&s.safe(j,g.clock+duration*(i===j?0:.24),g.clock+duration+MARGIN)
 }
 function plan(g,p,b,cfg,s){
  const i=cell(p.x,p.z),now=g.clock,observation=perceive(g,p,b,cfg)
  p.aiAt=now+cfg.decision+(p.skin%3)*STEP
  const threatened=!s.safe(i,now,now+2300)
  if(threatened){
   const path=escapePath(g,p,b,s)
   if(path.length){assign(p,b,path,'escape');return}
   // No predicted safe route: retreat along the safest reachable immediate
   // corridor, never deliberately enter an already-active flame.
   const partial=search(g,p,b,s,(j,d,at)=>j!==i&&s.safe(j,at,at+300)?Math.min(900,s.until-at)-d*30:-Infinity,3)
   assign(p,b,partial,'escape');return
  }
  if(p.enemyType==='mimic'&&now>=b.rehideAt&&observation.nearDistance>4.5&&Math.hypot(p.x-cx(i),p.z-cz(i))<.12){
   b.sleepUntil=now+SLEEP_MS;b.rehideAt=now+SLEEP_MS+REHIDE_MS
   assign(p,b,noRoute,'disguised');return
  }
  // Only use the game's existing bomb action after a predicted escape route.
  if(now>=b.nextPlantAt&&Math.hypot(p.x-cx(i),p.z-cz(i))<.18&&!s.solidBombs.has(i)&&g.bombs.filter(bomb=>bomb.owner===p.id).length<p.capacity){
   const tiles=blastTiles(g,i,p.range),closeTarget=observation.seen&&tiles.includes(cell(observation.seen.x,observation.seen.z))
   const breakable=tiles.some(j=>g.field[j]===2)
   // The runner is chase-first; it still plants to open a blocked corridor.
   if(closeTarget||breakable){
    const simulated=buildSchedule(g,{i,range:p.range,until:now+2350})
    const retreat=escapePath(g,p,b,simulated)
    if(retreat.length&&plant(g,p)){
     b.nextPlantAt=now+cfg.cooldown;assign(p,b,retreat,'escape');return
    }
   }
  }
  const path=normalPath(g,p,b,s,cfg,observation)
  assign(p,b,path,observation.goal>=0?'chase':'patrol')
 }
 function tick(g,p){
  const cfg=ENEMY_TYPES[p.enemyType]??ENEMY_TYPES.frost
  const b=brainFor(g,p),now=g.clock,i=cell(p.x,p.z),s=schedule(g)
  const changed=b.lastSchedule!==s;b.lastSchedule=s
  const danger=!s.safe(i,now,now+2300)
  if(p.enemyType==='mimic'&&p.enemyState==='disguised'){
   const wake=g.players.some(q=>q!==p&&q.alive&&Math.hypot(q.x-p.x,q.z-p.z)<2.4&&lineClear(g,p,q))
   if(!wake&&!danger&&now<b.sleepUntil){p.mx=p.mz=0;return}
   p.enemyState='revealing';b.revealUntil=now+(danger?0:REVEAL_MS);b.rehideAt=now+REHIDE_MS
   p.aiAt=now;assign(p,b,noRoute,'revealing')
  }
  if(p.enemyState==='revealing'){
   if(!danger&&now<b.revealUntil){p.mx=p.mz=0;return}
   p.enemyState='patrol';p.aiAt=now
  }
  const centered=Math.hypot(p.x-cx(i),p.z-cz(i))<.026
  if(atTarget(p)){
   b.visits[p.target]=Math.min(255,b.visits[p.target]+1)
   nextWaypoint(p,b)
  }
  const invalid=p.target>=0&&!remainingSafe(g,p,s)
  const urgent=invalid||(changed&&danger&&p.enemyState!=='escape')
  // Re-evaluate strategies at cell centers, not mid-corridor every frame;
  // new dangerous/blocked waypoints can interrupt immediately.
  if(urgent||p.target<0&&now>=p.aiAt||centered&&now>=p.aiAt){
   plan(g,p,b,cfg,s)
  }
  if(p.target<0||p.enemyState==='disguised'){p.mx=p.mz=0;return}
  // Every movement step still uses the original collision and pickup logic.
  const tx=cx(p.target),tz=cz(p.target),dx=tx-p.x,dz=tz-p.z,len=Math.hypot(dx,dz)
  if(len<.001){nextWaypoint(p,b);p.mx=p.mz=0;return}
  p.yaw=Math.atan2(dx,-dz)
  const step=Math.min(len,enemySpeed(p)*STEP/1000),x=p.x,z=p.z
  move(g,p,dx/len*step,dz/len*step)
  p.mx=(p.x-x)/(step||1);p.mz=(p.z-z)/(step||1)
  if(Math.hypot(p.x-x,p.z-z)<.001){
   if(++b.stuck>=6){b.stuck=0;assign(p,b,noRoute,'patrol');p.aiAt=now}
  }else b.stuck=0
 }
 return {tick,buildSchedule,escapePath}
}
