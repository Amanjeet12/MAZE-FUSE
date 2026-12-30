import {validQuality} from './graphics-quality.mjs'

const options=[
 {value:'auto',label:'Auto (recommended)',detail:'Adjusts to your device'},
 {value:'low',label:'Low',detail:'Prioritize smooth FPS'},
 {value:'medium',label:'Medium',detail:'Balanced visuals'},
 {value:'high',label:'High',detail:'Sharper graphics'}
]

// Two presenters, one existing GraphicsQuality setting. No per-frame listeners.
export class GraphicsMenu {
 constructor(doc,onChange){
  this.doc=doc;this.win=doc.defaultView;this.onChange=onChange;this.mode='auto';this.active=null
  this.menus=[...doc.querySelectorAll('[data-graphics-menu]')].map(root=>{
   const trigger=root.querySelector('[data-graphics-quality]'),list=root.querySelector('[role="listbox"]')
   const items=options.map(({value,label,detail})=>{
    const item=doc.createElement('button')
    item.type='button';item.className='graphics-option';item.dataset.value=value;item.tabIndex=-1
    item.setAttribute('role','option')
    const text=doc.createElement('span');text.className='graphics-option-text'
    const name=doc.createElement('strong');name.textContent=label
    const hint=doc.createElement('span');hint.textContent=detail
    const check=doc.createElement('span');check.className='quality-check';check.textContent='✓';check.setAttribute('aria-hidden','true')
    text.append(name,hint);item.append(text,check);list.append(item)
    item.addEventListener('click',()=>{this.setMode(value);this.close(true);this.onChange(value)})
    return item
   })
   const menu={root,trigger,list,items}
   trigger.addEventListener('click',()=>this.active===menu?this.close(true):this.open(menu))
   root.addEventListener('keydown',e=>this.keydown(e,menu))
   root.addEventListener('focusout',e=>{if(this.active===menu&&!root.contains(e.relatedTarget))this.close()})
   return menu
  })
  doc.addEventListener('pointerdown',e=>{if(this.active&&!this.active.root.contains(e.target))this.close()})
  this.win.addEventListener('resize',()=>{if(this.active)this.position(this.active)})
  doc.addEventListener('scroll',e=>{if(this.active&&!this.active.root.contains(e.target))this.position(this.active)},true)
  this.setMode(this.mode)
 }
 setMode(mode){
  if(!validQuality(mode))return
  this.mode=mode
  const selected=options.find(o=>o.value===mode)
  for(const {trigger,items} of this.menus){
   trigger.dataset.mode=mode
   trigger.querySelector('[data-quality-value]').textContent=selected.label
   for(const item of items)item.setAttribute('aria-selected',String(item.dataset.value===mode))
  }
 }
 position(menu){
  const rect=menu.trigger.getBoundingClientRect(),height=this.win.innerHeight
  const below=Math.max(0,height-rect.bottom-14),above=Math.max(0,rect.top-14)
  const side=below>=menu.list.scrollHeight||below>=above?'below':'above'
  menu.root.dataset.side=side
  menu.list.style.maxHeight=Math.max(44,side==='below'?below:above)+'px'
 }
 open(menu,edge=null){
  this.close()
  this.active=menu;menu.root.dataset.open='true';menu.trigger.setAttribute('aria-expanded','true')
  menu.list.hidden=false;this.position(menu)
  const chosen=edge==='first'?menu.items[0]:edge==='last'?menu.items.at(-1):menu.items.find(i=>i.dataset.value===this.mode)
  chosen.focus({preventScroll:true});chosen.scrollIntoView({block:'nearest'})
 }
 close(focus=false){
  const menu=this.active;if(!menu)return
  this.active=null;delete menu.root.dataset.open;menu.trigger.setAttribute('aria-expanded','false');menu.list.hidden=true
  if(focus)menu.trigger.focus({preventScroll:true})
 }
 keydown(e,menu){
  if(this.active!==menu){
   if(e.target===menu.trigger&&['ArrowDown','ArrowUp','Home','End'].includes(e.key)){
    e.preventDefault();e.stopPropagation();this.open(menu,e.key==='Home'?'first':e.key==='End'?'last':null)
   }
   return
  }
  const index=menu.items.indexOf(this.doc.activeElement)
  if(e.key==='Tab'){this.close(true);return}
  if(e.key==='Escape'){e.preventDefault();e.stopPropagation();this.close(true);return}
  if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)){
   e.preventDefault();e.stopPropagation()
   const next=e.key==='Home'?0:e.key==='End'?menu.items.length-1:Math.max(0,Math.min(menu.items.length-1,index+(e.key==='ArrowDown'?1:-1)))
   menu.items[next].focus({preventScroll:true});menu.items[next].scrollIntoView({block:'nearest'})
  }else if(e.key==='Enter'||e.key===' '){
   // Keep native button activation (click), but don't trigger game shortcuts.
   e.stopPropagation()
  }
 }
}
