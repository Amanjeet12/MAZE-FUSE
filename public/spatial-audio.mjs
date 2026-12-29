import * as T from './vendor/three.module.js'
import {W,H,center} from './engine.mjs'

export const MAX_VOICES=8
const CLIP=new URL('./audio/blast.mp3',import.meta.url)
const MAX_DISTANCE=24

// Count distinct solid grid cells between the source and listener, not the
// endpoints. This is deliberately a cheap grid occlusion approximation.
export function wallOcclusion(field,x,z,sx,sz){
 if(!field)return 0
 const dx=sx-x,dz=sz-z,steps=Math.min(160,Math.ceil(Math.hypot(dx,dz)*5))
 const start=Math.floor(x)+Math.floor(z)*W,end=Math.floor(sx)+Math.floor(sz)*W
 let last=start,blocked=0
 for(let i=1;i<steps;i++){
  const px=Math.floor(x+dx*i/steps),pz=Math.floor(z+dz*i/steps)
  if(px<0||px>=W||pz<0||pz>=H)continue
  const cell=px+pz*W
  if(cell===last||cell===end)continue
  last=cell
  if(field[cell]===1||field[cell]===2){if(++blocked>=3)break}
 }
 return blocked
}
export function occlusionSettings(walls){
 return {gain:Math.pow(.66,walls),cutoff:[20000,2400,1100,650][Math.min(3,walls)]}
}
function setPosition(node,x,y,z){
 if(node.positionX){node.positionX.value=x;node.positionY.value=y;node.positionZ.value=z}
 else node.setPosition(x,y,z)
}
function orientation(listener,forward,up){
 if(listener.forwardX){
  listener.forwardX.value=forward.x;listener.forwardY.value=forward.y;listener.forwardZ.value=forward.z
  listener.upX.value=up.x;listener.upY.value=up.y;listener.upZ.value=up.z
 }else listener.setOrientation(forward.x,forward.y,forward.z,up.x,up.y,up.z)
}
function smooth(param,value,t){param.setTargetAtTime(value,t,.035)}
export class SpatialAudio{
 constructor(){
  this.context=null;this.buffer=null;this.loading=null;this.voices=new Set()
  this.forward=new T.Vector3();this.up=new T.Vector3();this.rotation=new T.Quaternion()
  this.listenerPosition=new T.Vector3();this.nextOcclusion=0;this.field=null
  this.muted=false;this.loadError=false
 }
 // Browser autoplay policies require creating/resuming on an actual gesture.
 unlock(){
  if(!this.context){
   const Audio=globalThis.AudioContext||globalThis.webkitAudioContext
   if(!Audio)return
   try{
    const ctx=this.context=new Audio()
    this.master=ctx.createGain();this.master.gain.value=this.muted?0:.80
    this.limiter=ctx.createDynamicsCompressor();this.limiter.threshold.value=-13;this.limiter.knee.value=16;this.limiter.ratio.value=6;this.limiter.attack.value=.004;this.limiter.release.value=.17
    this.master.connect(this.limiter).connect(ctx.destination)
   }catch{this.context=null;return}
  }
  const ctx=this.context
  if(ctx.state!=='running')ctx.resume().catch(()=>{})
  if(!this.loading){
   this.loading=fetch(CLIP).then(r=>{if(!r.ok)throw Error('Audio asset unavailable');return r.arrayBuffer()}).then(bytes=>ctx.decodeAudioData(bytes)).then(buffer=>{this.buffer=buffer}).catch(()=>{this.loadError=true})
  }
 }
 setMuted(muted){
  this.muted=!!muted
  if(this.context&&this.master)smooth(this.master.gain,this.muted?0:.80,this.context.currentTime)
  if(this.muted)this.stopAll()
 }
 remove(voice){
  if(!this.voices.delete(voice))return
  voice.source.onended=null
  for(const node of [voice.source,voice.envelope,voice.filter,voice.gain,voice.panner])try{node?.disconnect()}catch{}
 }
 stop(voice){try{voice.source.stop()}catch{}this.remove(voice)}
 stopAll(){for(const voice of this.voices)this.stop(voice)}
 evict(){if(this.voices.size>=MAX_VOICES)this.stop(this.voices.values().next().value)}
 update(camera,field){
  this.field=field
  camera.getWorldPosition(this.listenerPosition)
  if(!this.context||this.context.state!=='running')return
  camera.getWorldDirection(this.forward)
  camera.getWorldQuaternion(this.rotation)
  this.up.set(0,1,0).applyQuaternion(this.rotation)
  setPosition(this.context.listener,this.listenerPosition.x,this.listenerPosition.y,this.listenerPosition.z)
  orientation(this.context.listener,this.forward,this.up)
  const now=this.context.currentTime
  if(now<this.nextOcclusion)return
  this.nextOcclusion=now+.1
  for(const v of this.voices)if(v.panner)this.occlude(v)
 }
 occlude(v){
  const {x,z}=this.listenerPosition
  const walls=wallOcclusion(this.field,x,z,v.x,v.z)
  if(walls===v.walls)return
  v.walls=walls;const settings=occlusionSettings(walls),t=this.context.currentTime
  smooth(v.filter.frequency,settings.cutoff,t);smooth(v.gain.gain,v.volume*settings.gain,t)
 }
 playable(cell){
  if(this.muted||!this.context||this.context.state!=='running')return false
  if(cell==null)return true
  const [x,z]=center(cell)
  return Math.hypot(x-this.listenerPosition.x,z-this.listenerPosition.z)<=MAX_DISTANCE
 }
 connectSource(source,cell,volume,field){
  const ctx=this.context
  this.evict();this.field=field??this.field
  const v={source,volume,walls:-1}
  if(cell!=null){
   const [x,z]=center(cell);v.x=x;v.z=z
   v.filter=ctx.createBiquadFilter();v.filter.type='lowpass';v.filter.Q.value=.35
   v.gain=ctx.createGain();v.gain.gain.value=volume
   v.panner=ctx.createPanner();v.panner.panningModel='HRTF';v.panner.distanceModel='inverse';v.panner.refDistance=1.35;v.panner.maxDistance=MAX_DISTANCE;v.panner.rolloffFactor=1.35
   setPosition(v.panner,x,.35,z)
   source.connect(v.filter).connect(v.gain).connect(v.panner).connect(this.master)
   // Set initial occlusion directly, so the first transient is not too bright.
   const walls=wallOcclusion(this.field,this.listenerPosition.x,this.listenerPosition.z,x,z)
   const settings=occlusionSettings(walls)
   v.walls=walls;v.filter.frequency.value=settings.cutoff;v.gain.gain.value=volume*settings.gain
  }else{v.gain=ctx.createGain();v.gain.gain.value=volume;source.connect(v.gain).connect(this.master)}
  this.voices.add(v);source.onended=()=>this.remove(v)
  return v
 }
 blast(cell,field){
  if(!this.playable(cell))return false
  if(!this.buffer){
   // Preserve the previous built-in cue if asset decoding is not ready.
   return this.tone('blast',cell,field)
  }
  const source=this.context.createBufferSource();source.buffer=this.buffer
  this.connectSource(source,cell,.92,field);source.start()
  return true
 }
 // The original game UI cues, routed through the same volume and spatial bus.
 tone(kind,cell=null,field=null){
  if(!this.playable(cell))return false
  const ctx=this.context,t=ctx.currentTime,osc=ctx.createOscillator(),env=ctx.createGain()
  osc.type=kind==='blast'?'sawtooth':'sine'
  osc.frequency.setValueAtTime(kind==='blast'?125:kind==='pickup'?540:310,t)
  osc.frequency.exponentialRampToValueAtTime(kind==='blast'?30:kind==='pickup'?900:180,t+.15)
  env.gain.setValueAtTime(kind==='blast'?.055:.032,t);env.gain.exponentialRampToValueAtTime(.0001,t+.23)
  // Use the oscillator as the owned voice, with its existing envelope as input.
  const v=this.connectSource(osc,cell,1,field)
  osc.disconnect();osc.connect(env).connect(v.filter??v.gain)
  v.envelope=env
  osc.start();osc.stop(t+.24)
  return true
 }
}
