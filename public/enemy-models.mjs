// Original low-poly enemies. Static body components are baked into vertex-
// colored indexed geometries. Shared materials and meshes avoid a draw call
// for every button, crystal, or ribbon. No textures or external models.
import * as T from './vendor/three.module.js'
import {characterVariant} from './characters.mjs'

const shapes={
 box:new T.BoxGeometry(1,1,1),
 sphere:new T.SphereGeometry(1,12,8),
 ico:new T.IcosahedronGeometry(1,0),
 cone:new T.ConeGeometry(1,1,8),
 cylinder:new T.CylinderGeometry(1,1,1,10),
 torus:new T.TorusGeometry(1,.16,5,12)
}
const cache=new Map()
const part=(shape,color,x,y,z,sx,sy,sz,rx=0,ry=0,rz=0)=>({shape,color,x,y,z,sx,sy,sz,rx,ry,rz})
const box=(...a)=>part('box',...a)
const ball=(...a)=>part('sphere',...a)
const ico=(...a)=>part('ico',...a)
const cone=(...a)=>part('cone',...a)
const cyl=(...a)=>part('cylinder',...a)
const torus=(...a)=>part('torus',...a)
const dummy=new T.Object3D(),position=new T.Vector3(),normal=new T.Vector3(),nm=new T.Matrix3(),color=new T.Color()
function bake(parts){
 const positions=[],normals=[],colors=[],indices=[]
 for(const p of parts){
  const g=shapes[p.shape],attrs=g.attributes,n=attrs.position.count,base=positions.length/3
  dummy.position.set(p.x,p.y,p.z);dummy.rotation.set(p.rx,p.ry,p.rz);dummy.scale.set(p.sx,p.sy,p.sz);dummy.updateMatrix()
  nm.getNormalMatrix(dummy.matrix);color.set(p.color)
  for(let i=0;i<n;i++){
   position.fromBufferAttribute(attrs.position,i).applyMatrix4(dummy.matrix)
   normal.fromBufferAttribute(attrs.normal,i).applyMatrix3(nm).normalize()
   positions.push(position.x,position.y,position.z);normals.push(normal.x,normal.y,normal.z);colors.push(color.r,color.g,color.b)
  }
  if(g.index)for(let i=0;i<g.index.count;i++)indices.push(base+g.index.getX(i))
  else for(let i=0;i<n;i++)indices.push(base+i)
 }
 const result=new T.BufferGeometry()
 result.setAttribute('position',new T.Float32BufferAttribute(positions,3))
 result.setAttribute('normal',new T.Float32BufferAttribute(normals,3))
 result.setAttribute('color',new T.Float32BufferAttribute(colors,3))
 result.setIndex(indices);result.computeBoundingBox();result.computeBoundingSphere()
 return result
}
const frostPalettes=[
 ['#bf253b','#e35054'],['#159c9c','#6fe4d8'],['#e2a83e','#ffe3a2'],['#9266d7','#c8a7ff']
]
const runnerPalettes=[
 ['#3f8eb1','#88daed','#215471','#172c4b','#69e5fa'],
 ['#db7847','#ffd1a0','#8e442e','#492c26','#ffae54'],
 ['#4eac76','#b7efd0','#235b48','#173e33','#80ffb8'],
 ['#9873d4','#d9c3ff','#563c8f','#35264d','#cf9dff']
]
const mimicPalettes=[
 ['#9e1d43','#ce3151','#361e35','#7c1133'],
 ['#2476c6','#63adf2','#193251','#215ca0'],
 ['#24945d','#64d996','#183e2f','#156743'],
 ['#8752c2','#bd91f5','#3b255d','#673c9a']
]
function frost(variant){
 const [scarf,accent]=frostPalettes[variant]
 const snow='#dceeff',snowShade='#c4d9ec',coal='#263447',hat='#14202d',trim='#f4a34e',wood='#6a4a36'
 const body=[
  ball(snowShade,0,.28,0,.255,.25,.24),ball(snow,0,.56,0,.225,.23,.22),ball(snow,0,.82,-.018,.205,.199,.198),
  cyl(hat,0,1.015,-.02,.25,.045,.25),cyl(hat,.012,1.10,-.02,.158,.145,.158),cyl(scarf,.012,1.051,-.02,.161,.032,.161),
  cyl(scarf,0,.692,0,.221,.085,.221),box(scarf,-.13,.52,-.197,.12,.25,.045,0,0,-.15),
  box(accent,-.15,.423,-.201,.115,.035,.049,0,0,-.15),
  ball(coal,0,.53,-.219,.032,.032,.024),ball(coal,0,.39,-.235,.032,.032,.025),
  cone(trim,0,.785,-.233,.067,.15,.067,-Math.PI/2), // carrot points forward (-Z).
  box(coal,-.081,.878,-.176,.095,.026,.027,0,0,-.28),
  box(coal,.081,.878,-.176,.095,.026,.027,0,0,.28),
  box(coal,-.053,.725,-.177,.045,.02,.025,0,0,.14),
  box(coal,.012,.718,-.186,.042,.02,.025),
  box(coal,.068,.732,-.172,.036,.018,.025,0,0,-.17),
  cyl(wood,-.285,.54,0,.027,.225,.028,0,0,-1.0),cyl(wood,.285,.54,0,.027,.225,.028,0,0,1.0),
  ball(scarf,-.37,.49,0,.057,.059,.054),ball(scarf,.37,.49,0,.057,.059,.054)
 ]
 const leg=[box(hat,0,-.067,-.045,.145,.13,.19),box('#526475',0,-.112,-.052,.151,.032,.198)]
 const eyes=[ball('#ff9e43',-.076,.836,-.181,.042,.045,.027),ball('#ff9e43',.076,.836,-.181,.042,.045,.027),
  ball('#fff2aa',-.076,.84,-.204,.018,.024,.013),ball('#fff2aa',.076,.84,-.204,.018,.024,.013)]
 return {body:bake(body),leg:bake(leg),eyes:bake(eyes),legX:.105,legY:.15}
}
function runner(variant){
 const [skin,ice,deep,navy,cyan]=runnerPalettes[variant],white='#d5f8ff'
 const body=[
  ico(deep,0,.38,0,.18,.18,.13),ico(skin,0,.57,-.018,.226,.25,.145),ico(skin,0,.82,-.035,.215,.20,.18),
  cone(ice,-.213,.865,-.015,.095,.23,.076,0,0,-1.05),cone(ice,.213,.865,-.015,.095,.23,.076,0,0,1.05),
  cone(white,-.10,1.006,.012,.077,.21,.08,-.1,0,.20),cone(cyan,0,1.068,.027,.089,.25,.089,-.12),cone(white,.11,1.00,.02,.077,.18,.077,-.1,0,-.20),
  box(navy,0,.672,-.145,.245,.058,.082),
  box(deep,0,.755,-.179,.155,.035,.06),
  cone(white,-.054,.706,-.19,.029,.067,.029,Math.PI),cone(white,.054,.706,-.19,.029,.067,.029,Math.PI),
  ico(ice,-.218,.64,0,.095,.12,.106),ico(ice,.218,.64,0,.095,.12,.106),
  ico(skin,-.257,.46,.018,.065,.17,.07,0,0,-.22),ico(skin,.257,.46,.018,.065,.17,.07,0,0,.22),
  ico(ice,-.304,.345,-.005,.069,.081,.074),ico(ice,.304,.345,-.005,.069,.081,.074),
  cone(cyan,0,.66,.12,.08,.28,.09,.92)
 ]
 const leg=[ico(deep,0,-.09,.014,.085,.16,.085),box(navy,0,-.20,-.035,.14,.095,.203),box(ice,0,-.17,-.102,.12,.055,.09)]
 const eyes=[box('#baf8ff',-.086,.828,-.199,.097,.041,.023,0,0,-.21),box('#baf8ff',.086,.828,-.199,.097,.041,.023,0,0,.21),
  box('#ffffff',-.081,.831,-.213,.024,.027,.007),box('#ffffff',.081,.831,-.213,.024,.027,.007)]
 return {body:bake(body),leg:bake(leg),eyes:bake(eyes),legX:.107,legY:.245}
}
function mimic(variant){
 const [paper,paper2,dark,accent]=mimicPalettes[variant],ribbon='#e7b44b',teeth='#f7efd9'
 const base=[
  box(paper,0,.23,0,.51,.43,.50),
  box(paper2,0,.045,0,.52,.055,.51),
  box(dark,0,.439,0,.44,.064,.43),
  box(ribbon,0,.223,-.255,.086,.434,.013),box(ribbon,0,.223,.255,.086,.434,.013),
  box(ribbon,-.258,.223,0,.013,.434,.086),box(ribbon,.258,.223,0,.013,.434,.086),
  ...[-.16,-.08,.08,.16].map(x=>cone(teeth,x,.462,-.224,.035,.069,.033)),
  box(accent,0,.384,-.25,.34,.057,.016)
 ]
 // Lid coordinates are relative to its rear hinge; its forward side (-Z)
 // lifts up when rotated about X, revealing the little monster's eyes/mouth.
 const lid=[
  box(paper2,0,.045,-.25,.55,.085,.55),
  box(ribbon,0,.095,-.25,.094,.016,.54),box(ribbon,0,.095,-.25,.54,.016,.094),
  torus(ribbon,-.091,.128,-.25,.092,.048,.062,0,.05,-.40),
  torus(ribbon,.091,.128,-.25,.092,.048,.062,0,-.05,.40),
  box('#ffd376',0,.13,-.25,.071,.06,.07),
  ...[-.17,-.083,.083,.17].map(x=>cone(teeth,x,-.018,-.492,.032,.064,.035,Math.PI))
 ]
 const leg=[box(dark,0,-.037,0,.078,.088,.09),box(paper2,0,-.080,-.052,.14,.06,.17)]
 const eyes=[ball('#fff2a5',-.105,.403,-.273,.065,.046,.019),ball('#fff2a5',.105,.403,-.273,.065,.046,.019),
  ball('#d83a39',-.105,.404,-.289,.025,.036,.008),ball('#d83a39',.105,.404,-.289,.025,.036,.008)]
 return {body:bake(base),leg:bake(leg),eyes:bake(eyes),lid:bake(lid),legX:.15,legY:.118}
}
function geometrySet(type,variant){
 const key=type+':'+variant
 if(!cache.has(key))cache.set(key,type==='runner'?runner(variant):type==='mimic'?mimic(variant):frost(variant))
 return cache.get(key)
}
export function enemyMaterials(owner){
 // A round owns its material objects just as it does for the original bots.
 return {
  main:owner.ownMaterial(new T.MeshStandardMaterial({vertexColors:true,roughness:.77,metalness:.025})),
  eye:owner.ownMaterial(new T.MeshBasicMaterial({vertexColors:true,toneMapped:false}))
 }
}
function mesh(geo,mat,shadow=true){
 const m=new T.Mesh(geo,mat);m.castShadow=shadow;m.receiveShadow=shadow;return m
}
export function makeEnemyModel(p,materials){
 const type=p.enemyType,b=geometrySet(type,characterVariant(p.variant)),root=new T.Group(),body=new T.Group()
 root.add(body);body.add(mesh(b.body,materials.main))
 const legs=[-1,1].map(side=>{
  const g=new T.Group();g.position.set(side*b.legX,b.legY,0);g.add(mesh(b.leg,materials.main));root.add(g);return g
 })
 const eyes=mesh(b.eyes,materials.eye,false);body.add(eyes)
 let lid=null
 if(type==='mimic'){
  lid=new T.Group();lid.position.set(0,.462,.25);lid.add(mesh(b.lid,materials.main));body.add(lid)
 }
 const hidden=type==='mimic'&&p.enemyState==='disguised'
 root.userData={enemyModel:true,enemyType:type,body,eyes,lid,legs,blend:hidden?0:1,legY:b.legY,phase:0,walkBlend:0,turned:false}
 if(hidden){
  eyes.scale.setScalar(.001);for(const l of legs)l.scale.setScalar(.001)
 }
 return root
}
export function animateEnemyModel(root,p,dt,moving){
 const v=root.userData,step=Math.min(.08,Math.max(0,dt)),rate=1-Math.exp(-14*step)
 if(!v.turned){root.rotation.y=-p.yaw;v.turned=true}
 else{
  const angle=-p.yaw-root.rotation.y
  root.rotation.y+=Math.atan2(Math.sin(angle),Math.cos(angle))*rate
 }
 v.walkBlend+=((moving?1:0)-v.walkBlend)*rate
 v.phase+=step*(v.enemyType==='runner'?15:10)*v.walkBlend
 const wave=Math.sin(v.phase)*v.walkBlend
 if(v.enemyType==='mimic'){
  const target=p.enemyState==='disguised'?0:1
  v.blend+=(target-v.blend)*(1-Math.exp(-10*step))
  v.lid.rotation.x=v.blend*(1.05+.12*wave)
  const scale=Math.max(.001,v.blend)
  v.eyes.scale.setScalar(scale)
  v.body.position.y=.11*v.blend+Math.abs(wave)*.027*v.blend
  for(let j=0;j<2;j++){
   v.legs[j].scale.setScalar(scale)
   v.legs[j].rotation.x=wave*(j===0?.7:-.7)
  }
 }else{
  v.body.position.y=Math.abs(wave)*(v.enemyType==='runner'?.035:.021)
  v.body.rotation.z=wave*(v.enemyType==='runner'?.075:.035)
  for(let j=0;j<2;j++)v.legs[j].rotation.x=wave*(j===0?.54:-.54)
 }
 // Parent position is set by the pre-existing fixed-step interpolation.
 root.position.y=0
}
