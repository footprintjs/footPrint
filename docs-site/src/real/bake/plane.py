"""The paper plane in the air, as it is folded on the page: plane.mjs hands over its corners and its print. Half of the sheet is 10 centimetres wide."""
import os, sys; sys.dont_write_bytecode = True; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from studio import *
out, P = given()
F = P['frame']; W = P.get('wide', 1120); H = round(W * F['height'] / F['width'])
fresh(W, H, 160, film=True, look='None', view='Standard', exposure=P.get('exposure', 0.0))   # paper keeps its own colour
S = 10
above(F['width'] * S, at=((F['x'] + F['width'] / 2) * S, -(F['y'] + F['height'] / 2) * S)); sun(38, 128, P.get('sun', 3.9), 2.5); air((0.66, 0.76, 1.0), P.get('air', 0.52))
panel((60, 30), (0, -60, -30), (0, 0, 0), P.get('below', 6000), (0.86, 0.92, 1.0))   # the clouds shine from below

def sheet(name, printed):
    """Paper takes the light, and lets a part of it through. Its back shows nothing but a trace of the print."""
    m = bpy.data.materials.new(name); m.use_nodes = True; n = Net(m); b = n.N['Principled BSDF']; b.inputs['Roughness'].default_value = 0.92; b.inputs['Specular IOR Level'].default_value = 0.2
    plain = tuple(((c / 255 + 0.055) / 1.055) ** 2.4 for c in (0xff, 0xe7, 0x9c))
    colour = None
    if printed:
        image = n.new('ShaderNodeTexImage'); image.image = bpy.data.images.load(P['print']); back = n.new('ShaderNodeNewGeometry').outputs['Backfacing']
        colour = n.mix(image.outputs[0], n.mix(plain, image.outputs[0], 0.12), back); n.join(colour, b.inputs['Base Color'])
    else: b.inputs['Base Color'].default_value = (*plain, 1)
    through = n.new('ShaderNodeBsdfTranslucent'); both = n.new('ShaderNodeMixShader'); both.inputs[0].default_value = P.get('through', 0.34)
    if colour: n.join(colour, through.inputs[0])
    else: through.inputs[0].default_value = (*plain, 1)
    n.join(b.outputs[0], both.inputs[1]); n.join(through.outputs[0], both.inputs[2]); n.join(both.outputs[0], n.N['Material Output'].inputs['Surface']); return m
papers = [sheet('plain', False), sheet('printed', True)]

for i, one in enumerate(P['facets']):
    # on the page y goes down, so that the corners go around the other way here
    corners = [(x * S, -y * S, z * S) for x, y, z in one['corners']][::-1]; places = one['places'][::-1]
    mesh = bpy.data.meshes.new(f'p{i}'); mesh.from_pydata(corners, [], [list(range(len(corners)))]); uv = mesh.uv_layers.new()
    for k, (across, along) in enumerate(places): uv.data[k].uv = ((across + 1) / 2, 1 - along)
    link(bpy.data.objects.new(f'p{i}', mesh)).data.materials.append(papers[one['printed']])
draw(out, True)
