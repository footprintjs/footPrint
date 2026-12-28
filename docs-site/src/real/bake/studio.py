"""What all the small pictures share: the table, the light, the camera from above, and a few materials. 1 is one centimetre."""
import bpy, math, sys, time, json
from mathutils import Vector, Euler

def fresh(wide, high, samples, film=False, exposure=0.0, look='AgX - Medium High Contrast', view='AgX'):
    scene = bpy.context.scene
    for o in list(bpy.data.objects): bpy.data.objects.remove(o)
    scene.render.engine = 'CYCLES'
    prefs = bpy.context.preferences.addons['cycles'].preferences
    prefs.compute_device_type = 'METAL'; prefs.get_devices()
    for d in prefs.devices: d.use = d.type == 'METAL'
    c = scene.cycles; c.device = 'GPU'; c.samples = samples; c.use_denoising = True
    scene.render.resolution_x, scene.render.resolution_y = wide, high
    scene.render.film_transparent = film
    scene.view_settings.view_transform = view; scene.view_settings.look = look; scene.view_settings.exposure = exposure
    return scene

def link(ob): bpy.context.scene.collection.objects.link(ob); return ob

def above(across, at=(0, 0), lens=None, high=100):
    """A camera that looks straight down. `across` is how many centimetres it sees from left to right (or the longer side)."""
    cam = bpy.data.cameras.new('eye'); ob = link(bpy.data.objects.new('eye', cam))
    if lens: cam.lens = lens; ob.location = (at[0], at[1], across * lens / cam.sensor_width)
    else: cam.type = 'ORTHO'; cam.ortho_scale = across; ob.location = (at[0], at[1], high)
    cam.clip_end = 5000; bpy.context.scene.camera = ob; return ob

def sun(elevation=38, turned=125, strength=3.2, soft=2.0, colour=(1.0, 0.93, 0.82)):
    """`turned` is from where it shines, counted from the right against the clock."""
    lamp = bpy.data.lights.new('sun', 'SUN'); lamp.energy = strength; lamp.angle = math.radians(soft); lamp.color = colour
    ob = link(bpy.data.objects.new('sun', lamp))
    e, a = math.radians(elevation), math.radians(turned)
    to = Vector((math.cos(e) * math.cos(a), math.cos(e) * math.sin(a), math.sin(e)))
    ob.rotation_euler = to.to_track_quat('Z', 'Y').to_euler(); return ob

def air(colour=(0.42, 0.6, 0.95), strength=0.55):
    world = bpy.data.worlds.new('w'); bpy.context.scene.world = world; world.use_nodes = True
    b = world.node_tree.nodes['Background']; b.inputs[0].default_value = (*colour, 1); b.inputs[1].default_value = strength

def paint(name, colour, rough=0.5, metal=0.0, **more):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*colour, 1); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    for key, value in more.items(): b.inputs[key.replace('_', ' ')].default_value = value
    return m

class Net:
    """Writes a net of shader nodes as sums."""
    def __init__(self, material): self.t = material.node_tree; self.N, self.L = self.t.nodes, self.t.links
    def at(self, name='Object'): return self.new('ShaderNodeTexCoord').outputs[name]
    def new(self, kind): return self.N.new(kind)
    def join(self, a, b): self.L.new(a, b)
    def op(self, kind, a, b=None, clamp=False):
        x = self.new('ShaderNodeMath'); x.operation = kind; x.use_clamp = clamp
        for i, k in enumerate((a, b)):
            if k is None: continue
            if isinstance(k, (int, float)): x.inputs[i].default_value = k
            else: self.join(k, x.inputs[i])
        return x.outputs[0]
    def noise(self, at, scale, detail=4, rough=0.5):
        t = self.new('ShaderNodeTexNoise'); t.inputs['Scale'].default_value = scale; t.inputs['Detail'].default_value = detail; t.inputs['Roughness'].default_value = rough
        self.join(at, t.inputs['Vector']); return t.outputs[0]
    def ramp(self, x, *stops):
        r = self.new('ShaderNodeValToRGB'); e = r.color_ramp.elements
        while len(e) < len(stops): e.new(0.5)
        for one, (pos, col) in zip(e, stops): one.position = pos; one.color = (*col, 1) if len(col) == 3 else col
        self.join(x, r.inputs[0]); return r.outputs[0]
    def mix(self, a, b, f):
        m = self.new('ShaderNodeMix'); m.data_type = 'RGBA'
        for i, k in ((6, a), (7, b)):
            if isinstance(k, (tuple, list)): m.inputs[i].default_value = (*k, 1)
            else: self.join(k, m.inputs[i])
        if isinstance(f, (int, float)): m.inputs[0].default_value = f
        else: self.join(f, m.inputs[0])
        return m.outputs[2]
    def bump(self, height, strength=0.3, far=0.05):
        b = self.new('ShaderNodeBump'); b.inputs['Strength'].default_value = strength; b.inputs['Distance'].default_value = far
        self.join(height, b.inputs['Height']); return b.outputs[0]

def draw(path, film=False, cut=0.0):
    """With `film` there is nothing behind the things. `cut` takes away the faintest part of a shadow, so that the picture has no edge."""
    scene = bpy.context.scene
    scene.render.filepath = path; scene.render.image_settings.file_format = 'PNG'; scene.render.image_settings.color_mode = 'RGBA' if film else 'RGB'
    t = time.time(); bpy.ops.render.render(write_still=True); print('took', round(time.time() - t, 1), path)
    if cut:
        import numpy as np
        img = bpy.data.images.load(path); a = np.array(img.pixels[:], dtype=np.float32); a[3::4] = np.clip((a[3::4] - cut) / (1 - cut), 0, 1)
        img.pixels = a.tolist(); img.filepath_raw = path; img.file_format = 'PNG'; img.save()
def given():
    args = sys.argv[sys.argv.index('--') + 1:]
    return args[0], (json.loads(args[1]) if len(args) > 1 else {})

# ---- small things to build with
def box(size, at, material, round_=0.0, turned=0.0, parts=3):
    bpy.ops.mesh.primitive_cube_add(size=1, location=at); ob = bpy.context.object; ob.scale = size; ob.rotation_euler.z = math.radians(turned)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if round_: b = ob.modifiers.new('b', 'BEVEL'); b.width = round_; b.segments = parts; b.harden_normals = True
    for face in ob.data.polygons: face.use_smooth = bool(round_)
    ob.data.materials.append(material); return ob
def rod(radius, height, at, material, round_=0.0, sides=96, lies=None, parts=4):
    bpy.ops.mesh.primitive_cylinder_add(radius=radius, depth=height, location=at, vertices=sides); ob = bpy.context.object
    if lies: ob.rotation_euler = lies
    if round_: b = ob.modifiers.new('b', 'BEVEL'); b.width = round_; b.segments = parts; b.limit_method = 'ANGLE'; b.harden_normals = True
    for face in ob.data.polygons: face.use_smooth = True
    ob.data.materials.append(material); return ob
def ring(big, small, at, material, lies=None, sides=128):
    bpy.ops.mesh.primitive_torus_add(major_radius=big, minor_radius=small, location=at, major_segments=sides, minor_segments=24); ob = bpy.context.object
    if lies: ob.rotation_euler = lies
    for face in ob.data.polygons: face.use_smooth = True
    ob.data.materials.append(material); return ob
def words(text, size, at, material, turned=0.0, thick=0.004, font=None, tight=1.0, lies=None):
    c = bpy.data.curves.new(text, 'FONT'); c.body = text; c.size = size; c.align_x = 'CENTER'; c.align_y = 'CENTER'; c.extrude = thick; c.space_character = tight
    if font: c.font = bpy.data.fonts.load(font)
    ob = link(bpy.data.objects.new(text, c)); ob.location = at; ob.rotation_euler = lies or (0, 0, math.radians(turned)); c.materials.append(material); return ob
def catcher(z=0.0):
    bpy.ops.mesh.primitive_plane_add(size=400, location=(0, 0, z)); ob = bpy.context.object; ob.is_shadow_catcher = True; return ob
def panel(size, at, look, strength, colour=(1, 1, 1)):
    """A bright window for the metal to mirror."""
    lamp = bpy.data.lights.new('panel', 'AREA'); lamp.shape = 'RECTANGLE'; lamp.size, lamp.size_y = size; lamp.energy = strength; lamp.color = colour
    ob = link(bpy.data.objects.new('panel', lamp)); ob.location = at
    ob.rotation_euler = (Vector(at) - Vector(look)).to_track_quat('Z', 'Y').to_euler(); return ob
