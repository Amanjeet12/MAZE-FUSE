import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {io} from 'socket.io-client'
import {createApp} from '../server/index.mjs'
import {RoomVoice} from '../public/room-voice.mjs'
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
async function until(fn,ms=3500){
 const end=Date.now()+ms
 while(Date.now()<end){const r=fn();if(r)return r;await wait(10)}
 throw new Error('Timed out')
}
const sdp='v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n'
async function setup(t){
 const app=createApp()
 await new Promise(resolve=>app.listen(0,'127.0.0.1',resolve))
 const base='http://127.0.0.1:'+app.address().port,connections=[]
 t.after(async()=>{for(const p of connections)p.socket.close();await new Promise(resolve=>app.io.close(resolve))})
 async function client(token=randomUUID()){
  const socket=io(base,{transports:['websocket'],auth:{token},forceNew:true,reconnection:false})
  const p={socket,token,rosters:[],signals:[],request:(event,data)=>socket.timeout(2500).emitWithAck(event,data)}
  connections.push(p)
  socket.on('voice:roster',r=>p.rosters.push(r));socket.on('voice:signal',r=>p.signals.push(r))
  await new Promise((resolve,reject)=>{socket.once('connect',resolve);socket.once('connect_error',reject)})
  p.room=async data=>p.state=await p.request('room:action',data)
  p.join=async()=>p.voice=await p.request('voice:join',{})
  return p
 }
 return {app,base,client}
}
const send=(from,to,extra={})=>from.socket.emit('voice:signal',{session:from.voice.session,to:to.state.me,toSession:to.voice.session,kind:'description',description:{type:'offer',sdp},...extra})

test('voice opt-in, private rooms and authenticated targeted signaling over real Socket.IO',async t=>{
 const {client,base}=await setup(t),a=await client(),b=await client(),c=await client(),d=await client()
 const html=await(await fetch(base)).text()
 assert.match(html,/id="voiceWidget"/);assert.match(html,/id="voiceAudio"/)
 assert((await a.join()).error)
 const room=await a.room({action:'create',name:'Alice'})
 await b.room({action:'join',code:room.code,name:'Bob'})
 await c.room({action:'join',code:room.code,name:'Charlie'})
 await d.room({action:'create',name:'Other Room'})
 const va=await a.join(),vb=await b.join(),vd=await d.join()
 assert.equal(va.peers.length,1);assert.equal(vb.peers.length,2);assert.equal(vd.peers.length,1)
 assert(vb.peers.every(p=>p.muted));assert(!vb.peers.some(p=>p.id===c.state.me))
 await until(()=>a.rosters.at(-1)?.peers.length===2)
 // The server attaches sender identity, ignoring any forged from/code.
 send(a,b,{from:c.state.me,code:d.state.code})
 await until(()=>b.signals.length===1)
 assert.equal(b.signals[0].from,a.state.me)
 assert.equal(b.signals[0].fromSession,va.session)
 assert.equal(b.signals[0].code,room.code)
 assert.equal(b.signals[0].description.sdp,sdp)
 send(a,d) // cannot cross room boundaries
 send(a,b,{toSession:'stale'})
 send(a,b,{session:'spoofed'})
 send(a,b,{description:{type:'offer',sdp:'v=0\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\n'}})
 c.socket.emit('voice:signal',{to:b.state.me,toSession:vb.session,session:'fake',kind:'description',description:{type:'offer',sdp}})
 await wait(100)
 assert.equal(d.signals.length,0);assert.equal(c.signals.length,0);assert.equal(b.signals.length,1)
 a.socket.emit('voice:mute',{session:va.session,muted:false})
 await until(()=>b.rosters.at(-1)?.peers.find(p=>p.id===a.state.me)?.muted===false)
 const start=await a.room({action:'start',code:room.code});assert(start.game)
 send(b,a,{kind:'candidate',candidate:{candidate:'candidate:1 1 udp 1 127.0.0.1 9 typ host',sdpMid:'0',sdpMLineIndex:0}})
 await until(()=>a.signals.some(x=>x.kind==='candidate'))
 // Starting a round changes no voice sessions.
 assert.equal(a.rosters.at(-1).peers.find(p=>p.id===b.state.me).session,vb.session)
 b.socket.emit('voice:leave',{session:vb.session})
 await until(()=>a.rosters.at(-1)?.peers.length===1)
 assert.equal((await b.join()).peers.length,2)
 assert.notEqual(b.voice.session,vb.session)
 send(a,b,{toSession:vb.session})
 await wait(60);assert.equal(b.signals.length,1)
})
test('voice membership ends on disconnect and room leave, and resumes with fresh voice epoch',async t=>{
 const {client}=await setup(t),a=await client(),b=await client()
 const r=await a.room({action:'create'})
 await b.room({action:'join',code:r.code})
 await a.join();const original=await b.join(),me=b.state.me
 b.socket.disconnect()
 await until(()=>a.rosters.at(-1)?.peers.length===1)
 const replacement=await client(b.token)
 const resumed=await replacement.room({action:'resume',code:r.code})
 assert.equal(resumed.me,me)
 const fresh=await replacement.join()
 assert.notEqual(fresh.session,original.session)
 await until(()=>a.rosters.at(-1)?.peers.length===2)
 await replacement.room({action:'leave',code:r.code})
 await until(()=>a.rosters.at(-1)?.peers.length===1)
 assert((await replacement.join()).error)
})

class FakeSocket {
 constructor(){this.connected=true;this.listeners=new Map();this.sent=[];this.response=null}
 on(event,fn){this.listeners.set(event,fn)}
 off(event){this.listeners.delete(event)}
 timeout(){return this}
 emit(event,data,ack){this.sent.push({event,data});if(ack)queueMicrotask(()=>ack(null,this.response))}
 inbound(event,data){this.listeners.get(event)?.(data)}
}
class FakeRTC {
 constructor(){this.signalingState='stable';this.connectionState='new';this.iceConnectionState='new';this.remoteDescription=null;this.localDescription=null;this.candidates=[];this.tracks=[];this.transceivers=[]}
 addTransceiver(kind,options){assert.equal(kind,'audio');assert.equal(options.direction,'sendrecv');const t={direction:options.direction,receiver:{track:{kind:'audio'}},sender:{replaceTrack:async track=>this.tracks.push(track)}};this.transceivers.push(t);return t}
 async createOffer(){return {type:'offer',sdp}}
 async createAnswer(){return {type:'answer',sdp}}
 async setLocalDescription(d){this.localDescription=d;this.signalingState=d.type==='offer'?'have-local-offer':'stable'}
 async setRemoteDescription(d){this.remoteDescription=d;this.signalingState=d.type==='offer'?'have-remote-offer':'stable';if(d.type==='offer'&&!this.transceivers.length)this.addTransceiver('audio',{direction:'sendrecv'})}
 getTransceivers(){return this.transceivers}
 async addIceCandidate(c){assert(this.remoteDescription);this.candidates.push(c)}
 close(){this.connectionState='closed'}
}
function fakeMedia(){
 let captures=0
 const track={kind:'audio',enabled:true,readyState:'live',stop(){this.readyState='ended'}}
 const stream={getAudioTracks:()=>[track],getTracks:()=>[track]}
 const env={RTCPeerConnection:FakeRTC,MediaStream:class{constructor(tracks){this.tracks=tracks}},navigator:{mediaDevices:{getUserMedia:async constraints=>{captures++;assert.equal(constraints.video,false);assert(constraints.audio.echoCancellation);return stream}}}}
 return {env,track,stream,captures:()=>captures}
}
function fixture(me='a',other='b'){
 const {env,track,stream,captures}=fakeMedia(),socket=new FakeSocket(),transport={ready:true,socket}
 const room={code:'ROOM01',me,players:[{id:me,name:'You'},{id:other,name:'Peer'}]}
 const makeRoster=(epoch='self1',remote='peer1')=>({code:room.code,session:epoch,peers:[{id:me,session:epoch,muted:true},{id:other,session:remote,muted:true}]})
 socket.response=makeRoster()
 const audio={play:async()=>{},pause(){this.paused=true},remove(){this.removed=true}}
 const voice=new RoomVoice({env,makeAudio:()=>audio})
 voice.attach(transport,room)
 return {voice,socket,transport,track,stream,captures,makeRoster,audio,me,other,room}
}
test('WebRTC controller opts in muted, negotiates audio, enables mic on explicit action, and mutes/releases media',async t=>{
 const {voice,socket,track,stream,captures,audio,other,room}=fixture()
 t.after(()=>voice.detach())
 await voice.join()
 assert.equal(captures(),0);assert(voice.muted);assert.equal(voice.status,'joined')
 const peer=voice.peers.get(other);await peer.chain
 assert(socket.sent.some(s=>s.event==='voice:signal'&&s.data.description?.type==='offer'))
 const candidate={candidate:'candidate:1',sdpMid:'0'}
 const envelope={code:room.code,from:other,fromSession:'peer1',toSession:'self1'}
 socket.inbound('voice:signal',{...envelope,kind:'candidate',candidate})
 await peer.chain;assert.equal(peer.candidates.length,1);assert.equal(peer.pc.candidates.length,0)
 socket.inbound('voice:signal',{...envelope,kind:'description',description:{type:'answer',sdp}})
 await peer.chain;assert.equal(peer.pc.candidates.length,1)
 await voice.toggleMic();await peer.chain
 assert.equal(captures(),1);assert.equal(track.enabled,true);assert.equal(peer.pc.tracks.at(-1),track)
 peer.pc.ontrack({track:{kind:'audio'},streams:[stream]})
 voice.setVolume(.4);assert.equal(audio.volume,.4)
 voice.togglePeer(other);assert.equal(audio.muted,true)
 voice.togglePeer(other);assert.equal(audio.muted,false)
 await voice.toggleMic();assert.equal(track.enabled,false);assert(voice.muted)
 voice.leave()
 assert.equal(track.readyState,'ended');assert(audio.removed);assert.equal(peer.pc.connectionState,'closed');assert.equal(voice.peers.size,0)
})
test('answerer queues ICE, signals answers, and voice reconnect replaces peers without restarting microphone permission',async t=>{
 const {voice,socket,transport,track,captures,makeRoster,other,room}=fixture('b','a')
 t.after(()=>voice.detach())
 await voice.join();const peer=voice.peers.get(other);assert(!peer.offerer)
 const envelope={code:room.code,from:other,fromSession:'peer1',toSession:'self1'}
 socket.inbound('voice:signal',{...envelope,kind:'candidate',candidate:{candidate:'candidate:1',sdpMid:'0'}})
 socket.inbound('voice:signal',{...envelope,kind:'description',description:{type:'offer',sdp}})
 await peer.chain
 assert(peer.pc.remoteDescription);assert.equal(peer.pc.candidates.length,1);assert.equal(peer.pc.getTransceivers().length,1);assert.equal(peer.pc.getTransceivers()[0].direction,'sendrecv');assert(peer.sender)
 assert(socket.sent.some(s=>s.event==='voice:signal'&&s.data.description?.type==='answer'))
 await voice.toggleMic();assert(track.enabled)
 socket.connected=false;transport.ready=false;voice.suspend()
 assert.equal(track.enabled,false);assert(peer.closed);assert.equal(voice.status,'reconnecting')
 socket.connected=true;transport.ready=true;socket.response=makeRoster('self2','peer2')
 voice.restore();await until(()=>voice.session==='self2')
 assert.equal(captures(),1);assert(track.enabled)
 const current=voice.peers.get(other);assert.notEqual(current,peer)
 socket.inbound('voice:signal',{...envelope,kind:'description',description:{type:'offer',sdp}})
 await current.chain;assert.equal(current.pc.remoteDescription,null)
})
test('pending microphone permission is canceled on leave, with returned tracks stopped',async t=>{
 const {voice,track,stream}=fixture()
 t.after(()=>voice.detach())
 let resolve
 voice.env.navigator.mediaDevices.getUserMedia=()=>new Promise(r=>resolve=r)
 await voice.join()
 const request=voice.toggleMic();assert(voice.micPending)
 voice.leave();resolve(stream);await request
 assert.equal(track.readyState,'ended');assert(!voice.session);assert(!voice.stream)
})
