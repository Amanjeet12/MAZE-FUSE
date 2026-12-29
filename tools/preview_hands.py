import bpy, math, sys, os, json, base64, struct
from mathutils import Vector
root=os.path.abspath(sys.argv[sys.argv.index('--')+1])
V=Vector
# Inspect the EXACT browser payload, not the Blender source pose. This
# catches export coordinate-space errors that a source .blend render misses.
bpy.ops.object.select_all(action='SELECT');bpy.ops.object.delete(use_global=False)
with open(os.path.join(root,'public','human-hand-asset.mjs')) as f:
 asset=json.loads(f.read().split('export const handAsset=',1)[1])
def decode(encoded,kind):
 raw=base64.b64decode(encoded);return struct.unpack('<'+kind*(len(raw)//4),raw)
for kind,a in asset.items():
 positions=decode(a['p'],'f');indices=decode(a['i'],'I');colors=decode(a['c'],'f')
 mesh=bpy.data.meshes.new(kind)
 mesh.from_pydata([positions[i:i+3] for i in range(0,len(positions),3)],[],
  [indices[i:i+3] for i in range(0,len(indices),3)])
 mesh.update()
 obj=bpy.data.objects.new(kind,mesh);bpy.context.collection.objects.link(obj)
 obj.location=V((.172,-.013,0))
 attr=mesh.color_attributes.new(name='Color',type='FLOAT_COLOR',domain='POINT')
 for i in range(len(mesh.vertices)):attr.data[i].color=(*colors[i*3:i*3+3],1)
 m=bpy.data.materials.new(kind);m.use_nodes=True
 nodes=m.node_tree.nodes;bs=nodes.get('Principled BSDF')
 bs.inputs['Roughness'].default_value={'skin':.62,'nails':.42,'sleeve':.92}[kind]
 c=nodes.new('ShaderNodeVertexColor');c.layer_name='Color'
 m.node_tree.links.new(c.outputs['Color'],bs.inputs['Base Color']);mesh.materials.append(m)
 for poly in mesh.polygons:poly.use_smooth=True

offset=V((0,-.290,-.85))
for o in list(bpy.context.scene.objects):
 if o.type!='MESH':continue
 original=o.location.copy()
 left=o.copy();left.data=o.data;bpy.context.collection.objects.link(left)
 left.location=offset+V((-original.x,original.y,original.z));left.scale.x=-1
 o.location=offset+original

def mat(name,rgba,rough,metal=0,em=0):
 m=bpy.data.materials.new(name);m.use_nodes=True
 bs=m.node_tree.nodes.get('Principled BSDF');bs.inputs['Base Color'].default_value=rgba
 bs.inputs['Roughness'].default_value=rough;bs.inputs['Metallic'].default_value=metal
 if em:bs.inputs['Emission Color'].default_value=rgba;bs.inputs['Emission Strength'].default_value=em
 return m
bm=mat('Bomb graphite',(.022,.033,.042,1),.36,.47)
steel=mat('Cap',(.10,.11,.12,1),.38,.5)
fuse=mat('Fuse',(.62,.36,.08,1),.68);spark=mat('Spark',(.95,.32,.03,1),.5,0,4)
c=offset+V((0,.054,-.073))
bpy.ops.mesh.primitive_uv_sphere_add(segments=48,ring_count=32,location=c,radius=.225*.58)
o=bpy.context.object;o.data.materials.append(bm)
for p in o.data.polygons:p.use_smooth=True
bpy.ops.mesh.primitive_cylinder_add(vertices=24,radius=.0487,depth=.0522,location=c+V((0,.20*.58,0)),rotation=(math.pi/2,0,0))
bpy.context.object.data.materials.append(steel)
curve=bpy.data.curves.new('Stylized fuse','CURVE');curve.dimensions='3D';curve.bevel_depth=.01;curve.bevel_resolution=3
spline=curve.splines.new('BEZIER');spline.bezier_points.add(2)
for p,xyz in zip(spline.bezier_points,[(0,.245,0),(.03,.355,0),(.144,.285,0)]):
 p.co=c+V(xyz)*.58;p.handle_left_type='AUTO';p.handle_right_type='AUTO'
o=bpy.data.objects.new('Fuse',curve);bpy.context.collection.objects.link(o);o.data.materials.append(fuse)
bpy.ops.mesh.primitive_uv_sphere_add(segments=16,ring_count=12,radius=.015,location=c+V((.144,.285,0))*.58)
bpy.context.object.data.materials.append(spark)

scene=bpy.context.scene
scene.world.color=(.23,.23,.23)
# A neutral floor-colored backdrop, rather than a fabricated performance screenshot.
bpy.ops.mesh.primitive_plane_add(size=20,location=(0,0,-3.3))
bpy.context.object.data.materials.append(mat('Backdrop',(.18,.21,.18,1),.95))
def area(name,loc,target,power,size):
 data=bpy.data.lights.new(name,'AREA');data.energy=power;data.shape='DISK';data.size=size
 o=bpy.data.objects.new(name,data);bpy.context.collection.objects.link(o);o.location=loc;o.rotation_euler=(V(target)-o.location).to_track_quat('-Z','Y').to_euler()
area('Key',(-1.6,2,1),c,100,3)
area('Fill',(1.5,.8,.2),c,48,2.5)
area('Rim',(0,1,-2),c,25,1.5)
camdata=bpy.data.cameras.new('Viewmodel camera');camdata.sensor_fit='VERTICAL';camdata.angle=math.radians(62)
cam=bpy.data.objects.new('Viewmodel camera',camdata);bpy.context.collection.objects.link(cam);scene.camera=cam
scene.render.engine='CYCLES';scene.cycles.samples=48;scene.cycles.use_denoising=False
scene.render.resolution_x=900;scene.render.resolution_y=510;scene.render.resolution_percentage=100
scene.view_settings.view_transform='AgX'
scene.render.image_settings.file_format='PNG';scene.render.filepath=os.path.join(root,'assets','preview.png')
bpy.ops.render.render(write_still=True)
