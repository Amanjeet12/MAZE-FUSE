// Small, static thumbnails rendered directly from the existing game models.
// One temporary renderer is released immediately; no extra animation loop.
import * as T from './vendor/three.module.js'
import {CHARACTERS,characterId} from './characters.mjs'
import {animateEnemyModel} from './enemy-models.mjs'

export function renderCharacterThumbnails(gameScene){
 const thumbnails=new Map()
 let renderer
 try{
  renderer=new T.WebGLRenderer({antialias:true,alpha:true,preserveDrawingBuffer:true})
  renderer.setPixelRatio(1);renderer.setSize(256,216,false)
  renderer.setClearColor(0x000000,0);renderer.toneMapping=T.ACESFilmicToneMapping
  renderer.toneMappingExposure=1.3
  const scene=new T.Scene()
  scene.add(new T.HemisphereLight('#e4f8ff','#61758e',2.5))
  const key=new T.DirectionalLight('#fff0cf',3.1);key.position.set(-2,4,-3);scene.add(key)
  const rim=new T.DirectionalLight('#80b4ff',1.8);rim.position.set(3,2,2);scene.add(rim)
  const camera=new T.OrthographicCamera(-1,1,1,-1,.01,20)
  for(const {id} of CHARACTERS){
   // These are the same model factories and base variants used in gameplay.
   const appearance={characterId:id,variant:0,skin:0,bot:false,yaw:0}
   const actor=gameScene.actor(appearance,false)
   if(actor.userData.enemyModel)animateEnemyModel(actor,appearance,0,false)
   const bounds=new T.Box3().setFromObject(actor),size=bounds.getSize(new T.Vector3()),center=bounds.getCenter(new T.Vector3())
   const span=Math.max(size.y,size.x,size.z)*.66
   camera.left=-span*256/216;camera.right=span*256/216;camera.top=span;camera.bottom=-span;camera.updateProjectionMatrix()
   camera.position.copy(center).add(new T.Vector3(1.7,.86,-3.6));camera.lookAt(center)
   scene.add(actor);renderer.render(scene,camera)
   thumbnails.set(id,renderer.domElement.toDataURL('image/png'));scene.remove(actor)
  }
 }finally{
  if(renderer){renderer.dispose();renderer.forceContextLoss()}
 }
 return thumbnails
}

export class CharacterPicker{
 constructor({gameScene,selected,onSelect}){
  this.panel=document.getElementById('characterPicker')
  this.grid=document.getElementById('characterChoices')
  this.gameScene=gameScene;this.selected=characterId(selected);this.onSelect=onSelect
  this.cards=new Map();this.thumbnails=null
  for(const character of CHARACTERS){
   const button=document.createElement('button');button.type='button';button.className='character-card'
   button.dataset.character=character.id;button.setAttribute('aria-pressed','false')
   const image=document.createElement('img');image.className='character-thumb';image.alt='';image.hidden=true
   const placeholder=document.createElement('span');placeholder.className='character-placeholder';placeholder.textContent=character.name[0]
   placeholder.style.setProperty('--character-color',character.colors[0])
   const title=document.createElement('strong');title.textContent=character.name
   const marker=document.createElement('span');marker.className='character-check';marker.setAttribute('aria-hidden','true');marker.textContent='✓'
   button.append(image,placeholder,title,marker)
   button.onclick=()=>this.select(character.id)
   this.cards.set(character.id,{button,image,placeholder});this.grid.append(button)
  }
  this.select(this.selected)
 }
 select(id){
  this.selected=characterId(id)
  for(const [key,{button}] of this.cards){
   button.classList.toggle('active',key===this.selected)
   button.setAttribute('aria-pressed',String(key===this.selected))
  }
  this.onSelect?.(this.selected)
 }
 open(action){
  this.panel.hidden=false
  document.getElementById('confirmCharacter').textContent=action==='create'?'Create room':'Join room'
  this.cards.get(this.selected)?.button.focus()
  if(!this.thumbnails){
   // Only do this once, off the gameplay path. Choices still work if a
   // device cannot allocate a temporary preview context.
   requestAnimationFrame(()=>{
    if(this.panel.hidden||this.thumbnails)return
    try{
     this.thumbnails=renderCharacterThumbnails(this.gameScene)
     for(const [id,src] of this.thumbnails){
      const {image,placeholder}=this.cards.get(id);image.src=src;image.hidden=false;placeholder.hidden=true
     }
    }catch(error){
     this.thumbnails=new Map();console.warn('Character previews unavailable',error)
    }
   })
  }
 }
 setBusy(busy){
  document.getElementById('confirmCharacter').disabled=busy
  document.getElementById('cancelCharacter').disabled=busy
  for(const {button} of this.cards.values())button.disabled=busy
 }
}
