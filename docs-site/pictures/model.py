"""The white model of a flow, as a picture. See README.md.

blender -b --factory-startup -P model.py -- <out.png> --scene <name> --light day|night --size WxH --samples N

A frame and its ways are the flow. A tile that lies in a frame is a step. A print in a tile is a step that ran.
"""
import argparse, json, math, sys
import bpy, bmesh, mathutils
from bpy_extras.object_utils import world_to_camera_view

ask = argparse.ArgumentParser()
ask.add_argument('out'); ask.add_argument('--scene', required=True); ask.add_argument('--light', default='day')
ask.add_argument('--size', default='900x600'); ask.add_argument('--samples', type=int, default=48); ask.add_argument('--tall', action='store_true')
ask = ask.parse_args(sys.argv[sys.argv.index('--') + 1:])
W, H = map(int, ask.size.split('x')); DAY = ask.light == 'day'

# ---- The scenes. x is across, y goes away from the reader; one unit is the way from one step to the next.
# stones: where each frame stands and what kind it is. ways: from, to, and the corners between them.
# ran: the steps in the order of the walk. lit: the ones with a light (all that ran, if it is not there). line: a light on the ways between the lit ones.
def order(ran=(), **more):
    stones = {'add': (0, 5, 'step'), 'tier': (0, 4, 'step'), 'note': (0, 3, 'step'), 'pick': (0, 2, 'fork'), 'express': (-1.02, 1, 'step'), 'standard': (1.02, 1, 'step'), 'day': (0, 0, 'step')}
    ways = [('add', 'tier'), ('tier', 'note'), ('note', 'pick'), ('pick', 'express', (-1.02, 2)), ('pick', 'standard', (1.02, 2)), ('express', 'day', (-1.02, 0)), ('standard', 'day', (1.02, 0))]
    return dict(stones=stones, ways=ways, ran=ran, look=(.55, 1.84), wide=17.5, **more)
SLOW, FAST = ['add', 'tier', 'note', 'pick', 'standard', 'day'], ['add', 'tier', 'note', 'pick', 'express', 'day']
def kind(stones, ways, ran, wide=13.4, look=None, **more):
    xs, ys = [s[0] for s in stones.values()], [s[1] for s in stones.values()]
    return dict(stones=stones, ways=ways, ran=ran, wide=wide, look=look or ((min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2), **more)
def start(walk):
    """A long flow that goes away from the reader. Its forks open to both sides, and the run takes one of them."""
    stones, ways, ran = {}, [], []
    def add(name, x, y, k='step'): stones[name] = (x, y, k)
    add('a', 0, 0); add('b', 0, 1); add('c', 0, 2, 'fork'); add('l1', -1.02, 3); add('r1', 1.02, 3); add('d', 0, 4); add('e', 0, 5); add('f', 0, 6, 'fork')
    add('l2', -1.02, 7); add('r2', 1.02, 7); add('g', 0, 8); add('h', 0, 9, 'fork'); add('l3', -1.02, 10); add('r3', 1.02, 10); add('i', 0, 11); add('j', 0, 12); add('k', 0, 13)
    ways += [('a', 'b'), ('b', 'c'), ('d', 'e'), ('e', 'f'), ('g', 'h'), ('i', 'j'), ('j', 'k')]
    for fork, left, right, join in (('c', 'l1', 'r1', 'd'), ('f', 'l2', 'r2', 'g'), ('h', 'l3', 'r3', 'i')):
        y, z = stones[fork][1], stones[join][1]
        ways += [(fork, left, (-1.02, y)), (fork, right, (1.02, y)), (left, join, (-1.02, z)), (right, join, (1.02, z))]
    return dict(stones=stones, ways=ways, ran=['a', 'b', 'c', 'r1', 'd', 'e', 'f', 'l2', 'g', 'h', 'r3', 'i', 'j', 'k'] if walk else [],
                eye=(5.5, -14.5, 16, -25, 29, 39) if not ask.tall else (10, -14, 14, -29.5, 27, 52))
SCENES = {
  'start': start(True), 'start-plain': start(False),
  'order-draw': order(filled=[]), 'order-fill': order(filled=['add', 'tier', 'note'], floats='pick'), 'order-run': order(SLOW),
  'order-why': order(SLOW, lit=['add', 'tier', 'pick', 'standard', 'day'], line=True), 'order-fix': order(FAST, new='tier'), 'order-back': order(SLOW, lit=['add', 'tier']),
  'steps': kind({'add': (0, 0, 'step'), 'tier': (1, 0, 'step'), 'day': (2, 0, 'step')}, [('add', 'tier'), ('tier', 'day')], ['add', 'tier', 'day']),
  'fork': kind({'tier': (0, 0, 'step'), 'pick': (1.1, 0, 'fork'), 'express': (2.2, .56, 'step'), 'standard': (2.2, -.56, 'step')},
               [('tier', 'pick'), ('pick', 'express', (1.1, .56)), ('pick', 'standard', (1.1, -.56))], ['tier', 'pick', 'express']),
  'default': kind({'tier': (0, 0, 'step'), 'pick': (1.1, 0, 'fork'), 'express': (2.2, .56, 'step'), 'standard': (2.2, -.56, 'step')},
                  [('tier', 'pick'), ('pick', 'express', (1.1, .56)), ('pick', 'standard', (1.1, -.56))], ['tier', 'pick', 'standard']),
  'several': kind({'read': (0, 0, 'step'), 'extras': (1.1, 0, 'fork'), 'wrap': (2.3, 1.12, 'step'), 'insure': (2.3, 0, 'step'), 'cool': (2.3, -1.12, 'step')},
                  [('read', 'extras'), ('extras', 'wrap', (1.1, 1.12)), ('extras', 'insure'), ('extras', 'cool', (1.1, -1.12))], ['read', 'extras', 'insure'], also=[('wrap', 'extras')]),
  'together': kind({'order': (0, 0, 'step'), 'stock': (1.3, 1.12, 'step'), 'card': (1.3, 0, 'step'), 'address': (1.3, -1.12, 'step'), 'confirm': (2.6, 0, 'step')},
                   [('order', 'card'), ('order', 'stock', (.65, 0), (.65, 1.12)), ('order', 'address', (.65, 0), (.65, -1.12)), ('card', 'confirm'), ('stock', 'confirm', (1.95, 1.12), (1.95, 0)), ('address', 'confirm', (1.95, -1.12), (1.95, 0))],
                   ['order', 'card', 'confirm'], also=[('stock', 'order'), ('address', 'order')]),
  'each': kind({'open': (0, 0, 'step'), 'pack': (1.3, 0, 'three'), 'send': (2.6, 0, 'step')}, [('open', 'pack'), ('pack', 'send')], ['open', 'pack', 'send']),
  'loop': kind({'draft': (0, 0, 'step'), 'check': (1.25, 0, 'step')}, [('draft', 'check'), ('check', 'draft', (1.25, .85), (0, .85))], ['draft', 'check'], prints={'draft': 3, 'check': 3}, look=(.625, .22)),
  'ask': kind({'claim': (0, 0, 'step'), 'person': (1, 0, 'round'), 'pay': (2.2, 0, 'step')}, [('claim', 'person'), ('person', 'pay')], ['claim', 'person'], gap=('person', 'pay'), look=(1.1, 0)),
  'inside': kind({'add': (0, 0, 'step'), 'pay': (1.38, 0, 'inner'), 'send': (2.76, 0, 'step')}, [('add', 'pay'), ('pay', 'send')], ['add', 'pay', 'send']),
  'again': kind({'add': (0, 0, 'step'), 'charge': (1.15, 0, 'step')}, [('add', 'charge')], ['add', 'charge'], prints={'charge': 3}, dark={'charge': 2}, look=(.575, 0)),
  'aside': kind({'take': (0, 0, 'step'), 'thanks': (2.1, 0, 'step'), 'mail': (1.05, -.95, 'step')}, [('take', 'thanks'), ('take', 'mail', (0, -.95))], ['take', 'thanks'], also=[('mail', 'take')], look=(1.05, -.42)),
  'stream': kind({'question': (0, 0, 'step'), 'answer': (1, 0, 'step')}, [('question', 'answer')], ['question', 'answer'], words=(1.66, 0), look=(1.2, 0)),
  'one': kind({'tier': (0, 0, 'step')}, [], ['tier'], wide=5.2),
}
S = SCENES[ask.scene]; UNIT = 3.5
def at(name): x, y, _ = S['stones'][name]; return mathutils.Vector((x * UNIT, y * UNIT))
FILLED, RAN, ALSO = S.get('filled', list(S['stones'])), list(S['ran']), dict(S.get('also', []))
LIT = S.get('lit', RAN + list(ALSO)); PRINTS, DARK = S.get('prints', {}), S.get('dark', {})

# ---- the tools
scene = bpy.context.scene
for one in list(bpy.data.objects): bpy.data.objects.remove(one)
def put(o): scene.collection.objects.link(o); return o
def material(name, colour, rough=.85, glow=0):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = (*colour, 1); b.inputs['Roughness'].default_value = rough; b.inputs['Specular IOR Level'].default_value = .2
    if glow: b.inputs['Emission Color'].default_value = (*colour, 1); b.inputs['Emission Strength'].default_value = glow
    return m
PLASTER = material('plaster', (.86, .855, .845)); TABLE = material('table', (.78, .775, .765) if DAY else (.30, .31, .33))
TILE = material('tile', (.55, .66, .78)); NEW = material('new', (.27, .45, .72))
AMBER = material('amber', (1.0, .43, .02), .7, 0 if DAY else 1.25)
def prism(name, outline, low, high):
    bm = bmesh.new(); vs = [bm.verts.new((x, y, low)) for x, y in outline]; f = bm.faces.new(vs)
    top = bmesh.ops.extrude_face_region(bm, geom=[f]); bmesh.ops.translate(bm, vec=(0, 0, high - low), verts=[v for v in top['geom'] if isinstance(v, bmesh.types.BMVert)])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); mesh = bpy.data.meshes.new(name); bm.to_mesh(mesh); bm.free(); return bpy.data.objects.new(name, mesh)
def rounded(w, d, r, fine=10):
    if min(w, d) <= 2 * r: return [(w / 2 * math.cos(math.tau * k / 64), d / 2 * math.sin(math.tau * k / 64)) for k in range(64)]
    made = []
    for cx, cy, a in ((w / 2 - r, d / 2 - r, 0), (-w / 2 + r, d / 2 - r, 90), (-w / 2 + r, -d / 2 + r, 180), (w / 2 - r, -d / 2 + r, 270)):
        made += [(cx + r * math.cos(math.radians(a + 90 * k / fine)), cy + r * math.sin(math.radians(a + 90 * k / fine))) for k in range(fine + 1)]
    return made
def smooth(o, width, segments=3):
    m = o.modifiers.new('edge', 'BEVEL'); m.width, m.segments, m.limit_method, m.angle_limit = width, segments, 'ANGLE', math.radians(50); return o
def cut(o, tool):
    tool.hide_render = True; put(tool); m = o.modifiers.new('cut', 'BOOLEAN'); m.operation, m.object, m.solver = 'DIFFERENCE', tool, 'EXACT'
    o.modifiers.move(len(o.modifiers) - 1, 0)
def strip(points, width, bend=.55, fine=8):
    """The outline of a way along these points, with round corners."""
    line = [points[0]]
    for a, b, c in zip(points, points[1:], points[2:]):
        into, out = (b - a).normalized(), (c - b).normalized()
        if abs(into.cross(out)) < 1e-6: continue
        r = min(bend, (b - a).length / 2.01, (c - b).length / 2.01); p, q = b - into * r, b + out * r
        for k in range(fine + 1): t = k / fine; line.append((1 - t) ** 2 * p + 2 * t * (1 - t) * b + t * t * q)
    line.append(points[-1]); left, right = [], []
    for i, p in enumerate(line):
        a, b = line[max(0, i - 1)], line[min(len(line) - 1, i + 1)]; n = (b - a).normalized(); n = mathutils.Vector((-n.y, n.x)) * width / 2
        left.append(tuple(p + n)); right.append(tuple(p - n))
    return left + right[::-1]

# ---- the boot: the same one as in the snow of foottrace
BOOT = [(-1.0, .02), (-.965, .17), (-.83, .265), (-.56, .29), (-.27, .25), (.03, .265), (.33, .345), (.62, .365), (.85, .275), (.975, .11), (.995, -.04), (.94, -.19), (.76, -.31), (.5, -.335), (.24, -.27), (-.02, -.2), (-.27, -.2), (-.56, -.26), (-.83, -.245), (-.965, -.14)]
def sole(foot, fine=5):
    n = len(BOOT); made = []
    for i in range(n):
        a, b, c, d = (BOOT[(i + k) % n] for k in (-1, 0, 1, 2))
        for t in (k / fine for k in range(fine)):
            made.append(tuple(.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t ** 3) * (1 if j == 0 else foot) for j in (0, 1)))
    return made if foot > 0 else made[::-1]
def bar(u0, u1, poly):
    def clip(points, keep, edge):
        made = []
        for (ax, ay), (bx, by) in zip(points, points[1:] + points[:1]):
            if keep(ax): made.append((ax, ay))
            if keep(ax) != keep(bx): t = (edge - ax) / (bx - ax); made.append((edge, ay + (by - ay) * t))
        return made
    return clip(clip([(px * .93, py * .84) for px, py in poly], lambda v: v >= u0, u0), lambda v: v <= u1, u1)
def print_in(tile, x, y, top, turn, foot, size, lit):
    """Cuts a boot into the tile. With a light, its ground and its tread are amber."""
    outline = [(px * size, py * size) for px, py in sole(foot)]
    def here(o, colour=None):
        o.location, o.rotation_euler = (x, y, top), (0, 0, turn)
        if colour: o.data.materials.append(colour)
        return o
    cut(tile, here(prism('cut', outline, -.075, .2)))
    if not lit: return
    for u0 in [-.86, -.68, -.50] + [-.02 + .165 * k for k in range(6)]:
        inside = bar(u0, u0 + .085, sole(foot))
        if len(inside) > 2: put(here(prism('rib', [(px * size, py * size) for px, py in inside], -.06, -.022), AMBER))
    put(here(prism('ground', [(px * .985, py * .985) for px, py in outline], -.074, -.056), AMBER))
    if not DAY:
        lamp = bpy.data.lights.new('lamp', 'POINT'); lamp.energy, lamp.color, lamp.shadow_soft_size = 26 * size ** 2, (1.0, .52, .12), .25
        put(bpy.data.objects.new('lamp', lamp)).location = (x, y, top + .35)

# ---- the ways between the frames
SIZE, THICK, TOP, RIM, DEEP, WAY = 2.5, .26, .52, .17, .17, .44
THREE, INNER = 3 * 1.86 + .42, 4.9
def reach(name, along):
    """How far it is from the middle of a frame to its edge, this way."""
    k = S['stones'][name][2]
    if k == 'fork': return SIZE * .94 / math.sqrt(2) - .16
    if k == 'three' and abs(along.y) > .5: return THREE / 2 - .1
    if k == 'inner' and abs(along.x) > .5: return INNER / 2 - .1
    return SIZE / 2 - .1
def way(a, b):
    corners = next(w[2:] for w in S['ways'] if w[:2] == (a, b)); points = [at(a)] + [mathutils.Vector(c) * UNIT for c in corners] + [at(b)]
    first, last = (points[1] - points[0]).normalized(), (points[-1] - points[-2]).normalized()
    points[0], points[-1] = points[0] + first * reach(a, first), points[-1] - last * reach(b, last); return points
for a, b, *_ in S['ways']:
    points = way(a, b); parts = [points]
    if S.get('gap') == (a, b):  # the way is open here: nobody can go on yet
        (p, q), on = points, (points[1] - points[0]).normalized(); parts = [[p, p + on * .55], [q - on * .35, q]]
    for part in parts:
        o = prism('way', strip(part, WAY), TOP - THICK + .03, TOP - .05); o.data.materials.append(PLASTER); put(smooth(o, .02, 2))
    on_way = a in RAN and b in RAN and RAN.index(b) == RAN.index(a) + 1
    if S.get('line') and on_way:
        line = prism('line', strip(points, .1), TOP - .05, TOP - .035); line.data.materials.append(AMBER); put(line)

# ---- the frames, their tiles and the prints in them
def turned(o, x, y, z, k): o.location = (x, y, z); o.rotation_euler = (0, 0, math.radians(45) if k == 'fork' else 0); return o
def towards(name):
    """A print points the way that the walk takes: on to the next step, or as it came when it ends here."""
    if name in ALSO: points = way(ALSO[name], name)[-2:]
    else:
        i = RAN.index(name)
        if len(RAN) == 1: return 0
        points = way(name, RAN[i + 1])[:2] if i + 1 < len(RAN) else way(RAN[i - 1], name)[-2:]
    return math.atan2(points[1].y - points[0].y, points[1].x - points[0].x)
def tile(x, y, k, w, d, name, up=0, prints=1, size=.74, r=.18):
    """A step: a tile that lies in its frame, and the prints of the walk in it."""
    o = turned(prism(name + ' tile', rounded(w, d, r), -DEEP + .01, .012), x, y, TOP + up, k)
    o.data.materials.append(NEW if name == S.get('new') else TILE); put(o); smooth(o, .02)
    if name not in RAN and name not in ALSO: return
    turn = towards(name); foot = 1 if (RAN.index(name) if name in RAN else 1) % 2 else -1; across = mathutils.Vector((-math.sin(turn), math.cos(turn)))
    for n in range(prints):
        lit = name in LIT and n >= DARK.get(name, 0); MADE.setdefault(name, []).append(lit)
        aside = across * ((prints - 1) / 2 - n) * .74 if prints > 1 else across * 0
        print_in(o, x + aside.x, y + aside.y, TOP + .012, turn, foot * (-1) ** n, size if prints == 1 else .60, lit)
FRAMES, MADE = {}, {}
for name, (_, _, k) in S['stones'].items():
    x, y = at(name); w, d = {'fork': (SIZE * .94,) * 2, 'three': (SIZE, THREE), 'inner': (INNER, SIZE * 1.12)}.get(k, (SIZE, SIZE)); r = SIZE / 2 if k == 'round' else .3
    frame = turned(prism(name, rounded(w, d, r), 0, THICK), x, y, TOP - THICK, k); frame.data.materials.append(PLASTER); FRAMES[name] = put(frame); smooth(frame, .03)
    foot = turned(prism(name + ' foot', rounded(w - .8, d - .8, r if k == 'round' else .2), 0, TOP - THICK), x, y, 0, k); foot.data.materials.append(PLASTER); put(foot)
    def room(rx, ry, rw, rd, rr): cut(frame, turned(prism(name + ' room', rounded(rw, rd, rr), -DEEP, .2), rx, ry, TOP, k))
    if k == 'three':
        for n in range(3):
            ty = y + (1 - n) * 1.86; room(x, ty, SIZE - 2 * RIM, 1.70, .2); tile(x, ty, k, SIZE - 2 * RIM - .05, 1.65, name, size=.62)
        continue
    if k == 'inner':  # a flow of its own, two steps long, in the place of one step
        for n, side in enumerate((-1, 1)):
            tx = x + side * 1.14; room(tx, y, 1.86, 1.86, .2); tile(tx, y, k, 1.81, 1.81, name, size=.62)
        room(x, y, .5, .3, .02); bridge = prism('bridge', rounded(.5, .3, .02), -DEEP, -.06); bridge.location = (x, y, TOP); bridge.data.materials.append(PLASTER); put(bridge)
        continue
    room(x, y, w - 2 * RIM, d - 2 * RIM, r if k == 'round' else .2)
    if name in FILLED or name == S.get('floats'):
        tile(x, y, k, w - 2 * RIM - .05, d - 2 * RIM - .05, name, up=1.15 if name == S.get('floats') else 0, prints=PRINTS.get(name, 1), r=r if k == 'round' else .18)
if S.get('words'):  # what a step hands out while it is still at work
    x, y = S['words'][0] * UNIT, S['words'][1] * UNIT
    for n, long in enumerate((.62, .84, .74, 1.0)):
        pill = prism('word', rounded(long, .34, .16), 0, .16); pill.location = (x + long / 2, y, 0); pill.data.materials.append(TILE); put(smooth(pill, .03)); x += long + .22

# ---- the table, the light and the camera
bpy.ops.mesh.primitive_plane_add(size=20000); bpy.context.object.data.materials.append(TABLE)
sun = bpy.data.lights.new('sun', 'SUN'); sun.angle = math.radians(6 if DAY else 10)
sun.energy, sun.color = (2.7, (1, .93, .84)) if DAY else (.34, (.62, .74, 1)); put(bpy.data.objects.new('sun', sun)).rotation_euler = (math.radians(50), math.radians(6), math.radians(-48))
world = bpy.data.worlds.new('air'); scene.world = world; world.use_nodes = True; back = next(n for n in world.node_tree.nodes if n.type == 'BACKGROUND')
back.inputs['Color'].default_value, back.inputs['Strength'].default_value = ((.86, .92, 1, 1), .55) if DAY else ((.12, .17, .32, 1), .30)
camera = bpy.data.cameras.new('camera'); camera.clip_end = 20000; view = put(bpy.data.objects.new('camera', camera)); scene.camera = view
if 'eye' in S:
    x, y, z, turn, down, camera.lens = S['eye']; eye = mathutils.Vector((x, y, z)); turn, down = math.radians(turn), math.radians(down)
    look = eye + 30 * mathutils.Vector((math.sin(turn), math.cos(turn), -math.tan(down)))
else:  # from the front and from above, without perspective: every step has the same size
    look = mathutils.Vector((S['look'][0] * UNIT, S['look'][1] * UNIT, .4)); tilt = math.radians(47); eye = look + 60 * mathutils.Vector((0, -math.cos(tilt), math.sin(tilt)))
    camera.type, camera.ortho_scale = 'ORTHO', S['wide'] * max(1, H / W)
view.location = eye; view.rotation_euler = (look - eye).to_track_quat('-Z', 'Y').to_euler()

scene.render.engine = 'CYCLES'; c = scene.cycles; c.samples, c.use_denoising, c.denoiser, c.max_bounces = ask.samples, True, 'OPENIMAGEDENOISE', 6
drivers = bpy.context.preferences.addons['cycles'].preferences
try: drivers.compute_device_type = 'METAL'; drivers.get_devices(); c.device = 'GPU'
except TypeError: pass
for one in drivers.devices: one.use = one.type != 'CPU'
scene.render.resolution_x, scene.render.resolution_y, scene.render.resolution_percentage, scene.render.filepath = W, H, 100, ask.out
scene.view_settings.view_transform = 'Standard'
bpy.context.view_layer.update()
def seen(point): p = world_to_camera_view(scene, view, mathutils.Vector(point)); return round(p.x * 100, 2), round((1 - p.y) * 100, 2)
def spot(name):
    """Where a frame is in the picture: its middle, its right edge and its lower edge, in percent. And how many prints are in it, and how many of them have a light."""
    edge = [seen(FRAMES[name].matrix_world @ mathutils.Vector(corner)) for corner in FRAMES[name].bound_box]; x, y = seen((*at(name), TOP)); made = MADE.get(name, [])
    return dict(x=x, y=y, right=max(x for x, _ in edge), bottom=max(y for _, y in edge), prints=len(made), lit=sum(made))
print('SPOTS ' + json.dumps({name: spot(name) for name in S['stones']}))
bpy.ops.render.render(write_still=True)
