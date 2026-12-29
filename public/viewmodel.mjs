// First-person visual model only. The game engine owns placement and inventory.
import * as T from './vendor/three.module.js'
import {handAsset} from './human-hand-asset.mjs'

export const PLANT_RELEASE=0.18
export const PLANT_DURATION=0.56
export const REARM_GRIP_TIME=0.20
export const REARM_DURATION=0.40
const smooth=x=>{const a=Math.max(0,Math.min(1,x));return a*a*(3-2*a)}
const mix=(a,b,t)=>a+(b-a)*t

// The pose is deterministic and time-based; no dependency on render FPS.
export function plantPose(elapsed){
 if(elapsed===null||elapsed>=PLANT_DURATION){
  return {reach:0,spread:0,open:0,held:false,active:false}
 }
 const t=Math.max(0,elapsed)
 const reach=t<PLANT_RELEASE?smooth(t/PLANT_RELEASE):1-smooth((t-PLANT_RELEASE)/(PLANT_DURATION-PLANT_RELEASE))
 const open=t<PLANT_RELEASE?0:smooth((t-PLANT_RELEASE)/.10)
 const spread=open*(1-smooth((t-.30)/.26))
 return {reach,spread,open,held:t<PLANT_RELEASE,active:true}
}

export function isLocalPlantEvent(event,player,gameClock){
 const age=gameClock-event?.t
 return event?.type==='plant'&&!!player?.alive&&event.owner===player.id&&age>=0&&age<=600
}

export function availableBombs(game,player){
 if(!player?.alive)return 0
 let used=0
 for(const b of game.bombs)if(b.owner===player.id)used++
 return Math.max(0,player.capacity-used)
}

// Identical geometry is reused by both hands, fingers, and every round.
// Meshes are assembled once, not created per animation frame or bomb.
const ball=new T.SphereGeometry(1,12,8)
const shaft=new T.CylinderGeometry(.5,.5,1,10)
const gameBomb=new T.SphereGeometry(1,20,14)
const gameFuse=new T.TubeGeometry(new T.QuadraticBezierCurve3(
 new T.Vector3(0,.245,0),new T.Vector3(.03,.355,0),new T.Vector3(.14,.285,0)),12,.018,6,false)

function material(color,roughness=.8,metalness=0){
 return new T.MeshStandardMaterial({color,roughness,metalness})
}
function piece(group,geo,mat,x,y,z,sx,sy,sz){
 const o=new T.Mesh(geo,mat)
 o.position.set(x,y,z);o.scale.set(sx,sy,sz)
 o.castShadow=false;o.receiveShadow=false
 group.add(o);return o
}
// Bake completed pieces into a single vertex-colored mesh per moving part.
// This reduces the overlay from dozens of draw calls to about eight.
function mergeParts(group,mat,include=()=>true){
 const parts=group.children.filter(o=>o.isMesh&&include(o))
 if(!parts.length)return null
 let vertexCount=0,indexCount=0
 for(const o of parts){
  const geo=o.geometry,len=geo.getAttribute('position').count
  vertexCount+=len;indexCount+=geo.index?.count??len
 }
 const positions=new Float32Array(vertexCount*3), normals=new Float32Array(vertexCount*3)
 const colors=new Float32Array(vertexCount*3)
 const indices=vertexCount>65535?new Uint32Array(indexCount):new Uint16Array(indexCount)
 const v=new T.Vector3(),n=new T.Vector3(),normalMatrix=new T.Matrix3()
 let offset=0,indexOffset=0
 for(const o of parts){
  o.updateMatrix();normalMatrix.getNormalMatrix(o.matrix)
  const geo=o.geometry,p=geo.getAttribute('position'),normal=geo.getAttribute('normal')
  const color=o.material.color
  for(let i=0;i<p.count;i++){
   const k=(offset+i)*3
   v.fromBufferAttribute(p,i).applyMatrix4(o.matrix).toArray(positions,k)
   n.fromBufferAttribute(normal,i).applyNormalMatrix(normalMatrix).toArray(normals,k)
   color.toArray(colors,k)
  }
  const count=geo.index?.count??p.count
  for(let i=0;i<count;i++)indices[indexOffset++]=(geo.index?geo.index.getX(i):i)+offset
  offset+=p.count
  group.remove(o)
 }
 const geo=new T.BufferGeometry()
 geo.setAttribute('position',new T.BufferAttribute(positions,3))
 geo.setAttribute('normal',new T.BufferAttribute(normals,3))
 geo.setAttribute('color',new T.BufferAttribute(colors,3))
 geo.setIndex(new T.BufferAttribute(indices,1))
 geo.computeBoundingBox();geo.computeBoundingSphere()
 const result=new T.Mesh(geo,mat);group.add(result)
 return result
}

// Blender mesh asset uses little-endian typed arrays. Decode it only once;
// both hands reuse indexed geometry, including the sculpted release pose.
function bytes(s){return Uint8Array.from(atob(s),c=>c.charCodeAt(0)).buffer}
function loadGeometry(a){
 const geo=new T.BufferGeometry()
 geo.setAttribute('position',new T.BufferAttribute(new Float32Array(bytes(a.p)),3))
 geo.setAttribute('normal',new T.BufferAttribute(new Float32Array(bytes(a.n)),3))
 geo.setAttribute('color',new T.BufferAttribute(new Float32Array(bytes(a.c)),3))
 geo.setAttribute('uv',new T.BufferAttribute(new Float32Array(bytes(a.uv)),2))
 const indices=new Uint32Array(bytes(a.i))
 geo.setIndex(new T.BufferAttribute(a.vertices<=65535?new Uint16Array(indices):indices,1))
 if(a.release){
  const pose=new T.BufferAttribute(new Float32Array(bytes(a.release)),3)
  // A separate temporary geometry gives matching smooth normals in the
  // released pose. Runtime uses hardware morph blending, no per-frame remesh.
  const relaxed=new T.BufferGeometry()
  relaxed.setAttribute('position',pose);relaxed.setIndex(geo.index)
  relaxed.computeVertexNormals()
  geo.morphAttributes.position=[pose]
  geo.morphAttributes.normal=[relaxed.getAttribute('normal')]
  geo.morphTargetsRelative=false
  relaxed.dispose()
 }
 geo.computeBoundingBox();geo.computeBoundingSphere()
 return geo
}
const handGeometries=Object.fromEntries(Object.entries(handAsset).map(([k,a])=>[k,loadGeometry(a)]))

function skinMicrotexture(){
 const size=128, data=new Uint8Array(size*size)
 let seed=32491
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  seed=(Math.imul(seed,1664525)+1013904223)>>>0
  data[y*size+x]=Math.round(128+(seed/4294967295-.5)*35+Math.sin(x*.31+y*.12)*4)
 }
 const t=new T.DataTexture(data,size,size,T.RedFormat,T.UnsignedByteType)
 t.wrapS=t.wrapT=T.RepeatWrapping;t.minFilter=T.LinearMipmapLinearFilter
 t.magFilter=T.LinearFilter;t.generateMipmaps=true;t.needsUpdate=true
 return t
}
const microtexture=skinMicrotexture()

function makeHand(side,m){
 const h=new T.Group()
 // Mirror the right-hand sculpt for the left hand; Three.js handles
 // the reversed winding. Both sides share the exact geometry buffers.
 h.scale.x=side
 const skin=new T.Mesh(handGeometries.skin,m.skin)
 const nails=new T.Mesh(handGeometries.nails,m.nails)
 const sleeve=new T.Mesh(handGeometries.sleeve,m.sleeve)
 for(const o of [skin,nails,sleeve]){
  o.castShadow=false;o.receiveShadow=false;h.add(o)
 }
 h.userData={skin,nails}
 return h
}

function makeHeldBomb(m){
 const g=new T.Group()
 piece(g,gameBomb,m.bomb,0,0,0,.225,.225,.225)
 piece(g,shaft,m.steel,0,.20,0,.168,.09,.168)
 piece(g,gameFuse,m.fuse,0,0,0,1,1,1)
 piece(g,ball,m.spark,.144,.285,0,.033,.033,.033)
 mergeParts(g,m.bombBatched,o=>o.material!==m.spark)
 g.position.set(0,.054,-.073);g.scale.setScalar(.58)
 return g
}

export class FirstPersonHands{
 constructor(){
  this.scene=new T.Scene()
  this.camera=new T.PerspectiveCamera(62,1,.025,6)
  this.root=new T.Group();this.scene.add(this.root)
  this.m={
   skin:new T.MeshStandardMaterial({vertexColors:true,roughness:.62,bumpMap:microtexture,bumpScale:.0009}),
   nails:new T.MeshStandardMaterial({vertexColors:true,roughness:.42}),
   sleeve:new T.MeshStandardMaterial({vertexColors:true,roughness:.92}),
   bomb:material('#172431',.35,.4),steel:material('#657681',.35,.62),fuse:material('#eac37c',.7),
   bombBatched:new T.MeshStandardMaterial({vertexColors:true,roughness:.45,metalness:.28}),
   spark:new T.MeshStandardMaterial({color:'#ffc164',emissive:'#ffab39',emissiveIntensity:.8,roughness:.6})
  }
  const fill=new T.HemisphereLight('#f8f3e8','#5c5e65',1.8)
  const key=new T.DirectionalLight('#fff1e6',2.0);key.position.set(-1.4,2,1.6)
  this.scene.add(fill,key)
  this.left=makeHand(-1,this.m);this.right=makeHand(1,this.m)
  this.heldBomb=makeHeldBomb(this.m)
  this.root.add(this.left,this.right,this.heldBomb)
  this.reset()
 }
 resize(width,height){
  const aspect=Math.max(.1,width/Math.max(1,height))
  this.camera.aspect=aspect;this.camera.updateProjectionMatrix()
  // Portrait screens keep both hands inside the lower half of the viewport.
  this.root.scale.setScalar(Math.min(1,Math.max(.67,aspect/.9)))
 }
 reset(){
  this.elapsed=null;this.rearmElapsed=null;this.ready=null
  this.walkPhase=0;this.idlePhase=0;this.walkBlend=0;this.equip=1
  this.root.visible=false;this.heldBomb.visible=false
 }
 playPlant(){this.elapsed=0;this.rearmElapsed=null;this.ready=false;this.equip=1}
 update(dt,{active,available,moving}){
  if(!active){
   this.reset()
   return
  }
  dt=Math.max(0,Math.min(.075,Number.isFinite(dt)?dt:0))
  this.root.visible=true
  const pose=plantPose(this.elapsed)
  if(!pose.active)this.elapsed=null
  if(this.ready===null)this.ready=available>0
  this.walkBlend=mix(this.walkBlend,moving?1:0,1-Math.exp(-10*dt))
  this.walkPhase=(this.walkPhase+dt*9)%(Math.PI*2)
  this.idlePhase=(this.idlePhase+dt*2.2)%(Math.PI*2)

  // A held bomb must always be displayed with the closed grip. Never
  // separately interpolate the bomb while the fingers are still opening.
  let open=0,spread=0,reach=0,fetch=0,showing=false
  if(pose.active){
   this.ready=false;this.rearmElapsed=null
   open=pose.open;spread=pose.spread;reach=pose.reach;showing=pose.held
   this.elapsed+=dt
  }else if(available<=0){
   this.ready=false;this.rearmElapsed=null;open=1
  }else if(this.ready){
   showing=true
  }else{
   if(this.rearmElapsed===null)this.rearmElapsed=0
   const t=this.rearmElapsed
   if(t>=REARM_DURATION){
    this.ready=true;this.rearmElapsed=null;showing=true
   }else{
    // Lower empty hands, close them below the viewport, then reveal the
    // bomb and lift it with both closed hands as one moving assembly.
    if(t<.10){fetch=smooth(t/.10);open=1}
    else if(t<REARM_GRIP_TIME){fetch=1;open=1-smooth((t-.10)/(REARM_GRIP_TIME-.10))}
    else{fetch=1-smooth((t-REARM_GRIP_TIME)/(REARM_DURATION-REARM_GRIP_TIME));showing=true}
    this.rearmElapsed+=dt
   }
  }
  this.equip=1-open
  // Only the viewmodel moves. Hold the bomb at one fixed local transform.
  const swayX=Math.sin(this.walkPhase)*.010*this.walkBlend
  const swayY=Math.cos(this.walkPhase*2)*.007*this.walkBlend+Math.sin(this.idlePhase)*.003
  this.root.position.set(swayX,-.290-.36*reach-.50*fetch-.025*open+swayY,-.85-.12*reach)
  this.root.rotation.set(-.16*reach,0,.012*Math.sin(this.walkPhase)*this.walkBlend)
  for(const [side,hand] of [[-1,this.left],[1,this.right]]){
   const separation=spread*.035+open*.035
   hand.position.set(side*(.172+separation),-.013,0)
   hand.rotation.set(-.10*open,side*(.10*open+.10*spread),side*(.10*open+.12*spread))
   hand.userData.skin.morphTargetInfluences[0]=open
   hand.userData.nails.morphTargetInfluences[0]=open
  }
  this.heldBomb.visible=showing
  this.heldBomb.position.set(0,.054,-.073)
  this.heldBomb.rotation.set(0,0,0)
 }
 get visible(){return this.root.visible}
 get planting(){return this.elapsed!==null}
}

// One renderer, two passes. Clearing depth only preserves the maze image and
// prevents hands from clipping into nearby walls. Both passes remain inside
// the existing GPU timer, and renderer.info counts both passes.
export function renderWorldAndHands(renderer,world,camera,hands){
 renderer.info.reset()
 renderer.render(world,camera)
 if(!hands?.visible)return
 const previous=renderer.autoClear
 try{
  renderer.autoClear=false
  renderer.clearDepth()
  renderer.render(hands.scene,hands.camera)
 }finally{renderer.autoClear=previous}
}
