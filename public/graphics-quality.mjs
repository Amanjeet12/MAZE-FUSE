// Graphics-only settings: never used by the authoritative game engine.
export const GRAPHICS_PRESETS=Object.freeze({
 low:Object.freeze({pixelRatio:.75,shadowSize:512,shadowHz:10,particles:.5}),
 medium:Object.freeze({pixelRatio:1,shadowSize:512,shadowHz:20,particles:.75}),
 high:Object.freeze({pixelRatio:1.25,shadowSize:1024,shadowHz:30,particles:1})
})
const TIERS=['low','medium','high']
export const validQuality=v=>v==='auto'||TIERS.includes(v)
export const effectivePixelRatio=(tier,native=1)=>Math.min(
 GRAPHICS_PRESETS[tier]?.pixelRatio??GRAPHICS_PRESETS.medium.pixelRatio,
 Number.isFinite(native)&&native>0?native:1
)
export const qualityLabel=tier=>tier.charAt(0).toUpperCase()+tier.slice(1)

// The automatic controller uses presentation intervals, not simulation dt.
// React only to several seconds of sustained pressure. Never change a fixed
// manual setting or chase the instantaneous FPS number on each frame.
export class GraphicsQuality {
 constructor(mode='auto',apply=()=>{}){
  this.mode=validQuality(mode)?mode:'auto'
  this.tier=this.mode==='auto'?'medium':this.mode
  this.apply=apply;this.lastChange=-Infinity;this.reset()
 }
 reset(){
  this.last=null;this.windowStart=null;this.samples=[];this.slowWindows=0;this.fastWindows=0
 }
 setMode(mode,t=0){
  if(!validQuality(mode)||mode===this.mode)return false
  this.mode=mode
  if(mode!=='auto')this.tier=mode
  // Entering Auto preserves the current quality instead of resizing again.
  this.lastChange=t;this.reset();this.apply(this.tier,this.mode)
  return true
 }
 observe(t,active=true){
  if(this.mode!=='auto')return false
  if(!active||!Number.isFinite(t)){if(this.last!==null)this.reset();return false}
  if(this.last===null||t<=this.last||t-this.last>500){
   this.reset();this.last=t;this.windowStart=t;return false
  }
  const dt=t-this.last;this.last=t
  this.samples.push(dt)
  // 2 s windows, with a minimum sample count even on slower devices.
  if(t-this.windowStart<2000||this.samples.length<24)return false
  const a=this.samples.sort((x,y)=>x-y),n=a.length
  const mean=a.reduce((sum,x)=>sum+x,0)/n
  const p90=a[Math.ceil(n*.90)-1],p95=a[Math.ceil(n*.95)-1]
  const pressure=mean>19||p90>26||p95>33
  const headroom=mean<=12.5&&p95<=16.7
  this.slowWindows=pressure?this.slowWindows+1:0
  this.fastWindows=headroom?this.fastWindows+1:0
  this.samples=[];this.windowStart=t
  const idx=TIERS.indexOf(this.tier)
  let next=this.tier
  // Fast recovery from pressure, deliberately slow upgrades (12 s).
  if(this.slowWindows>=2&&idx>0&&t-this.lastChange>=4000)next=TIERS[idx-1]
  else if(this.fastWindows>=6&&idx<TIERS.length-1&&t-this.lastChange>=12000)next=TIERS[idx+1]
  if(next===this.tier)return false
  this.tier=next;this.lastChange=t;this.reset();this.apply(this.tier,this.mode)
  return true
 }
}

// The world uses one directional shadow map. Refresh it immediately when
// geometry changes, but limit refresh of animated casters to a fixed rate.
export class ShadowRefresh {
 constructor(hz=20){this.hz=hz;this.last=-Infinity;this.dirty=true}
 request(){this.dirty=true}
 setRate(hz){this.hz=hz}
 take(t,animated){
  if(!this.dirty&&(!animated||t-this.last+0.01<1000/this.hz))return false
  this.dirty=false;this.last=t;return true
 }
}
