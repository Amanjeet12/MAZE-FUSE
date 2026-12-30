// Voice media is never received by Node. Socket.IO relays only validated
// WebRTC negotiation messages between consenting human members of one room.
import {randomUUID} from 'node:crypto'

const failure=error=>({error})
function cleanSignal(data){
 if(!data||typeof data!=='object')return null
 if(data.kind==='retry')return {kind:'retry'}
 if(data.kind==='description'){
  const d=data.description
  if(!d||!['offer','answer'].includes(d.type)||typeof d.sdp!=='string'||d.sdp.length>12000||!d.sdp.startsWith('v='))return null
  const sections=d.sdp.match(/^m=[^\r\n]+/gm)??[]
  if(sections.length!==1||!sections[0].startsWith('m=audio '))return null
  return {kind:'description',description:{type:d.type,sdp:d.sdp}}
 }
 if(data.kind==='candidate'){
  const c=data.candidate
  if(!c||typeof c.candidate!=='string'||!c.candidate||c.candidate.length>2048)return null
  if(c.sdpMid!=null&&(typeof c.sdpMid!=='string'||c.sdpMid.length>80))return null
  if(c.sdpMLineIndex!=null&&(!Number.isInteger(c.sdpMLineIndex)||c.sdpMLineIndex<0||c.sdpMLineIndex>4))return null
  if(c.sdpMid==null&&c.sdpMLineIndex==null)return null
  if(c.usernameFragment!=null&&(typeof c.usernameFragment!=='string'||c.usernameFragment.length>256))return null
  return {kind:'candidate',candidate:{candidate:c.candidate,sdpMid:c.sdpMid??null,sdpMLineIndex:c.sdpMLineIndex??null,usernameFragment:c.usernameFragment??null}}
 }
 return null
}
export function createVoiceService(rooms){
 const channels=new Map()
 const members=code=>channels.get(code)
 const roster=code=>({code,peers:[...(members(code)?.values()??[])].map(({id,session,muted})=>({id,session,muted}))})
 function notify(code){
  const value=roster(code)
  for(const {socket} of members(code)?.values()??[])socket.emit('voice:roster',value)
 }
 function leave(socket){
  const entry=socket.data.voice
  if(!entry)return
  socket.data.voice=null
  const group=members(entry.code)
  if(group?.get(entry.id)!==entry)return
  group.delete(entry.id)
  if(!group.size)channels.delete(entry.code)
  else notify(entry.code)
 }
 function current(socket){
  const entry=socket.data.voice
  if(!entry||!socket.connected||socket.data.code!==entry.code||members(entry.code)?.get(entry.id)!==entry)return null
  const state=rooms.snapshot(entry.code,socket.data.token)
  if(state.status!==200||state.body.me!==entry.id){leave(socket);return null}
  return entry
 }
 function attach(socket){
  let controlWindow=0,controlCount=0,signalWindow=0,signalCount=0
  const controlAllowed=()=>{
   const t=Date.now();if(t-controlWindow>=1000){controlWindow=t;controlCount=0}
   return ++controlCount<=12
  }
  socket.on('voice:join',(_data,ack)=>{
   if(typeof ack!=='function')return
   if(!controlAllowed())return ack(failure('Too many voice requests.'))
   const code=socket.data.code
   const state=code?rooms.snapshot(code,socket.data.token):null
   if(state?.status!==200)return ack(failure('Join a room before enabling voice.'))
   let entry=current(socket)
   if(!entry){
    leave(socket)
    const id=state.body.me
    let group=members(code)
    if(!group){group=new Map();channels.set(code,group)}
    if(group.has(id))leave(group.get(id).socket)
    // leave() can delete the last channel.
    group=members(code)??new Map();channels.set(code,group)
    entry={id,code,session:randomUUID(),muted:true,socket}
    group.set(id,entry);socket.data.voice=entry
   }
   ack({session:entry.session,...roster(code)})
   notify(code)
  })
  socket.on('voice:leave',data=>{
   if(socket.data.voice?.session===data?.session)leave(socket)
  })
  socket.on('voice:mute',data=>{
   if(!controlAllowed())return
   const entry=current(socket)
   if(!entry||entry.session!==data?.session||typeof data.muted!=='boolean'||entry.muted===data.muted)return
   entry.muted=data.muted;notify(entry.code)
  })
  socket.on('voice:signal',data=>{
   const t=Date.now()
   if(t-signalWindow>=10000){signalWindow=t;signalCount=0}
   if(++signalCount>180)return
   const sender=current(socket)
   if(!sender||data?.session!==sender.session||typeof data.to!=='string'||data.to===sender.id)return
   const target=members(sender.code)?.get(data.to)
   if(!target||target.session!==data.toSession||!current(target.socket))return
   const signal=cleanSignal(data)
   if(!signal)return
   // Never trust a client-supplied identity or room code.
   target.socket.emit('voice:signal',{code:sender.code,from:sender.id,fromSession:sender.session,toSession:target.session,...signal})
  })
  socket.on('disconnect',()=>leave(socket))
 }
 return {attach,leave}
}
