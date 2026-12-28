"""The flight recorder, seen from the front: an orange box of steel with its name, a handle and one lamp. 1 is one centimetre."""
import os, sys; sys.dont_write_bytecode = True; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from studio import *
out, P = given()
W, H = P.get('wide', 900), P.get('high', 500); fresh(W, H, P.get('samples', 96), film=True, look='AgX - Medium High Contrast', exposure=P.get('exposure', 0.0))
cam = bpy.data.cameras.new('eye'); eye = link(bpy.data.objects.new('eye', cam)); bpy.context.scene.camera = eye
cam.lens = 165; eye.location = P.get('cam', (-16, -170, 34)); look = Vector((0.3, 0, 7.2)); eye.rotation_euler = (eye.location - look).to_track_quat('Z', 'Y').to_euler()
sun(46, 214, 3.4, 3); air((0.62, 0.7, 0.88), 0.42)
panel((30, 30), (-70, -60, 30), (0, 0, 6), 6500, (1, 0.98, 0.95)); panel((14, 40), (60, -40, 20), (0, 0, 6), 5000, (0.85, 0.92, 1))
orange, black, steel, white, dark = paint('orange', (0.8, 0.105, 0.006), 0.36, Coat_Weight=0.25, Coat_Roughness=0.25), paint('black', (0.02, 0.021, 0.024), 0.45), paint('steel', (0.62, 0.64, 0.67), 0.25, 1.0), paint('white', (0.85, 0.86, 0.86), 0.4), paint('dark', (0.01, 0.01, 0.012), 0.6)
def front(size, x, z, y, material, round_=0.0): return box((size[0], 0.12, size[1]), (x, y, z), material, round_)
box((30, 15, 11.4), (0, 0, 6.3), orange, 0.9, parts=6)
for x in (-11, 11): box((3.4, 15.4, 0.8), (x, 0, 0.4), black, 0.2)
# strips that shine in the light of a lamp
for x in (-12.2, -10.3): front((1.1, 11.5), x, 6.3, -7.47, white); box((1.1, 14.2, 0.1), (x, 0, 12.0), white)
# the plate with its name
front((15.4, 5.2), 0.2, 6.9, -7.5, black, 0.05)
F = P.get('font', '/System/Library/Fonts/Supplemental/Arial Bold.ttf')
up = (math.radians(90), 0, 0)
words('RECORDER', 2.7, (0.2, -7.6, 6.9), white, thick=0.02, font=F, tight=1.05, lies=up)
# the handle, on two feet
for x in (-5.2, 5.6): rod(0.42, 2.2, (x, 0, 13.0), steel, 0.05)
rod(0.66, 12.4, (0.2, 0, 14.3), black, 0.3, lies=(0, math.radians(90), 0))
# a lamp that is on
rod(0.95, 0.3, (11.2, -7.55, 6.9), steel, 0.08, lies=up)
green = paint('green', (0.02, 0.3, 0.1), 0.15); g = green.node_tree.nodes['Principled BSDF']; g.inputs['Emission Color'].default_value = (0.05, 1, 0.22, 1); g.inputs['Emission Strength'].default_value = 0.8
bpy.ops.mesh.primitive_uv_sphere_add(radius=0.72, location=(11.2, -7.72, 6.9), segments=40, ring_count=20); bpy.context.object.data.materials.append(green)
draw(out, True)
