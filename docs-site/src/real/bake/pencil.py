"""A pencil that writes, seen from above: its tip is on the paper, and its other end comes up to the eye. 1 is one centimetre."""
import os, sys; sys.dont_write_bytecode = True; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from studio import *
out, P = given()
W, H = P.get('wide', 480), P.get('high', 400); fresh(W, H, 128, film=True, look='AgX - Medium High Contrast', exposure=0.25)
above(10.6, at=(4.45, 3.35)); sun(63, 128, 3.0, 5); air((0.66, 0.74, 0.9), 0.55)
panel((8, 8), (-6, 12, 14), (3, 3, 2), 420)
paint_, wood, lead = paint('paint', P.get('colour', (0.86, 0.42, 0.01)), 0.32, Coat_Weight=0.4), paint('wood', (0.72, 0.47, 0.24), 0.7), paint('lead', (0.03, 0.03, 0.035), 0.4)
steel, rubber = paint('steel', (0.72, 0.73, 0.75), 0.22, 1.0), paint('rubber', (0.75, 0.2, 0.17), 0.8)
catcher(0)
# it leans: 38 degrees up from the paper, towards the upper right
turned, up = math.radians(40), math.radians(38)
way = Vector((math.cos(up) * math.cos(turned), math.cos(up) * math.sin(turned), math.sin(up))); lies = way.to_track_quat('Z', 'Y').to_euler()
def cone(r1, r2, a, b, material, sides=6, spin=0.0):
    bpy.ops.mesh.primitive_cone_add(radius1=r1, radius2=r2, depth=b - a, vertices=sides, location=way * ((a + b) / 2)); ob = bpy.context.object
    ob.rotation_mode = 'QUATERNION'; ob.rotation_quaternion = way.to_track_quat('Z', 'Y') @ Euler((0, 0, spin)).to_quaternion(); ob.data.materials.append(material); return ob
R = 0.42
cone(0.015, 0.11, 0, 0.42, lead, 24); cone(0.11, R, 0.42, 1.75, wood, 24)
cone(R, R, 1.7, 9.4, paint_, 6, 0.35)
cone(R * 0.98, R * 0.98, 9.4, 10.1, steel, 48)
for a in (9.55, 9.75, 9.95): cone(R * 1.05, R * 1.05, a, a + 0.06, steel, 48)
cone(R * 0.92, R * 0.86, 10.1, 10.9, rubber, 48)
draw(out, True, cut=0.07)
