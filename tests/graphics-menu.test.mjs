import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {GraphicsMenu} from '../public/graphics-menu.mjs'
import {GraphicsQuality} from '../public/graphics-quality.mjs'

// Minimal DOM fixture for the picker controller, without a runtime dependency.
class Element {
 constructor(doc){
  this.doc=doc;this.children=[];this.dataset={};this.style={};this.attrs={};this.events={};this.hidden=false
 }
 append(...children){this.children.push(...children)}
 setAttribute(k,v){this.attrs[k]=String(v)}
 getAttribute(k){return this.attrs[k]}
 querySelector(k){return this.queries[k]}
 addEventListener(k,cb){(this.events[k]??=[]).push(cb)}
 fire(k,event={}){for(const cb of this.events[k]??[])cb(event)}
 contains(el){return this===el||this.children.some(child=>child.contains(el))}
 focus(){this.doc.activeElement=this}
 scrollIntoView(){}
 getBoundingClientRect(){return this.rect??{top:400,bottom:445}}
 get scrollHeight(){return 238}
}
function fixture(){
 const doc=new Element();doc.defaultView=new Element(doc);doc.defaultView.innerHeight=800
 doc.createElement=()=>new Element(doc)
 const roots=Array.from({length:2},()=>{
  const root=new Element(doc),trigger=new Element(doc),label=new Element(doc),list=new Element(doc)
  root.queries={'[data-graphics-quality]':trigger,'[role="listbox"]':list};trigger.queries={'[data-quality-value]':label}
  trigger.append(label);root.append(trigger,list);list.hidden=true
  return root
 })
 doc.querySelectorAll=()=>roots
 const q=new GraphicsQuality('auto')
 const picker=new GraphicsMenu(doc,mode=>q.setMode(mode))
 return {doc,picker,q}
}
test('custom quality picker selects the same preset in both views',()=>{
 const {picker,q}=fixture(),[menu,pause]=picker.menus
 menu.trigger.fire('click')
 assert.equal(menu.trigger.getAttribute('aria-expanded'),'true')
 assert.equal(menu.list.hidden,false)
 menu.items[3].fire('click')
 assert.equal(q.mode,'high')
 assert.equal(menu.list.hidden,true)
 assert.equal(menu.trigger.getAttribute('aria-expanded'),'false')
 for(const m of [menu,pause]){
  assert.equal(m.trigger.querySelector('[data-quality-value]').textContent,'High')
  assert.deepEqual(m.items.map(x=>x.getAttribute('aria-selected')),['false','false','false','true'])
 }
})
test('keyboard navigation, Escape, outside click, and opening above when needed',()=>{
 const {picker,doc}=fixture(),[menu]=picker.menus
 menu.trigger.rect={top:690,bottom:735}
 function key(key,target=doc.activeElement){
  const event={key,target,preventDefault(){this.prevented=true},stopPropagation(){this.stopped=true}}
  menu.root.fire('keydown',event);return event
 }
 menu.trigger.focus()
 assert(key('ArrowDown').prevented)
 assert.equal(menu.root.dataset.side,'above')
 assert.equal(doc.activeElement,menu.items[0])
 key('End');assert.equal(doc.activeElement,menu.items[3])
 key('ArrowUp');assert.equal(doc.activeElement,menu.items[2])
 assert(key('Escape').stopped)
 assert.equal(doc.activeElement,menu.trigger)
 assert.equal(menu.list.hidden,true)
 menu.trigger.fire('click')
 doc.fire('pointerdown',{target:new Element(doc)})
 assert.equal(menu.list.hidden,true)
})
test('Christmas is the first and only initially selected card; client reads it from the DOM',async()=>{
 const html=await readFile(new URL('../public/play.html',import.meta.url),'utf8')
 const maps=[...html.matchAll(/<button class="map[^"]*" aria-pressed="(true|false)" data-layout="([^"]+)" data-theme="([^"]+)"/g)]
 assert.deepEqual(maps.map(m=>m.slice(1)),[
  ['true','maze','christmas'],['false','classic','temple'],['false','maze','temple'],['false','maze','neon']
 ])
 assert.equal((html.match(/role="listbox"/g)||[]).length,2)
 const client=await readFile(new URL('../public/client.mjs',import.meta.url),'utf8')
 assert.match(client,/initialMap=document\.querySelector\('\.map\.active'\)/)
 assert.match(client,/layout=initialMap\.dataset\.layout,theme=initialMap\.dataset\.theme/)
})
