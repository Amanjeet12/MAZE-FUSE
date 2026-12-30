// Audio-only WebRTC mesh for the existing four-person rooms. This module
// never touches movement, physics, or rendering. Socket.IO is signaling only.
const DEFAULT_ICE_SERVERS=[{urls:'stun:stun.l.google.com:19302'}]
const errText=e=>e?.name==='NotAllowedError'?'Microphone permission denied. You can still listen.':
 e?.name==='NotFoundError'?'No microphone found. You can still listen.':
 e?.name==='NotReadableError'?'Microphone is unavailable. Check another app is not using it.':
 'Microphone could not be enabled. You can still listen.'
const stopStream=stream=>stream?.getTracks().forEach(t=>t.stop())
const clamp=v=>Math.max(0,Math.min(1,Number(v)||0))

export class RoomVoice{
 constructor({onChange=()=>{},audioContainer=null,env=globalThis,iceServers=DEFAULT_ICE_SERVERS,makeAudio=null}={}){
  this.env=env;this.iceServers=iceServers;this.onChange=onChange;this.audioContainer=audioContainer
  this.makeAudio=makeAudio??(()=>env.document.createElement('audio'))
  this.transport=null;this.socket=null;this.code=null;this.me=null;this.members=[]
  this.wanted=false;this.joining=false;this.session=null;this.status='off';this.message=''
  this.muted=true;this.micPending=false;this.stream=null;this.localMeter=null
  this.generation=0;this.micGeneration=0;this.volume=.8;this.peers=new Map();this.roster=new Map()
  this.personalMutes=new Set();this.speaking=new Set();this.context=null;this.meterTimer=null;this.earlySignals=[]
 }
 get canSignal(){return !!(this.transport?.ready&&this.socket?.connected)}
 changed(){this.onChange(this)}
 attach(transport,room){
  this.detach()
  this.transport=transport;this.socket=transport.socket;this.code=room.code;this.me=room.me
  this.members=room.players??[]
  this.rosterListener=value=>this.applyRoster(value)
  this.signalListener=value=>this.receive(value)
  this.socket.on('voice:roster',this.rosterListener);this.socket.on('voice:signal',this.signalListener)
  this.changed()
 }
 updateMembers(members){
  // Room snapshots arrive 15 times/sec. Only update the panel on a real
  // identity change, not on every movement packet.
  const next=members??[]
  if(next.length!==this.members.length||next.some((p,i)=>p.id!==this.members[i]?.id||p.name!==this.members[i]?.name||p.characterId!==this.members[i]?.characterId||p.variant!==this.members[i]?.variant)){
   this.members=next
   this.changed()
  }
 }
 detach(){
  this.leave()
  if(this.socket){
   this.socket.off('voice:roster',this.rosterListener);this.socket.off('voice:signal',this.signalListener)
  }
  this.socket=null;this.transport=null;this.code=null;this.me=null;this.members=[];this.personalMutes.clear()
  this.changed()
 }
 ensureContext(){
  try{
   const AudioContext=this.env.AudioContext??this.env.webkitAudioContext
   if(!this.context&&AudioContext)this.context=new AudioContext()
   if(this.context?.state==='suspended')this.context.resume().catch(()=>{})
  }catch{} // Voice playback works even if speaking meters are unavailable.
 }
 async join(){
  if(this.wanted)return
  if(!this.canSignal){this.message='Join a game room first.';this.changed();return}
  if(typeof this.env.RTCPeerConnection!=='function'){this.message='This browser does not support WebRTC voice.';this.changed();return}
  this.wanted=true;this.muted=true;this.message='';this.ensureContext()
  await this.connectVoice()
 }
 async connectVoice(){
  if(!this.wanted||!this.canSignal||this.joining||this.session)return
  const generation=++this.generation,socket=this.socket
  this.joining=true;this.status='connecting';this.changed()
  try{
   const result=await new Promise((resolve,reject)=>socket.timeout(5000).emit('voice:join',{},(error,value)=>{
    if(error||!value||value.error)reject(new Error(value?.error||'Voice connection timed out.'))
    else resolve(value)
   }))
   if(generation!==this.generation||!this.wanted||socket!==this.socket){
    // A click on leave while a join acknowledgement was on the wire.
    if(socket.connected&&(!this.wanted||socket!==this.socket))socket.emit('voice:leave',{session:result.session})
    return
   }
   if(result.code!==this.code||typeof result.session!=='string')throw new Error('Voice room mismatch.')
   this.session=result.session;this.joining=false;this.status='joined';this.message=''
   if(!this.stream?.getAudioTracks().some(t=>t.readyState==='live'))this.muted=true
   this.applyRoster(result)
   this.applyMic()
   this.sendMute()
   const early=this.earlySignals.splice(0)
   for(const signal of early)this.receive(signal)
   this.startMeters();this.changed()
  }catch(error){
   if(generation!==this.generation)return
   this.joining=false;this.message=error.message;this.leave(false)
  }
 }
 suspend(){
  if(!this.wanted){this.changed();return}
  this.generation++;this.micGeneration++;this.joining=false;this.micPending=false;this.session=null;this.status='reconnecting'
  this.applyMic();this.clearPeers();this.roster.clear();this.earlySignals=[];this.stopMeters();this.changed()
 }
 restore(){if(this.wanted)this.connectVoice();else this.changed()}
 leave(clearMessage=true){
  // Never queue a voice leave behind a disconnected transport.
  if(this.session&&this.canSignal)this.socket.emit('voice:leave',{session:this.session})
  this.generation++;this.micGeneration++;this.wanted=false;this.joining=false;this.micPending=false
  this.session=null;this.status='off';this.muted=true
  this.clearPeers();this.roster.clear();this.earlySignals=[];this.stopMeters()
  this.localMeter?.source.disconnect();this.localMeter=null
  const stream=this.stream;this.stream=null;stopStream(stream)
  if(this.context){try{this.context.close().catch(()=>{})}catch{}this.context=null}
  if(clearMessage)this.message=''
  this.changed()
 }
 clearPeers(){for(const peer of this.peers.values())this.closePeer(peer);this.peers.clear();this.speaking.clear()}
 closePeer(peer){
  peer.closed=true;clearTimeout(peer.retryTimer);clearTimeout(peer.connectTimer)
  peer.pc.onicecandidate=peer.pc.ontrack=peer.pc.onconnectionstatechange=peer.pc.oniceconnectionstatechange=null
  try{peer.pc.close()}catch{}
  try{peer.meter?.source.disconnect()}catch{}
  if(peer.audio){peer.audio.pause();peer.audio.srcObject=null;peer.audio.remove()}
  this.speaking.delete(peer.id)
 }
 applyRoster(value){
  if(!this.session||value?.code!==this.code||!Array.isArray(value.peers)||!value.peers.some(p=>p.id===this.me&&p.session===this.session))return
  const next=new Map(value.peers.filter(p=>typeof p.id==='string'&&typeof p.session==='string').slice(0,4).map(p=>[p.id,p]))
  for(const [id,peer] of this.peers)if(next.get(id)?.session!==peer.session){this.closePeer(peer);this.peers.delete(id)}
  this.roster=next
  for(const [id,p] of next)if(id!==this.me&&!this.peers.has(id))this.createPeer(p)
  this.changed()
 }
 createPeer(member){
  let pc
  try{
   pc=new this.env.RTCPeerConnection({iceServers:this.iceServers})
   const offerer=this.me<member.id
   // Only the initial offerer creates a transceiver. The answering browser
   // adopts the transceiver created by setRemoteDescription(offer), avoids
   // an unmatched local transceiver, and explicitly answers sendrecv.
   const transceiver=offerer?pc.addTransceiver('audio',{direction:'sendrecv'}):null
   const peer={id:member.id,session:member.session,pc,sender:transceiver?.sender??null,chain:Promise.resolve(),
    candidates:[],closed:false,audio:null,meter:null,state:'connecting',offerer,retries:0,retryTimer:null,connectTimer:null,blocked:false}
   this.peers.set(member.id,peer)
   // addTransceiver works even for listen-only users. Later microphone
   // changes use replaceTrack, so no renegotiation or offer glare.
   if(this.stream?.getAudioTracks()[0])this.enqueue(peer,()=>peer.sender?.replaceTrack(this.stream?.getAudioTracks()[0]??null))
   pc.onicecandidate=event=>{if(event.candidate)this.send(peer,{kind:'candidate',candidate:event.candidate.toJSON()})}
   pc.ontrack=event=>this.receiveTrack(peer,event)
   const connectionChanged=()=>this.connectionChanged(peer)
   pc.onconnectionstatechange=connectionChanged
   pc.oniceconnectionstatechange=connectionChanged
   if(peer.offerer)this.enqueue(peer,()=>this.offer(peer))
   this.watchConnection(peer)
   return peer
  }catch(error){
   if(pc)try{pc.close()}catch{}
   this.message='Could not create a voice connection.';this.changed()
   return null
  }
 }
 valid(peer){return !!(this.session&&this.canSignal&&!peer.closed&&this.peers.get(peer.id)===peer)}
 enqueue(peer,work){
  peer.chain=peer.chain.then(async()=>{if(this.valid(peer))await work()}).catch(()=>{
   if(this.valid(peer)){peer.state='failed';this.changed()}
  })
  return peer.chain
 }
 send(peer,signal){
  if(this.valid(peer))this.socket.emit('voice:signal',{session:this.session,to:peer.id,toSession:peer.session,...signal})
 }
 async offer(peer,restart=false){
  if(!this.valid(peer)||peer.pc.signalingState!=='stable')return
  const description=await peer.pc.createOffer(restart?{iceRestart:true}:undefined)
  if(!this.valid(peer))return
  await peer.pc.setLocalDescription(description)
  if(this.valid(peer))this.send(peer,{kind:'description',description:{type:peer.pc.localDescription.type,sdp:peer.pc.localDescription.sdp}})
 }
 receive(message){
  if(!message||message.code!==this.code)return
  if(!this.session){
   if(this.joining&&this.earlySignals.length<64)this.earlySignals.push(message)
   return
  }
  if(message.toSession!==this.session)return
  const peer=this.peers.get(message.from)
  if(!peer||peer.session!==message.fromSession||!this.valid(peer))return
  if(message.kind==='retry'){if(peer.offerer)this.retry(peer);return}
  this.enqueue(peer,async()=>{
   const pc=peer.pc
   if(message.kind==='candidate'){
    if(!pc.remoteDescription){if(peer.candidates.length<64)peer.candidates.push(message.candidate)}
    else await pc.addIceCandidate(message.candidate)
    return
   }
   if(message.kind!=='description')return
   const d=message.description
   if(!d||!['offer','answer'].includes(d.type))return
   // Exactly one side is permitted to offer, so simultaneous joins cannot
   // create glare. Stale answers are ignored instead of breaking the call.
   if(d.type==='offer'&&(peer.offerer||pc.signalingState!=='stable'))return
   if(d.type==='answer'&&(!peer.offerer||pc.signalingState!=='have-local-offer'))return
   await pc.setRemoteDescription(d)
   if(!this.valid(peer))return
   for(const candidate of peer.candidates.splice(0)){
    if(!this.valid(peer))return
    try{await pc.addIceCandidate(candidate)}catch{} // obsolete ICE candidate
   }
   if(d.type==='offer'){
    const transceiver=pc.getTransceivers().find(t=>t.receiver.track?.kind==='audio')
    if(!transceiver)throw new Error('Audio transceiver missing')
    transceiver.direction='sendrecv';peer.sender=transceiver.sender
    if(this.stream?.getAudioTracks()[0])await peer.sender.replaceTrack(this.stream.getAudioTracks()[0])
    if(!this.valid(peer))return
    const answer=await pc.createAnswer()
    if(!this.valid(peer))return
    await pc.setLocalDescription(answer)
    if(this.valid(peer))this.send(peer,{kind:'description',description:{type:pc.localDescription.type,sdp:pc.localDescription.sdp}})
   }
  })
 }
 connectionChanged(peer){
  if(!this.valid(peer))return
  const connection=peer.pc.connectionState,ice=peer.pc.iceConnectionState
  const state=connection==='connected'||['connected','completed'].includes(ice)?'connected':
   connection==='failed'||ice==='failed'?'failed':connection==='disconnected'||ice==='disconnected'?'disconnected':'connecting'
  if(peer.state!==state){peer.state=state;this.changed()}
  clearTimeout(peer.retryTimer);peer.retryTimer=null
  if(state==='connected'){clearTimeout(peer.connectTimer);peer.connectTimer=null;peer.retries=0;return}
  if(state==='failed')this.retry(peer)
  else if(state==='disconnected')peer.retryTimer=setTimeout(()=>this.retry(peer),8000)
 }
 watchConnection(peer){
  clearTimeout(peer.connectTimer)
  peer.connectTimer=setTimeout(()=>{
   if(!this.valid(peer)||peer.state==='connected')return
   peer.state='failed';this.changed();this.retry(peer)
  },15000)
 }
 retry(peer){
  if(!this.valid(peer)||peer.retries>=2)return
  if(peer.offerer&&peer.pc.signalingState!=='stable')return
  peer.retries++;this.watchConnection(peer)
  if(peer.offerer)this.enqueue(peer,()=>this.offer(peer,true))
  else this.send(peer,{kind:'retry'})
 }
 receiveTrack(peer,event){
  if(!this.valid(peer)||event.track?.kind!=='audio')return
  const stream=event.streams?.[0]??new this.env.MediaStream([event.track])
  if(!peer.audio){
   const audio=this.makeAudio();audio.autoplay=true;audio.playsInline=true
   audio.setAttribute?.('aria-hidden','true');audio.srcObject=stream;this.audioContainer?.append(audio);peer.audio=audio
  }else peer.audio.srcObject=stream
  this.applyVolume(peer);this.playAudio(peer)
  try{peer.meter?.source.disconnect()}catch{}
  peer.meter=this.makeMeter(stream);this.changed()
 }
 playAudio(peer){
  try{Promise.resolve(peer.audio?.play()).then(()=>{
   if(peer.closed)return
   if(peer.blocked){peer.blocked=false;this.changed()}
  }).catch(()=>{if(!peer.closed){peer.blocked=true;this.changed()}})}catch{peer.blocked=true;this.changed()}
 }
 unlockAudio(){
  this.ensureContext()
  for(const peer of this.peers.values())if(peer.audio)this.playAudio(peer)
 }
 applyVolume(peer){if(peer.audio){peer.audio.volume=this.volume;peer.audio.muted=this.personalMutes.has(peer.id)}}
 setVolume(value){
  this.volume=clamp(value)
  for(const peer of this.peers.values())this.applyVolume(peer)
  this.changed()
 }
 togglePeer(id){
  if(id===this.me)return
  if(this.personalMutes.has(id))this.personalMutes.delete(id);else {this.personalMutes.add(id);this.speaking.delete(id)}
  const peer=this.peers.get(id);if(peer)this.applyVolume(peer)
  this.changed()
 }
 applyMic(){for(const track of this.stream?.getAudioTracks()??[])track.enabled=!!(this.session&&this.canSignal&&!this.muted)}
 sendMute(){
  if(this.session&&this.canSignal)this.socket.emit('voice:mute',{session:this.session,muted:this.muted})
 }
 async toggleMic(){
  if(!this.session||!this.canSignal||this.micPending)return
  if(!this.muted){
   this.muted=true;this.applyMic();this.sendMute();this.speaking.delete(this.me);this.changed();return
  }
  this.ensureContext()
  if(this.stream?.getAudioTracks().some(t=>t.readyState==='live')){
   this.muted=false;this.message='';this.applyMic();this.sendMute();this.changed();return
  }
  const media=this.env.navigator?.mediaDevices
  if(!media?.getUserMedia){
   this.message='Microphone access requires HTTPS or localhost.';this.changed();return
  }
  const generation=++this.micGeneration
  this.micPending=true;this.message='';this.changed()
  try{
   const stream=await media.getUserMedia({video:false,audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}})
   if(generation!==this.micGeneration||!this.session||!this.wanted){stopStream(stream);return}
   const track=stream.getAudioTracks()[0]
   if(!track){stopStream(stream);throw new Error('No microphone track')}
   stopStream(this.stream);this.stream=stream;track.enabled=false
   this.localMeter?.source.disconnect();this.localMeter=this.makeMeter(stream)
   track.onended=()=>{
    if(this.stream!==stream)return
    this.muted=true;this.applyMic();this.sendMute();this.speaking.delete(this.me)
    this.message='Microphone disconnected. Enable it again to speak.';this.changed()
   }
   for(const peer of this.peers.values())this.enqueue(peer,()=>peer.sender?.replaceTrack(track))
   this.muted=false;this.applyMic();this.sendMute()
  }catch(error){
   if(generation===this.micGeneration){this.muted=true;this.applyMic();this.sendMute();this.message=errText(error)}
  }finally{if(generation===this.micGeneration){this.micPending=false;this.changed()}}
 }
 makeMeter(stream){
  try{
   if(!this.context)return null
   const source=this.context.createMediaStreamSource(stream),analyser=this.context.createAnalyser()
   analyser.fftSize=256;source.connect(analyser)
   return {source,analyser,data:new Float32Array(analyser.fftSize),until:0}
  }catch{return null}
 }
 startMeters(){
  this.stopMeters()
  this.meterTimer=setInterval(()=>this.sampleMeters(),150)
 }
 stopMeters(){clearInterval(this.meterTimer);this.meterTimer=null;this.speaking.clear()}
 sampleMeters(){
  if(!this.session)return
  const next=new Set(),time=Date.now()
  const sample=(id,meter,allowed)=>{
   if(!meter||!allowed||this.context?.state!=='running')return
   meter.analyser.getFloatTimeDomainData(meter.data)
   let sum=0
   for(const v of meter.data)sum+=v*v
   if(Math.sqrt(sum/meter.data.length)>.035)meter.until=time+350
   if(time<meter.until)next.add(id)
  }
  sample(this.me,this.localMeter,!this.muted)
  for(const peer of this.peers.values())sample(peer.id,peer.meter,peer.state==='connected'&&!this.personalMutes.has(peer.id)&&this.volume>0&&!this.roster.get(peer.id)?.muted)
  if(next.size!==this.speaking.size||[...next].some(id=>!this.speaking.has(id))){this.speaking=next;this.changed()}
 }
}
