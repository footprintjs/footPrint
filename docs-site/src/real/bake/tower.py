"""The tower of an airport, in the light of the same sun. 1 is one metre."""
import os, sys; sys.dont_write_bytecode = True; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from studio import *
out, P = given()
W, H = P.get('wide', 300), P.get('high', 460); fresh(W, H, 128, film=True, look='AgX - Medium High Contrast', exposure=0.35)
cam = bpy.data.cameras.new('eye'); eye = link(bpy.data.objects.new('eye', cam)); bpy.context.scene.camera = eye; cam.lens = 140
eye.location = (0, -118, 13); look = Vector((0, 0, 14.6)); eye.rotation_euler = (eye.location - look).to_track_quat('Z', 'Y').to_euler()
sun(38, 232, 4.2, 1); air((0.42, 0.62, 0.95), 0.75)
stone, white, glass, dark, red = paint('stone', (0.62, 0.6, 0.56), 0.8), paint('white', (0.86, 0.87, 0.88), 0.4), paint('glass', (0.02, 0.06, 0.12), 0.06, 0.0, Coat_Weight=1.0), paint('dark', (0.06, 0.065, 0.075), 0.5), paint('red', (0.75, 0.03, 0.01), 0.3)
def ringed(r1, r2, a, b, material, sides=8, smooth=False):
    bpy.ops.mesh.primitive_cone_add(radius1=r1, radius2=r2, depth=b - a, vertices=sides, location=(0, 0, (a + b) / 2), rotation=(0, 0, math.pi / sides)); ob = bpy.context.object
    for f in ob.data.polygons: f.use_smooth = smooth
    ob.data.materials.append(material); return ob
ringed(2.6, 2.1, 0, 19.2, stone)
for z in (5.5, 10.5, 15.5): ringed(2.72 - z * 0.026, 2.7 - z * 0.026, z, z + 0.16, dark)
for z in (3, 8, 13): box((0.7, 0.3, 1.5), (0.0, -2.42 + z * 0.026, z), glass)
ringed(2.4, 4.3, 19.2, 20.8, white); ringed(4.5, 4.5, 20.8, 21.25, white)
ringed(4.0, 5.0, 21.25, 24.3, glass)
for i in range(8):   # the bars between the windows
    a = 2 * math.pi * i / 8 + math.pi / 8; lo, hi = Vector((4.03 * math.cos(a), 4.03 * math.sin(a), 21.25)), Vector((5.03 * math.cos(a), 5.03 * math.sin(a), 24.3))
    bar = rod(0.11, (hi - lo).length, (lo + hi) / 2, white, sides=12); bar.rotation_euler = (hi - lo).to_track_quat('Z', 'Y').to_euler()
ringed(5.4, 5.3, 24.3, 24.9, white); ringed(3.2, 2.6, 24.9, 25.8, white)
# a rail around the walk, an antenna and a red light
for i in range(24):
    a = 2 * math.pi * i / 24; rod(0.035, 0.9, (4.75 * math.cos(a), 4.75 * math.sin(a), 21.7), white, sides=6)
ring(4.75, 0.05, (0, 0, 22.15), white, sides=48)
rod(0.07, 3.6, (0.9, 0, 27.4), white, sides=12); rod(0.05, 2.4, (-1.1, 0.4, 26.9), white, sides=12); rod(0.32, 0.5, (0, 0, 26.0), red, 0.1)
draw(out, True)
