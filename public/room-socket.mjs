// Browser-side Socket.IO transport. Only the server can assign a room/player;
// movement packets contain controls, never requested positions.
export class RoomSocket{
 constructor({token,io=globalThis.io,onState=()=>{},onStatus=()=>{},onExpired=()=>{}}){
  if(typeof io!=='function')throw new Error('Multiplayer transport unavailable. Restart the updated Node server.');
  this.socket=io({autoConnect:false,transports:['websocket'],auth:{token},
   reconnection:true,reconnectionDelay:500,reconnectionDelayMax:3000,timeout:6000});
  this.onState=onState;this.onStatus=onStatus;this.onExpired=onExpired;
  this.code=null;this.ready=false;this.rtt=0;this.closed=false;
  this.socket.on('room:state',state=>{
   if(this.ready&&state?.code===this.code)this.onState(state,{receivedAt:performance.now(),rtt:this.rtt});
  });
  this.socket.on('room:expired',value=>{
   if(this.code&&!this.closed){this.ready=false;this.onExpired(value?.error||'Room session expired.');}
  });
  this.socket.on('disconnect',()=>{
   this.ready=false;
   if(this.code&&!this.closed)this.onStatus('disconnected');
  });
  this.socket.on('connect',()=>{
   if(this.code&&!this.closed)this.restore();
  });
 }
 async open(){
  if(this.closed)throw new Error('Connection closed.');
  if(this.socket.connected)return;
  await new Promise((resolve,reject)=>{
   const socket=this.socket;
   const clean=()=>{clearTimeout(timer);socket.off('connect',connected);socket.off('connect_error',failed);};
   const connected=()=>{clean();resolve();};
   const failed=error=>{clean();reject(new Error(error.message||'Could not connect.'));};
   const timer=setTimeout(()=>failed(new Error('Game server did not respond.')),6500);
   socket.once('connect',connected);socket.once('connect_error',failed);socket.connect();
  });
 }
 async action(data){
  if(this.closed||!this.socket.connected)throw new Error('Reconnecting to room…');
  const started=performance.now();
  const response=await new Promise((resolve,reject)=>{
   this.socket.timeout(5000).emit('room:action',data,(err,value)=>{
    if(err)return reject(new Error('Room action timed out. Check your connection.'));
    if(!value||value.error)return reject(new Error(value?.error||'Invalid room response.'));
    resolve(value);
   });
  });
  this.rtt=performance.now()-started;
  return {state:response,timing:{receivedAt:performance.now(),rtt:this.rtt}};
 }
 async enter(data){
  await this.open();
  const result=await this.action(data);
  this.code=result.state.code;this.ready=true;
  return result;
 }
 async restore(){
  const code=this.code;
  try{
   const result=await this.action({action:'resume',code});
   if(this.closed||this.code!==code||!this.socket.connected)return;
   this.ready=true;
   this.onStatus('restored',result);
  }catch(error){
   if(this.closed||!this.socket.connected)return;
   this.onExpired(error.message);
  }
 }
 input(data){
  if(this.ready&&this.socket.connected)this.socket.volatile.emit('room:input',data);
 }
 ping(callback){
  if(!this.ready||!this.socket.connected)return;
  const started=performance.now();
  this.socket.volatile.timeout(1500).emit('room:ping',(err)=>{
   if(this.closed)return;
   const elapsed=performance.now()-started;
   if(!err)this.rtt=elapsed;
   callback?.(elapsed,!err);
  });
 }
 close(){
  this.closed=true;this.ready=false;this.code=null;this.socket.disconnect();
 }
}
