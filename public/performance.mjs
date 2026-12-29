// Opt-in diagnostics. No GPU queries, DOM refreshes or recording when disabled.
const STAGES=['simulation','effects','sceneUpdate','renderSubmit','hud','jsTotal']
const round=n=>Math.round(n*100)/100
const finite=Number.isFinite
const KEEP=240

export function percentile(values,q){
 const sorted=values.filter(finite).sort((a,b)=>a-b)
 if(!sorted.length)return null
 const i=Math.min(sorted.length-1,Math.max(0,Math.ceil(q*sorted.length)-1))
 return sorted[i]
}

export function summarizeFrames(frames){
 const valid=frames.filter(f=>finite(f.frameMs)&&f.frameMs>0)
 const durations=valid.map(f=>f.frameMs)
 const total=durations.reduce((a,b)=>a+b,0)
 const slowest=durations.slice().sort((a,b)=>b-a).slice(0,Math.ceil(durations.length*.01))
 const slowMean=slowest.length?slowest.reduce((a,b)=>a+b,0)/slowest.length:null
 const stat=values=>{
  const a=values.filter(finite)
  if(!a.length)return null
  return {mean:round(a.reduce((s,n)=>s+n,0)/a.length),p95:round(percentile(a,.95)),p99:round(percentile(a,.99)),max:round(Math.max(...a)),samples:a.length}
 }
 return {
  frames:valid.length,
  seconds:round(total/1000),
  averageFps:total>0?round(valid.length*1000/total):null,
  low1PercentFps:slowMean?round(1000/slowMean):null,
  frameMs:stat(durations),
  over20msPercent:valid.length?round(valid.filter(f=>f.frameMs>20).length/valid.length*100):null,
  over33ms:valid.filter(f=>f.frameMs>33.33).length,
  over50ms:valid.filter(f=>f.frameMs>50).length,
  stages:Object.fromEntries(STAGES.map(k=>[k,stat(valid.map(f=>f[k]))])),
  drawCalls:stat(valid.map(f=>f.drawCalls)),
  triangles:stat(valid.map(f=>f.triangles)),
  geometries:stat(valid.map(f=>f.geometries)),
  textures:stat(valid.map(f=>f.textures)),
 }
}

function summarizeNumbers(a){
 const values=a.filter(finite)
 return values.length?{samples:values.length,meanMs:round(values.reduce((s,n)=>s+n,0)/values.length),p95Ms:round(percentile(values,.95)),maxMs:round(Math.max(...values))}:null
}
function stamp(){return performance.now()}

// Disjoint timer queries measure the GPU work without blocking for a result.
// They are optional because some browsers and GPUs do not expose the extension.
class GpuTimer{
 constructor(renderer){
  this.gl=renderer.getContext()
  try{this.ext=this.gl.getExtension('EXT_disjoint_timer_query_webgl2')}catch{this.ext=null}
  this.pending=[];this.active=null;this.healthy=!!this.ext
 }
 begin(meta){
  if(!this.healthy||this.active||this.pending.length>=6)return
  const q=this.gl.createQuery()
  if(!q)return
  try{
   this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT,q)
   this.active={q,meta}
  }catch{this.gl.deleteQuery(q);this.healthy=false}
 }
 end(){
  if(!this.active)return
  const entry=this.active;this.active=null
  try{this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);this.pending.push(entry)}
  catch{this.gl.deleteQuery(entry.q);this.healthy=false}
 }
 collect(){
  if(!this.ext||!this.pending.length)return []
  const out=[]
  try{
   let invalid=this.gl.getParameter(this.ext.GPU_DISJOINT_EXT)
   this.pending=this.pending.filter(entry=>{
    if(!this.gl.getQueryParameter(entry.q,this.gl.QUERY_RESULT_AVAILABLE))return true
    if(!invalid){
     const ms=this.gl.getQueryParameter(entry.q,this.gl.QUERY_RESULT)/1e6
     if(finite(ms)&&ms>=0)out.push({...entry.meta,ms})
    }
    this.gl.deleteQuery(entry.q);return false
   })
   if(invalid){
    for(const entry of this.pending)this.gl.deleteQuery(entry.q)
    this.pending=[]
   }
  }catch{
   this.healthy=false
   this.reset()
  }
  return out
 }
 reset(){
  for(const entry of this.pending)this.gl.deleteQuery(entry.q)
  this.pending=[]
 }
}

export class Diagnostics{
 constructor(renderer){
  this.renderer=renderer
  this.enabled=new URLSearchParams(location.search).get('perf')==='1'
  this.live=[]
  this.capture=null
  this.report=null
  this.pending=null
  this.seq=0
  this.lastRefresh=0
  this.syncSamples=[]
  this.lastSync=null
  this.lastSnapshot=null
  this.gpuSamples=[]
  this.gpu=null
  this.panel=null
  this.observer=null
  this.status='Ready'
  if(this.enabled)this.mount()
 }
 mount(){
  if(this.panel)return
  const panel=document.createElement('section')
  panel.id='maze-performance-panel'
  panel.setAttribute('aria-label','Game performance diagnostics')
  panel.innerHTML='<header><strong>PERFORMANCE</strong><button data-action="hide" aria-label="Hide performance panel">×</button></header><div class="perf-main"><b data-fps>—</b><span>FPS</span><span data-frame>— ms p95</span></div><div class="perf-grid"><span>Simulation</span><b data-sim>—</b><span>Scene updates</span><b data-scene>—</b><span>Render CPU</span><b data-render>—</b><span>GPU time</span><b data-gpu>—</b><span>HUD</span><b data-hud>—</b><span>Draw calls / triangles</span><b data-draw>—</b><span>Network RTT</span><b data-net>—</b></div><div data-status role="status">Ready</div><div class="perf-buttons"><button data-action="record">Record 30s</button><button data-action="save" disabled>Save report</button></div><small>P = panel · R = record / stop · J = save report</small>'
  const style=document.createElement('style')
  style.textContent='#maze-performance-panel{position:fixed;z-index:30;top:84px;left:12px;width:min(318px,82vw);box-sizing:border-box;padding:12px;border:1px solid #64817a;border-radius:10px;background:#091b20ed;color:#e5f1ed;font:12px/1.35 system-ui,sans-serif;text-shadow:none;box-shadow:0 8px 22px #0006;pointer-events:none;user-select:none}#maze-performance-panel header{display:flex;align-items:center;justify-content:space-between;letter-spacing:.1em;color:#b6d3c5}#maze-performance-panel button{pointer-events:auto;min-height:0;font:700 12px system-ui;padding:7px 9px;cursor:pointer;background:#294948;color:#e5f1ed;border:1px solid #607d74;border-radius:5px;margin:0}#maze-performance-panel button:disabled{opacity:.45;cursor:default}#maze-performance-panel header button{padding:1px 7px;font-size:19px;background:transparent;border:0}#maze-performance-panel .perf-main{display:flex;align-items:baseline;gap:7px;margin:7px 0}#maze-performance-panel .perf-main b{font-size:30px;color:#85e9bf;line-height:1}#maze-performance-panel .perf-main [data-frame]{margin-left:auto;color:#b6d3c5}#maze-performance-panel .perf-grid{display:grid;grid-template-columns:1fr auto;gap:5px 10px;border-top:1px solid #64817a55;border-bottom:1px solid #64817a55;padding:8px 0;font-variant-numeric:tabular-nums}#maze-performance-panel .perf-grid span{color:#b6d3c5}#maze-performance-panel .perf-buttons{display:flex;gap:6px;margin-top:7px}#maze-performance-panel .perf-buttons button{flex:1}#maze-performance-panel [data-status]{margin-top:7px;color:#ffce7a}#maze-performance-panel small{display:block;margin-top:6px;color:#b0c5ba;font-size:10px}@media(max-width:650px){#maze-performance-panel{width:min(265px,69vw);font-size:11px;padding:8px;top:75px}}'
  document.head.append(style);document.body.append(panel);this.panel=panel
  panel.querySelector('[data-action="hide"]').onclick=()=>this.toggle()
  panel.querySelector('[data-action="record"]').onclick=()=>this.toggleRecord()
  panel.querySelector('[data-action="save"]').onclick=()=>this.download()
  this.paint(true)
 }
 toggle(){
  this.enabled=!this.enabled
  if(this.enabled){this.mount();this.panel.hidden=false;this.pending=null}
  else if(this.panel){this.panel.hidden=true}
  // An active recording continues even if the panel is hidden.
  if(!this.active){this.pending=null;this.gpu?.reset();this.gpu=null}
 }
 get active(){return this.enabled||!!this.capture}
 toggleRecord(){
  if(this.capture){this.finish('Stopped manually');return}
  if(!this.enabled){this.enabled=true;this.mount();this.panel.hidden=false}
  this.capture={frames:[],gpu:[],network:[],longTasks:[],start:stamp(),activeMs:0}
  this.report=null;this.pending=null;this.status='Recording starts during gameplay'
  this.lastSync=null;this.lastSnapshot=null;this.syncSamples=[];this.gpuSamples=[]
  this.gpu?.reset()
  try{
   if(typeof PerformanceObserver!=='undefined'&&PerformanceObserver.supportedEntryTypes?.includes('longtask')){
    this.observer=new PerformanceObserver(list=>{
     const capture=this.capture
     if(!capture)return
     for(const e of list.getEntries())if(e.startTime>=capture.start)capture.longTasks.push({atMs:round(e.startTime-capture.start),durationMs:round(e.duration)})
    })
    this.observer.observe({entryTypes:['longtask']})
   }
  }catch{this.observer=null}
  this.paint(true)
 }
 skip(){
  if(!this.active)return
  this.pending=null
  if(this.capture){this.status='Recording paused · enter or resume a match';this.paint()}
  else if(!this.report){this.status='Play a match to collect frame data';this.paint()}
 }
 begin(t){
  if(!this.active)return null
  if(!this.gpu)this.gpu=new GpuTimer(this.renderer)
  // Poll asynchronous GPU queries less often than animation callbacks.
  // Do not issue a blocking GPU wait or force a synchronous flush.
  for(const sample of this.seq%4===0?this.gpu.collect():[]){
   this.gpuSamples.push(sample.ms);if(this.gpuSamples.length>KEEP)this.gpuSamples.shift()
   if(this.capture&&sample.metaId===this.capture.start)this.capture.gpu.push({ms:round(sample.ms),seq:sample.seq})
  }
  if(this.pending){
   const frameMs=t-this.pending.t
   // Exclude tab-switch / pause gaps but retain actual slow frames while active.
   if(frameMs>0&&finite(frameMs)){
    const completed={...this.pending,frameMs}
    this.live.push(completed)
    if(this.live.length>KEEP)this.live.shift()
    if(this.capture){
     this.capture.frames.push(completed);this.capture.activeMs+=frameMs
     this.status='Recording · '+Math.max(0,Math.ceil((30000-this.capture.activeMs)/1000))+'s remaining'
     if(this.capture.activeMs>=30000)this.finish('30-second capture complete')
    }else if(!this.report)this.status='Live · recent '+this.live.length+' frames'
   }
  }
  const frame={t,seq:++this.seq,started:stamp(),simulation:0,effects:0,sceneUpdate:0,renderSubmit:0,hud:0}
  if(this.seq%8===0&&this.gpu?.healthy){
   frame.gpuBegin=()=>this.gpu?.begin({seq:frame.seq,metaId:this.capture?.start})
   frame.gpuEnd=()=>this.gpu?.end()
  }
  return frame
 }
 end(frame,context){
  if(!frame)return
  const info=this.renderer.info
  const {t,seq,started,simulation,effects,sceneUpdate,renderSubmit,hud}=frame
  this.pending={
   t,seq,simulation,effects,sceneUpdate,renderSubmit,hud,jsTotal:stamp()-started,
   drawCalls:info.render.calls,triangles:info.render.triangles,
   geometries:info.memory.geometries,textures:info.memory.textures,
   ...context
  }
  this.paint()
 }
 sync(elapsed,ok){
  if(!this.active)return
  const at=stamp(),gap=this.lastSync===null?null:at-this.lastSync
  this.lastSync=at
  const row={rttMs:round(elapsed),ok,gapMs:gap===null?null:round(gap)}
  this.syncSamples.push(row);if(this.syncSamples.length>KEEP)this.syncSamples.shift()
  if(this.capture)this.capture.network.push(row)
 }
 // Socket.IO RTT and state-arrival pacing are different measurements.
 networkPing(elapsed,ok){
  if(!this.active)return
  const row={type:'ping',rttMs:ok?round(elapsed):null,ok,gapMs:null}
  this.syncSamples.push(row);if(this.syncSamples.length>KEEP)this.syncSamples.shift()
  if(this.capture)this.capture.network.push(row)
 }
 networkSnapshot(){
  if(!this.active)return
  const at=stamp(),gap=this.lastSnapshot===null?null:at-this.lastSnapshot
  this.lastSnapshot=at
  if(this.capture)this.capture.network.push({type:'snapshot',rttMs:null,ok:true,gapMs:gap===null?null:round(gap)})
 }
 finish(reason){
  const c=this.capture
  if(!c)return
  this.capture=null
  if(this.observer){
   for(const e of this.observer.takeRecords())if(e.startTime>=c.start)c.longTasks.push({atMs:round(e.startTime-c.start),durationMs:round(e.duration)})
   this.observer.disconnect();this.observer=null
  }
  const top=[...c.frames].sort((a,b)=>b.frameMs-a.frameMs).slice(0,20)
  const summarize=(predicate)=>summarizeFrames(c.frames.filter(predicate))
  const canvas=this.renderer.domElement
  this.report={
   format:'maze-fuse-perf-v1',createdAt:new Date().toISOString(),reason,
   device:{userAgent:navigator.userAgent,logicalCores:navigator.hardwareConcurrency||null,deviceMemoryGB:navigator.deviceMemory||null,devicePixelRatio,renderWidth:canvas.width,renderHeight:canvas.height,pixelRatio:this.renderer.getPixelRatio()},
   summary:summarizeFrames(c.frames),
   graphics:{
    initialTier:c.frames[0]?.graphicsTier??null,
    finalTier:c.frames.at(-1)?.graphicsTier??null,
    mode:c.frames.at(-1)?.graphicsMode??null,
    qualityChanges:c.frames.filter(f=>f.qualityChanged).map(f=>({seq:f.seq,tier:f.graphicsTier,pixelRatio:f.pixelRatio,shadowSize:f.shadowSize})),
    shadowUpdatedFrames:c.frames.filter(f=>f.shadowUpdated===true).length,
    byTier:Object.fromEntries(['low','medium','high'].map(tier=>[tier,summarize(f=>f.graphicsTier===tier)]))
   },
   byScenario:{idle:summarize(f=>!f.moving&&!f.bombs&&!f.flames),moving:summarize(f=>f.moving),hudRefresh:summarize(f=>f.hudRefreshed),bombsPresent:summarize(f=>f.bombs>0),explosions:summarize(f=>f.flames>0||f.explosions>0),bots:summarize(f=>f.bots>0),online:summarize(f=>f.online)},
   gpu:{supported:!!this.gpu?.ext,timing:summarizeNumbers(c.gpu.map(f=>f.ms)),samples:c.gpu},
   network:{transport:c.frames.some(f=>f.transport==='socket.io')?'socket.io':null,rtt:summarizeNumbers(c.network.filter(r=>r.ok).map(r=>r.rttMs)),gap:summarizeNumbers(c.network.filter(r=>r.ok).map(r=>r.gapMs)),failures:c.network.filter(r=>!r.ok).length,samples:c.network},
   longTasks:c.longTasks,slowestFrames:top,frames:c.frames,
   notes:['Frame intervals use requestAnimationFrame timestamps, not actual display presentation timestamps.','Render CPU measures JavaScript/driver command submission. GPU timings are optional sampled WebGL query results.','Online Socket.IO RTT is measured using ping acknowledgements; network gap is measured between pushed state snapshots. Neither measures server CPU time.','GPU queries are sampled every eighth active frame and results are polled every fourth frame without blocking for completion. No room codes, tokens or player names are collected.','The graphics section records actual applied tiers, pixel ratios, shadow resolution, and shadow redraws. Use fixed quality for controlled comparisons; Auto may change tier mid-capture.','Over 20 ms is an approximate pacing indicator for a 60 FPS target.','1% low FPS is 1000 divided by mean frame duration of the slowest 1% of samples.','Long tasks include browser main-thread activity during the recording session, including paused time.','Profiling adds a small amount of CPU and GPU instrumentation overhead. Use a second run with diagnostics disabled to compare perceived smoothness.']
  }
  this.status=reason+' · '+c.frames.length+' frames saved'
  this.paint(true)
  if(!this.active){this.gpu?.reset();this.gpu=null}
 }
 download(){
  if(!this.report){this.status='Record or finish a capture first';this.paint(true);return}
  const blob=new Blob([JSON.stringify(this.report,null,2)],{type:'application/json'})
  const url=URL.createObjectURL(blob),a=document.createElement('a')
  a.href=url;a.download='maze-fuse-performance-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json'
  document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)
 }
 paint(force=false){
  if(!this.panel||this.panel.hidden)return
  const now=stamp()
  if(!force&&now-this.lastRefresh<700)return
  this.lastRefresh=now
  const s=summarizeFrames(this.live),st=s.stages
  const put=(k,value)=>this.panel.querySelector('[data-'+k+']').textContent=value
  const val=(v)=>finite(v)?v.toFixed(1)+' ms':'—'
  put('fps',s.averageFps===null?'—':Math.round(s.averageFps))
  put('frame',s.frameMs?val(s.frameMs.p95)+' p95':'— ms p95')
  put('sim',val(st.simulation?.p95))
  put('scene',val(st.sceneUpdate?.p95))
  put('render',val(st.renderSubmit?.p95))
  put('gpu',this.gpu&&!this.gpu.ext?'Unavailable':val(percentile(this.gpuSamples,.95)))
  put('hud',val(st.hud?.p95))
  const latest=this.live.at(-1)
  put('draw',latest?Math.round(latest.drawCalls)+' / '+Math.round(latest.triangles).toLocaleString():'—')
  put('net',val(percentile(this.syncSamples.filter(s=>s.ok).map(s=>s.rttMs),.95)))
  put('status',this.status)
  const record=this.panel.querySelector('[data-action="record"]')
  record.textContent=this.capture?'Stop recording':'Record 30s'
  this.panel.querySelector('[data-action="save"]').disabled=!this.report
 }
}
