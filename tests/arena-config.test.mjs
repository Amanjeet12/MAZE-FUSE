import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {arenaName, roomEntry, normalizeTheme} from '../public/arena-config.mjs'
import {createRoomService} from '../server/rooms.mjs'

test('only creation sends the selected arena; joining sends only room code and personal identity',()=>{
 const selection={code:'TEST12',name:'Player',layout:'maze',theme:'christmas',characterId:'runner'}
 assert.deepEqual(roomEntry({action:'create',...selection}),{
  action:'create',name:'Player',characterId:'runner',layout:'maze',theme:'christmas'
 })
 assert.deepEqual(roomEntry({action:'join',...selection}),{
  action:'join',name:'Player',characterId:'runner',code:'TEST12'
 })
 assert.equal(arenaName('classic','temple'),'Classic ruins')
 assert.equal(arenaName('maze','temple'),'Labyrinth')
 assert.equal(arenaName('maze','neon'),'Neon maze')
 assert.equal(arenaName('maze','christmas'),'Christmas maze')
 assert.equal(normalizeTheme('unknown'),'temple')
})
test('server arena settings persist in lobby, after host departure, during rounds, and on resume',()=>{
 let now=100000
 const service=createRoomService({now:()=>now}),a=randomUUID(),b=randomUUID(),c=randomUUID()
 const call=(token,action,values={})=>{
  const result=service.handle({token,action,...values})
  assert.equal(result.status,200)
  return result.body
 }
 const host=call(a,'create',{layout:'maze',theme:'christmas'})
 const code=host.code
 const guest=call(b,'join',{code,layout:'classic',theme:'neon',characterId:'runner'})
 assert.equal(guest.theme,'christmas')
 assert.equal(guest.layout,'maze')
 call(c,'join',{code,layout:'classic',theme:'temple'})
 call(a,'leave',{code})
 const round=call(b,'start',{code,layout:'classic',theme:'neon'})
 assert.equal(round.game.theme,'christmas')
 assert.equal(round.game.layout,'maze')
 assert.equal(round.game.mode,'battle')
 now+=50
 const restored=call(c,'resume',{code,layout:'classic',theme:'temple'})
 assert.equal(restored.game.theme,'christmas')
 assert.deepEqual(restored.game.field,round.game.field)
})
test('invalid arena values fall back to the existing default map',()=>{
 const service=createRoomService()
 const result=service.handle({action:'create',token:randomUUID(),layout:'bad',theme:'unknown'})
 assert.equal(result.status,200)
 assert.equal(result.body.layout,'classic')
 assert.equal(result.body.theme,'temple')
})
