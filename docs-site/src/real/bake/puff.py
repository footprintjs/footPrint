"""One cloud on a fine day: large round heads on a flat floor, smaller heads on them, and soft edges. puff.py out.vdb json"""
import sys, os, json, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from air import puffs, soft, save
args = sys.argv[sys.argv.index('--') + 1:]
out = args[0]; P = dict(seed=1, wide=74, high=30, voxel=0.32, heads=9, more=9, rough=3.2, size=7.5, edge=1.5, wisps=0.5)
P.update(json.loads(args[1]) if len(args) > 1 else {})
t = time.time(); rng = np.random.default_rng(P['seed'])
half, v = P['wide'] / 2, P['voxel']
corner = (-half - 8, -20.0, -3.0); extent = (P['wide'] + 16, 40.0, P['high'] + 9)
shape = tuple(int(round(e / v)) for e in extent)
X = (np.arange(shape[0], dtype=np.float32) * v + corner[0])[:, None, None]; Y = (np.arange(shape[1], dtype=np.float32) * v + corner[1])[None, :, None]; Z = (np.arange(shape[2], dtype=np.float32) * v + corner[2])[None, None, :]
balls = []
for i in range(P['heads']):
    x = (i + 0.5) / P['heads'] * 2 - 1
    r = P['high'] * (0.2 + 0.3 * (1 - x * x) ** 0.8) * rng.uniform(0.82, 1.12)
    c = np.array([x * half * 0.84, rng.uniform(-4, 4), r * rng.uniform(0.42, 0.62) + (1 - x * x) * P['high'] * 0.16]); balls.append((c, r))
    for _ in range(P['more']):
        a, e = rng.uniform(0, 2 * np.pi), rng.uniform(0.1, 1.35)
        way = np.array([np.cos(a) * np.cos(e), np.sin(a) * np.cos(e), np.sin(e)]); balls.append((c + way * r * 0.82, r * rng.uniform(0.26, 0.5)))
deep = np.full(shape, -99, np.float32)
for c, r in balls: deep = np.maximum(deep, r - np.sqrt((X - c[0]) ** 2 + (Y - c[1]) ** 2 + (Z - c[2]) ** 2))
deep = np.minimum(deep, (Z + 0.6) * 1.4) # its floor is flat
deep = deep + P['rough'] * (puffs(rng, shape, extent, P['size'], 4, 0.5) - 0.62)
density = np.clip(deep / P['edge'], 0, 1) ** 2
if P['wisps']: density = np.clip(density - P['wisps'] * np.clip(soft(rng, shape, extent, 5, 3, 0.6) + 0.2, 0, 1) * (1 - density), 0, 1)
save(density.astype(np.float32), v, corner, out)
print('took', round(time.time() - t, 1), 'grid', shape)
