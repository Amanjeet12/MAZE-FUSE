import { Server } from 'socket.io';
import { createVoiceService } from './voice.mjs';

export const SNAPSHOT_MS=67;
const LOBBY_MS=750;
const actions=new Set(['create','join','resume','start','bots','lobby','leave']);
const tokenPattern=/^[-a-f0-9]{36}$/;
const roomPattern=/^[A-Z0-9]{6}$/;
const failure=error=>({error});
const number=(v,min,max)=>Number.isFinite(v)?Math.min(max,Math.max(min,v)):0;

// The same HTTP server serves the game and upgrades /socket.io/ to WebSocket.
// There is one authoritative room service shared by all connected clients.
export function attachRoomSockets(server,rooms){
 const io=new Server(server,{
  transports:['websocket'],serveClient:true,maxHttpBufferSize:16384,
  perMessageDeflate:false,pingInterval:10000,pingTimeout:5000
 });
 const sessions=new Map();
 const voice=createVoiceService(rooms);
 io.use((socket,next)=>{
  const token=socket.handshake.auth?.token;
  if(typeof token!=='string'||!tokenPattern.test(token))return next(new Error('Invalid session'));
  socket.data.token=token;
  next();
 });
 function push(socket,force=false){
  const code=socket.data.code;
  if(!code)return;
  const r=rooms.snapshot(code,socket.data.token);
  if(r.status!==200){
   voice.leave(socket);
   socket.data.code=null;
   socket.leave('room:'+code);
   socket.emit('room:expired',r.body);
   return;
  }
  const active=r.body.game&&r.body.game.winner===null;
  const time=Date.now();
  if(!force&&!active&&time-socket.data.lastPush<LOBBY_MS)return;
  socket.data.lastPush=time;
  // Periodic snapshots are replaceable: don't queue old world states when the
  // connection is congested. Important transitions are sent reliably.
  if(force)socket.emit('room:state',r.body);
  else socket.volatile.emit('room:state',r.body);
 }
 function notify(code){
  if(!code)return;
  for(const id of io.sockets.adapter.rooms.get('room:'+code)??[]){
   const peer=io.sockets.sockets.get(id);
   if(peer)push(peer,true);
  }
 }
 io.on('connection',socket=>{
  const token=socket.data.token;
  // A reconnect may arrive before the old connection's heartbeat times out.
  // A valid private token replaces that connection, never creates a new player.
  const previous=io.sockets.sockets.get(sessions.get(token));
  if(previous)previous.disconnect(true);
  sessions.set(token,socket.id);
  socket.data.lastPush=0;
  voice.attach(socket);
  let lastInput=0,actionWindow=0,actionCount=0;
  socket.on('room:action',(data,ack)=>{
   if(typeof ack!=='function')return;
   const time=Date.now();
   if(time-actionWindow>=1000){actionWindow=time;actionCount=0;}
   if(++actionCount>12)return ack(failure('Too many room actions.'));
   if(!data||!actions.has(data.action))return ack(failure('Invalid room action.'));
   const action=data.action,code=String(data.code??'').toUpperCase();
   const entering=action==='create'||action==='join'||action==='resume';
   if(action!=='create'&&!roomPattern.test(code))return ack(failure('Invalid room code.'));
   if(entering&&socket.data.code)return ack(failure('Leave your current room first.'));
   if(!entering&&socket.data.code!==code)return ack(failure('Not a member of this room.'));
   const r=rooms.handle({action,token,code,name:data.name,layout:data.layout,theme:data.theme,characterId:data.characterId});
   if(r.status!==200)return ack(r.body);
   if(entering){
    socket.data.code=r.body.code;
    socket.join('room:'+r.body.code);
   }else if(action==='leave'){
    voice.leave(socket);
    socket.data.code=null;
    socket.leave('room:'+code);
   }
   ack(r.body);
   // A state push starts the match on all clients, without waiting for input.
   notify(r.body.code);
  });
  socket.on('room:input',data=>{
   const code=socket.data.code,time=Date.now();
   if(!code||!data||typeof data!=='object'||time-lastInput<25)return;
   lastInput=time;
   const seq=data.seq,drop=data.drop;
   if(!Number.isSafeInteger(seq)||seq<0||!Number.isSafeInteger(drop)||drop<0)return;
   const r=rooms.handle({action:'sync',token,code,
    round:Number.isFinite(data.round)?data.round:null,seq,drop,
    mx:number(data.mx,-1,1),mz:number(data.mz,-1,1),yaw:number(data.yaw,-1e6,1e6)});
   if(r.status!==200){voice.leave(socket);socket.data.code=null;socket.leave('room:'+code);socket.emit('room:expired',r.body);}
  });
  socket.on('room:ping',ack=>{if(typeof ack==='function')ack({now:Date.now()});});
  socket.on('disconnect',()=>{
   if(sessions.get(token)!==socket.id)return;
   sessions.delete(token);
   if(socket.data.code)rooms.disconnect(socket.data.code,token);
  });
 });
 const timer=setInterval(()=>{
  for(const socket of io.sockets.sockets.values())push(socket);
 },SNAPSHOT_MS);
 timer.unref();
 server.once('close',()=>clearInterval(timer));
 return io;
}
