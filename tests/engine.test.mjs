import {test} from 'node:test'
import assert from 'node:assert/strict'
import {W,H,makeField,createGame,advance,move,plant,blastTiles,controls,center,cell} from '../public/engine.mjs'
const player=(i,bot=false)=>({id:String(i),name:'P'+i,skin:i,bot})
test('100 random maze layouts connect every spawn with breakable crates treated as paths',()=>{
 for(const layout of ['classic','maze'])for(let n=0;n<50;n++){
  const f=makeField(layout),q=[W+1],seen=new Set(q)
  for(let i=0;i<q.length;i++)for(const d of [-1,1,-W,W]){const j=q[i]+d;if(f[j]!==1&&!seen.has(j)&&j>=0&&j<f.length){q.push(j);seen.add(j)}}
  for(const i of [W+1,W*2-2,W*(H-2)+1,W*(H-1)-2])assert(seen.has(i))
 }
})
test('bomb destroys crates, stops at walls, chains another bomb',()=>{
 const g=createGame([player(0),player(1)],'classic','temple','battle',0)
 g.field.fill(0)
 for(let i=0;i<W*H;i++)if(i%W===0||i%W===W-1||i<W||i>=W*(H-1))g.field[i]=1
 g.field[W+4]=2;g.field[W*2+1]=1
 g.players[0].range=3
 g.players[0].x=1.5;g.players[0].z=1.5;g.players[1].x=3.5;g.players[1].z=1.5
 advance(g,2240);assert(plant(g,g.players[0]));assert(plant(g,g.players[1]));g.bombs[1].until+=2000
 assert(!blastTiles(g,W+1,3).includes(W*2+1))
 advance(g,4680);assert.equal(g.bombs.length,0);assert.notEqual(g.field[W+4],2);assert.equal(g.players[1].alive,false)
})
test('collision and directional movement',()=>{
 const g=createGame([player(0),player(1)],'classic','temple','battle',0),p=g.players[0]
 for(let i=0;i<100;i++)move(g,p,-.06,0)
 assert(p.x>=1.22)
 g.field[W+2]=0;p.x=1.5;p.z=1.5
 controls(g,p.id,{mx:0,mz:1,yaw:Math.PI/2,seq:1,drop:0});advance(g,2400)
 assert(p.x>1.6)
})
test('escape completes on exit',()=>{
 const g=createGame([player(0)],'maze','temple','escape',0);const p=g.players[0]
 ;[p.x,p.z]=center(g.exit);advance(g,2240);assert.equal(g.result,'escaped');assert.equal(g.winner,p.id)
})
test('AI matches all end within the timeout',()=>{
 for(let i=0;i<15;i++){const g=createGame([0,1,2,3].map(i=>player(i,true)),i%2?'maze':'classic','temple','battle',0);advance(g,118000);assert.notEqual(g.winner,null)}
})
