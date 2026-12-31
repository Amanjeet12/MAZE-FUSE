import {createHash,timingSafeEqual} from 'node:crypto'
import {playerStatsStoreFromEnv} from './player-stats-store.mjs'

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const oneOf=(value,values)=>values.includes(value)
const bounded=(v,min,max)=>Number.isInteger(v)&&v>=min&&v<=max
export function validateRound(x){
 if(!x||typeof x!=='object'||Array.isArray(x)||typeof x.id!=='string'||typeof x.guest_id!=='string'||!UUID.test(x.id)||!UUID.test(x.guest_id))return null
 if(!oneOf(x.layout,['classic','maze'])||!oneOf(x.theme,['temple','neon','christmas'])||!oneOf(x.game_mode,['battle','escape'])||typeof x.online!=='boolean')return null
 if(!bounded(x.seq,1,100000)||!bounded(x.active_seconds,0,600)||!oneOf(x.status,['active','paused','ended'])||
  (x.status==='ended'?!oneOf(x.outcome,['win','loss','draw','quit']):x.outcome!==null))return null
 if(!bounded(x.knockouts,0,100)||!bounded(x.crates,0,500))return null
 // Strict allowlist: no IP, location, browser fingerprint, room code or token.
 return {id:x.id.toLowerCase(),guest_id:x.guest_id.toLowerCase(),nickname:typeof x.nickname==='string'?(x.nickname.trim().slice(0,14)||'Explorer'):'Explorer',
  layout:x.layout,theme:x.theme,game_mode:x.game_mode,online:x.online,seq:x.seq,active_seconds:x.active_seconds,status:x.status,outcome:x.outcome,knockouts:x.knockouts,crates:x.crates}
}
function sameOrigin(req,env){
 if(req.headers['sec-fetch-site']==='cross-site')return false
 if(!req.headers.origin)return true
 try{
  const o=new URL(req.headers.origin)
  return env.FEEDBACK_PUBLIC_ORIGIN?o.origin===new URL(env.FEEDBACK_PUBLIC_ORIGIN).origin:o.host===req.headers.host
 }catch{return false}
}
function authorized(req,key){
 if(typeof key!=='string'||key.length<32)return false
 const hash=x=>createHash('sha256').update(x).digest()
 return timingSafeEqual(hash(String(req.headers.authorization||'')),hash('Bearer '+key))
}
async function readJson(req){
 if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))throw Object.assign(new Error('Expected JSON'),{status:415})
 if(Number(req.headers['content-length'])>4096){req.resume();throw Object.assign(new Error('Request too large'),{status:413})}
 let n=0;const chunks=[]
 for await(const chunk of req.iterator({destroyOnReturn:false})){n+=chunk.length;if(n>4096)break;chunks.push(chunk)}
 if(n>4096){req.resume();throw Object.assign(new Error('Request too large'),{status:413})}
 try{return JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch{throw Object.assign(new Error('Invalid JSON'),{status:400})}
}
// No network addresses used for player analytics. Global + guest-ID budgets.
function budget(max,perGuest=null){
 let until=0,count=0;const guests=new Map()
 return (guest='')=>{
  const now=Date.now()
  if(now>=until){until=now+60000;count=0;guests.clear()}
  const n=guests.get(guest)||0
  if(count>=max||(perGuest!==null&&n>=perGuest))return false
  count++;if(perGuest!==null)guests.set(guest,n+1);return true
 }
}
export function createPlayerStatsHandler({env=process.env,store=playerStatsStoreFromEnv(env)}={}){
 const traffic=budget(1200),guestTraffic=budget(1200,60),login=budget(60)
 return async function handler(req,res,url,json){
  if(url.pathname!=='/api/player-stats'&&url.pathname!=='/api/player-stats/admin')return false
  const reply=(status,body)=>{json(res,status,body);return true}
  try{
   if(!sameOrigin(req,env))return reply(403,{error:'Request not allowed'})
   if(url.pathname==='/api/player-stats'){
    if(req.method!=='POST')return reply(405,{error:'Method not allowed'})
    if(!store)return reply(503,{error:'Analytics unavailable'})
    if(!traffic())return reply(429,{error:'Analytics busy'})
    const data=validateRound(await readJson(req))
    if(!data)return reply(400,{error:'Invalid player stats'})
    if(!guestTraffic(data.guest_id))return reply(429,{error:'Analytics busy'})
    await store.record(data)
    return reply(200,{ok:true})
   }
   if(req.method!=='GET')return reply(405,{error:'Method not allowed'})
   if(!env.FEEDBACK_ADMIN_TOKEN||env.FEEDBACK_ADMIN_TOKEN.length<32)return reply(503,{error:'Admin key not configured'})
   if(!authorized(req,env.FEEDBACK_ADMIN_TOKEN))return reply(login()?401:429,{error:'Invalid admin key or too many attempts'})
   if(!store)return reply(503,{error:'Analytics storage not configured'})
   const offset=Math.min(100000,Math.max(0,Math.floor(Number(url.searchParams.get('offset'))||0)))
   return reply(200,await store.list(offset,50))
  }catch(e){return reply(e.status||503,{error:e.status?e.message:'Player stats storage is unavailable. Run the analytics SQL and check the server configuration.'})}
 }
}
