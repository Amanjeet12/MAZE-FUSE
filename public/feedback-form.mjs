// Loaded independently from the 3D game so WebGL failures can be reported.
export function collectFeedbackContext(doc=document,nav=navigator,win=window){
 const map=doc.querySelector('.map.active')
 const width=win.innerWidth
 let timezone=null
 try{timezone=Intl.DateTimeFormat().resolvedOptions().timeZone||null}catch{}
 return {
  timezone,language:nav.language||null,
  viewport:width<650?'small':width<1100?'medium':'large',
  theme:map?.dataset.theme||null,layout:map?.dataset.layout||null,
  graphicsMode:doc.querySelector('#menu [data-graphics-quality]')?.dataset.mode||null,
  graphicsTier:doc.body.dataset.feedbackGraphicsTier||null,
  webgl2:doc.body.dataset.feedbackWebgl2==='true'?true:null,
 }
}
export function initFeedback(doc=document,fetcher=fetch){
 const $=id=>doc.getElementById(id)
 const dialog=$('feedbackDialog'),form=$('feedbackForm'),message=$('feedbackMessage')
 if(!dialog||!form)return
 const status=$('feedbackStatus'),submit=$('submitFeedback'),nickname=$('feedbackNickname')
 let sending=false,submitted=false
 function paintCounter(){$('feedbackCounter').textContent=message.value.length+' / 1500'}
 function setStatus(text,type=''){status.textContent=text;status.dataset.type=type}
 $('openFeedback').addEventListener('click',()=>{
  if(dialog.open)return
  if(submitted){form.reset();paintCounter();submitted=false}
  if(!nickname.value)nickname.value=$('name')?.value.trim().slice(0,14)||''
  if(!sending)setStatus('')
  dialog.showModal()
 })
 $('closeFeedback').addEventListener('click',()=>dialog.close())
 message.addEventListener('input',paintCounter)
 form.addEventListener('submit',async e=>{
  e.preventDefault();if(sending)return
  const text=message.value.trim()
  if(text.length<10||text.length>1500){setStatus('Please enter 10–1500 characters.','error');return}
  const fields=new FormData(form)
  const payload={message:text,category:fields.get('category'),nickname:fields.get('nickname'),website:fields.get('website'),metadata:collectFeedbackContext(doc,doc.defaultView.navigator,doc.defaultView)}
  sending=true;submit.disabled=true;submit.textContent='Sending…';setStatus('')
  try{
   const res=await fetcher('/api/feedback',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(12000)})
   const data=await res.json()
   if(!res.ok||!data.ok)throw new Error(data.error||'Unable to send feedback.')
   form.reset();paintCounter();submitted=true;setStatus('Thanks for helping improve Maze Fuse!','success')
  }catch(error){setStatus(error.name==='TimeoutError'?'Request timed out. Please try again.':error.message||'Unable to send feedback.','error')}
  finally{sending=false;submit.disabled=false;submit.textContent='Send feedback'}
 })
}
if(typeof document!=='undefined')initFeedback()
