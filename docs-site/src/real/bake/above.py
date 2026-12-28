"""The picture above the clouds. above.py out.png json"""
import bpy, math, sys, time, json
from mathutils import Euler
args = sys.argv[sys.argv.index('--') + 1:]
out = args[0]; P = dict(wide=480, high=300, samples=16, el=11, rot=-100, alt=3000, strength=0.09, sun=0.6, ozone=1.0, aer=0.6, air=1.0, lens=28, pitch=96, yaw=0, exposure=0, dens=1.6, aniso=0.3, look='AgX - Medium High Contrast',
  cam=[0, -60, 9], volumes=[], bounces=10, step=1.0, tint=[1, 1, 1], film=False)
P.update(json.loads(args[1]) if len(args) > 1 else {})
class A: pass
p = A(); p.__dict__.update(P)
scene = bpy.context.scene
for o in list(bpy.data.objects): bpy.data.objects.remove(o)
scene.render.engine = 'CYCLES'
prefs = bpy.context.preferences.addons['cycles'].preferences
prefs.compute_device_type = 'METAL'; prefs.get_devices()
for d in prefs.devices: d.use = d.type == 'METAL'
c = scene.cycles; c.device = 'GPU'; c.samples = p.samples; c.use_denoising = True; c.volume_bounces = p.bounces; c.max_bounces = max(12, p.bounces)
c.volume_biased = True; c.volume_step_rate = p.step; c.volume_max_steps = 2048
scene.render.resolution_x, scene.render.resolution_y = p.wide, p.high
scene.render.film_transparent = p.film
scene.view_settings.view_transform = 'AgX'; scene.view_settings.look = p.look; scene.view_settings.exposure = p.exposure
world = bpy.data.worlds.new('w'); scene.world = world; world.use_nodes = True
n, l = world.node_tree.nodes, world.node_tree.links
sky = n.new('ShaderNodeTexSky'); sky.sky_type = 'MULTIPLE_SCATTERING'
sky.sun_elevation = math.radians(p.el); sky.sun_rotation = math.radians(p.rot); sky.altitude = p.alt; sky.sun_intensity = p.sun; sky.sun_disc = True
sky.ozone_density = p.ozone; sky.aerosol_density = p.aer; sky.air_density = p.air
bg = n['Background']; bg.inputs[1].default_value = p.strength; l.new(sky.outputs[0], bg.inputs[0])
m = bpy.data.materials.new('cloud'); m.use_nodes = True; N, L = m.node_tree.nodes, m.node_tree.links; N.clear()
o = N.new('ShaderNodeOutputMaterial'); v = N.new('ShaderNodeVolumePrincipled'); L.new(v.outputs[0], o.inputs['Volume'])
v.inputs['Color'].default_value = (*p.tint, 1); v.inputs['Anisotropy'].default_value = p.aniso; v.inputs['Density'].default_value = p.dens
for path in p.volumes:
    vol = bpy.data.volumes.new(path); vol.filepath = path; ob = bpy.data.objects.new(path, vol); scene.collection.objects.link(ob); vol.materials.append(m)
cam = bpy.data.cameras.new('c'); co = bpy.data.objects.new('c', cam); scene.collection.objects.link(co); scene.camera = co
cam.lens = p.lens; cam.clip_end = 9000
co.location = p.cam; co.rotation_euler = Euler((math.radians(p.pitch), 0, math.radians(p.yaw)))
scene.render.filepath = out; scene.render.image_settings.file_format = 'PNG'; scene.render.image_settings.color_mode = 'RGBA' if p.film else 'RGB'
t = time.time(); bpy.ops.render.render(write_still=True); print('took', round(time.time() - t, 1), out)
