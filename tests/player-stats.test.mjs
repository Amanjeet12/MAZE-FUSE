import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdtemp,readFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {PlayerStats} from '../public/player-stats.mjs'
import {createApp} from '../server/index.mjs'
import {filePlayerStatsStore,supabasePlayerStatsStore,playerStatsStoreFromEnv} from '../server/player-stats-store.mjs'
import {validateRound} from '../server/player-stats.mjs'

const info={nickname:'Explorer',layout:'maze',theme:'christmas',game_mode:'battle',online:true}
const key='a'.repeat(40),auth={Authorization:'Bearer '+key}
test('guest ID persists, only actual play sends stats, pause time is excluded and opt-out stops tracking',()=>{
 let now=0,timer=null
 const values=new Map(),storage={getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)},sent=[]
 const options={storage,send:x=>sent.push(x),uuid:randomUUID,now:()=>now,interval:fn=>{timer=fn;return 1},clear:()=>{timer=null}}
 const p=new PlayerStats(options)
 p.prepare(info);assert.equal(sent.length,0);assert.equal(values.size,0)
 p.activity(true);assert.equal(sent.length,1);assert.equal(sent[0].status,'active')
 const first=sent[0];assert.equal(first.active_seconds,0)
 now=45000;timer();assert.equal(sent[1].active_seconds,45)
 now=60000;p.activity(false);assert.equal(sent[2].active_seconds,60)
 now+=400000;p.activity(true);assert.equal(sent[3].active_seconds,60)
 now+=23000;p.finish('win',{frags:2,broken:3});assert.equal(sent.at(-1).active_seconds,83)
 assert.equal(sent.at(-1).outcome,'win');assert.equal(sent.at(-1).knockouts,2);assert.equal(timer,null)
 const again=new PlayerStats(options);again.prepare({...info,nickname:'Renamed'});again.activity(true)
 assert.equal(sent.at(-1).guest_id,first.guest_id);assert.notEqual(sent.at(-1).id,first.id)
 const count=sent.length;again.setEnabled(false);again.prepare(info);again.activity(true)
 assert.equal(sent.length,count);assert.equal(values.has('maze-fuse-stats-guest'),false)
 assert.equal(new PlayerStats(options).enabled,false)
})
test('a prepared round that never starts does not create a guest or record',()=>{
 const data=[],p=new PlayerStats({send:x=>data.push(x),uuid:randomUUID})
 p.prepare(info);p.activity(false);p.finish('quit')
 assert.deepEqual(data,[])
})
function round(overrides={}){
 return {id:randomUUID(),guest_id:randomUUID(),...info,seq:1,active_seconds:0,status:'active',outcome:null,knockouts:0,crates:0,...overrides}
}
async function fixture(t){
 const dir=await mkdtemp(path.join(tmpdir(),'maze-player-stats-')),file=path.join(dir,'rounds.json')
 let now=Date.now(),store=filePlayerStatsStore(file,{now:()=>now})
 const app=createApp({playerStatsOptions:{env:{FEEDBACK_ADMIN_TOKEN:key},store}})
 await new Promise(resolve=>app.listen(0,'127.0.0.1',resolve))
 t.after(async()=>{await new Promise(resolve=>app.io.close(resolve));await rm(dir,{recursive:true,force:true})})
 const base='http://127.0.0.1:'+app.address().port
 const req=async(url,options={})=>{const response=await fetch(base+url,options);return {status:response.status,data:await response.json()}}
 const post=(data,headers={})=>req('/api/player-stats',{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(data)})
 return {base,req,post,file,store,setNow:value=>{now=value},advance:ms=>{now+=ms}}
}
test('admin is protected; duplicate and late events never inflate rounds or playtime; active count expires',async t=>{
 const {post,req,file,store,advance,base}=await fixture(t)
 assert.equal((await req('/api/player-stats/admin')).status,401)
 assert.equal((await req('/api/player-stats')).status,405)
 const first=round(),second=round({guest_id:first.guest_id,online:false})
 assert.equal((await post({...first,ip:'203.0.113.20',longitude:9,latitude:20,fingerprint:'secret-device'})).status,200)
 advance(45000);await post({...first,seq:2,active_seconds:45})
 advance(20000);await post({...first,seq:3,active_seconds:65,status:'ended',outcome:'win',knockouts:2,crates:3})
 await post({...first,seq:2,active_seconds:2})
 await post({...first,seq:4,active_seconds:300})
 await post({...first,seq:5,guest_id:randomUUID(),active_seconds:500})
 await post(second)
 const third=round({theme:'neon'});await post(third)
 let stats=(await req('/api/player-stats/admin',{headers:auth})).data
 assert.equal(stats.summary.players,2);assert.equal(stats.summary.rounds,3);assert.equal(stats.summary.completed,1)
 assert.equal(stats.summary.active,2);assert.equal(stats.summary.active_seconds,65);assert.equal(stats.summary.repeat,1)
 assert.equal(stats.summary.solo,1);assert.equal(stats.summary.multiplayer,2)
 assert.equal(stats.maps['Christmas maze'],2);assert.equal(stats.maps['Neon maze'],1)
 const guest=stats.items.find(p=>p.guest_id===first.guest_id)
 assert.equal(guest.wins,1);assert.equal(guest.knockouts,2);assert.equal(guest.crates,3)
 const raw=await readFile(file,'utf8')
 assert(!raw.includes('203.0.113.20'));assert(!raw.includes('longitude'));assert(!raw.includes('fingerprint'))
 advance(91000);stats=await store.list(0,50);assert.equal(stats.summary.active,0)
 assert.equal((await filePlayerStatsStore(file).list(0,50)).summary.rounds,3)
 const html=await fetch(base+'/player-stats.html');assert.equal(html.status,200);assert.match(html.headers.get('content-security-policy'),/frame-ancestors 'none'/);assert.equal(html.headers.get('cache-control'),'no-store')
})
test('malformed or cross-origin stats are rejected and no extra identifiers are accepted',async t=>{
 const {post,store}=await fixture(t)
 assert.equal((await post({...round(),active_seconds:99999})).status,400)
 assert.equal((await post({...round(),outcome:'win'})).status,400)
 assert.equal((await post(round(),{Origin:'https://other.example'})).status,403)
 assert.equal((await post({...round(),nickname:'x'.repeat(5000)})).status,413)
 assert.equal((await store.list(0,50)).summary.players,0)
 const v=validateRound({...round(),ip:'203.0.113.20',country:'IN',browser:'Chrome',sessionToken:'abc'})
 for(const name of ['ip','country','browser','sessionToken'])assert(!(name in v))
})
test('remote stats adapter uses existing server-side Supabase credentials and RPC endpoints',async()=>{
 const requests=[]
 const store=supabasePlayerStatsStore('https://test.supabase.co','sb_secret_placeholder',async(url,opts)=>{
  requests.push({url:String(url),opts})
  return new Response(JSON.stringify(requests.length===1?true:{summary:{players:0},maps:{},items:[],hasMore:false}),{status:200})
 })
 await store.record(round())
 const data=await store.list(0,50);assert.equal(data.summary.players,0)
 assert.match(requests[0].url,/\/rest\/v1\/rpc\/record_maze_player_round$/)
 assert.match(requests[1].url,/\/rest\/v1\/rpc\/maze_player_stats_admin$/)
 assert.equal(requests[0].opts.headers.apikey,'sb_secret_placeholder')
 assert.equal(requests[0].opts.headers.Authorization,undefined)
 assert.equal(playerStatsStoreFromEnv({RENDER:'true'}),null)
})
test('new migration is additive and stats UI is private, while main screen only offers a collection preference',async()=>{
 const sql=await readFile(new URL('../database/player-stats.sql',import.meta.url),'utf8')
 assert.match(sql,/enable row level security/)
 assert.match(sql,/revoke all on public.game_player_rounds from public, anon, authenticated/)
 assert.match(sql,/revoke all on function public.maze_player_stats_admin/)
 assert(!sql.includes('DROP TABLE'));assert.match(sql,/existing.seq<excluded.seq/)
 const html=await readFile(new URL('../public/play.html',import.meta.url),'utf8');assert.match(html,/id="playerStatsChoice"/);assert(!html.includes('/player-stats.html'))
})
