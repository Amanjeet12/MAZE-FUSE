import {randomBytes,randomUUID,createHmac,timingSafeEqual,createHash} from 'node:crypto'
import {isIP} from 'node:net'
import {feedbackStoreFromEnv} from './feedback-store.mjs'

const CATEGORIES=new Set(['feature','bug','performance','maps','other'])
const STATUSES=new Set(['new','reviewed','planned'])
const QUALITY=new Set(['auto','low','medium','high'])
const TIERS=new Set(['low','medium','high'])
const THEMES=new Set(['christmas','temple','neon'])
const LAYOUTS=new Set(['classic','maze'])
const clean=(v,max)=>typeof v==='string'?v.trim().slice(0,max):''
const pick=(set,x)=>set.has(x)?x:null
const safeCode=(v,re,max)=>{const s=typeof v==='string'?v.trim():'';return s.length<=max&&re.test(s)?s:null}
const idPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Parse only coarse categories and the major browser version, not the raw UA.
export function browserSummary(ua){
 const s=clean(ua,600)
 const matches=[['Edge',/Edg(?:A|iOS)?\/(\d+)/],['Opera',/(?:OPR|OPiOS)\/(\d+)/],['Samsung Internet',/SamsungBrowser\/(\d+)/],['Chrome',/(?:Chrome|CriOS)\/(\d+)/],['Firefox',/(?:Firefox|FxiOS)\/(\d+)/],['Safari',/Version\/(\d+).*Safari/]]
 let browser='Unknown',browserMajor=null
 for(const [name,re] of matches){const m=s.match(re);if(m){browser=name;browserMajor=Number(m[1]);break}}
 const os=/Android/i.test(s)?'Android':/iPhone|iPad|iPod/i.test(s)?'iOS/iPadOS':/Windows/i.test(s)?'Windows':/CrOS/i.test(s)?'ChromeOS':/Macintosh|Mac OS X/i.test(s)?'macOS':/Linux/i.test(s)?'Linux':'Unknown'
 const device=/iPad|Tablet/i.test(s)||(/Android/i.test(s)&&!/Mobile/i.test(s))?'Tablet':/Mobile|iPhone|iPod/i.test(s)?'Mobile':os==='Unknown'?'Unknown':'Desktop'
 return {browser,browserMajor,os,device}
}
export function feedbackMetadata(input,headers,env){
 const x=input&&typeof input==='object'?input:{}
 const countryHeader=clean(env.FEEDBACK_COUNTRY_HEADER,64).toLowerCase()
 const country=env.FEEDBACK_TRUST_PROXY==='1'&&countryHeader
  ?safeCode(headers[countryHeader],/^[A-Z]{2}$/,2):null
 return {
  ...browserSummary(headers['user-agent']),
  country:country==='XX'||country==='T1'?null:country,
  timezone:safeCode(x.timezone,/^[A-Za-z0-9_+./-]{1,80}$/,80),
  language:safeCode(x.language,/^[A-Za-z0-9-]{2,24}$/,24),
  viewport:pick(new Set(['small','medium','large']),x.viewport),
  map:pick(THEMES,x.theme),
  layout:pick(LAYOUTS,x.layout),
  graphicsMode:pick(QUALITY,x.graphicsMode),
  graphicsTier:pick(TIERS,x.graphicsTier),
  webgl2:typeof x.webgl2==='boolean'?x.webgl2:null,
  clientVersion:'feedback-v1',
  build:safeCode(env.FEEDBACK_GAME_VERSION||env.RENDER_GIT_COMMIT?.slice(0,8),/^[A-Za-z0-9._-]{1,32}$/,32),
 }
}

async function readJson(req){
 if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))throw Object.assign(new Error('Expected JSON'),{status:415})
 let size=0;const chunks=[]
 if(Number(req.headers['content-length'])>8192){req.resume();throw Object.assign(new Error('Request too large'),{status:413})}
 for await(const chunk of req.iterator({destroyOnReturn:false})){
  size+=chunk.length
  if(size>8192)break
  chunks.push(chunk)
 }
 if(size>8192){req.resume();throw Object.assign(new Error('Request too large'),{status:413})}
 try{return JSON.parse(Buffer.concat(chunks).toString('utf8'))}
 catch{throw Object.assign(new Error('Invalid JSON'),{status:400})}
}
function sameOrigin(req,env){
 // Browsers set these for fetch; direct CLI clients may omit them.
 if(req.headers['sec-fetch-site']==='cross-site')return false
 const origin=req.headers.origin
 if(!origin)return true
 try{
  const o=new URL(origin)
  const expected=env.FEEDBACK_PUBLIC_ORIGIN
  return expected?o.origin===new URL(expected).origin:o.host===req.headers.host
 }catch{return false}
}
function authorized(req,secret){
 if(!secret||secret.length<32)return false
 const value=typeof req.headers.authorization==='string'?req.headers.authorization:''
 const hash=x=>createHash('sha256').update(x).digest()
 return timingSafeEqual(hash(value),hash('Bearer '+secret))
}
// Short-lived HMAC buckets in RAM only; raw IP never enters a feedback record.
function limiter(windowMs,limit,globalLimit){
 const salt=randomBytes(32),buckets=new Map()
 let global={n:0,until:0}
 return (ip,now=Date.now())=>{
  for(const [k,v] of buckets)if(v.until<=now)buckets.delete(k)
  if(global.until<=now)global={n:0,until:now+windowMs}
  const key=createHmac('sha256',salt).update(ip||'unknown').digest('hex')
  const entry=buckets.get(key)||{n:0,until:now+windowMs}
  if(entry.n>=limit||global.n>=globalLimit)return false
  entry.n++;global.n++;buckets.set(key,entry);return true
 }
}
function sourceAddress(req,env){
 // Enable only with a trusted proxy that replaces/appends a verified address.
 if(env.FEEDBACK_TRUST_PROXY==='1'){
  const last=String(req.headers['x-forwarded-for']||'').split(',').at(-1).trim()
  if(isIP(last))return last
 }
 return req.socket.remoteAddress||'unknown'
}

export function createFeedbackHandler({env=process.env,store=feedbackStoreFromEnv(env)}={}){
 const submitLimit=limiter(10*60*1000,12,300)
 const loginLimit=limiter(5*60*1000,15,100)
 return async function feedback(req,res,url,json){
  if(url.pathname!=='/api/feedback'&&!url.pathname.startsWith('/api/feedback/admin'))return false
  const respond=(status,body)=>{json(res,status,body);return true}
  const isPublic=url.pathname==='/api/feedback'
  try{
   if(!sameOrigin(req,env))return respond(403,{error:'Request not allowed'})
   if(isPublic){
    if(req.method!=='POST')return respond(405,{error:'Method not allowed'})
    if(!store)return respond(503,{error:'Feedback is temporarily unavailable.'})
    if(!submitLimit(sourceAddress(req,env)))return respond(429,{error:'Too many submissions. Please try again later.'})
    const data=await readJson(req)
    if(!data||typeof data!=='object'||Array.isArray(data))return respond(400,{error:'Invalid feedback'})
    const message=typeof data.message==='string'?data.message.trim():''
    if(!CATEGORIES.has(data.category)||message.length<10||message.length>1500)return respond(400,{error:'Choose a category and enter 10–1500 characters.'})
    // Honeypot field is not visible or focusable to players.
    if(data.website)return respond(400,{error:'Invalid feedback'})
    const record={id:randomUUID(),created_at:new Date().toISOString(),status:'new',category:data.category,message,
     nickname:clean(data.nickname,14)||null,metadata:feedbackMetadata(data.metadata,req.headers,env)}
    await store.add(record)
    return respond(201,{ok:true})
   }
   const secret=env.FEEDBACK_ADMIN_TOKEN
   if(!secret||secret.length<32)return respond(503,{error:'Inbox not configured.'})
   if(!authorized(req,secret)){
    if(!loginLimit(sourceAddress(req,env)))return respond(429,{error:'Too many attempts. Try again later.'})
    return respond(401,{error:'Invalid inbox access key.'})
   }
   if(!store)return respond(503,{error:'Feedback storage not configured.'})
   if(url.pathname==='/api/feedback/admin'&&req.method==='GET'){
    const offset=Math.max(0,Math.min(100000,Math.floor(Number(url.searchParams.get('offset'))||0)))
    const records=await store.list(offset,51)
    return respond(200,{items:records.slice(0,50),hasMore:records.length>50})
   }
   const id=url.pathname.slice('/api/feedback/admin/'.length)
   if(!idPattern.test(id))return respond(404,{error:'Not found'})
   if(req.method==='PATCH'){
    const data=await readJson(req)
    if(!STATUSES.has(data?.status))return respond(400,{error:'Invalid status'})
    return await store.update(id,data.status)?respond(200,{ok:true}):respond(404,{error:'Feedback not found'})
   }
   if(req.method==='DELETE'){
    return await store.remove(id)?respond(200,{ok:true}):respond(404,{error:'Feedback not found'})
   }
   return respond(405,{error:'Method not allowed'})
  }catch(error){
   if(error.status)return respond(error.status,{error:error.message})
   // Never log submitted messages, raw IPs, database keys or fetch bodies.
   return respond(503,{error:'Feedback storage is unavailable. Please try again later.'})
  }
 }
}
