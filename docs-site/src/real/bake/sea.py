"""The sea of clouds: a height for each place, and round heads on it. python: sea.py out.vdb json"""
import sys, os, json, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from air import noise, puffs, soft, save
args = sys.argv[sys.argv.index('--') + 1:]
out = args[0]; P = dict(seed=3, x=[-150, 150], y=[-64, 236], z=[-16, 46], voxel=0.75, tall=9, heads=8, small=5, level=-7, edge=2.2, towers=[], head=15, fine=5, rough=0.52, wisps=0.0, lean=0.0)
P.update(json.loads(args[1]) if len(args) > 1 else {})
t = time.time()
rng = np.random.default_rng(P['seed'])
(x0, x1), (y0, y1), (z0, z1), v = P['x'], P['y'], P['z'], P['voxel']
extent = (x1 - x0, y1 - y0, z1 - z0); shape = tuple(int(round(e / v)) for e in extent)
X = (np.arange(shape[0], dtype=np.float32) * v + x0)[:, None]; Y = (np.arange(shape[1], dtype=np.float32) * v + y0)[None, :]
Z = (np.arange(shape[2], dtype=np.float32) * v + z0)[None, None, :]
flat, wide = shape[:2] + (1,), (extent[0], extent[1], 1e-3)
height = P['level'] + P['tall'] * soft(rng, flat, wide, 60, 2) + P['heads'] * (puffs(rng, flat, wide, 26, 3) - 0.6)
for (tx, ty, tr, th) in P['towers']:
    near = np.clip(1 - ((X - tx) / tr) ** 2 - ((Y - ty) / (tr * 0.8)) ** 2, 0, 1) ** 0.75
    height = height + (near * th)[:, :, None]
# heads on all sides, also on those that stand upright
body = puffs(rng, shape, extent, P['head'], P['fine'], P['rough'])
density = np.clip((height + P['small'] * 1.6 * (body - 0.62) - Z) / P['edge'], 0, 1)
density *= density
if P['wisps']:
    density = np.clip(density - P['wisps'] * np.clip(soft(rng, shape, extent, 6, 4, 0.6) + 0.2, 0, 1) * (1 - density), 0, 1)
print('grid', shape, 'full', round(float((density > 0).mean()), 3), 'took', round(time.time() - t, 1))
save(density.astype(np.float32), v, (x0, y0, z0), out)
print('took', round(time.time() - t, 1), 'saved', round(os.path.getsize(out) / 1e6), 'MB')
