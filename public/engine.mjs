import {characterId,freeVariant} from './characters.mjs'
import {createEnemyController,enemyTypeFor,ENEMY_TYPES} from './enemy-ai.mjs'
export const W=15,H=13, STEP=40, DURATION=115000, colors=['#48e6cf','#ff6d53','#fad35a','#9e9eff']
const dirs=[[1,0],[-1,0],[0,1],[0,-1]]
export const cell=(x,z)=>Math.floor(x)+Math.floor(z)*W
export const center=i=>[i%W+.5,Math.floor(i/W)+.5]
const spawns=[W+1,W*(H-2)+W-2,W+W-2,W*(H-2)+1]
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x))

// Sample the last two completed simulation ticks. The renderer can call this
// at any display refresh rate without changing physics or collision positions.
export function interpolationAlpha(g,now,frozen=false){
 return frozen?1:clamp((now-g.clock)/STEP,0,1)
}
export function interpolatedPosition(p,alpha){
 const a=clamp(alpha,0,1)
 const x=p.prevX??p.x,z=p.prevZ??p.z
 return {x:x+(p.x-x)*a,z:z+(p.z-z)*a}
}
const random=()=>Math.random()
const near=(a,b)=>Math.abs(a%W-b%W)+Math.abs(Math.floor(a/W)-Math.floor(b/W))
const neighbor=(i,dx,dz)=>{let x=i%W+dx,z=Math.floor(i/W)+dz;return x>=0&&x<W&&z>=0&&z<H?x+z*W:-1}
const inRange=(p,i,r=.27)=>{const x=i%W,z=Math.floor(i/W);return Math.hypot(p.x-clamp(p.x,x,x+1),p.z-clamp(p.z,z,z+1))<r}
export function makeField(layout){
 const field=Array(W*H).fill(1)
 if(layout==='classic'){
  for(let z=1;z<H-1;z++)for(let x=1;x<W-1;x++)field[x+z*W]=(x%2===0&&z%2===0)?1:0
 }else{
  const stack=[spawns[0]];field[spawns[0]]=0
  while(stack.length){
   const i=stack.at(-1)
   const options=dirs.map(([dx,dz])=>[neighbor(i,dx*2,dz*2),neighbor(i,dx,dz)]).filter(([j])=>j>=0&&j%W>0&&j%W<W-1&&Math.floor(j/W)>0&&Math.floor(j/W)<H-1&&field[j]===1)
   if(!options.length){stack.pop();continue}
   const [j,k]=options[Math.floor(random()*options.length)];field[j]=field[k]=0;stack.push(j)
  }
  // Extra loops keep opponents from being cornered too easily.
  for(let z=1;z<H-1;z++)for(let x=1;x<W-1;x++){
   const i=x+z*W
   if(field[i]===1&&(x%2!==z%2)&&random()<.37)field[i]=0
  }
 }
 for(let i=0;i<field.length;i++)if(field[i]===0&&spawns.every(s=>near(s,i)>2)){
  if(random()<(layout==='classic'?.47:.17))field[i]=2
 }
 return field
}
export function createGame(members,layout,theme,mode,now=Date.now()){
 let botOrdinal=0
 const appearances=[]
 const field=makeField(layout)
 let exit=spawns[1]
 if(mode==='escape')field[exit]=0
 return {layout,theme,mode,field,exit,clock:now,start:now+2200,end:now+2200+DURATION,players:members.map((m,j)=>{
  const [x,z]=center(spawns[j])
  let yaw=j===0?0:j===1?Math.PI:j===2?Math.PI/2:-Math.PI/2
  const i=cell(x,z),choices=dirs.filter(([dx,dz])=>field[neighbor(i,dx,dz)]===0)
  if(choices.length){const [dx,dz]=choices[0];yaw=Math.atan2(dx,-dz)}
  const ordinal=m.bot?botOrdinal++:0,enemyType=m.bot?enemyTypeFor(ordinal,m.enemyType):null
  // Preserve human model choice separately from the AI type, spawn skin,
  // speed, bomb capacity and all other simulation attributes.
  const model=enemyType??characterId(m.characterId)
  const variant=freeVariant(model,appearances,m.variant)
  appearances.push({characterId:model,variant})
  return {id:m.id,characterId:model,variant,name:enemyType?ENEMY_TYPES[enemyType].name:m.name,skin:m.skin,bot:!!m.bot,x,z,prevX:x,prevZ:z,yaw,alive:true,capacity:1,range:2,speed:0,frags:0,broken:0,mx:0,mz:0,drop:false,aiAt:m.bot?now+2200+ordinal*40:0,target:-1,lastSeq:0,lastDrop:0,...(enemyType?{enemyType,enemyState:enemyType==='mimic'?'disguised':'patrol'}:{})}
 }),bombs:[],flames:[],events:[],eventSeq:0,winner:null,result:''}
}
export function blastTiles(g,i,range){
 const tiles=[i]
 for(const [dx,dz] of dirs){
  let j=i
  for(let n=0;n<range;n++){
   j=neighbor(j,dx,dz)
   if(j<0||g.field[j]===1)break
   tiles.push(j)
   if(g.field[j]===2)break
  }
 }
 return tiles
}
export function controls(g,id,{mx=0,mz=0,yaw=0,seq=0,drop=0}){
 const p=g.players.find(p=>p.id===id)
 if(!p?.alive||seq<=p.lastSeq)return
 p.lastSeq=seq;p.mx=clamp(Number(mx)||0,-1,1);p.mz=clamp(Number(mz)||0,-1,1);p.yaw=Number.isFinite(yaw)?yaw%(Math.PI*2):0
 if(drop>p.lastDrop){p.drop=true;p.lastDrop=drop}
}
function emit(g,type,cell,owner,extra={}){
 g.events.push({id:++g.eventSeq,t:g.clock,type,cell,owner,...extra})
 // Retain a full chain reaction (up to 20 placed bombs) plus crate events.
 while(g.events.length>128||g.events[0].t<g.clock-2000)g.events.shift()
}
export function plant(g,p){
 const i=cell(p.x,p.z)
 if(!p.alive||g.field[i]===1||g.field[i]===2||g.bombs.some(b=>b.i===i)||g.bombs.filter(b=>b.owner===p.id).length>=p.capacity)return false
 g.bombs.push({i,owner:p.id,range:p.range,until:g.clock+2350,grace:[...g.players.filter(q=>q.alive&&inRange(q,i)).map(q=>q.id)]})
 emit(g,'plant',i,p.id);return true
}
function blocked(g,p,x,z){
 const r=.23
 for(let zz=Math.floor(z-r);zz<=Math.floor(z+r);zz++)for(let xx=Math.floor(x-r);xx<=Math.floor(x+r);xx++){
  if(xx<0||xx>=W||zz<0||zz>=H)return true
  const i=xx+zz*W,k=g.field[i]
  if((k===1||k===2||g.bombs.some(b=>b.i===i&&!b.grace.includes(p.id)))&&inRange({x,z},i,r))return true
 }
 return false
}
// The same collision solver is used by authority and client movement prediction.
export const canOccupy=(g,p,x,z)=>!blocked(g,p,x,z)
export function movePosition(g,p,dx,dz){
 if(!blocked(g,p,p.x+dx,p.z))p.x+=dx
 if(!blocked(g,p,p.x,p.z+dz))p.z+=dz
 for(const b of g.bombs)if(b.grace.includes(p.id)&&!inRange(p,b.i,.26))b.grace=b.grace.filter(id=>id!==p.id)
}
export function move(g,p,dx,dz){
 movePosition(g,p,dx,dz)
 const i=cell(p.x,p.z),k=g.field[i]
 if(k>=3&&k<=5){
  if(k===3)p.capacity=Math.min(5,p.capacity+1)
  if(k===4)p.range=Math.min(6,p.range+1)
  if(k===5)p.speed=Math.min(4,p.speed+1)
  g.field[i]=0;emit(g,'pickup',i,p.id)
 }
}
// Only the authoritative simulation can grant items or emit gameplay events.
export function walkPlayer(g,p,input=p,ms=STEP,prediction=false){
 const {mx,mz,yaw}=input,length=Math.max(1,Math.hypot(mx,mz))
 const v=(2.25+p.speed*.21)*ms/1000/length
 const dx=(mx*Math.cos(yaw)+mz*Math.sin(yaw))*v,dz=(mx*Math.sin(yaw)-mz*Math.cos(yaw))*v
 if(prediction)movePosition(g,p,dx,dz)
 else move(g,p,dx,dz)
}
function knockout(g,p,owner){
 if(!p.alive)return
 p.alive=false;p.mx=p.mz=0
 const a=g.players.find(q=>q.id===owner)
 if(a&&a!==p)a.frags++
 emit(g,'ko',cell(p.x,p.z),p.id)
}
function explode(g,b){
 g.bombs.splice(g.bombs.indexOf(b),1)
 const tiles=blastTiles(g,b.i,b.range)
 emit(g,'blast',b.i,b.owner,{tiles})
 for(const i of tiles){
  g.flames.push({i,until:g.clock+440,owner:b.owner})
  if(g.field[i]===2){
   const p=g.players.find(p=>p.id===b.owner);if(p)p.broken++
   g.field[i]=random()<.38?3+Math.floor(random()*3):0
   emit(g,'crate',i,b.owner)
  }else if(g.field[i]>=3)g.field[i]=0
  const chain=g.bombs.find(a=>a.i===i);if(chain)chain.until=g.clock
 }
}
const enemyController=createEnemyController({W,H,STEP,cell,center,blastTiles,plant,move})
export const predictEnemyHazards=(g,extra)=>enemyController.buildSchedule(g,extra)
export function advance(g,now){
 if(g.winner!==null)return
 now=Math.min(now,g.clock+150000)
 while(g.clock+STEP<=now){
  g.clock+=STEP
  // Capture positions before each fixed simulation step, including stationary actors.
  for(const p of g.players){
   p.prevX=p.x
   p.prevZ=p.z
  }
  if(g.clock<g.start)continue
  g.flames=g.flames.filter(f=>f.until>g.clock)
  for(const p of g.players)if(p.alive){
   if(p.bot)enemyController.tick(g,p)
   else{
    if(p.drop){plant(g,p);p.drop=false}
    walkPlayer(g,p)
   }
  }
  let b;while((b=g.bombs.find(b=>b.until<=g.clock)))explode(g,b)
  for(const p of g.players)if(p.alive){const f=g.flames.find(f=>inRange(p,f.i,.19));if(f)knockout(g,p,f.owner)}
  const alive=g.players.filter(p=>p.alive)
  if(g.mode==='escape'){
   const p=g.players[0]
   if(p.alive&&cell(p.x,p.z)===g.exit){g.winner=p.id;g.result='escaped';return}
   if(!p.alive||g.clock>=g.end){g.winner='';g.result=p.alive?'timeout':'eliminated';return}
  }else if(alive.length<=1||g.clock>=g.end){
   const rank=alive.sort((a,b)=>b.frags-a.frags||b.broken-a.broken)
   g.winner=alive.length===1?rank[0].id:rank.length&&(!rank[1]||rank[0].frags!==rank[1].frags||rank[0].broken!==rank[1].broken)?rank[0].id:''
   g.result=alive.length<=1?'last':'timeout';return
  }
 }
}
