import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {CHARACTERS,characterId,characterColor,freeVariant} from '../public/characters.mjs'
import {createRoomService} from '../server/rooms.mjs'
import {createGame,walkPlayer,STEP} from '../public/engine.mjs'
import {makeEnemyModel,enemyMaterials,animateEnemyModel} from '../public/enemy-models.mjs'
import {makeNameplate,updateNameplate} from '../public/nameplates.mjs'
import {CharacterPicker} from '../public/character-picker.mjs'
import {Scene} from '../public/scene.mjs'
import * as T from '../public/vendor/three.module.js'

test('four original character designs, each with four validated cosmetic colors',()=>{
 assert.deepEqual(CHARACTERS.map(x=>x.id),['bomber','frost','runner','mimic'])
 assert.equal(characterId('unknown'),'bomber')
 assert.equal(characterId({}),'bomber')
 for(const c of CHARACTERS)assert.equal(new Set(c.colors).size,4)
 assert.equal(characterColor('frost',99),characterColor('frost',0))
 assert.equal(freeVariant('frost',[{characterId:'frost',variant:0},{characterId:'runner',variant:1}]),1)
})

test('same-character room members get unique colors; resume and match start retain them',()=>{
 const rooms=createRoomService({now:()=>10000}),tokens=Array.from({length:4},()=>randomUUID())
 const call=(i,d)=>{const r=rooms.handle({token:tokens[i],...d});assert.equal(r.status,200,JSON.stringify(r.body));return structuredClone(r.body)}
 const host=call(0,{action:'create',characterId:'mimic'})
 const code=host.code
 for(let i=1;i<4;i++)call(i,{action:'join',code,characterId:'mimic',variant:0})
 const selected=call(0,{action:'resume',code,characterId:'runner'})
 assert.deepEqual(selected.players.map(p=>p.variant),[0,1,2,3])
 assert(selected.players.every(p=>p.characterId==='mimic'))
 assert.equal(new Set(selected.players.map(p=>p.skin)).size,4)
 assert(!selected.players.some(p=>'token'in p))
 const first=call(0,{action:'start',code})
 assert.deepEqual(first.game.players.map(p=>[p.characterId,p.variant]),[['mimic',0],['mimic',1],['mimic',2],['mimic',3]])
 assert(first.game.players.every(p=>!p.bot&&!p.enemyType&&!p.enemyState))
})

test('bot color is distinct from a human using that model, and appearance is cosmetic',()=>{
 const humans=[{id:'f',name:'Human Frost',skin:0,characterId:'frost',variant:0,bot:false},
 {id:'r',name:'Human Runner',skin:1,characterId:'runner',variant:0,bot:false}]
 const g=createGame([...humans,{id:'bot',skin:2,bot:true,enemyType:'frost'}],'maze','temple','battle',0)
 assert.equal(g.players[0].name,'Human Frost')
 assert.equal(g.players[2].name,'Frost Bomber')
 assert.equal(g.players[2].variant,1)
 assert.equal(g.players[2].enemyType,'frost')
 g.field.fill(0)
 const distances=[]
 for(const id of CHARACTERS.map(x=>x.id)){
  const a=createGame([{id:'p',name:'Human',skin:0,characterId:id,bot:false}],'maze','temple','battle',0)
  const p=a.players[0];a.field.fill(0);p.x=p.z=3.5
  walkPlayer(a,p,{mx:1,mz:0,yaw:0},STEP)
  distances.push(p.x-3.5)
  assert.equal(p.capacity,1);assert.equal(p.range,2);assert.equal(p.speed,0)
  assert.equal(p.enemyType,undefined);assert.equal(p.enemyState,undefined)
 }
 assert(distances.every(d=>d===distances[0]))
 assert(distances[0]>0)
})

test('enemy-derived variants reuse original silhouettes but have distinct vertex color palettes',()=>{
 const mats=enemyMaterials({ownMaterial:m=>m})
 for(const id of ['frost','runner','mimic']){
  const models=Array.from({length:4},(_,variant)=>makeEnemyModel({enemyType:id,variant,enemyState:'active',yaw:0},mats))
  const geometry=m=>m.userData.body.children[0].geometry
  const original=geometry(models[0])
  for(let i=1;i<4;i++)assert.deepEqual(geometry(models[i]).attributes.position.array,original.attributes.position.array)
  const signatures=new Set(models.map(m=>Buffer.from(geometry(m).attributes.color.array.buffer).toString('base64')))
  assert.equal(signatures.size,4)
  const duplicate=makeEnemyModel({enemyType:id,variant:2},mats)
  assert.equal(geometry(duplicate),geometry(models[2]))
 }
 const humanMimic=makeEnemyModel({enemyType:'mimic',variant:1,yaw:0},mats)
 animateEnemyModel(humanMimic,{yaw:0},.016,true)
 assert(humanMimic.userData.lid.rotation.x>.9)
 Object.values(mats).forEach(m=>m.dispose())
})

test('in-game actor factory uses selected human appearance and equal default colors',()=>{
 const owner=Object.create(Scene.prototype)
 const mats=[]
 for(const name of ['darkM','eye','white'])owner[name]=new T.MeshStandardMaterial()
 owner.skinM=CHARACTERS[0].colors.map(color=>new T.MeshStandardMaterial({color}))
 owner.ownMaterial=m=>{mats.push(m);return m}
 for(const id of ['frost','runner','mimic']){
  const actor=owner.actor({name:'human',characterId:id,variant:1,skin:0,bot:false},false)
  assert(actor.userData.enemyModel);assert.equal(actor.userData.enemyType,id)
  assert.equal(actor.userData.nameplate,undefined)
 }
 const a=owner.actor({characterId:'bomber',variant:0,skin:0},false)
 const b=owner.actor({characterId:'bomber',variant:1,skin:0},false)
 assert.notEqual(a.children[3].material,b.children[3].material)
 for(const m of [...mats,...owner.skinM,owner.darkM,owner.eye,owner.white])m.dispose()
})

test('nameplates use depth testing, fade at distance, and never reveal a disguised bot',()=>{
 const old=Object.getOwnPropertyDescriptor(globalThis,'document')
 const canvas={width:0,height:0,getContext(){return {fillRect(){},fillText(){},measureText(){return {width:110}}}}}
 Object.defineProperty(globalThis,'document',{configurable:true,value:{createElement(){return canvas}}})
 const textures=[],materials=[]
 const owner={ownTexture:t=>{textures.push(t);return t},ownMaterial:m=>{materials.push(m);return m}}
 try{
  const p={name:'Human name',characterId:'mimic',variant:0,bot:false}
  const tag=makeNameplate(owner,p)
  assert(tag.isSprite);assert(tag.material.depthTest);assert(!tag.material.depthWrite)
  assert.equal(tag.position.y,CHARACTERS.at(-1).labelHeight)
  updateNameplate(tag,p,2);assert.equal(tag.material.opacity,1)
  updateNameplate(tag,p,7.5);assert.equal(tag.material.opacity,.5)
  updateNameplate(tag,p,9);assert.equal(tag.visible,false)
  const bot={name:'Gift Mimic',bot:true,enemyType:'mimic',enemyState:'disguised'}
  const botTag=makeNameplate(owner,bot);assert.equal(botTag.visible,false)
  updateNameplate(botTag,bot,1);assert.equal(botTag.visible,false)
  updateNameplate(botTag,{...bot,enemyState:'revealing'},1);assert.equal(botTag.visible,true)
  assert.equal(textures.length,2);assert.equal(materials.length,2)
 }finally{
  if(old)Object.defineProperty(globalThis,'document',old);else delete globalThis.document
  for(const o of [...textures,...materials])o.dispose()
 }
})

test('character picker exposes exactly four accessible options and updates selection',()=>{
 const old=Object.getOwnPropertyDescriptor(globalThis,'document')
 const element=()=>({
  children:[],dataset:{},attributes:{},style:{setProperty(){}},classList:{toggle(){}},
  append(...children){this.children.push(...children)},setAttribute(name,value){this.attributes[name]=value},focus(){this.focused=true}
 })
 const ids=Object.fromEntries(['characterPicker','characterChoices','confirmCharacter','cancelCharacter'].map(id=>[id,element()]))
 Object.defineProperty(globalThis,'document',{configurable:true,value:{getElementById:id=>ids[id],createElement:element}})
 try{
  const selections=[]
  const picker=new CharacterPicker({gameScene:null,selected:'frost',onSelect:id=>selections.push(id)})
  picker.thumbnails=new Map() // DOM-only test; actual preview requires WebGL.
  picker.open('join')
  assert.equal(ids.characterChoices.children.length,4)
  assert.equal(picker.cards.get('frost').button.attributes['aria-pressed'],'true')
  picker.cards.get('mimic').button.onclick()
  assert.equal(picker.selected,'mimic');assert.equal(selections.at(-1),'mimic')
  assert.equal(picker.cards.get('frost').button.attributes['aria-pressed'],'false')
  assert.equal(picker.cards.get('mimic').button.attributes['aria-pressed'],'true')
  assert.equal(ids.confirmCharacter.textContent,'Join room')
  picker.setBusy(true);assert(ids.confirmCharacter.disabled);assert(ids.cancelCharacter.disabled)
  picker.setBusy(false);picker.open('create');assert.equal(ids.confirmCharacter.textContent,'Create room')
 }finally{
  if(old)Object.defineProperty(globalThis,'document',old);else delete globalThis.document
 }
})
