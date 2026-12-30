const $=id=>document.getElementById(id)
const categories={feature:'Feature suggestion',bug:'Bug report',performance:'Performance',maps:'Map / graphics',other:'Other'}
const fields=[['browser','Browser'],['browserMajor','Browser major version'],['os','Operating system'],['device','Device type'],['country','Approx. country'],['timezone','Time zone (not location)'],['language','Browser language'],['viewport','Viewport size'],['map','Theme'],['layout','Maze layout'],['graphicsMode','Graphics mode'],['graphicsTier','Active quality tier'],['webgl2','WebGL 2 initialized'],['build','Game build']]
let key='',offset=0,hasMore=false,busy=false,epoch=0
const text=(el,value)=>{el.textContent=String(value??'Not available');return el}
function el(tag,value,cls){
 const node=document.createElement(tag);if(value!==undefined)text(node,value);if(cls)node.className=cls;return node
}
function status(value){text($('inboxStatus'),value)}
function lock(){
 epoch++;key='';offset=0;hasMore=false;busy=false;$('inboxKey').value='';$('inboxLogin').hidden=false;$('inboxContent').hidden=true;$('inboxItems').replaceChildren();status('')
}
async function api(path='',method='GET',body){
 const res=await fetch('/api/feedback/admin'+path,{method,headers:{Authorization:'Bearer '+key,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(12000),cache:'no-store'})
 const data=await res.json()
 if(!res.ok){if(res.status===401)lock();throw new Error(data.error||'Inbox request failed')}
 return data
}
function render(item){
 const card=el('article',undefined,'feedback-record')
 const head=el('div',undefined,'record-head')
 head.append(el('span',categories[item.category]||item.category,'record-category'),el('span',item.nickname||'Anonymous'),el('time',new Date(item.created_at).toLocaleString()))
 const details=el('details',undefined,'record-details'),meta=el('dl',undefined,'record-meta')
 details.append(el('summary','Technical details'))
 for(const [field,label] of fields){
  const div=el('div');div.append(el('dt',label),el('dd',item.metadata?.[field]));meta.append(div)
 }
 details.append(meta)
 const footer=el('div',undefined,'record-footer'),label=el('label','Status'),select=el('select')
 select.setAttribute('aria-label','Feedback status')
 for(const value of ['new','reviewed','planned']){
  const option=el('option',value[0].toUpperCase()+value.slice(1));option.value=value;select.append(option)
 }
 select.value=item.status
 select.addEventListener('change',async()=>{
  const previous=item.status;select.disabled=true
  try{await api('/'+item.id,'PATCH',{status:select.value});item.status=select.value;status('Status updated.')}
  catch(error){select.value=previous;status(error.message)}
  finally{select.disabled=false}
 })
 label.append(select)
 const remove=el('button','Delete');remove.type='button'
 remove.addEventListener('click',async()=>{
  if(!confirm('Permanently delete this feedback?'))return
  remove.disabled=true
  try{await api('/'+item.id,'DELETE');await load();status('Feedback deleted.')}
  catch(error){status(error.message);remove.disabled=false}
 })
 footer.append(label,remove);card.append(head,el('p',item.message,'record-message'),details,footer)
 return card
}
async function load(){
 if(busy||!key)return
 busy=true;const current=epoch
 $('inboxRefresh').disabled=$('inboxPrev').disabled=$('inboxNext').disabled=true;status('Loading feedback…')
 try{
  const data=await api('?offset='+offset);if(current!==epoch)return
  hasMore=data.hasMore
  $('inboxItems').replaceChildren(...data.items.map(render))
  if(!data.items.length)$('inboxItems').append(el('p','No feedback on this page.','feedback-record'))
  text($('inboxPageInfo'),data.items.length?'Showing '+(offset+1)+'–'+(offset+data.items.length):'No results')
  $('inboxLogin').hidden=true;$('inboxContent').hidden=false;status('')
 }catch(error){status(error.message)}
 finally{if(current===epoch){busy=false;$('inboxRefresh').disabled=false;$('inboxPrev').disabled=offset===0;$('inboxNext').disabled=!hasMore}}
}
$('inboxForm').addEventListener('submit',e=>{e.preventDefault();if(busy)return;key=$('inboxKey').value.trim();$('inboxKey').value='';offset=0;load()})
$('inboxRefresh').onclick=()=>load()
$('inboxLogout').onclick=lock
$('inboxPrev').onclick=()=>{if(!busy){offset=Math.max(0,offset-50);load()}}
$('inboxNext').onclick=()=>{if(!busy&&hasMore){offset+=50;load()}}
