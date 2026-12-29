"""Generate an original human grip model in Blender 4.3+. No external assets.
Coordinates use the Three.js camera convention (+Y up, -Z forward).
The right hand's release shape key and mesh are exported for the browser.
Usage: blender -b --factory-startup --python tools/build_hands.py -- .
"""
import bpy, math, os, sys, json, struct, base64, random
from mathutils import Vector
from mathutils.noise import noise

ROOT=os.path.abspath(sys.argv[sys.argv.index('--')+1] if '--' in sys.argv else '.')
ASSET=os.path.join(ROOT,'assets'); PUB=os.path.join(ROOT,'public')
os.makedirs(ASSET,exist_ok=True); os.makedirs(PUB,exist_ok=True)
V=Vector
ANCHOR=V((.172,-.013,0))
BOMB=V((0,.054,-.073))

bpy.ops.object.select_all(action='SELECT');bpy.ops.object.delete(use_global=False)

# Right-hand sculpt reference: index -> little finger with differentiated
# lengths and tapered joint thickness. Thumb opposes the four fingers.
paths=[
 ('Index',[(.125,.061,.014),(.141,.093,-.035),(.112,.121,-.081),(.080,.129,-.111)],[.020,.020,.016,.012]),
 ('Middle',[(.147,.043,.027),(.161,.055,-.026),(.142,.069,-.087),(.113,.079,-.126)],[.022,.020,.017,.013]),
 ('Ring',[(.163,.018,.039),(.169,.016,-.015),(.151,.016,-.071),(.128,.028,-.113)],[.021,.019,.016,.012]),
 ('Little',[(.173,-.008,.043),(.161,-.034,-.001),(.142,-.036,-.050),(.119,-.023,-.083)],[.017,.017,.014,.011]),
 ('Thumb',[(.143,-.069,.084),(.116,-.028,.077),(.088,.022,.069),(.064,.070,.055)],[.032,.025,.020,.017])
]
paths=[(name,[V(p) for p in points],r) for name,points,r in paths]
transverse=V((.048,-.069,.029)).normalized()

def mesh_obj(name,verts,faces):
 m=bpy.data.meshes.new(name);m.from_pydata(verts,[],faces);m.update()
 o=bpy.data.objects.new(name,m);bpy.context.collection.objects.link(o)
 return o

def activate(o):
 bpy.ops.object.select_all(action='DESELECT');o.select_set(True);bpy.context.view_layer.objects.active=o

def ellipsoid(name,center,axes,radii,segments=24,rings=16):
 # A closed parametric surface, with oriented axes.
 ax,ay,az=axes
 verts=[center+az*radii[2]]
 for j in range(1,rings):
  phi=math.pi*j/rings
  for k in range(segments):
   a=2*math.pi*k/segments
   verts.append(center+ax*(radii[0]*math.sin(phi)*math.cos(a))+ay*(radii[1]*math.sin(phi)*math.sin(a))+az*(radii[2]*math.cos(phi)))
 verts.append(center-az*radii[2])
 last=len(verts)-1
 faces=[]
 for k in range(segments):
  faces.append((0,1+k,1+(k+1)%segments))
 for j in range(rings-2):
  a=1+j*segments;b=a+segments
  for k in range(segments):
   l=(k+1)%segments;faces.append((a+k,b+k,b+l,a+l))
 for k in range(segments):faces.append((last,1+(rings-2)*segments+(k+1)%segments,1+(rings-2)*segments+k))
 return mesh_obj(name,verts,faces)

def sweep(name,points,rs,ds=None,ref=None,sides=20):
 # Curved elliptical sections with end caps; consistent normals.
 verts=[];faces=[]
 if ds is None:ds=rs
 for i,p in enumerate(points):
  tangent=(points[min(i+1,len(points)-1)]-points[max(i-1,0)]).normalized()
  reference=ref if ref is not None else V((0,1,0))
  ax=(reference-tangent*reference.dot(tangent))
  if ax.length<.01: ax=V((1,0,0))-tangent*tangent.x
  ax.normalize();az=tangent.cross(ax).normalized()
  for k in range(sides):
   a=2*math.pi*k/sides;verts.append(p+ax*rs[i]*math.cos(a)+az*ds[i]*math.sin(a))
 for i in range(len(points)-1):
  for k in range(sides):
   a=i*sides+k;b=i*sides+(k+1)%sides
   faces.append((a,b,b+sides,a+sides))
 faces.append(tuple(reversed(range(sides))))
 faces.append(tuple(range((len(points)-1)*sides,len(points)*sides)))
 return mesh_obj(name,verts,faces)

# Smooth union of tapered wrist/palm and overlapping digit sweeps.
w=[V(x) for x in [(.242,-.206,.160),(.216,-.152,.123),(.195,-.103,.093),(.168,-.042,.058),(.148,.017,.031),(.137,.053,.012)]]
parts=[sweep('Palm',w,[.037,.042,.052,.066,.062,.045],[.026,.028,.033,.038,.030,.021],transverse,28)]
# Thenar and hypothenar pads give believable heel/palm form instead of a box.
for name,c,t,rs in [('Thenar',(.150,-.053,.079),(-.018,.075,-.029),(.033,.061,.025)),('PalmHeel',(.196,-.089,.099),(-.028,.092,-.041),(.044,.064,.027))]:
 tangent=V(t).normalized(); ax=(transverse-tangent*transverse.dot(tangent)).normalized();az=ax.cross(tangent).normalized()
 parts.append(ellipsoid(name,V(c),(ax,tangent,az),rs))
for name,pts,radii in paths:
 # Rounded finger tip and a buried base make the union continuous.
 d0=(pts[1]-pts[0]).normalized();d1=(pts[-1]-pts[-2]).normalized()
 sampled=[pts[0]-d0*radii[0]*.7];rr=[radii[0]*.76]
 for j,p in enumerate(pts):
  sampled.append(p);rr.append(radii[j])
  if j<len(pts)-1:
   sampled.append(p.lerp(pts[j+1],.52));rr.append((radii[j]+radii[j+1])*.5*.92)
 sampled.extend([pts[-1]+d1*radii[-1]*.52,pts[-1]+d1*radii[-1]*.84])
 rr.extend([radii[-1]*.74,radii[-1]*.30])
 parts.append(sweep(name,sampled,rr,[i*.86 for i in rr],sides=20))
 for p,r in zip(pts[:-1],radii[:-1]):
  parts.append(ellipsoid('Joint',p,(V((1,0,0)),V((0,1,0)),V((0,0,1))),(r*.95,r*.94,r*.88),16,10))
bpy.ops.object.select_all(action='DESELECT')
for o in parts:o.select_set(True)
bpy.context.view_layer.objects.active=parts[0];bpy.ops.object.join()
skin=bpy.context.object;skin.name='Right Hand | unified skin'
# Make source surface normals consistent before voxel union.
activate(skin)
bpy.ops.object.mode_set(mode='EDIT');bpy.ops.mesh.select_all(action='SELECT');bpy.ops.mesh.normals_make_consistent(inside=False);bpy.ops.object.mode_set(mode='OBJECT')
skin.data.remesh_voxel_size=.0024
skin.data.use_remesh_preserve_volume=True
bpy.ops.object.voxel_remesh()
mod=skin.modifiers.new('Sculpt smoothing','SMOOTH');mod.factor=.52;mod.iterations=5
bpy.ops.object.modifier_apply(modifier=mod.name)
skin.data.calc_loop_triangles()
target=4900
if len(skin.data.loop_triangles)>target:
 mod=skin.modifiers.new('Realtime triangle budget','DECIMATE');mod.ratio=target/len(skin.data.loop_triangles)
 bpy.ops.object.modifier_apply(modifier=mod.name)
for p in skin.data.polygons:p.use_smooth=True
skin.data.update()

def closest(p,a,b):
 d=b-a;t=max(0,min(1,(p-a).dot(d)/max(1e-9,d.length_squared)))
 c=a+d*t;return (p-c).length,t,c

# Artist-authored second pose. A smooth finger influence field deforms the
# distal digits into an open/release pose while leaving the wrist at rest.
relaxed=[]
for name,pts,rr in paths:
 if name=='Thumb':
  deltas=[(0,0,0),(.009,-.006,.006),(.032,-.013,.014),(.056,-.013,.022)]
 else:
  s={'Index':1.,'Middle':1.0,'Ring':.89,'Little':.73}[name]
  deltas=[(0,0,0),(.014*s,.009,.005),(.050*s,.017,.017),(.080*s,.017,.034)]
 relaxed.append([p+V(d) for p,d in zip(pts,deltas)])

def release(p):
 best=None
 for i,(name,pts,rs) in enumerate(paths):
  for j in range(len(pts)-1):
   dist,t,c=closest(p,pts[j],pts[j+1])
   rad=rs[j]*(1-t)+rs[j+1]*t
   score=dist/(rad+.006)
   if best is None or score<best[0]:
    best=(score,i,j,t,c)
 score,i,j,t,c=best
 if score>1.65:return p.copy()
 pts=paths[i][1]; dst=relaxed[i]
 u=j+t
 w=max(0,min(1,u/.8));w=w*w*(3-2*w)
 w*=max(0,min(1,(1.65-score)/.40))
 d1=(pts[j+1]-pts[j]).normalized();d2=(dst[j+1]-dst[j]).normalized()
 rot=d1.rotation_difference(d2)
 target=dst[j].lerp(dst[j+1],t)+rot@(p-c)
 return p.lerp(target,w)

# Color attributes (linear RGB), with subtle tonal variation instead of a
# flat pink solid. All textures/geometry are original procedural assets.
def lin(v):return v/12.92 if v<=.04045 else ((v+.055)/1.055)**2.4
def rgb(c):return tuple(lin(max(0,min(1,x))) for x in c)
def skin_color(p):
 # Warm undertones, modest mottling, redder knuckle surfaces.
 v=noise(p*83.7)*.032+noise(p*249.3)*.012
 warm=noise(p*17.0)*.028
 joints=0
 for _,pts,rr in paths:
  for j in (1,2):
   d=(p-pts[j]).length
   direction=(pts[j+1]-pts[j-1]).normalized()
   along=abs((p-pts[j]).dot(direction))
   joints=max(joints, math.exp(-((d-rr[j])/.012)**2)*.020 + math.exp(-(along/.0038)**2)*math.exp(-((d-rr[j])/.012)**2)*.018)
 return rgb((.74+v+warm+joints,.491+v*.85-warm*.1-joints*.35,.354+v*.70-joints*.55))
def set_colors(o,fn):
 col=o.data.color_attributes.new(name='Color',type='FLOAT_COLOR',domain='POINT')
 for v in o.data.vertices:col.data[v.index].color=(*fn(v.co),1)
 return col

def make_mat(name,roughness,attr=True,base=(.5,.5,.5),metal=0):
 m=bpy.data.materials.new(name);m.use_nodes=True
 n=m.node_tree.nodes;bs=n.get('Principled BSDF');bs.inputs['Roughness'].default_value=roughness
 bs.inputs['Metallic'].default_value=metal
 if attr:
  a=n.new('ShaderNodeVertexColor');a.layer_name='Color';m.node_tree.links.new(a.outputs['Color'],bs.inputs['Base Color'])
 else:bs.inputs['Base Color'].default_value=(*base,1)
 return m
skinmat=make_mat('Skin / warm vertex tone',.62)
# Preview-only subtle skin bump (the web renderer uses a small procedural bump map).
n=skinmat.node_tree.nodes; l=skinmat.node_tree.links
tex=n.new('ShaderNodeTexNoise');tex.inputs['Scale'].default_value=135;tex.inputs['Detail'].default_value=2
bump=n.new('ShaderNodeBump');bump.inputs['Strength'].default_value=.15;bump.inputs['Distance'].default_value=.001
l.new(tex.outputs['Fac'],bump.inputs['Height']);l.new(bump.outputs['Normal'],n.get('Principled BSDF').inputs['Normal'])
skin.data.materials.append(skinmat);set_colors(skin,skin_color)

# Distinct shallow, curved nail plates at distal joints; skin colored instead
# of white plastic. Nails deform with the same release shape.
nail_parts=[]
for name,pts,rads in paths:
 tangent=(pts[-1]-pts[-2]).normalized()
 dorsal=(pts[-1]-BOMB).normalized()
 dorsal=(dorsal-tangent*dorsal.dot(tangent)).normalized()
 cross=tangent.cross(dorsal).normalized()
 r=rads[-1]
 center=pts[-1]-tangent*(r*.48)+dorsal*(r*.84)
 nail_parts.append(ellipsoid(name+' nail',center,(cross,tangent,dorsal),(r*.68,r*.94,.0021),12,7))
bpy.ops.object.select_all(action='DESELECT')
for o in nail_parts:o.select_set(True)
bpy.context.view_layer.objects.active=nail_parts[0];bpy.ops.object.join();nails=bpy.context.object;nails.name='Right Hand | nails'
for p in nails.data.polygons:p.use_smooth=True
nailmat=make_mat('Natural nails',.44);nails.data.materials.append(nailmat)
set_colors(nails,lambda p:rgb((.78+noise(p*101)*.014,.56,.47)))

# Dark cloth sleeve with stitched-looking radial folds and a gathered cuff.
# Closed sleeve geometry from the lower frame to the sculpt's exposed wrist.
def cloth():
 pts=[V(x) for x in [(.400,-.530,.390),(.365,-.438,.341),(.312,-.310,.245),(.259,-.218,.172),(.210,-.127,.112),(.200,-.102,.099),(.192,-.083,.088)]]
 widths=[.111,.106,.100,.083,.068,.064,.064]
 depths=[.092,.085,.080,.069,.057,.052,.052]
 # More intermediate rings preserve fabric folds without heavy geometry.
 steps=[]
 for j in range(len(pts)-1):
  for k in range(4):
   t=k/4;steps.append((pts[j].lerp(pts[j+1],t),widths[j]*(1-t)+widths[j+1]*t,depths[j]*(1-t)+depths[j+1]*t))
 steps.append((pts[-1],widths[-1],depths[-1]))
 vs=[];faces=[];sides=24
 for i,(p,r,d) in enumerate(steps):
  tangent=(steps[min(i+1,len(steps)-1)][0]-steps[max(i-1,0)][0]).normalized()
  ax=(transverse-tangent*transverse.dot(tangent)).normalized();az=tangent.cross(ax).normalized()
  for k in range(sides):
   a=2*math.pi*k/sides
   cuff= max(0,(i-(len(steps)-9))/9)
   wr=1+.035*math.sin(i*.9+a*3)+.025*math.sin(i*1.8-a*5)+cuff*.043*math.cos(a*16)
   vs.append(p+ax*(r*wr*math.cos(a))+az*(d*wr*math.sin(a)))
 for i in range(len(steps)-1):
  for k in range(sides):
   a=i*sides+k;b=i*sides+(k+1)%sides;faces.append((a,b,b+sides,a+sides))
 faces.append(tuple(reversed(range(sides))))
 # Open, folded cuff lip instead of a flat disk intersecting the skin.
 last=V(steps[-1][0]);ring=len(vs)
 for k in range(sides):vs.append(last+(vs[ring-sides+k]-last)*.90)
 for k in range(sides):
  other=(k+1)%sides;faces.append((ring-sides+k,ring-sides+other,ring+other,ring+k))
 o=mesh_obj('Right Hand | folded charcoal sleeve',vs,faces)
 for p in o.data.polygons:p.use_smooth=True
 return o
sleeve=cloth()
sleeve_mat=make_mat('Charcoal woven sleeve',.92)
sleeve.data.materials.append(sleeve_mat)
def cloth_color(p):
 v=.020*noise(p*115)+.032*noise(p*31)
 return rgb((.155+v,.165+v,.173+v))
set_colors(sleeve,cloth_color)
# User-editable shape keys, exported as a second pose to Three.js.
for o in (skin,nails):
 o.shape_key_add(name='Basis')
 key=o.shape_key_add(name='Release')
 for i,v in enumerate(o.data.vertices):key.data[i].co=release(v.co)
 key.value=0

# Localize the mesh around the same right-hand anchor used by the viewmodel.
# Shape key coordinates also need the same translation.
for o in (skin,nails,sleeve):
 if o.data.shape_keys:
  for kb in o.data.shape_keys.key_blocks:
   for v in kb.data:v.co-=ANCHOR
 else:
  for v in o.data.vertices:v.co-=ANCHOR
 o.data.update()
 o.location=ANCHOR
# Export indexed data (small base64 arrays, with native Three.js loading
# and no GLTFLoader dependency). Skin and nails include release positions.
def pack(values,fmt):
 return base64.b64encode(struct.pack('<'+fmt*len(values),*values)).decode('ascii')
def export_obj(o):
 mesh=o.data;mesh.calc_loop_triangles();mesh.update()
 col=mesh.color_attributes['Color']
 pos=[];norm=[];colors=[];uv=[];indices=[]
 # Shape-keyed meshes keep their original raw MeshVertex coordinates in
 # Blender. Basis has the NEW local origin. Reading mesh.vertices[].co for
 # those meshes exported the old world-space positions and moved the grip
 # outward twice when Three.js positioned the hand group.
 basis=mesh.shape_keys.key_blocks['Basis'] if mesh.shape_keys else None
 for v in mesh.vertices:
  p=basis.data[v.index].co if basis is not None else v.co
  pos.extend(p);norm.extend(v.normal);colors.extend(col.data[v.index].color[:3])
  uv.extend((p.x*4+p.z*1.3,p.y*4+p.z*1.6))
 for tri in mesh.loop_triangles:indices.extend(tri.vertices)
 data={'p':pack(pos,'f'),'n':pack(norm,'f'),'c':pack(colors,'f'),'uv':pack(uv,'f'),'i':pack(indices,'I'),'vertices':len(mesh.vertices),'triangles':len(indices)//3}
 if mesh.shape_keys:
  key=mesh.shape_keys.key_blocks['Release']
  data['release']=pack([x for v in key.data for x in v.co],'f')
  # Normals are recomputed for the release pose in Three.js when loaded.
 return data
payload={'skin':export_obj(skin),'nails':export_obj(nails),'sleeve':export_obj(sleeve)}
with open(os.path.join(PUB,'human-hand-asset.mjs'),'w') as f:
 f.write('// Original Blender-generated right-hand model, mirrored at runtime.\nexport const handAsset='+json.dumps(payload,separators=(',',':'))+'\n')
print('MODEL_STATS',[(k,v['vertices'],v['triangles']) for k,v in payload.items()],flush=True)

# Save a small, editable source scene with release morph and mesh materials.
# Model remains local around the right viewmodel anchor, with no external assets.
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ASSET,'maze-fuse-human-hand.blend'))

# Portable GLB (browser uses the compact module instead; no loader needed).
bpy.ops.export_scene.gltf(filepath=os.path.join(ASSET,'maze-fuse-human-hand.glb'),export_format='GLB')
