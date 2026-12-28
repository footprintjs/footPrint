"""An airfield with one runway, seen from its tower, and all that stands in line in front of it. The page puts them together (../../turns/field.ts): there x goes to the lower right, y to the lower left, and 10 are 1 here."""
import os, sys; sys.dont_write_bytecode = True; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from studio import *
out, P = given()
WHAT, FINE = P['what'], P.get('fine', 3)
left, top, w, h = P['frames'][WHAT]; film = WHAT != 'field'
paper = WHAT in ('plane', 'shade')
fresh(round(w * FINE), round(h * FINE), P.get('samples', 96), film=film, look='None' if paper else 'AgX - Medium High Contrast', view='Standard' if paper else 'AgX', exposure=P.get('exposure', 0.0 if paper else 0.55))
# x and y go down by a half for each 0.866 to the side: that is what one sees along the diagonal of a cube
SEEN = 10 * math.sqrt(1.5)
right, up, back = Vector((1, 1, 0)).normalized(), Vector((-1, 1, 2)).normalized(), Vector((1, -1, 1)).normalized()
cam = bpy.data.cameras.new('eye'); eye = link(bpy.data.objects.new('eye', cam)); bpy.context.scene.camera = eye
cam.type = 'ORTHO'; cam.ortho_scale = max(w, h) / SEEN; cam.clip_end = 500
eye.location = right * ((left + w / 2) / SEEN) - up * ((top + h / 2) / SEEN) + back * 120; eye.rotation_euler = back.to_track_quat('Z', 'Y').to_euler()
sun(P.get('el', 47), P.get('az', 208), 3.6 if paper else 4.2, 1.6); air((0.6, 0.74, 1.0), 0.6 if paper else 0.7)

def flat(size, at, material, z=0.0):
    bpy.ops.mesh.primitive_plane_add(size=1, location=(*at, z)); ob = bpy.context.object; ob.scale = (*size, 1); bpy.ops.object.transform_apply(location=False, rotation=False, scale=True); ob.data.materials.append(material); return ob
def tarmac(name, dark, light):
    m = paint(name, light, 0.9); n = Net(m); at = n.new('ShaderNodeNewGeometry').outputs['Position']; fine = n.noise(at, 9, 5, 0.75)
    colour = n.ramp(n.op('ADD', n.op('MULTIPLY', n.noise(at, 0.12, 4, 0.55), 0.6), n.op('MULTIPLY', fine, 0.4)), (0.36, dark), (0.66, light))
    b = m.node_tree.nodes['Principled BSDF']; n.join(colour, b.inputs['Base Color']); n.join(n.bump(fine, 0.3, 0.06), b.inputs['Normal']); return m

if WHAT == 'field':
    # as little as it can be: a lawn, one runway, the way to it, and the red lamps in front of which one waits
    grass = paint('grass', (0.1, 0.2, 0.03), 0.95); n = Net(grass); at = n.at()
    blades, soft = n.noise(at, 7, 6, 0.8), n.noise(at, 0.05, 3, 0.5)
    colour = n.ramp(n.op('ADD', n.op('MULTIPLY', soft, 0.7), n.op('MULTIPLY', blades, 0.3)), (0.38, (0.066, 0.142, 0.02)), (0.62, (0.108, 0.205, 0.034)))
    b = grass.node_tree.nodes['Principled BSDF']; n.join(colour, b.inputs['Base Color']); n.join(n.bump(blades, 0.5, 0.3), b.inputs['Normal'])
    flat((300, 300), (0, 0), grass)
    dark, white, yellow = tarmac('dark', (0.052, 0.058, 0.066), (0.074, 0.081, 0.09)), paint('white', (0.8, 0.81, 0.8), 0.7), paint('yellow', (0.84, 0.5, 0.03), 0.7)
    flat((13.4, 90), (0, 45), dark, 0.02); flat((8.6, 90), (0, -44.9), dark, 0.015)
    for x in (-6.2, 6.2): flat((0.3, 90), (x, 45), white, 0.03)
    for i in range(9): flat((0.36, 4.4), (0, 10.4 + i * 7.6), white, 0.03)
    flat((0.24, 80), (0, -44.6), yellow, 0.025)
    steel, glass = paint('steel', (0.55, 0.57, 0.6), 0.3, 1.0), paint('red', (0.42, 0.015, 0.008), 0.18)
    for i in range(6):
        x = (i - 2.5) * 1.42; rod(0.46, 0.1, (x, -3.0, 0.05), steel, 0.04, sides=32)
        bpy.ops.mesh.primitive_uv_sphere_add(radius=0.34, location=(x, -3.0, 0.08), segments=32, ring_count=16); bpy.ops.object.shade_smooth(); bpy.context.object.data.materials.append(glass)
    draw(out)
elif paper:
    S = P.get('size', 3.3)
    facets = [[(y * S, x * S, z * S) for x, y, z in one['corners']][::-1] for one in P['facets']]   # its nose looks along the runway
    every = [c for one in facets for c in one]; low, mid = min(z for _, _, z in every), (min(y for _, y, _ in every) + max(y for _, y, _ in every)) / 2
    def sheet(name, printed):
        m = bpy.data.materials.new(name); m.use_nodes = True; n = Net(m); b = n.N['Principled BSDF']; b.inputs['Roughness'].default_value = 0.92; b.inputs['Specular IOR Level'].default_value = 0.2
        plain = P.get('paper') or [((c / 255 + 0.055) / 1.055) ** 2.4 for c in (0xff, 0xe7, 0x9c)]
        through = n.new('ShaderNodeBsdfTranslucent'); both = n.new('ShaderNodeMixShader'); both.inputs[0].default_value = 0.3; b.inputs['Base Color'].default_value = through.inputs[0].default_value = (*plain, 1)
        if printed and not P.get('paper'):
            image = n.new('ShaderNodeTexImage'); image.image = bpy.data.images.load(P['print']); colour = n.mix(tuple(plain), image.outputs[0], n.mix((1, 1, 1), (0.12, 0.12, 0.12), n.new('ShaderNodeNewGeometry').outputs['Backfacing'])); n.join(colour, b.inputs['Base Color']); n.join(colour, through.inputs[0])
        n.join(b.outputs[0], both.inputs[1]); n.join(through.outputs[0], both.inputs[2]); n.join(both.outputs[0], n.N['Material Output'].inputs['Surface']); return m
    papers = [sheet('plain', False), sheet('printed', True)]
    for i, (one, corners) in enumerate(zip(P['facets'], facets)):
        mesh = bpy.data.meshes.new(f'p{i}'); mesh.from_pydata([(x, y - mid, z - low + P.get('over', 0.6)) for x, y, z in corners], [], [list(range(len(corners)))]); uv = mesh.uv_layers.new()
        for k, (across, along) in enumerate(one['places'][::-1]): uv.data[k].uv = ((across + 1) / 2, 1 - along)
        ob = link(bpy.data.objects.new(f'p{i}', mesh)); ob.data.materials.append(papers[one['printed']]); ob.visible_camera = WHAT == 'plane'
    if WHAT == 'shade': catcher()
    draw(out, True, 0.03 if WHAT == 'shade' else 0)
elif WHAT == 'cart':
    yellow, dark, steel, rubber, orange, white, black = paint('yellow', (0.85, 0.42, 0.01), 0.4, Coat_Weight=0.2), paint('dark', (0.05, 0.055, 0.062), 0.5), paint('steel', (0.6, 0.62, 0.65), 0.28, 1.0), paint('rubber', (0.012, 0.012, 0.013), 0.7), paint('orange', (0.8, 0.105, 0.006), 0.36, Coat_Weight=0.25), paint('white', (0.85, 0.86, 0.86), 0.4), paint('black', (0.015, 0.015, 0.017), 0.5)
    box((4.7, 8.4, 0.55), (0, 0, 1.45), yellow, 0.12); box((4.2, 7.9, 0.1), (0, 0, 1.76), dark, 0.04)
    for x in (-2.0, 2.0):
        for y in (-2.9, 2.9): rod(0.82, 0.6, (x, y, 0.82), rubber, 0.18, lies=(0, math.radians(90), 0)); rod(0.4, 0.66, (x, y, 0.82), steel, 0.05, lies=(0, math.radians(90), 0))
    rod(0.14, 2.6, (0, 5.2, 1.2), steel, lies=(math.radians(-104), 0, 0), sides=16)
    # the recorder, and beside it the tray for what is not written yet
    box((3.7, 3.3, 2.5), (0, 2.0, 3.05), orange, 0.24, parts=5)
    for x in (-1.45, 1.45): box((0.34, 3.34, 2.2), (x, 2.0, 3.05), white, 0.02); box((0.34, 3.0, 2.54), (x, 2.0, 3.05), white, 0.02)
    box((2.1, 0.34, 0.06), (0, 1.5, 4.32), black, 0.02); box((2.5, 0.7, 0.05), (0, 1.5, 4.3), steel, 0.02)
    rod(0.34, 0.12, (0, 2.9, 4.34), steel, 0.04)
    box((3.5, 3.5, 0.16), (0, -2.0, 1.86), steel, 0.05)
    for x in (-1.7, 1.7): box((0.12, 3.5, 0.7), (x, -2.0, 2.15), steel, 0.04)
    catcher(); draw(out, True, 0.03)
else:
    body, face, steel, brass, black, red = paint('body', (0.72, 0.03, 0.02), 0.22, Coat_Weight=0.6), paint('face', (0.93, 0.92, 0.88), 0.5), paint('steel', (0.7, 0.72, 0.75), 0.2, 1.0), paint('brass', (0.75, 0.5, 0.16), 0.24, 1.0), paint('black', (0.015, 0.015, 0.017), 0.4), paint('red', (0.7, 0.03, 0.01), 0.4)
    # it is built with its face to the front (-Y), and then all of it is turned to the tower
    ahead = (math.radians(90), 0, 0); Z = 2.75
    rod(2.05, 1.5, (0, 0, Z), body, 0.28, lies=ahead, parts=6); ring(1.95, 0.17, (0, -0.76, Z), steel, lies=ahead); rod(1.8, 0.06, (0, -0.76, Z), face, lies=ahead)
    for i in range(12):
        a = math.radians(i * 30); big = i % 3 == 0; ob = box((0.17 if big else 0.1, 0.05, 0.42 if big else 0.26), (1.48 * math.sin(a), -0.81, Z + 1.48 * math.cos(a)), black); ob.rotation_euler.y = a
    for a, long, thick in ((-58, 0.95, 0.2), (62, 1.35, 0.13)): a = math.radians(a); ob = box((thick, 0.06, long), (long * 0.46 * math.sin(a), -0.86, Z + long * 0.46 * math.cos(a)), black, 0.02); ob.rotation_euler.y = a
    rod(0.16, 0.16, (0, -0.88, Z), red, 0.03, lies=ahead)
    for side in (-1, 1):
        a = math.radians(33 * side); at = (2.55 * math.sin(a), 0, Z + 2.55 * math.cos(a))
        bpy.ops.mesh.primitive_uv_sphere_add(radius=0.92, location=at, segments=48, ring_count=24); bell = bpy.context.object; bell.scale = (1, 1, 0.62); bell.rotation_euler.y = a; bpy.ops.object.shade_smooth(); bell.data.materials.append(brass)
        leg = rod(0.17, 1.35, (1.35 * side, 0, 0.62), steel, sides=20); leg.rotation_euler.y = math.radians(-24 * side); bpy.ops.mesh.primitive_uv_sphere_add(radius=0.27, location=(1.62 * side, 0, 0.27)); bpy.ops.object.shade_smooth(); bpy.context.object.data.materials.append(steel)
    rod(0.1, 1.1, (0, 0, Z + 2.55), steel, sides=16); rod(0.3, 0.34, (0, 0, Z + 3.0), steel, 0.08, lies=(0, math.radians(90), 0))
    turn = bpy.data.objects.new('turn', None); link(turn)
    for ob in list(bpy.context.scene.objects):
        if ob.type == 'MESH': ob.parent = turn
    turn.rotation_euler.z = math.radians(P.get('turned', 38))
    catcher(); draw(out, True, 0.03)
