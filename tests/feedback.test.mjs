import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm,readFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {createApp} from '../server/index.mjs'
import {fileFeedbackStore,supabaseFeedbackStore,feedbackStoreFromEnv} from '../server/feedback-store.mjs'
import {browserSummary,feedbackMetadata} from '../server/feedback.mjs'
import {collectFeedbackContext} from '../public/feedback-form.mjs'

const secret='a'.repeat(40),headers={'Content-Type':'application/json'},auth={Authorization:'Bearer '+secret}
const valid={category:'performance',message:'Movement feels choppy when the maze is snowy.',nickname:'Explorer',metadata:{theme:'christmas',layout:'maze',graphicsMode:'auto',graphicsTier:'medium',timezone:'Asia/Kolkata',language:'en-IN',viewport:'medium',webgl2:true,latitude:25,longitude:85,ip:'1.2.3.4',fingerprint:'test'}}
const UA='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/142.0.0.0 Safari/537.36 Edg/142.0.0.0'
async function fixture(t,extra={}){
 const dir=await mkdtemp(path.join(tmpdir(),'maze-feedback-')),file=path.join(dir,'feedback.json'),store=fileFeedbackStore(file)
 const env={FEEDBACK_ADMIN_TOKEN:secret,...extra}
 const app=createApp({feedbackOptions:{env,store}})
 await new Promise(resolve=>app.listen(0,'127.0.0.1',resolve))
 t.after(async()=>{await new Promise(resolve=>app.io.close(resolve));await rm(dir,{recursive:true,force:true})})
 const base='http://127.0.0.1:'+app.address().port
 const req=async(url,options={})=>{
  const res=await fetch(base+url,options);return {status:res.status,body:await res.json()}
 }
 const post=(data=valid,extra={})=>req('/api/feedback',{method:'POST',headers:{...headers,'User-Agent':UA,...extra},body:JSON.stringify(data)})
 return {base,req,post,file,store}
}
test('public submission stores only allowlisted metadata; inbox is authenticated and persists after store recreation',async t=>{
 const {post,req,file,base}=await fixture(t,{FEEDBACK_TRUST_PROXY:'1',FEEDBACK_COUNTRY_HEADER:'cf-ipcountry'})
 assert.equal((await req('/api/feedback/admin')).status,401)
 assert.equal((await req('/api/feedback')).status,405)
 assert.equal((await post(valid,{'cf-ipcountry':'IN','x-forwarded-for':'203.0.113.2'})).status,201)
 const data=await req('/api/feedback/admin',{headers:auth})
 assert.equal(data.status,200);assert.equal(data.body.items.length,1)
 const row=data.body.items[0]
 assert.equal(row.status,'new');assert.equal(row.nickname,'Explorer')
 assert.equal(row.metadata.country,'IN');assert.equal(row.metadata.browser,'Edge')
 assert.equal(row.metadata.browserMajor,142);assert.equal(row.metadata.graphicsTier,'medium')
 assert.equal(row.metadata.timezone,'Asia/Kolkata');assert.equal(row.metadata.map,'christmas')
 for(const key of ['latitude','longitude','ip','fingerprint','userAgent'])assert(!(key in row.metadata))
 const raw=await readFile(file,'utf8');assert(!raw.includes('203.0.113.2'));assert(!raw.includes(UA))
 assert.deepEqual(await fileFeedbackStore(file).list(0,50),[row])
 assert.equal((await req('/api/feedback/admin/'+row.id,{method:'PATCH',headers:{...headers,...auth},body:JSON.stringify({status:'reviewed'})})).status,200)
 assert.equal((await fileFeedbackStore(file).list(0,50))[0].status,'reviewed')
 assert.equal((await req('/api/feedback/admin/'+row.id,{method:'DELETE',headers:auth})).status,200)
 assert.deepEqual(await fileFeedbackStore(file).list(0,50),[])
 const html=await fetch(base+'/feedback-admin.html')
 assert.equal(html.status,200);assert.match(html.headers.get('content-security-policy'),/frame-ancestors 'none'/)
 assert.equal(html.headers.get('cache-control'),'no-store')
})
test('invalid, cross-origin and oversized requests do not save feedback; untrusted country is ignored',async t=>{
 const {post,req,store}=await fixture(t)
 assert.equal((await post({...valid,message:'short'})).status,400)
 assert.equal((await post({...valid,category:'invalid'})).status,400)
 assert.equal((await post({...valid,website:'spam'})).status,400)
 assert.equal((await post(valid,{Origin:'https://other.example'})).status,403)
 assert.equal((await post({...valid,message:'x'.repeat(9000)})).status,413)
 assert.equal((await req('/api/feedback',{method:'POST',headers:{'Content-Type':'text/plain'},body:'hello'})).status,415)
 assert.equal((await post(valid,{'cf-ipcountry':'IN'})).status,201)
 assert.equal((await store.list(0,50))[0].metadata.country,null)
 assert.equal((await req('/api/feedback/admin',{headers:{Authorization:'Bearer wrong'}})).status,401)
})
test('submission rate is limited without persistent IP storage',async t=>{
 const {post,store}=await fixture(t)
 for(let i=0;i<12;i++)assert.equal((await post()).status,201)
 assert.equal((await post()).status,429)
 assert.equal((await store.list(0,50)).length,12)
})
test('concurrent local writes are serialized and all records survive',async t=>{
 const {post,store}=await fixture(t)
 const results=await Promise.all(Array.from({length:8},(_,i)=>post({...valid,message:'Feedback number '+i})))
 assert(results.every(r=>r.status===201))
 assert.equal((await store.list(0,50)).length,8)
})
test('only coarse browser/OS and trusted country are retained',()=>{
 assert.deepEqual(browserSummary(UA),{browser:'Edge',browserMajor:142,os:'Windows',device:'Desktop'})
 const ios=browserSummary('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1')
 assert.equal(ios.os,'iOS/iPadOS');assert.equal(ios.browser,'Safari');assert.equal(ios.device,'Mobile')
 assert.equal(feedbackMetadata({}, {'cf-ipcountry':'INDIA'},{FEEDBACK_TRUST_PROXY:'1',FEEDBACK_COUNTRY_HEADER:'cf-ipcountry'}).country,null)
 assert.equal(feedbackMetadata({}, {'cf-ipcountry':'XX'},{FEEDBACK_TRUST_PROXY:'1',FEEDBACK_COUNTRY_HEADER:'cf-ipcountry'}).country,null)
})
test('Supabase storage sends secret only to configured HTTPS endpoint, supports updates and keeps Render from silently using ephemeral data',async()=>{
 const calls=[]
 const store=supabaseFeedbackStore('https://project.supabase.co','sb_secret_example',async(url,options)=>{
  calls.push({url:String(url),options})
  return new Response(options.method==='POST'?null:JSON.stringify([{id:'one'}]),{status:options.method==='POST'?201:200})
 })
 await store.add({id:'one'})
 assert.deepEqual(await store.list(50,51),[{id:'one'}])
 assert(await store.update('one','planned'))
 assert(await store.remove('one'))
 assert(calls.every(c=>c.url.startsWith('https://project.supabase.co/rest/v1/game_feedback')&&!c.url.includes('sb_secret')&&c.options.headers.apikey==='sb_secret_example'))
 assert.equal(calls[0].options.headers.Authorization,undefined)
 assert.equal(feedbackStoreFromEnv({RENDER:'true'}),null)
 assert.equal(feedbackStoreFromEnv({FEEDBACK_SUPABASE_URL:'https://project.supabase.co'}),null)
 assert.throws(()=>supabaseFeedbackStore('http://project.supabase.co','key'))
})
test('game HTML exposes feedback entry/form; context uses no geolocation or raw identifiers',async()=>{
 const html=await readFile(new URL('../public/play.html',import.meta.url),'utf8')
 for(const id of ['openFeedback','feedbackDialog','feedbackForm','feedbackStatus'])assert.match(html,new RegExp('id="'+id+'"'))
 const doc={querySelector:selector=>selector==='.map.active'?{dataset:{theme:'christmas',layout:'maze'}}:{dataset:{mode:'auto'}},body:{dataset:{feedbackGraphicsTier:'medium',feedbackWebgl2:'true'}}}
 const nav={language:'en-IN',get geolocation(){throw Error('Do not request geolocation')},get userAgent(){throw Error('Do not send raw user agent')}}
 const context=collectFeedbackContext(doc,nav,{innerWidth:800})
 assert.equal(context.theme,'christmas');assert.equal(context.graphicsTier,'medium');assert.equal(context.viewport,'medium');assert.equal(context.webgl2,true)
 assert.equal(Object.keys(context).length,8)
 const sql=await readFile(new URL('../database/feedback.sql',import.meta.url),'utf8')
 assert.match(sql,/enable row level security/);assert.match(sql,/revoke all .* anon, authenticated/)
})
