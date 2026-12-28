"""The ground of the airfield from above: plain tarmac of small stones. 1 is one centimetre."""
import os, sys; sys.dont_write_bytecode = True; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from studio import *
out, P = given()
wide, high = P.get('wide', 960), P.get('high', 600)
fresh(wide, high, P.get('samples', 32), exposure=P.get('exposure', 0.0))
across = P.get('across', 90)
above(across)
sun(P.get('el', 30), 128, P.get('sun', 2.6), 1.2); air(strength=P.get('air', 0.5))
bpy.ops.mesh.primitive_plane_add(size=400); floor = bpy.context.object
m = paint('tarmac', (0.2, 0.22, 0.24), 0.86); n = Net(m); at = n.at()
big, mid, fine, grain = n.noise(at, 0.018, 3), n.noise(at, 0.09, 6, 0.6), n.noise(at, 0.9, 8, 0.7), n.noise(at, 5, 3, 0.6)
stones = n.new('ShaderNodeTexVoronoi'); stones.inputs['Scale'].default_value = P.get('stones', 2.6); n.join(at, stones.inputs['Vector'])
stone = n.op('SUBTRACT', 1, n.op('MULTIPLY', stones.outputs['Distance'], 1.5), True)
tone = n.op('ADD', n.op('MULTIPLY', big, 0.5), n.op('ADD', n.op('MULTIPLY', mid, 0.35), n.op('MULTIPLY', fine, 0.15)))
base = n.ramp(tone, (0.36, P.get('dark', (0.084, 0.098, 0.116))), (0.66, P.get('light', (0.116, 0.133, 0.155))))
# every stone has its own grey
shade = n.new('ShaderNodeSeparateColor'); n.join(stones.outputs['Color'], shade.inputs[0])
base = n.mix(base, (0.3, 0.32, 0.35), n.op('MULTIPLY', n.op('POWER', shade.outputs[0], 3.0), n.op('MULTIPLY', stone, P.get('speck', 0.12))))
b = m.node_tree.nodes['Principled BSDF']; n.join(base, b.inputs['Base Color'])
rough = n.op('ADD', n.op('MULTIPLY', stone, 0.55), n.op('ADD', n.op('MULTIPLY', fine, 0.3), n.op('MULTIPLY', grain, 0.15)))
n.join(n.bump(rough, P.get('bump', 0.22), 0.12), b.inputs['Normal'])
floor.data.materials.append(m)
draw(out)
