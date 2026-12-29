import * as T from './vendor/three.module.js'
import {W,H,center} from './engine.mjs'

// A blast carries the authoritative cells that were hit before crates changed.
// Older servers omit tiles, so use only active flames on the same four rays.
export function effectTiles(g,event){
 const valid=i=>Number.isInteger(i)&&i>=0&&i<W*H
 const origin=event.cell
 if(!valid(origin))return []
 if(Array.isArray(event.tiles))return [...new Set([origin,...event.tiles.filter(valid)])]
 const active=new Set(g.flames.filter(f=>f.owner===event.owner).map(f=>f.i))
 const out=[origin],ox=origin%W,oz=Math.floor(origin/W)
 for(const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1]])for(let n=1;n<=6;n++){
  const x=ox+dx*n,z=oz+dz*n,i=x+z*W
  if(x<0||x>=W||z<0||z>=H||!active.has(i)||g.field[i]===1)break
  out.push(i)
 }
 return out
}

export const FX_LIMITS=Object.freeze({fire:384,smoke:180,debris:160})
const TAU=Math.PI*2,rand=(a,b)=>a+Math.random()*(b-a),clamp=(v,a,b)=>Math.min(b,Math.max(a,v))
const vertex=`
attribute vec3 offset;
attribute vec4 state; // size, age, rotation, seed
attribute float kind;
varying vec2 vUV;
varying vec4 vState;
varying float vKind;
void main(){
 vUV=uv;vState=state;vKind=kind;
 vec4 p=modelViewMatrix*vec4(offset,1.);
 float c=cos(state.z),s=sin(state.z);
 p.xy+=mat2(c,-s,s,c)*position.xy*state.x;
 gl_Position=projectionMatrix*p;
}
`
const noise=`
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float noise2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x),f.y);}
float fbm(vec2 p){return noise2(p)*.62+noise2(p*2.13+8.)*.26+noise2(p*4.41-3.)*.12;}
`
const fireFragment=`
varying vec2 vUV;varying vec4 vState;varying float vKind;
${noise}
void main(){
 vec2 p=vUV*2.-1.;
 float a=vState.y,seed=vState.w;
 float r=length(p);
 if(r>1.0)discard;
 float fade=pow(max(0.,1.-a),.8);
 vec3 col;float alpha;
 if(vKind>1.5){ // hot sparks
  alpha=(1.-smoothstep(.05,.98,r))*fade;
  col=mix(vec3(1.,.22,.025),vec3(1.5,1.1,.46),1.-r);
 }else if(vKind>.5){ // very short central flash
  alpha=pow(max(0.,1.-r),1.7)*fade*.95;
  col=vec3(1.6,1.,.36);
 }else{
  float n=fbm(p*3.5+vec2(seed*19.,-a*2.6));
  float shape=1.-smoothstep(.20,.98,r+(n-.53)*.46);
  float heat=clamp((1.-r)*.8+n*.6-a*.75,0.,1.);
  col=mix(vec3(.45,.035,.008),vec3(1.15,.32,.035),smoothstep(.05,.47,heat));
  col=mix(col,vec3(1.7,1.2,.5),smoothstep(.48,.85,heat));
  alpha=shape*fade*(.45+n*.65);
 }
 if(alpha<.009)discard;
 gl_FragColor=vec4(col,alpha);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}
`
const smokeFragment=`
varying vec2 vUV;varying vec4 vState;varying float vKind;
${noise}
void main(){
 vec2 p=vUV*2.-1.;
 float a=vState.y;
 if(length(p)>1.1)discard;
 float n=fbm(p*3.3+vec2(vState.w*23.,-a*.8));
 float r=length(p)+(.52-n)*.65;
 float alpha=(1.-smoothstep(.15,.99,r))*smoothstep(0.,.12,a)*pow(max(0.,1.-a),1.35)*(.23+.43*n);
 if(alpha<.01)discard;
 vec3 col=mix(vec3(.035,.033,.032),vec3(.24,.22,.20),n);
 col+=vec3(.18,.062,.012)*(1.-smoothstep(.06,.35,a));
 gl_FragColor=vec4(col,alpha);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}
`

class BillboardPool{
 constructor(scene,max,smoke=false){
  this.max=max;this.limit=max;this.items=Array.from({length:max},()=>({}));this.count=0
  const plane=new T.PlaneGeometry(1,1)
  const geo=new T.InstancedBufferGeometry()
  geo.index=plane.index.clone();geo.setAttribute('position',plane.attributes.position.clone());geo.setAttribute('uv',plane.attributes.uv.clone());plane.dispose()
  this.offset=new T.InstancedBufferAttribute(new Float32Array(max*3),3).setUsage(T.DynamicDrawUsage)
  this.state=new T.InstancedBufferAttribute(new Float32Array(max*4),4).setUsage(T.DynamicDrawUsage)
  this.kind=new T.InstancedBufferAttribute(new Float32Array(max),1).setUsage(T.DynamicDrawUsage)
  geo.setAttribute('offset',this.offset);geo.setAttribute('state',this.state);geo.setAttribute('kind',this.kind)
  geo.instanceCount=0
  const mat=new T.ShaderMaterial({vertexShader:vertex,fragmentShader:smoke?smokeFragment:fireFragment,transparent:true,depthWrite:false,depthTest:true,blending:smoke?T.NormalBlending:T.AdditiveBlending})
  this.mesh=new T.Mesh(geo,mat);this.mesh.visible=false;this.mesh.frustumCulled=false;this.mesh.renderOrder=smoke?3:4;scene.add(this.mesh)
 }
 add(x,y,z,vx,vy,vz,size,end,life,delay,kind,gravity=0,cellX=x,cellZ=z,clampTile=true){
  if(this.count>=this.limit)return
  Object.assign(this.items[this.count++],{x,y,z,vx,vy,vz,size,end,life,age:-delay,kind,gravity,cellX,cellZ,clampTile,seed:Math.random(),angle:rand(0,TAU),spin:rand(-1.7,1.7)})
 }
 update(dt){
  let n=0
  for(let i=0;i<this.count;){
   const p=this.items[i];p.age+=dt
   if(p.age>=p.life){this.items[i]=this.items[--this.count];this.items[this.count]=p;continue}
   i++
   if(p.age<0)continue
   p.vy-=p.gravity*dt;p.x+=p.vx*dt;p.y+=p.vy*dt;p.z+=p.vz*dt
   if(p.clampTile){p.x=clamp(p.x,p.cellX-.40,p.cellX+.40);p.z=clamp(p.z,p.cellZ-.40,p.cellZ+.40)}
   p.y=Math.max(.06,p.y)
   const a=clamp(p.age/p.life,0,1)
   this.offset.setXYZ(n,p.x,p.y,p.z);this.state.setXYZW(n,p.size+(p.end-p.size)*a,a,p.angle+p.spin*p.age,p.seed);this.kind.setX(n,p.kind);n++
  }
  this.mesh.geometry.instanceCount=n;this.mesh.visible=n>0
  if(n){this.offset.needsUpdate=this.state.needsUpdate=this.kind.needsUpdate=true}
 }
 dispose(){this.mesh.removeFromParent();this.mesh.geometry.dispose();this.mesh.material.dispose();this.count=0}
}

class DebrisPool{
 constructor(scene){
  this.items=Array.from({length:FX_LIMITS.debris},()=>({}));this.count=0;this.limit=this.items.length
  this.mesh=new T.InstancedMesh(new T.BoxGeometry(1,1,1),new T.MeshStandardMaterial({color:0xffffff,roughness:.94}),this.items.length)
  this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  // Prime the instanced-color material variant before the first explosion.
  this.mesh.setColorAt(0,new T.Color(0xffffff))
  this.mesh.instanceColor.setUsage(T.DynamicDrawUsage)
  this.mesh.count=0;this.mesh.visible=false;this.mesh.frustumCulled=false
  this.temp=new T.Object3D();this.color=new T.Color();scene.add(this.mesh)
 }
 burst(x,z,density=1){
  for(let j=0;j<Math.max(1,Math.round(16*density))&&this.count<this.limit;j++){
   const a=rand(0,TAU),v=rand(.45,1.6)
   Object.assign(this.items[this.count++],{x:x+rand(-.24,.24),y:rand(.20,.68),z:z+rand(-.24,.24),vx:Math.cos(a)*v,vz:Math.sin(a)*v,vy:rand(1.1,2.4),age:0,life:rand(.6,1.12),size:rand(.035,.115),angle:rand(0,TAU),spin:rand(-10,10),shade:rand(.6,1)})
  }
 }
 update(dt,field){
  for(let i=0;i<this.count;){
   const p=this.items[i];p.age+=dt
   if(p.age>=p.life){this.items[i]=this.items[--this.count];this.items[this.count]=p;continue}
   p.vy-=5.5*dt
   const x=p.x+p.vx*dt,z=p.z+p.vz*dt,cell=Math.floor(x)+Math.floor(z)*W
   if(field?.[cell]!==1&&field?.[cell]!==2){p.x=x;p.z=z}else{p.vx*=-.35;p.vz*=-.35}
   p.y+=p.vy*dt
   if(p.y<.045){p.y=.045;p.vy=Math.max(0,-p.vy*.22);p.vx*=.72;p.vz*=.72}
   const s=p.size*Math.min(1,(p.life-p.age)*6)
   this.temp.position.set(p.x,p.y,p.z);this.temp.rotation.set(p.angle+p.spin*p.age,p.angle+p.spin*p.age*.7,p.angle)
   this.temp.scale.set(s*.65,s*.42,s*2.5);this.temp.updateMatrix();this.mesh.setMatrixAt(i,this.temp.matrix)
   this.color.setRGB(.37*p.shade,.16*p.shade,.055*p.shade);this.mesh.setColorAt(i,this.color)
   i++
  }
  this.mesh.count=this.count;this.mesh.visible=this.count>0
  if(this.count){this.mesh.instanceMatrix.needsUpdate=true;this.mesh.instanceColor.needsUpdate=true}
 }
 dispose(){this.mesh.removeFromParent();this.mesh.dispose();this.mesh.geometry.dispose();this.mesh.material.dispose();this.count=0}
}
export class ExplosionEffects{
 constructor(scene){
  this.fire=new BillboardPool(scene,FX_LIMITS.fire);this.smoke=new BillboardPool(scene,FX_LIMITS.smoke,true);this.debris=new DebrisPool(scene)
  // Keep one non-shadow-casting light in the shader's light list so its
  // appearance never forces a shader recompile in the middle of a blast.
  this.light=new T.PointLight(0xff8938,0,5.5,2);this.light.position.set(0,.48,0);scene.add(this.light)
  this.flashes=Array.from({length:12},()=>({}));this.flashCount=0
  this.shake=0;this.time=0;this.density=1
 }
 setQuality(density){
  this.density=clamp(Number.isFinite(density)?density:1,.25,1)
  this.fire.limit=Math.max(1,Math.ceil(this.fire.max*this.density))
  this.smoke.limit=Math.max(1,Math.ceil(this.smoke.max*this.density))
  this.debris.limit=Math.max(1,Math.ceil(this.debris.items.length*this.density))
 }
 blast(g,ev){
  const n=count=>Math.max(1,Math.round(count*this.density))
  const [ox,oz]=center(ev.cell)
  for(const i of effectTiles(g,ev)){
   const [x,z]=center(i),d=Math.abs(x-ox)+Math.abs(z-oz),delay=d*.025
   for(let j=0;j<n(d===0?8:5);j++){
    const a=rand(0,TAU)
    this.fire.add(x+rand(-.18,.18),rand(.14,.44),z+rand(-.18,.18),Math.cos(a)*.34,rand(.35,.95),Math.sin(a)*.34,rand(.34,.65),rand(.85,1.3),rand(.32,.55),delay+rand(0,.055),0,0,x,z)
   }
   for(let j=0;j<n(3);j++)this.smoke.add(x+rand(-.15,.15),rand(.25,.48),z+rand(-.15,.15),rand(-.1,.1),rand(.24,.43),rand(-.1,.1),.35,rand(.95,1.45),rand(1.05,1.75),delay+.1+j*.065,0,0,x,z)
   for(let j=0;j<n(3);j++)this.fire.add(x+rand(-.16,.16),.3,z+rand(-.16,.16),rand(-.7,.7),rand(.6,2),rand(-.7,.7),rand(.035,.07),.018,rand(.4,.7),delay,2,3,x,z)
  }
  this.fire.add(ox,.35,oz,0,0,0,.55,1.55,.14,0,1,0,ox,oz)
  if(this.flashCount<this.flashes.length)Object.assign(this.flashes[this.flashCount++],{x:ox,z:oz,age:0,new:true})
 }
 fuse(x,z){
  for(let j=0;j<Math.max(1,Math.round(2*this.density));j++)this.fire.add(x+.144,.49,z,rand(-.30,.30),rand(.35,.8),rand(-.30,.30),rand(.025,.045),.008,rand(.13,.23),0,2,2.0,x,z)
 }
 crate(i){const [x,z]=center(i);this.debris.burst(x,z,this.density)}
 update(dt,camera,field,allowShake=true){
  this.time+=dt
  this.fire.update(dt);this.smoke.update(dt);this.debris.update(dt,field)
  let best=0;this.light.intensity=0
  for(let i=0;i<this.flashCount;){
   const p=this.flashes[i];p.age+=dt
   if(p.age>.42){this.flashes[i]=this.flashes[--this.flashCount];this.flashes[this.flashCount]=p;continue}
   const dist=Math.hypot(camera.position.x-p.x,camera.position.z-p.z)
   const power=13*Math.exp(-9*p.age),score=power/(1+dist*dist)
   if(score>best){best=score;this.light.position.set(p.x,.52,p.z);this.light.intensity=power}
   if(p.new){p.new=false;if(allowShake)this.shake=Math.max(this.shake,.022*Math.max(0,1-dist/6))}
   i++
  }
  this.shake*=Math.exp(-10*dt)
  if(allowShake&&this.shake>.0001){
   // Only add a tiny visual angular offset, never modify physics or yaw input.
   camera.rotation.x+=Math.sin(this.time*63)*this.shake
   camera.rotation.z+=Math.sin(this.time*79)*this.shake*.5
  }else this.shake=0
 }
 get count(){return this.fire.count+this.smoke.count+this.debris.count}
 dispose(){this.fire.dispose();this.smoke.dispose();this.debris.dispose();this.light.removeFromParent();this.light.dispose()}
}
