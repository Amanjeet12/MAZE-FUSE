import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {io} from 'socket.io-client';
import {createApp} from '../server/index.mjs';
import {createRoomService} from '../server/rooms.mjs';
import {RoomSocket} from '../public/room-socket.mjs';
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(predicate,timeout=4000){
 const end=Date.now()+timeout;
 while(Date.now()<end){const result=predicate();if(result)return result;await delay(15);}
 throw Error('Timed out waiting for pushed state');
}
async function setup(t){
 const app=createApp();
 await new Promise(resolve=>app.listen(0,'127.0.0.1',resolve));
 const base='http://127.0.0.1:'+app.address().port,peers=[];
 t.after(async()=>{for(const p of peers)p.close();await new Promise(resolve=>app.io.close(resolve));});
 function client(token=randomUUID()){
  const p={token,state:null,status:[],expired:[],pushes:0,transport:null};
  p.transport=new RoomSocket({token,io:options=>io(base,{...options,forceNew:true}),
   onState:state=>{p.state=state;p.pushes++;},onStatus:(status,result)=>{p.status.push(status);if(result)p.state=result.state;},onExpired:message=>p.expired.push(message)});
  p.close=()=>p.transport.close();
  p.enter=async data=>(p.state=(await p.transport.enter(data)).state);
  p.action=async data=>(p.state=(await p.transport.action(data)).state);
  peers.push(p);return p;
 }
 return {app,base,client};
}

test('Socket.IO serves browser bundle and rejects invalid session',async t=>{
 const {base}=await setup(t);
 const response=await fetch(base+'/socket.io/socket.io.js');
 assert.equal(response.status,200);
 assert.match(await response.text(),/Socket\.IO/);
 const invalid=io(base,{transports:['websocket'],auth:{token:'bad'},reconnection:false,forceNew:true});
 t.after(()=>invalid.close());
 const error=await new Promise(resolve=>invalid.once('connect_error',resolve));
 assert.match(error.message,/Invalid session/);
});

test('four players receive pushed authoritative states, movement and one bomb per drop; rooms stay isolated',async t=>{
 const {client}=await setup(t);
 const a=client(),b=client(),c=client(),d=client(),other=client();
 const host=await a.enter({action:'create',name:'Host'});
 const code=host.code;
 for(const p of [b,c,d])await p.enter({action:'join',code});
 const privateRoom=await other.enter({action:'create'});
 await until(()=>a.state.players.length===4);
 await assert.rejects(b.action({action:'start',code}),/Only the host/);
 await assert.rejects(other.action({action:'start',code}),/Not a member/);
 const joined=await a.action({action:'start',code});
 assert.equal(joined.game.players.length,4);
 await until(()=>b.state?.game&&c.state?.game&&d.state?.game);
 assert.equal(other.state.code,privateRoom.code);
 assert.equal(other.state.game,null);
 const previous=b.pushes;
 await until(()=>b.pushes>previous+2);
 assert(!b.state.players.some(p=>'token'in p));
 assert.equal(b.state.game.start,joined.game.start);
 assert(b.state.game.clock>=joined.game.clock);
 // Keep room membership alive, and wait for countdown.
 await until(()=>a.state.game.clock>=joined.game.start,4000);
 const start=a.state.game.players.find(p=>p.id===host.me);
 const round=joined.game.start;
 // The starting corner faces a traversable direction; try forward + right.
 a.transport.input({round,seq:1,drop:1,mx:1,mz:1,yaw:start.yaw});
 await until(()=>b.state.game.bombs.some(bomb=>bomb.owner===host.me));
 const bombId=b.state.game.bombs.find(bomb=>bomb.owner===host.me).id;
 await delay(80);
 a.transport.input({round,seq:2,drop:1,mx:1,mz:1,yaw:start.yaw});
 await until(()=>b.state.game.players.find(p=>p.id===host.me).lastSeq===2);
 const player=b.state.game.players.find(p=>p.id===host.me);
 assert(Math.hypot(player.x-start.x,player.z-start.z)>0);
 assert.deepEqual(b.state.game.bombs.filter(bomb=>bomb.owner===host.me).map(bomb=>bomb.id),[bombId]);
 await delay(80);
 a.transport.input({round,seq:1,drop:9,mx:0,mz:0,yaw:0});
 await delay(100);
 assert.equal(b.state.game.players.find(p=>p.id===host.me).lastDrop,1);
 assert.equal(other.state.game,null);
 const ping=await new Promise(resolve=>a.transport.ping((elapsed,ok)=>resolve({elapsed,ok})));
 assert(ping.ok&&ping.elapsed>=0);
});

test('transport reconnects, resumes the same player, and clears held movement',async t=>{
 const {client}=await setup(t);
 const a=client(),b=client();
 const host=await a.enter({action:'create'});
 const code=host.code;
 const guest=await b.enter({action:'join',code,characterId:'mimic'});
 const start=await a.action({action:'start',code});
 await until(()=>b.state.game?.start===start.game.start);
 b.transport.input({round:start.game.start,seq:5,drop:0,mx:1,mz:0,yaw:0});
 await until(()=>a.state.game.players.find(p=>p.id===guest.me).lastSeq===5);
 // Simulate an actual network-layer drop, not a manual permanent disconnect.
 b.transport.socket.io.engine.close();
 await until(()=>b.status.includes('disconnected'));
 await until(()=>a.state.game.players.find(p=>p.id===guest.me).mx===0);
 await until(()=>b.status.includes('restored'),7000);
 assert.equal(b.state.me,guest.me);
 assert.equal(b.state.players.find(p=>p.id===guest.me).characterId,'mimic');
 assert.equal(b.state.code,code);
 assert.equal(b.state.players.length,2);
 assert(b.transport.ready);
 assert.deepEqual(b.expired,[]);
 const round=b.state.game.start;
 b.transport.input({round,seq:6,drop:0,mx:0,mz:0,yaw:1});
 await until(()=>a.state.game.players.find(p=>p.id===guest.me).lastSeq===6);
 await b.action({action:'leave',code});
 b.close();
 await until(()=>a.state.players.length===1);
});

test('private snapshot is read-only, expired players cannot resume',()=>{
 let now=100000;
 const rooms=createRoomService({now:()=>now}),token=randomUUID();
 const created=rooms.handle({action:'create',token}).body;
 assert.equal(rooms.snapshot(created.code,randomUUID()).status,400);
 now+=20000;
 assert.equal(rooms.snapshot(created.code,token).status,200);
 now+=5001;rooms.tick();
 assert.equal(rooms.handle({action:'resume',code:created.code,token}).status,400);
});

test('Socket.IO selection sends model and server-assigned duplicate color to every player',async t=>{
 const {client,base}=await setup(t)
 const html=await (await fetch(base)).text()
 assert.match(html,/id="characterPicker"/);assert.match(html,/id="characterChoices"/)
 const a=client(),b=client(),c=client(),d=client()
 const host=await a.enter({action:'create',characterId:'runner'})
 const code=host.code
 for(const p of [b,c,d])await p.enter({action:'join',code,characterId:'runner',variant:0})
 await until(()=>a.state.players.length===4)
 assert.deepEqual(a.state.players.map(p=>[p.characterId,p.variant]),[['runner',0],['runner',1],['runner',2],['runner',3]])
 const round=await a.action({action:'start',code})
 await until(()=>d.state.game?.start===round.game.start)
 assert.deepEqual(d.state.game.players.map(p=>[p.characterId,p.variant]),round.game.players.map(p=>[p.characterId,p.variant]))
 assert(d.state.game.players.every(p=>!p.bot&&!p.enemyType))
})

test('all four host maps stay identical for every player even when guests send different arena selections',async t=>{
 const {client,base}=await setup(t)
 const html=await (await fetch(base)).text()
 assert.match(html,/id="roomArena"/)
 const arenas=[['classic','temple'],['maze','temple'],['maze','neon'],['maze','christmas']]
 for(let i=0;i<arenas.length;i++){
  const [layout,theme]=arenas[i],a=client(),b=client(),c=client()
  const host=await a.enter({action:'create',layout,theme,name:'Host'})
  const code=host.code
  const [layout2,theme2]=arenas[(i+1)%arenas.length]
  const [layout3,theme3]=arenas[(i+2)%arenas.length]
  await b.enter({action:'join',code,layout:layout2,theme:theme2,characterId:'runner'})
  await c.enter({action:'join',code,layout:layout3,theme:theme3,characterId:'mimic'})
  await until(()=>a.state.players.length===3&&b.state.players.length===3)
  for(const p of [a,b,c]){
   assert.equal(p.state.layout,layout)
   assert.equal(p.state.theme,theme)
  }
  const round=await a.action({action:'start',code,layout:layout2,theme:theme2})
  await until(()=>b.state.game?.start===round.game.start&&c.state.game?.start===round.game.start)
  for(const p of [a,b,c]){
   assert.equal(p.state.game.layout,layout)
   assert.equal(p.state.game.theme,theme)
   assert.equal(p.state.game.mode,'battle')
   assert.deepEqual(p.state.game.field,round.game.field)
  }
  assert.equal(b.state.game.players.find(p=>p.id===b.state.me).characterId,'runner')
  assert.equal(c.state.game.players.find(p=>p.id===c.state.me).characterId,'mimic')
  for(const p of [c,b,a]){await p.action({action:'leave',code});p.close()}
 }
})
