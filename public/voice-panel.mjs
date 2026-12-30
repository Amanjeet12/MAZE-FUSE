// Same DOM panel in all room screens. Speaking updates change only existing
// rows, never rebuild buttons or attach new event listeners per snapshot.
export class VoicePanel{
 constructor(voice,document=globalThis.document){
  this.voice=voice;this.document=document
  const get=id=>document.getElementById(id)
  this.root=get('voiceWidget');this.details=get('voiceDetails');this.members=get('voiceMembers')
  this.join=get('voiceJoin');this.mic=get('voiceMic');this.leave=get('voiceLeave');this.expand=get('voiceExpand')
  this.count=get('voiceCount');this.status=get('voiceStatus');this.unlock=get('voiceUnlock')
  this.volume=get('voiceVolume');this.volumeValue=get('voiceVolumeValue')
  this.rows=new Map();this.compact=false;this.expanded=true;this.slot=null
  this.join.onclick=()=>voice.join()
  this.mic.onclick=()=>voice.toggleMic()
  this.leave.onclick=()=>voice.leave()
  this.unlock.onclick=()=>voice.unlockAudio()
  this.expand.onclick=()=>{this.expanded=!this.expanded;this.layout()}
  this.volume.oninput=()=>voice.setVolume(Number(this.volume.value)/100)
  this.paint()
 }
 mount(slot,compact=false){
  if(!slot){this.root.hidden=true;this.slot=null;return}
  if(this.slot!==slot){
   this.slot=slot;this.compact=compact;this.expanded=!compact
   this.document.getElementById(slot).append(this.root)
   this.layout()
  }
  this.root.hidden=false
 }
 layout(){
  this.root.classList.toggle('expanded',this.expanded)
  this.details.hidden=!this.expanded;this.expand.hidden=!this.compact
  this.expand.textContent=this.expanded?'Less':'Details';this.expand.setAttribute('aria-expanded',String(this.expanded))
 }
 paint(){
  const v=this.voice,joined=!!v.session,wanted=v.wanted
  this.count.textContent=joined?v.roster.size+'/'+v.members.length:wanted?'Connecting':'Off'
  this.join.hidden=wanted;this.join.disabled=!v.canSignal
  this.mic.hidden=!wanted;this.mic.disabled=!joined||v.micPending
  this.mic.textContent=v.micPending?'Allow mic…':v.muted?'Enable mic (V)':'Mute mic (V)'
  this.mic.setAttribute('aria-pressed',String(joined&&!v.muted))
  this.leave.hidden=!wanted;this.leave.textContent=v.joining?'Cancel':'Leave voice'
  const unavailable=[...v.peers.values()].some(p=>p.state==='failed')
  this.status.textContent=v.message||(unavailable?'Some players could not connect to voice. Check the network.':null)||(v.status==='reconnecting'?'Reconnecting voice…':v.joining?'Joining voice…':joined?v.muted?'Listening · microphone off':'Microphone on · room-wide audio':'Join to listen. Enable your mic to speak.')
  this.status.classList.toggle('voice-error',!!v.message||unavailable)
  this.unlock.hidden=![...v.peers.values()].some(p=>p.blocked)
  if(this.document.activeElement!==this.volume)this.volume.value=String(Math.round(v.volume*100))
  this.volumeValue.textContent=Math.round(v.volume*100)+'%'
  const keep=new Set()
  // All human players are shown, including those who haven't joined voice.
  for(const member of v.members){
   const id=member.id;keep.add(id)
   let row=this.rows.get(id)
   if(!row){
    const el=this.document.createElement('div'),dot=this.document.createElement('i'),name=this.document.createElement('span'),state=this.document.createElement('span'),mute=this.document.createElement('button')
    el.className='voice-member';dot.className='voice-dot';name.className='voice-name';state.className='voice-peer-state';mute.type='button'
    el.append(dot,name,state,mute);this.members.append(el);row={el,name,state,mute};this.rows.set(id,row)
    mute.onclick=()=>v.togglePeer(id)
   }
   const self=id===v.me,peer=v.peers.get(id),participant=v.roster.get(id),personal=v.personalMutes.has(id),speaking=v.speaking.has(id)&&!personal
   row.name.textContent=member.name+(self?' (you)':'')
   const state=(!participant?'Not joined':self?v.muted?'Mic off':speaking?'Speaking':'Mic on':personal?'Muted':peer?.state==='failed'?'Unavailable':peer?.state!=='connected'?'Connecting':participant.muted?'Mic off':speaking?'Speaking':'Connected')
   row.state.textContent=state;row.el.dataset.status=speaking?'speaking':participant&&(!peer||peer.state==='connected')?'connected':'off'
   row.mute.hidden=self||!participant;row.mute.disabled=!joined
   row.mute.textContent=personal?'Unmute':'Mute'
   row.mute.setAttribute('aria-label',(personal?'Unmute ':'Mute ')+member.name)
   row.mute.setAttribute('aria-pressed',String(personal))
  }
  for(const [id,row] of this.rows)if(!keep.has(id)){row.el.remove();this.rows.delete(id)}
 }
}
