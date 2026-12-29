import * as T from './vendor/three.module.js'
import {FirstPersonHands,availableBombs,renderWorldAndHands} from './viewmodel.mjs'
import {W,H,center,colors,cell,makeField,interpolatedPosition} from './engine.mjs'
const TAU=Math.PI*2
const rng=(i)=>{const a=Math.sin(i*127.1+311.7)*43758.5453;return a-Math.floor(a)}
function tex(fn,size=256){
 const c=document.createElement('canvas');c.width=c.height=size;const ctx=c.getContext('2d');fn(ctx,size);const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;t.anisotropy=4;return t
}
function stone(neon){
 return tex((c,s)=>{
  c.fillStyle=neon?'#162340':'#6c7168';c.fillRect(0,0,s,s)
  for(let j=0;j<4;j++)for(let i=-1;i<4;i++){
   const x=i*88+(j%2)*44,y=j*64,id=j*13+i+9,base=neon?25:116,k=Math.floor(base+rng(id)*26)
   c.fillStyle=neon?'rgb('+k+','+(k+9)+','+(k+26)+')':'rgb('+k+','+(k+3)+','+(k-10)+')'
   c.fillRect(x+2,y+2,84,60)
   c.fillStyle=neon?'#354669':'#a6a69a';c.fillRect(x+3,y+3,81,2);c.fillRect(x+3,y+3,2,55)
   c.fillStyle=neon?'#101c31':'#515951';c.fillRect(x+3,y+57,81,3)
  }
  for(let i=0;i<2600;i++){
   const x=rng(i+500)*s,y=rng(i+900)*s
   c.fillStyle=i%2?'#ffffff0b':'#00000012';c.fillRect(x,y,1+rng(i)*4,1+rng(i+3)*3)
  }
  if(!neon)for(let i=0;i<370;i++){let x=rng(i+2100)*s,y=rng(i+580)*s*.32;if(rng(i+11)>.27){c.fillStyle=i%3?'#3d63393b':'#75975055';c.fillRect(x,y,2+rng(i)*8,2+rng(i+1)*6)}}
 })
}
function tiles(neon){return tex((c,s)=>{
 c.fillStyle=neon?'#17263d':'#88877b';c.fillRect(0,0,s,s)
 for(let y=0;y<4;y++)for(let x=0;x<4;x++){
  const k=Math.floor((neon?39:126)+rng(y*4+x)*13)
  c.fillStyle=neon?'rgb('+k+','+(k+9)+','+(k+23)+')':'rgb('+(k+6)+','+(k+6)+','+(k-5)+')';c.fillRect(x*64+2,y*64+2,60,60)
  c.fillStyle=neon?'#485572':'#babcaa';c.fillRect(x*64+2,y*64+2,58,2)
 }
 for(let i=0;i<1700;i++){c.fillStyle=i%2?'#ffffff0a':'#00000010';c.fillRect(rng(i)*s,rng(i+7)*s,rng(i+900)*4+1,2)}
 })}
function wood(){return tex((c,s)=>{
 c.fillStyle='#57311d';c.fillRect(0,0,s,s)
 for(let i=0;i<5;i++){const x=i*51;let k=125+rng(i+20)*40;c.fillStyle='rgb('+k+','+(k*.60)+','+(k*.31)+')';c.fillRect(x+1,0,49,s)
 for(let j=0;j<58;j++){c.fillStyle=j%3?'#6335193c':'#f9b56e28';let xx=x+rng(i*53+j)*47;c.fillRect(xx,rng(j+i*77)*s,rng(j+33)*3+1,6+rng(j+2)*75)}
 }c.strokeStyle='#4b2c20';c.lineWidth=5;c.strokeRect(1,1,s-2,s-2)
 })}
// Static shapes are shared for the lifetime of this page. Removing a mesh
// must NOT dispose these geometries, since other meshes still use them.
const box=new T.BoxGeometry(1,1,1),sphere=new T.SphereGeometry(1,20,14),cyl=new T.CylinderGeometry(1,1,1,12),ico=new T.IcosahedronGeometry(1,0)
const powerGemGeo=new T.OctahedronGeometry(.18)
const powerRingGeo=new T.TorusGeometry(.245,.016,8,28)
const portalGeo=new T.TorusGeometry(.38,.045,10,32)
const earGeo=new T.ConeGeometry(.105,.19,4)
const fuseCurve=new T.QuadraticBezierCurve3(new T.Vector3(0,.45,0),new T.Vector3(.03,.56,0),new T.Vector3(.14,.49,0))
const fuseGeo=new T.TubeGeometry(fuseCurve,12,.018,6,false)
function mesh(geo,mat,x,y,z,sx,sy,sz,shadows=true){
 const m=new T.Mesh(geo,mat);m.position.set(x,y,z);m.scale.set(sx,sy,sz);m.castShadow=shadows;m.receiveShadow=true;return m
}
const makeMat=(color,roughness=.8,metalness=0)=>new T.MeshStandardMaterial({color,roughness,metalness})
const makeEmissive=(color,power=1)=>new T.MeshStandardMaterial({color,emissive:color,emissiveIntensity:power,roughness:.5})
const meshbox=(group,material,x,y,z,w,h,d)=>{const m=mesh(box,material,x,y,z,w,h,d);group.add(m);return m}
export class Scene {
 constructor(container){
  this.container=container
  this.renderer=new T.WebGLRenderer({antialias:true,powerPreference:'high-performance'})
  this.renderer.setPixelRatio(Math.min(devicePixelRatio,1.5))
  // Accumulate both world and first-person draw counts in one frame.
  this.renderer.info.autoReset=false
  this.renderer.shadowMap.enabled=true;this.renderer.shadowMap.type=T.PCFSoftShadowMap
  this.renderer.toneMapping=T.ACESFilmicToneMapping;this.renderer.toneMappingExposure=1.2
  container.appendChild(this.renderer.domElement)
  this.camera=new T.PerspectiveCamera(76,1,.025,90);this.camera.rotation.order='YXZ'
  this.renderTarget=new T.Vector3()
  this.hands=new FirstPersonHands()
  this.scene=new T.Scene()
  // The active round owns its own materials, canvas textures and shadow targets.
  this.roundMaterials=new Set();this.roundTextures=new Set()
  this.field=[];this.objects=[];this.players=new Map;this.bombs=new Map;this.powers=new Map;this.particles=[];this.flames=new Map;this.id=''
  this.resize=()=>{const w=container.clientWidth,h=container.clientHeight;this.camera.aspect=w/h;this.camera.updateProjectionMatrix();this.renderer.setSize(w,h);this.hands.resize(w,h)}
  window.addEventListener('resize',this.resize);this.resize()
 }
 // Register at allocation time, not by scanning only visible/current meshes:
 // even materials whose bomb or power-up has already been removed are owned.
 ownMaterial(m){this.roundMaterials.add(m);return m}
 ownTexture(t){this.roundTextures.add(t);return t}
 cleanupRound(){
  // Instanced meshes own GPU instance buffers themselves; lights own shadow
  // render targets. Do not dispose globally shared shapes here.
  this.scene.traverse(o=>{
   if(o.isInstancedMesh||o.isLight)o.dispose?.()
  })
  // Sets ensure shared round resources are each disposed exactly once.
  for(const texture of this.roundTextures)texture.dispose()
  for(const material of this.roundMaterials)material.dispose()
  this.roundTextures.clear();this.roundMaterials.clear()
  this.scene.clear()
  this.renderer.renderLists?.dispose()
  this.field=[];this.objects=[];this.players.clear();this.bombs.clear()
  this.powers.clear();this.particles=[];this.flames.clear();this.tileParts?.clear()
  this.exit=null
  this.hands?.reset()
 }
 setup(g){
  const n=g.theme==='neon';this.theme=g.theme
  this.cleanupRound()
  // Every material in this round, including scenery and temporarily unused
  // materials, is now registered for deterministic cleanup.
  const mat=(...args)=>this.ownMaterial(makeMat(...args))
  const emissive=(...args)=>this.ownMaterial(makeEmissive(...args))
  this.scene=new T.Scene;this.scene.background=new T.Color(n?'#111e3c':'#d1ceb0');this.scene.fog=new T.FogExp2(n?'#101c3c':'#a1b4a0',n?.045:.025)
  const hemi=new T.HemisphereLight(n?'#9cbbff':'#eafff1',n?'#6c43ca':'#76604c',n?1.9:2.3);this.scene.add(hemi)
  const sun=new T.DirectionalLight(n?'#c2d5ff':'#ffe4b4',n?2:3);sun.position.set(3,18,3);sun.target.position.set(W/2,0,H/2);sun.castShadow=true
  Object.assign(sun.shadow.camera,{left:-12,right:12,top:12,bottom:-12,near:.2,far:40});sun.shadow.mapSize.set(1024,1024);sun.shadow.normalBias=.015;this.scene.add(sun,sun.target)
  const fm=mat('white');fm.map=this.ownTexture(tiles(n));fm.map.wrapS=fm.map.wrapT=T.RepeatWrapping;fm.map.repeat.set(W/2,H/2)
  this.scene.add(mesh(box,fm,W/2,-.11,H/2,W,.22,H))
  const outside=mesh(box,mat(n?'#172334':'#4b6b55'),W/2,-.42,H/2,180,.2,180,false);this.scene.add(outside)
  this.wallMat=mat('white');this.wallMat.map=this.ownTexture(stone(n))
  this.trimMat=mat(n?'#314665':'#858c74',.72)
  this.edgeMat=n?emissive('#2cbdd5',.9):mat('#5f8067')
  this.woodMat=mat('white');this.woodMat.map=this.ownTexture(wood())
  this.woodTrim=mat('#c38a4c')
  this.woodDark=mat('#6c3c24')
  this.steel=mat('#3d4950',.34,.7)
  this.bombMat=mat('#172431',.32,.5);this.bombGlint=mat('#a0c0cf',.23,.6);this.fuseMat=mat('#eac37c');this.sparkMat=emissive('#ffce48',2)
  this.fireM=emissive('#ff6e13',1.8);this.fireHot=emissive('#fff396',2.6)
  this.powerM=[emissive('#65e3ff',.6),emissive('#ffae4e',.9),emissive('#8df68a',.7)]
  this.eye=mat('#152336',.28,.35);this.white=mat('#fff1d2')
  this.skinM=colors.map(c=>mat(c,.48,.06));this.darkM=mat('#243b46')
  this.tileParts=new Map()
  this.batchTiles(g)
  for(let i=0;i<g.field.length;i++)this.updateTile(g,i)
  // Scenic silhouettes and trees outside the maze provide depth above the walls.
  if(!n){
   const trunk=mat('#705c3a'),leaf=mat('#496d49'),leaf2=mat('#789865'),rock=mat('#72917e')
   for(let i=0;i<29;i++){
    const a=i*TAU/29,r=13+rng(i+100)*7,x=W/2+Math.cos(a)*r,z=H/2+Math.sin(a)*r,h=2+rng(i)*4
    this.scene.add(mesh(cyl,trunk,x,h*.35,z,.13,h*.7,.13,false))
    this.scene.add(mesh(ico,i%2?leaf:leaf2,x,h*.83,z,.95,h*.5,.95,false))
    this.scene.add(mesh(ico,rock,W/2+Math.cos(a)*28,-.2,H/2+Math.sin(a)*28,5,3+rng(i+32)*8,5,false))
   }
  }else for(let i=0;i<35;i++){
   const a=i*TAU/35,r=17+rng(i)*9,h=3+rng(i+99)*13,x=W/2+Math.cos(a)*r,z=H/2+Math.sin(a)*r
   const m=mat('#263456')
   this.scene.add(mesh(box,m,x,h/2-.3,z,1.9,h,1.9,false))
   this.scene.add(mesh(box,emissive(i%2?'#6357d6':'#37bece',.6),x,h-.35,z,1.95,.07,1.95,false))
  }
  this.exit=new T.Group;const [ex,ez]=center(g.exit)
  const portal=mesh(portalGeo,emissive('#59ffc2',2),0,.51,0,1,1.3,1);this.exit.add(portal)
  meshbox(this.exit,emissive('#4ed9a6',.7),0,.025,0,.8,.05,.8)
  this.exit.position.set(ex,0,ez);this.exit.visible=g.mode==='escape';this.scene.add(this.exit)
 }
 wall(i){
  const [x,z]=center(i),g=new T.Group;g.position.set(x,0,z)
  const border=i%W===0||i%W===W-1||i<W||i>=W*(H-1),h=border?1.38:1.15
  meshbox(g,this.wallMat,0,h/2,0,.995,h,.995)
  meshbox(g,this.trimMat,0,.08,0,1.01,.16,1.01)
  meshbox(g,this.trimMat,0,h-.055,0,1.015,.13,1.015)
  meshbox(g,this.edgeMat,0,h+.008,0,.99,.018,.99)
  return g
 }
 crate(i){
  const [x,z]=center(i),g=new T.Group;g.position.set(x,0,z)
  meshbox(g,this.woodMat,0,.37,0,.84,.74,.84)
  for(const f of [-1,1]){
   for(const v of [-1,1]){
    meshbox(g,this.woodTrim,f*.393,.37,v*.39,.068,.76,.065)
    meshbox(g,this.woodTrim,0,.37+f*.324,v*.423,.86,.09,.04)
    meshbox(g,this.woodTrim,v*.423,.37+f*.324,0,.04,.09,.86)
   }
   let a=meshbox(g,this.woodTrim,0,.37,f*.425,.09,.93,.045);a.rotation.z=.72
   a=meshbox(g,this.woodTrim,f*.425,.37,0,.045,.93,.09);a.rotation.x=.72
  }
  for(const x of [-.35,.35])for(const z of [-.35,.35]){
   meshbox(g,this.steel,x,.752,z,.075,.018,.075)
  }
  return g
 }
 power(i,k){
  const [x,z]=center(i),g=new T.Group;g.position.set(x,.4,z)
  const m=this.powerM[k-3]
  const gem=mesh(powerGemGeo,m,0,0,0,1,1.25,1);g.add(gem)
  const ring=mesh(powerRingGeo,m,0,0,0,1,1,1,false);ring.rotation.x=Math.PI/2;g.add(ring)
  return g
 }
 batchTiles(g){
  const batches=new Map()
  for(let i=0;i<g.field.length;i++){
   const v=g.field[i];if(v!==1&&v!==2)continue
   const group=v===1?this.wall(i):this.crate(i);group.updateMatrixWorld(true)
   for(const o of group.children){
    if(!batches.has(o.material))batches.set(o.material,[])
    batches.get(o.material).push({i,matrix:o.matrixWorld.clone()})
   }
  }
  for(const [material,entries] of batches){
   const batch=new T.InstancedMesh(box,material,entries.length)
   batch.castShadow=batch.receiveShadow=true;batch.frustumCulled=false
   entries.forEach(({i,matrix},idx)=>{
    batch.setMatrixAt(idx,matrix)
    if(!this.tileParts.has(i))this.tileParts.set(i,[])
    this.tileParts.get(i).push({batch,idx})
   })
   batch.instanceMatrix.needsUpdate=true;this.scene.add(batch)
  }
 }
 updateTile(g,i){
  const v=g.field[i];if(this.field[i]===v)return
  if(this.objects[i])this.scene.remove(this.objects[i])
  if(this.field[i]===2&&v!==2){
   for(const {batch,idx} of this.tileParts.get(i)||[]){
    batch.setMatrixAt(idx,new T.Matrix4().makeScale(0,0,0))
    batch.instanceMatrix.needsUpdate=true
   }
   this.tileParts.delete(i)
  }
  let o=v>=3?this.power(i,v):null
  this.objects[i]=o;this.field[i]=v;if(o)this.scene.add(o)
 }
 bomb(b){
  const group=new T.Group,[x,z]=center(b.i)
  const body=mesh(sphere,this.bombMat,0,.205,0,.225,.225,.225);group.add(body)
  group.add(mesh(cyl,this.steel,0,.405,0,.084,.09,.084))
  group.add(mesh(fuseGeo,this.fuseMat,0,0,0,1,1,1))
  group.add(mesh(sphere,this.sparkMat,.144,.49,0,.035,.035,.035,false))
  group.position.set(x,0,z);return group
 }
 actor(p){
  const g=new T.Group,skin=this.skinM[p.skin%4]
  meshbox(g,this.darkM,0,.065,0,.28,.12,.24)
  const leg1=meshbox(g,this.darkM,-.08,.22,0,.13,.27,.15)
  const leg2=meshbox(g,this.darkM,.08,.22,0,.13,.27,.15)
  const torso=mesh(sphere,skin,0,.41,0,.25,.27,.18);g.add(torso)
  const head=mesh(sphere,skin,0,.77,0,.29,.27,.27);g.add(head)
  meshbox(g,this.eye,0,.785,-.223,.42,.15,.095)
  meshbox(g,this.white,-.105,.793,-.277,.06,.07,.012);meshbox(g,this.white,.105,.793,-.277,.06,.07,.012)
  for(const x of [-.18,.18]){
   const ear=mesh(earGeo,skin,x,.99,0,1,1,1);ear.rotation.y=Math.PI/4;g.add(ear)
  }
  for(const x of [-.25,.25])g.add(mesh(sphere,skin,x,.4,0,.087,.17,.09))
  meshbox(g,this.darkM,0,.42,.16,.24,.27,.14)
  g.userData={legs:[leg1,leg2]};return g
 }
 burst(i,kind){
  let [x,z]=center(i),m=kind==='crate'?this.woodTrim:this.fireHot
  for(let j=0;j<(kind==='crate'?10:14);j++){
   let angle=Math.random()*TAU,v=.5+Math.random()*1.2
   let o=mesh(kind==='crate'?box:ico,m,x,.42,z,.055,.055,.055,false)
   this.scene.add(o);this.particles.push({o,x:Math.cos(angle)*v,z:Math.sin(angle)*v,y:1.1+Math.random()*1.4,life:0})
  }
 }
 playPlant(){this.hands.playPlant()}
 render(g,me,yaw,pitch,t,dt,demo=false,alpha=null,profile=null,viewActive=true){
  const stageStart=profile?performance.now():0
  for(let i=0;i<g.field.length;i++){this.updateTile(g,i);if(g.field[i]>=3&&this.objects[i]){this.objects[i].rotation.y=t*.002;this.objects[i].position.y=.4+Math.sin(t*.005+i)*.045}}
  const keep=new Set()
  for(const b of g.bombs){
   keep.add(b.i);let o=this.bombs.get(b.i)
   if(!o){o=this.bomb(b);this.bombs.set(b.i,o);this.scene.add(o)}
   const urgent=b.until-g.clock<750
   const pulse=1+(urgent?.1:.025)*Math.sin(t*(urgent?.044:.018));o.scale.setScalar(pulse)
   o.children.at(-1).scale.setScalar(.028+.012*Math.sin(t*.04))
  }
  for(const [i,o] of this.bombs)if(!keep.has(i)){this.scene.remove(o);this.bombs.delete(i)}
  keep.clear()
  for(const f of g.flames){
   keep.add(f.i);let o=this.flames.get(f.i)
   if(!o){
    const [x,z]=center(f.i);o=new T.Group;const m=mesh(sphere,this.fireM,0,.25,0,.55,.42,.55,false);o.add(m,mesh(sphere,this.fireHot,0,.16,0,.36,.28,.36,false))
    o.position.set(x,0,z);this.flames.set(f.i,o);this.scene.add(o)
   }
   o.scale.set(1, .8+Math.sin(t*.04+f.i)*.2,1)
  }
  for(const [i,o]of this.flames)if(!keep.has(i)){this.scene.remove(o);this.flames.delete(i)}
  keep.clear()
  for(const p of g.players)if(p.alive&&p.id!==me?.id){
   keep.add(p.id);let o=this.players.get(p.id)
   if(!o){o=this.actor(p);o.position.set(p.x,0,p.z);this.players.set(p.id,o);this.scene.add(o)}
   // Local bots use the same fixed-tick interpolation as the player.
   // Network opponents keep time-based smoothing between server snapshots.
   const moving=alpha===null
    ?Math.hypot(o.position.x-p.x,o.position.z-p.z)>.012
    :Math.hypot(p.x-(p.prevX??p.x),p.z-(p.prevZ??p.z))>.001
   if(alpha===null){
    this.renderTarget.set(p.x,0,p.z)
    o.position.lerp(this.renderTarget,1-Math.exp(-17*dt))
   }else{
    const pos=interpolatedPosition(p,alpha)
    o.position.set(pos.x,0,pos.z)
   }
   o.rotation.y=-p.yaw
   o.position.y=moving?Math.abs(Math.sin(t*.009))*.028:0
   o.userData.legs[0].rotation.x=moving?Math.sin(t*.012)*.45:0
   o.userData.legs[1].rotation.x=moving?-Math.sin(t*.012)*.45:0
  }
  for(const [id,o]of this.players)if(!keep.has(id)){this.scene.remove(o);this.players.delete(id)}
  for(const p of this.particles){
   p.life+=dt;p.o.position.x+=p.x*dt;p.o.position.z+=p.z*dt;p.y-=6*dt;p.o.position.y+=p.y*dt;p.o.rotation.x+=dt*5
   if(p.life>.5)this.scene.remove(p.o)
  }
  this.particles=this.particles.filter(p=>p.life<.5)
  if(demo){this.camera.position.set(1.5+Math.sin(t*.00025)*.18,1.02,1.5);this.camera.rotation.set(-.04,-(me?.yaw||0)+Math.sin(t*.00015)*.2,0)}
  else if(me){
   // Render the interpolated position directly. Do not repeatedly chase the
   // target with lerp in solo play: that creates a spring-like camera lag.
   // Head bob is disabled while testing smooth first-person movement.
   const eyeHeight=me.alive?.83:1.35
   if(alpha!==null){
    const pos=interpolatedPosition(me,alpha)
    this.camera.position.set(pos.x,eyeHeight,pos.z)
   }else{
    this.renderTarget.set(me.x,eyeHeight,me.z)
    if(this.camera.position.distanceTo(this.renderTarget)>2){
     this.camera.position.copy(this.renderTarget)
    }else{
     this.camera.position.lerp(this.renderTarget,1-Math.exp(-32*dt))
    }
   }
   // Mouse look is independent of physics and position interpolation.
   this.camera.rotation.set(pitch,-yaw,0)
  }
  this.hands.update(dt,{
   active:!demo&&viewActive&&!!me?.alive&&g.clock>=g.start,
   available:availableBombs(g,me),
   moving:!!me&&(Math.abs(me.mx||0)+Math.abs(me.mz||0)>0)
  })
  if(profile){
   profile.sceneUpdate=performance.now()-stageStart
   profile.gpuBegin?.()
   const drawStart=performance.now()
   try{renderWorldAndHands(this.renderer,this.scene,this.camera,this.hands)}
   finally{profile.renderSubmit=performance.now()-drawStart;profile.gpuEnd?.()}
  }else renderWorldAndHands(this.renderer,this.scene,this.camera,this.hands)
 }
}
