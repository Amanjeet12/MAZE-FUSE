// First-party, best-effort gameplay analytics. Not a gameplay or account ID.
const GUEST_KEY='maze-fuse-stats-guest'
const PREF_KEY='maze-fuse-stats-enabled'
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const HEARTBEAT=45000

export class PlayerStats {
 constructor({storage,send,now=()=>performance.now(),uuid=()=>crypto.randomUUID(),interval=(callback,ms)=>globalThis.setInterval(callback,ms),clear=id=>globalThis.clearInterval(id)}={}){
  this.storage=storage;this.send=send||((payload)=>fetch('/api/player-stats',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),keepalive:true,signal:AbortSignal.timeout(8000)}))
  this.now=now;this.uuid=uuid;this.interval=interval;this.clear=clear;this.enabled=true;this.guest=null;this.round=null;this.timer=null
  try{this.enabled=storage?.getItem(PREF_KEY)!=='off'}catch{}
 }
 setEnabled(enabled){
  this.enabled=!!enabled
  if(!this.enabled){this.stopTimer();this.round=null;this.guest=null}
  try{
   this.storage?.setItem(PREF_KEY,this.enabled?'on':'off')
   if(!this.enabled)this.storage?.removeItem(GUEST_KEY)
  }catch{}
 }
 guestId(){
  if(this.guest)return this.guest
  try{
   const value=this.storage?.getItem(GUEST_KEY)
   if(UUID.test(value||''))return this.guest=value
  }catch{}
  const id=this.uuid();this.guest=id
  try{this.storage?.setItem(GUEST_KEY,id)}catch{}
  return id
 }
 prepare(info){
  this.finish('quit')
  if(!this.enabled)return
  // Do not allocate an identifier or submit anything until actual play starts.
  this.round={info,started:false,active:false,ms:0,since:0,seq:0,id:null,guest:null}
 }
 elapsed(r){return Math.min(600000,r.ms+(r.active?Math.max(0,this.now()-r.since):0))}
 stopTimer(){
  if(this.timer===null)return
  const timer=this.timer;this.timer=null
  try{this.clear(timer)}catch{}
 }
 activity(active){
  const r=this.round
  if(!this.enabled||!r||r.active===active)return
  if(active){
   if(!r.started){
    try{r.id=this.uuid();r.guest=this.guestId()}catch{this.round=null;return}
    r.started=true
   }
   r.active=true;r.since=this.now()
   this.transmit(r,'active')
   this.stopTimer()
   // Browser timers require the Window/global receiver; a failed scheduler
   // must never interrupt the game. End/pause snapshots remain best effort.
   try{this.timer=this.interval(()=>{if(this.round===r&&r.active)this.transmit(r,'active')},HEARTBEAT)}catch{}
  }else{
   r.ms=this.elapsed(r);r.active=false;this.stopTimer()
   if(r.started)this.transmit(r,'paused')
  }
 }
 transmit(r,status,outcome=null,score={}){
  if(!this.enabled||!r.started)return
  const payload={id:r.id,guest_id:r.guest,...r.info,seq:++r.seq,active_seconds:Math.floor(this.elapsed(r)/1000),status,outcome,
   knockouts:Math.max(0,Math.round(score?.frags||0)),crates:Math.max(0,Math.round(score?.broken||0))}
  // Analytics never blocks gameplay, even when the database is offline.
  try{Promise.resolve(this.send(payload)).catch(()=>{})}catch{}
 }
 finish(outcome='quit',score={}){
  const r=this.round;if(!r)return
  this.stopTimer();r.ms=this.elapsed(r);r.active=false
  if(r.started)this.transmit(r,'ended',outcome,score)
  this.round=null
 }
}
