"""A signal lamp from above: a steel ring and a dome of glass. `glow` is its colour, and without it the lamp is off."""
import os, sys; sys.dont_write_bytecode = True; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from studio import *
out, P = given()
S = P.get('px', 96); fresh(S, S, P.get('samples', 96), film=True, look='AgX - High Contrast'); above(2.6)
sun(38, 128, 2.4, 3); air((0.6, 0.7, 0.92), 0.6); panel((8, 8), (-8, 10, 16), (0, 0, 0), 240, (1, 0.98, 0.94))
steel, dark = paint('steel', (0.55, 0.57, 0.6), 0.24, 1.0), paint('dark', (0.02, 0.02, 0.024), 0.5)
glow = P.get('glow')
glass = paint('glass', P.get('colour', (0.03, 0.05, 0.045)), 0.08, 0.0, Coat_Weight=1.0)
if glow:
    e = glass.node_tree.nodes['Principled BSDF']; e.inputs['Emission Color'].default_value = (*glow, 1); e.inputs['Emission Strength'].default_value = P.get('strong', 2.2)
rod(1.24, 0.3, (0, 0, 0.15), dark, 0.05); ring(1.06, 0.15, (0, 0, 0.3), steel)
bpy.ops.mesh.primitive_uv_sphere_add(radius=0.95, location=(0, 0, 0.15), segments=64, ring_count=32); dome = bpy.context.object; dome.scale = (1, 1, 0.62)
for f in dome.data.polygons: f.use_smooth = True
dome.data.materials.append(glass)
draw(out, True)
