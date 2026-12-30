import {mkdir,readFile,writeFile,rename} from 'node:fs/promises'
import path from 'node:path'
import {randomUUID} from 'node:crypto'

// Local development or a single instance with an explicitly persistent disk.
export function fileFeedbackStore(filename){
 let queue=Promise.resolve()
 const run=fn=>{
  const pending=queue.then(fn)
  queue=pending.catch(()=>{})
  return pending
 }
 async function read(){
  try{return JSON.parse(await readFile(filename,'utf8'))}
  catch(error){if(error.code==='ENOENT')return [];throw error}
 }
 async function save(records){
  await mkdir(path.dirname(filename),{recursive:true,mode:0o700})
  const temp=filename+'.'+randomUUID()+'.tmp'
  await writeFile(temp,JSON.stringify(records),{mode:0o600})
  await rename(temp,filename)
 }
 return {
  add:record=>run(async()=>{
   const records=await read()
   if(records.length>=2000)throw new Error('Local inbox is full')
   records.unshift(record);await save(records)
  }),
  list:(offset,limit)=>run(async()=>(await read()).slice(offset,offset+limit)),
  update:(id,status)=>run(async()=>{
   const records=await read(),item=records.find(r=>r.id===id)
   if(!item)return false
   item.status=status;await save(records);return true
  }),
  remove:id=>run(async()=>{
   const records=await read(),next=records.filter(r=>r.id!==id)
   if(next.length===records.length)return false
   await save(next);return true
  })
 }
}

// PostgREST uses the server-only key. Nothing is exposed to the game client.
export function supabaseFeedbackStore(base,key,fetcher=fetch){
 const url=new URL('/rest/v1/game_feedback',base)
 if(url.protocol!=='https:')throw new Error('Feedback database must use HTTPS')
 const headers={apikey:key,'Content-Type':'application/json'}
 // New secret keys use apikey only. Legacy service-role JWTs also need Bearer.
 if(!key.startsWith('sb_secret_'))headers.Authorization='Bearer '+key
 async function request(method,params={},body,returnRows=false){
  const endpoint=new URL(url)
  for(const [k,v] of Object.entries(params))endpoint.searchParams.set(k,String(v))
  const res=await fetcher(endpoint,{method,headers:{...headers,Prefer:returnRows?'return=representation':'return=minimal'},
   body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(8000)})
  if(!res.ok)throw new Error('Feedback database request failed')
  return returnRows?await res.json():undefined
 }
 return {
  add:record=>request('POST',{},record),
  list:(offset,limit)=>request('GET',{select:'*',order:'created_at.desc,id.desc',offset,limit},undefined,true),
  update:async(id,status)=>(await request('PATCH',{id:'eq.'+id},{status},true)).length>0,
  remove:async id=>(await request('DELETE',{id:'eq.'+id},undefined,true)).length>0
 }
}

export function feedbackStoreFromEnv(env=process.env){
 if(env.FEEDBACK_SUPABASE_URL&&env.FEEDBACK_SUPABASE_KEY){
  try{return supabaseFeedbackStore(env.FEEDBACK_SUPABASE_URL,env.FEEDBACK_SUPABASE_KEY)}catch{return null}
 }
 if(env.FEEDBACK_SUPABASE_URL||env.FEEDBACK_SUPABASE_KEY)return null
 // Don't silently lose production feedback on ephemeral Render storage.
 if(env.RENDER&&!env.FEEDBACK_FILE)return null
 return fileFeedbackStore(path.resolve(env.FEEDBACK_FILE||'data/feedback.json'))
}
