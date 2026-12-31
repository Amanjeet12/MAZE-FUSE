const $=id=>document.getElementById(id)
const el=(tag,value,cls)=>{const n=document.createElement(tag);if(value!==undefined)n.textContent=String(value);if(cls)n.className=cls;return n}
const num=n=>Number(n)||0
const format=n=>num(n).toLocaleString()
const duration=seconds=>{const s=Math.max(0,num(seconds)),h=Math.floor(s/3600),m=Math.floor(s%3600/60);return h?h+'h '+m+'m':m?m+'m '+Math.floor(s%60)+'s':Math.floor(s)+'s'}
const date=value=>value?new Date(value).toLocaleString():'—'
let key='',offset=0,hasMore=false,busy=false,epoch=0
function message(value){$('statsStatus').textContent=value}
function lock(){
 epoch++;key='';offset=0;busy=false;hasMore=false
 $('statsKey').value='';$('statsLogin').hidden=false;$('statsContent').hidden=true
 for(const id of ['playerRows','analyticsOverview','mapPopularity','modePopularity','playerDetails'])$(id).replaceChildren()
 $('playerDetails').hidden=true;message('')
}
function metric(title,value,note){const box=el('div',undefined,'analytics-metric');box.append(el('span',title),el('strong',value),el('small',note));return box}
function bar(label,value,total){const box=el('div',undefined,'analytics-bar-row'),track=el('div',undefined,'analytics-bar-track'),progress=el('progress');progress.max=Math.max(1,total);progress.value=Math.min(progress.max,num(value));progress.setAttribute('aria-label',label);track.append(progress);box.append(el('span',label),el('b',format(value)),track);return box}
function details(p){
 const box=$('playerDetails'),h=el('h3',p.nickname+' · Player details'),list=el('dl',undefined,'record-meta')
 for(const [label,value] of [['Guest ID',p.guest_id],['First played',date(p.first_played)],['Last seen',date(p.last_seen)],['Completed rounds',format(p.completed)],['Wins / losses / draws',[p.wins,p.losses,p.draws].map(format).join(' / ')],['Solo / multiplayer',format(p.solo)+' / '+format(p.multiplayer)],['Knockouts',format(p.knockouts)],['Crates broken',format(p.crates)],['Total play time',duration(p.active_seconds)]]){
  const d=el('div');d.append(el('dt',label),el('dd',value));list.append(d)
 }
 box.replaceChildren(h,list);box.hidden=false
}
function render(data){
 const s=data.summary||{},total=num(s.rounds)
 $('analyticsOverview').replaceChildren(
  metric('Guest players',format(s.players),'Unique participating browsers'),
  metric('Recently playing',format(s.active),'Activity within 90 seconds'),
  metric('Player rounds',format(s.rounds),format(s.completed)+' completed'),
  metric('Play time',duration(s.active_seconds),format(s.repeat)+' repeat players')
 )
 const maps=Object.entries(data.maps||{}).sort((a,b)=>num(b[1])-num(a[1]))
 $('mapPopularity').replaceChildren(...(maps.length?maps.map(([k,v])=>bar(k,v,total)):[el('p','No rounds recorded yet.','analytics-note')]))
 $('modePopularity').replaceChildren(bar('Solo',s.solo,total),bar('Multiplayer',s.multiplayer,total))
 const rows=$('playerRows');rows.replaceChildren();$('playerDetails').hidden=true;$('playerDetails').replaceChildren()
 for(const p of data.items||[]){
  const tr=el('tr'),td=el('td'),button=el('button',undefined,'analytics-player')
  button.type='button';button.append(el('strong',p.nickname),el('small','MF-'+String(p.guest_id).slice(0,8).toUpperCase()))
  button.addEventListener('click',()=>details(p));td.append(button);tr.append(td)
  const state=el('td');state.append(el('span',p.active?'Playing':'Inactive','analytics-state'+(p.active?' active':'')));tr.append(state)
  for(const value of [format(p.rounds),duration(p.active_seconds),format(p.wins),p.last_map,date(p.last_seen)])tr.append(el('td',value))
  rows.append(tr)
 }
 if(!rows.children.length){const tr=el('tr'),td=el('td','No players recorded yet.');td.colSpan=7;tr.append(td);rows.append(tr)}
 hasMore=!!data.hasMore;$('statsPageInfo').textContent=data.items?.length?'Showing '+(offset+1)+'–'+(offset+data.items.length)+' of '+format(s.players):'No results'
 $('statsUpdated').textContent='Updated '+new Date().toLocaleTimeString()
}
async function load(){
 if(busy||!key)return
 const current=epoch;busy=true;message('Loading player stats…');$('statsRefresh').disabled=$('statsPrev').disabled=$('statsNext').disabled=true
 try{
  const res=await fetch('/api/player-stats/admin?offset='+offset,{headers:{Authorization:'Bearer '+key},cache:'no-store',signal:AbortSignal.timeout(12000)})
  const data=await res.json();if(current!==epoch)return
  if(!res.ok){if(res.status===401)lock();throw new Error(data.error||'Unable to load stats')}
  render(data);$('statsLogin').hidden=true;$('statsContent').hidden=false;message('')
 }catch(e){if(current===epoch||!key)message(e.message)}
 finally{if(current===epoch){busy=false;$('statsRefresh').disabled=false;$('statsPrev').disabled=offset===0;$('statsNext').disabled=!hasMore}}
}
$('statsLoginForm').addEventListener('submit',e=>{e.preventDefault();if(busy)return;key=$('statsKey').value.trim();$('statsKey').value='';offset=0;load()})
$('statsRefresh').onclick=()=>load();$('statsLogout').onclick=lock
$('statsPrev').onclick=()=>{if(!busy){offset=Math.max(0,offset-50);load()}}
$('statsNext').onclick=()=>{if(!busy&&hasMore){offset+=50;load()}}
