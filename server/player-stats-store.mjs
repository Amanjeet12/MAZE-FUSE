import {mkdir,readFile,writeFile,rename} from 'node:fs/promises'
import {randomUUID} from 'node:crypto'
import path from 'node:path'

const recent=(row,now)=>row.status==='active'&&now-Date.parse(row.updated_at)<=90000
const mapName=row=>row.theme==='christmas'?'Christmas maze':row.theme==='neon'?'Neon maze':row.layout==='classic'?'Classic ruins':'Labyrinth'
export function summarizeRounds(rows,offset=0,limit=50,now=Date.now()){
 const players=new Map(),maps={}
 const summary={players:0,active:0,rounds:rows.length,completed:0,active_seconds:0,repeat:0,solo:0,multiplayer:0}
 for(const r of rows){
  summary.completed+=Number(['win','loss','draw'].includes(r.outcome))
  summary.active_seconds+=r.active_seconds
  summary[r.online?'multiplayer':'solo']++
  const map=mapName(r);maps[map]=(maps[map]||0)+1
  let p=players.get(r.guest_id)
  if(!p){p={guest_id:r.guest_id,nickname:r.nickname,first_played:r.started_at,last_seen:r.updated_at,last_map:map,rounds:0,completed:0,active_seconds:0,wins:0,losses:0,draws:0,solo:0,multiplayer:0,knockouts:0,crates:0,active:false};players.set(r.guest_id,p)}
  p.first_played=p.first_played<r.started_at?p.first_played:r.started_at
  if(r.updated_at>=p.last_seen){p.last_seen=r.updated_at;p.nickname=r.nickname;p.last_map=map}
  p.rounds++;p.completed+=Number(['win','loss','draw'].includes(r.outcome));p.active_seconds+=r.active_seconds
  p.wins+=Number(r.outcome==='win');p.losses+=Number(r.outcome==='loss');p.draws+=Number(r.outcome==='draw')
  p[r.online?'multiplayer':'solo']++;p.knockouts+=r.knockouts;p.crates+=r.crates;p.active||=recent(r,now)
 }
 const items=[...players.values()].sort((a,b)=>b.last_seen.localeCompare(a.last_seen)||a.guest_id.localeCompare(b.guest_id))
 summary.players=items.length;summary.active=items.filter(p=>p.active).length;summary.repeat=items.filter(p=>p.rounds>1).length
 return {summary,maps,items:items.slice(offset,offset+limit),hasMore:items.length>offset+limit}
}
export function filePlayerStatsStore(filename,{now=Date.now}={}){
 let queue=Promise.resolve()
 const run=fn=>{const next=queue.then(fn);queue=next.catch(()=>{});return next}
 async function read(){try{return JSON.parse(await readFile(filename,'utf8'))}catch(e){if(e.code==='ENOENT')return [];throw e}}
 async function save(rows){
  await mkdir(path.dirname(filename),{recursive:true,mode:0o700})
  const temp=filename+'.'+randomUUID()+'.tmp'
  await writeFile(temp,JSON.stringify(rows),{mode:0o600});await rename(temp,filename)
 }
 return {
  record:record=>run(async()=>{
   const rows=await read(),stamp=new Date(now()).toISOString(),r=rows.find(x=>x.id===record.id)
   if(r){
    if(r.guest_id!==record.guest_id||r.status==='ended'||record.seq<=r.seq)return
    Object.assign(r,{seq:record.seq,status:record.status,outcome:record.outcome,active_seconds:Math.max(r.active_seconds,record.active_seconds),knockouts:Math.max(r.knockouts,record.knockouts),crates:Math.max(r.crates,record.crates),updated_at:stamp})
   }else{
    if(rows.length>=10000)throw new Error('Local stats store full')
    rows.push({...record,started_at:stamp,updated_at:stamp})
   }
   await save(rows)
  }),
  list:(offset,limit)=>run(async()=>summarizeRounds(await read(),offset,limit,now()))
 }
}
export function supabasePlayerStatsStore(base,key,fetcher=fetch){
 const url=new URL('/rest/v1/rpc/',base);if(url.protocol!=='https:')throw new Error('HTTPS required')
 const headers={apikey:key,'Content-Type':'application/json'}
 if(!key.startsWith('sb_secret_'))headers.Authorization='Bearer '+key
 async function rpc(name,body){
  const res=await fetcher(new URL(name,url),{method:'POST',headers,body:JSON.stringify(body),signal:AbortSignal.timeout(8000)})
  if(!res.ok)throw new Error('Stats database request failed')
  return res.json()
 }
 return {record:record=>rpc('record_maze_player_round',{p_round:record}),list:(offset,limit)=>rpc('maze_player_stats_admin',{p_offset:offset,p_limit:limit})}
}
export function playerStatsStoreFromEnv(env=process.env){
 if(env.FEEDBACK_SUPABASE_URL&&env.FEEDBACK_SUPABASE_KEY){
  try{return supabasePlayerStatsStore(env.FEEDBACK_SUPABASE_URL,env.FEEDBACK_SUPABASE_KEY)}catch{return null}
 }
 if(env.FEEDBACK_SUPABASE_URL||env.FEEDBACK_SUPABASE_KEY||env.RENDER&&!env.PLAYER_STATS_FILE)return null
 return filePlayerStatsStore(path.resolve(env.PLAYER_STATS_FILE||'data/player-stats.json'))
}
