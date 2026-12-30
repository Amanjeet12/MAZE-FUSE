import * as T from './vendor/three.module.js'
import {characterInfo} from './characters.mjs'

// A small depth-tested billboard, baked once per actor, not per frame.
export function makeNameplate(owner,player){
 if(!player.name||typeof document==='undefined')return null
 const canvas=document.createElement('canvas');canvas.width=384;canvas.height=80
 const ctx=canvas.getContext('2d')
 if(!ctx?.fillText)return null
 ctx.font='700 34px system-ui,sans-serif';ctx.textAlign='center';ctx.textBaseline='middle'
 const label=String(player.name).slice(0,14),width=Math.min(378,Math.ceil(ctx.measureText(label).width)+38)
 ctx.fillStyle='rgba(9,23,29,0.86)';ctx.fillRect((384-width)/2,10,width,60)
 ctx.fillStyle=player.bot?'#ffd49b':'#f3faff';ctx.fillText(label,192,40,350)
 const texture=owner.ownTexture(new T.CanvasTexture(canvas));texture.colorSpace=T.SRGBColorSpace
 texture.minFilter=T.LinearFilter;texture.magFilter=T.LinearFilter;texture.generateMipmaps=false
 const material=owner.ownMaterial(new T.SpriteMaterial({map:texture,transparent:true,depthTest:true,depthWrite:false,toneMapped:false}))
 const sprite=new T.Sprite(material)
 sprite.position.set(0,characterInfo(player.characterId??player.enemyType).labelHeight,0)
 sprite.scale.set(1.50,1.50*80/384,1)
 sprite.visible=!(player.bot&&player.enemyType==='mimic'&&player.enemyState==='disguised')
 return sprite
}
export function updateNameplate(sprite,player,distance,speaking=false){
 if(!sprite)return
 const hidden=player.bot&&player.enemyType==='mimic'&&player.enemyState==='disguised'
 sprite.visible=!hidden&&distance<9
 sprite.material.opacity=Math.min(1,Math.max(0,(9-distance)/3))
 // One existing sprite, no texture uploads or additional render pass.
 const active=!player.bot&&speaking
 if(sprite.userData.speaking!==active){sprite.userData.speaking=active;sprite.material.color.set(active?'#78ffad':'#ffffff')}
}
