// Christmas is a presentation skin shared by all members of a room.
// The server selects the theme; collision and gameplay rules are unchanged.
import * as T from './vendor/three.module.js'
import {W,H} from './engine.mjs'
import {normalizeTheme} from './arena-config.mjs'

export const CHRISTMAS='christmas'
export const isChristmas=theme=>theme===CHRISTMAS
// Kept for callers of earlier versions: never derive a room theme from the local menu.
export const visualTheme=gameTheme=>normalizeTheme(gameTheme)
export const roomTheme=normalizeTheme
export const christmasMapColors=Object.freeze({wall:'#a8c4e3',crate:'#ca5349',floor:'#233b58'})
const TAU=Math.PI*2
const rand=i=>{const n=Math.sin(i*127.1+311.7)*43758.5453;return n-Math.floor(n)}
const rgb=(r,g,b)=>`rgb(${r|0},${g|0},${b|0})`
function canvasTexture(draw,width=512,height=512){
 const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height
 draw(canvas.getContext('2d'),width,height)
 const t=new T.CanvasTexture(canvas);t.colorSpace=T.SRGBColorSpace;t.anisotropy=4
 return t
}
function dust(c,w,h,count,seed,opacity=.17){
 for(let i=0;i<count;i++){
  const x=rand(i+seed)*w,y=rand(i+seed+4109)*h
  c.fillStyle=i%3===0?`rgba(15,32,65,${opacity*.65})`:`rgba(235,246,255,${opacity})`
  c.fillRect(x,y,.55+rand(i+seed+716)*2.1,.5+rand(i+seed+84)*1.6)
 }
}
export function winterStone(){
 return canvasTexture((c,w,h)=>{
  c.fillStyle='#53677c';c.fillRect(0,0,w,h)
  const bw=w/3,bh=h/4
  // A staggered running-bond pattern, with uneven faces, chipped edges,
  // shadowed joints and a cool frost rim. It repeats exactly at tile edges.
  for(let j=0;j<4;j++)for(let i=-1;i<3;i++){
   const id=j*31+i+24,x=i*bw+(j%2)*bw/2,y=j*bh,k=105+rand(id)*33
   const grad=c.createLinearGradient(x,y,x+bw*.82,y+bh)
   grad.addColorStop(0,rgb(k+24,k+33,k+46));grad.addColorStop(.42,rgb(k+8,k+15,k+28));grad.addColorStop(1,rgb(k-15,k-6,k+12))
   c.fillStyle=grad
   c.beginPath();c.moveTo(x+8,y+4);c.lineTo(x+bw-9,y+5);c.lineTo(x+bw-4,y+13);c.lineTo(x+bw-4,y+bh-10);c.lineTo(x+bw-12,y+bh-4);c.lineTo(x+9,y+bh-4);c.lineTo(x+4,y+bh-12);c.lineTo(x+4,y+12);c.closePath();c.fill()
   c.fillStyle='rgba(227,243,255,.27)';c.fillRect(x+9,y+5,bw-18,2.4)
   c.fillStyle='rgba(20,37,61,.23)';c.fillRect(x+10,y+bh-10,bw-20,5)
   for(let n=0;n<37;n++){
    const q=id*81+n,px=x+9+rand(q)* (bw-20),py=y+12+rand(q+700)*(bh-24)
    c.fillStyle=n%3?'rgba(228,242,255,.06)':'rgba(17,35,60,.095)'
    c.fillRect(px,py,2+rand(q+201)*11,1+rand(q+402)*3)
   }
  }
  dust(c,w,h,7000,1200,.11)
 })
}
export function winterFloor(){
 return canvasTexture((c,w,h)=>{
  c.fillStyle='#a9c1d9';c.fillRect(0,0,w,h)
  const s=w/4
  for(let z=0;z<4;z++)for(let x=0;x<4;x++){
   const id=x+z*4,k=100+rand(id+500)*20,X=x*s,Y=z*s
   const g=c.createLinearGradient(X,Y,X+s,Y+s)
   g.addColorStop(0,rgb(k+21,k+44,k+67));g.addColorStop(1,rgb(k+3,k+22,k+47))
   c.fillStyle=g;c.fillRect(X+3,Y+3,s-6,s-6)
   c.fillStyle='rgba(237,247,255,.24)';c.fillRect(X+4,Y+4,s-8,1.5);c.fillRect(X+4,Y+4,1.5,s-8)
   // Thin snow accumulation in the seams, not slippery physics.
   for(let i=0;i<48;i++){
    const v=id*61+i,xx=X+rand(v+195)*s,yy=Y+(i%2?s-5:2)+rand(v+485)*5
    c.fillStyle=i%5?'rgba(233,246,255,.40)':'rgba(255,255,255,.7)'
    c.fillRect(xx,yy,2+rand(v+112)*6,1+rand(v+52)*4)
   }
  }
  dust(c,w,h,6000,450,.13)
 })
}
export function winterSnow(){
 return canvasTexture((c,w,h)=>{
  const g=c.createLinearGradient(0,0,w,h);g.addColorStop(0,'#f3faff');g.addColorStop(.56,'#dcecff');g.addColorStop(1,'#bdcfe8')
  c.fillStyle=g;c.fillRect(0,0,w,h);dust(c,w,h,6500,983,.14)
 },256,256)
}
function disc(c,x,y,r,col){
 c.fillStyle=col;c.beginPath();c.arc(x,y,r,0,TAU);c.fill()
}
function bow(c,x,y,s){
 // Satin folds, a bright knot, two loops and two ribbon tails.
 c.save();c.translate(x,y);c.scale(s,s)
 const red=c.createLinearGradient(0,-22,0,35);red.addColorStop(0,'#fc6255');red.addColorStop(.42,'#c91f33');red.addColorStop(1,'#7a1028')
 c.fillStyle=red
 for(const sign of [-1,1]){
  c.beginPath();c.moveTo(0,-2);c.bezierCurveTo(sign*13,-26,sign*37,-31,sign*31,-7);c.bezierCurveTo(sign*28,7,sign*12,8,0,-2);c.fill()
  c.beginPath();c.moveTo(sign*4,1);c.lineTo(sign*22,44);c.lineTo(sign*10,39);c.lineTo(sign*5,48);c.lineTo(-sign*1,5);c.closePath();c.fill()
  c.strokeStyle='rgba(255,164,141,.48)';c.lineWidth=1.4;c.beginPath();c.moveTo(sign*5,-1);c.quadraticCurveTo(sign*17,-15,sign*26,-12);c.stroke()
 }
 c.fillStyle='#f14a45';c.fillRect(-5,-7,10,14);c.restore()
}
export function garlandTexture(){
 return canvasTexture((c,w,h)=>{
  const cy=x=>55+30*Math.sin(Math.PI*x/w)
  // Evergreen needles and branch silhouette are baked into ONE transparent
  // wall panel shared by every decorated face.
  c.strokeStyle='#173b32';c.lineWidth=15;c.lineCap='round'
  c.beginPath();c.moveTo(0,cy(0));for(let x=1;x<=w;x+=4)c.lineTo(x,cy(x));c.stroke()
  for(let i=0;i<760;i++){
   const x=rand(i+100)*w,y=cy(x)+(rand(i+420)-.5)*19,dir=i%2?1:-1
   c.strokeStyle=['#183d35','#28664c','#42805d','#76957a'][i%4];c.lineWidth=1.2+rand(i+800)*2
   c.beginPath();c.moveTo(x,y);c.lineTo(x+dir*(4+rand(i+230)*17),y+(rand(i+70)-.5)*35);c.stroke()
  }
  for(let i=0;i<9;i++){
   const x=25+i*(w-50)/8,y=cy(x)+12+Math.sin(i*2.2)*4
   const glow=c.createRadialGradient(x,y,1,x,y,22);glow.addColorStop(0,'rgba(255,217,114,.75)');glow.addColorStop(.45,'rgba(255,177,51,.29)');glow.addColorStop(1,'rgba(255,177,51,0)')
   c.fillStyle=glow;c.fillRect(x-22,y-22,44,44)
   disc(c,x,y,6.5,'#ffc452');disc(c,x-1,y-1,4.3,'#fff5c5')
  }
  for(let i=0;i<3;i++){
   const x=75+i*181,y=cy(x)+58,red=i!==1
   c.strokeStyle='#e7bc70';c.lineWidth=2;c.beginPath();c.moveTo(x,cy(x)+8);c.lineTo(x,y-18);c.stroke()
   c.fillStyle='#d9af5a';c.fillRect(x-6,y-20,12,8)
   const g=c.createRadialGradient(x-7,y-8,1,x,y,18);g.addColorStop(0,red?'#ff9c91':'#9bf2bb');g.addColorStop(.35,red?'#df253f':'#199869');g.addColorStop(1,red?'#68152d':'#074532')
   c.fillStyle=g;c.beginPath();c.arc(x,y,18,0,TAU);c.fill()
   disc(c,x-6,y-7,3,'rgba(255,255,255,.62)')
  }
  bow(c,w/2,53,1.1)
 },512,224)
}
function flareTexture(){
 return canvasTexture((c,w,h)=>{
  const g=c.createRadialGradient(w/2,h/2,0,w/2,h/2,w/2);g.addColorStop(0,'rgba(255,240,199,.42)');g.addColorStop(.16,'rgba(251,225,169,.23)');g.addColorStop(.43,'rgba(196,218,255,.09)');g.addColorStop(1,'rgba(190,213,255,0)')
  c.fillStyle=g;c.fillRect(0,0,w,h)
 },128,128)
}
// All these static shapes are shared for the lifetime of the page. Individual
// rounds own and dispose the instance buffers and all materials/textures.
const pane=new T.PlaneGeometry(1,1)
const cone=new T.ConeGeometry(1,1,10)
const trunkGeo=new T.CylinderGeometry(.75,1,1,8)
const gem=new T.IcosahedronGeometry(1,0)
const moonGeo=new T.SphereGeometry(1,16,12)
const starShape=new T.Shape()
for(let i=0;i<10;i++){const a=Math.PI/2+i*TAU/10,r=i%2?.43:1;const x=Math.cos(a)*r,y=Math.sin(a)*r;i===0?starShape.moveTo(x,y):starShape.lineTo(x,y)}
starShape.closePath()
const starGeo=new T.ShapeGeometry(starShape)
const starPositions=[]
for(let i=0;i<140;i++){
 const az=rand(i+4200)*TAU,el=.12+rand(i+9000)*1.25,r=53
 starPositions.push(W/2+Math.cos(az)*Math.cos(el)*r,Math.sin(el)*r,H/2+Math.sin(az)*Math.cos(el)*r)
}
const skyStarsGeo=new T.BufferGeometry();skyStarsGeo.setAttribute('position',new T.Float32BufferAttribute(starPositions,3))

class StaticBatches{
 constructor(world){this.world=world;this.groups=new Map;this.dummy=new T.Object3D()}
 add(geometry,material,x,y,z,sx,sy,sz,ry=0){
  // One draw call per exact geometry/material combination.
  const key=geometry.uuid+material.uuid
  if(!this.groups.has(key))this.groups.set(key,{geometry,material,matrices:[]})
  const d=this.dummy;d.position.set(x,y,z);d.rotation.set(0,ry,0);d.scale.set(sx,sy,sz);d.updateMatrix()
  this.groups.get(key).matrices.push(d.matrix.clone())
 }
 finish(name){
  const out=[]
  for(const {geometry,material,matrices} of this.groups.values()){
   const m=new T.InstancedMesh(geometry,material,matrices.length);m.name=name
   for(let i=0;i<matrices.length;i++)m.setMatrixAt(i,matrices[i])
   m.instanceMatrix.needsUpdate=true;m.computeBoundingSphere();m.castShadow=false;m.receiveShadow=false
   this.world.add(m);out.push(m)
  }
  return out
 }
}
// Exposed faces only; decoration is non-collidable and does not alter the grid.
export function decoratedFaces(field){
 const result=[]
 for(let z=0;z<H;z++)for(let x=0;x<W;x++){
  const i=x+z*W;if(field[i]!==1)continue
  for(const [dx,dz,ry] of [[0,1,0],[1,0,Math.PI/2],[0,-1,Math.PI],[-1,0,-Math.PI/2]]){
   const a=x+dx,b=z+dz
   if(a<0||a>=W||b<0||b>=H||field[a+b*W]===1)continue
   // A little visual breathing room in long corridors.
   if(rand(i*17+dx*7+dz*5+84)<.18)continue
   result.push({i,x:x+.5+dx*.508,z:z+.5+dz*.508,ry,y:(x===0||x===W-1||z===0||z===H-1)?1.09:.87})
  }
 }
 return result
}
export function addChristmasScenery(owner,g){
 const world=owner.scene
 const mat=(color,roughness=.85)=>owner.ownMaterial(new T.MeshStandardMaterial({color,roughness}))
 const basic=(opts)=>owner.ownMaterial(new T.MeshBasicMaterial(opts))
 const pine=mat('#285c49'),snow=mat('#e1eefb'),trunk=mat('#684b42'),mountain=mat('#6b87ae')
 const light=basic({color:'#ffe1a0',toneMapped:false,side:T.DoubleSide})
 const garland=basic({map:owner.ownTexture(garlandTexture()),transparent:true,alphaTest:.028,depthWrite:false,side:T.FrontSide,toneMapped:false})
 const red=mat('#b22538',.38),green=mat('#167e5c',.38)
 const decor=new StaticBatches(world)
 for(const f of decoratedFaces(g.field))decor.add(pane,garland,f.x,f.y,f.z,.94,.411,1,f.ry)
 decor.finish('christmas-wall-garlands')
 const batch=new StaticBatches(world)
 function tree(x,z,h,seed,festive=false){
  batch.add(trunkGeo,trunk,x,h*.16,z,h*.08,h*.32,h*.08)
  for(let k=0;k<4;k++){
   const y=h*(.30+k*.18),size=h*(.31-k*.055),height=h*.41
   batch.add(cone,pine,x,y,z,size,height,size,rand(seed+k)*TAU)
   batch.add(cone,snow,x,y+height*.095,z,size*.86,height*.79,size*.86,rand(seed+k)*TAU)
   if(festive)for(let j=0;j<8;j++){
    const a=j*TAU/8+k*.65,rr=size*.72,yy=y-height*.10
    batch.add(gem,j%3?light:(k%2?red:green),x+Math.cos(a)*rr,yy,z+Math.sin(a)*rr,.045,.055,.045)
   }
  }
  if(festive){
   const r=h*.095,y=h*1.08
   batch.add(starGeo,light,x,y,z,r,r,r,0);batch.add(starGeo,light,x,y,z,r,r,r,Math.PI/2)
  }
 }
 // Perimeter forest: never place scenic objects in a playable cell.
 for(let i=0;i<18;i++){
  const a=TAU*i/18,rx=W*.5+2.8+rand(i+10)*1.2,rz=H*.5+2.5+rand(i+73)*1.3
  // positions on a rectangular perimeter rather than ellipses, to guarantee
  // no tree or branches lie inside the maze boundary.
  const cx=Math.cos(a),cz=Math.sin(a),scale=Math.min(rx/Math.max(.0001,Math.abs(cx)),rz/Math.max(.0001,Math.abs(cz)))
  tree(W*.5+cx*scale,H*.5+cz*scale,2.4+rand(i+19)*1.55,i,false)
 }
 // Festive landmarks at different sides of the map, always outside collision.
 tree(W/2+2,-3.8,4.9,87,true);tree(W+3.9,H/2+1.2,4.7,94,true);tree(-3.9,H-2.5,4.7,111,true)
 for(let i=0;i<12;i++){
  const a=i*TAU/12,rad=24+rand(i+19)*6,x=W/2+Math.cos(a)*rad,z=H/2+Math.sin(a)*rad,h=5+rand(i+300)*5,r=4+rand(i+650)*3
  batch.add(cone,mountain,x,h*.28-1,z,r,h,r,rand(i+669)*TAU)
  batch.add(cone,snow,x,h*.54-1,z,r*.47,h*.47,r*.47,rand(i+669)*TAU)
 }
 batch.finish('christmas-scenery')
 const stars=new T.Points(skyStarsGeo,owner.ownMaterial(new T.PointsMaterial({color:'#d7eaff',size:.07,sizeAttenuation:true,fog:false,transparent:true,opacity:.77,depthWrite:false,toneMapped:false})))
 stars.name='christmas-stars';world.add(stars)
 const moon=new T.Mesh(moonGeo,basic({color:'#e3efff',fog:false,toneMapped:false}));moon.name='christmas-moon';moon.position.set(W/2-14,17,H/2-29);moon.scale.setScalar(1.4);world.add(moon)
 const glow=new T.Sprite(owner.ownMaterial(new T.SpriteMaterial({map:owner.ownTexture(flareTexture()),transparent:true,depthWrite:false,fog:false,blending:T.AdditiveBlending,toneMapped:false})))
 glow.name='christmas-moon-glow';glow.position.copy(moon.position).multiplyScalar(.998);glow.scale.set(8,8,1);world.add(glow)
}
