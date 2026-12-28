"""Clouds as numbers: noise on a grid, saved as a volume that Blender reads quickly. Nothing is taken from a photograph."""
import numpy as np, openvdb as vdb

def lattice(rng, cells):
    return rng.standard_normal(tuple(int(np.ceil(c)) + 3 for c in cells)).astype(np.float32)

def along(a, axis, size, cells):
    """One axis of a grid drawn out to `size` steps over `cells` cells, softly."""
    at = np.linspace(0, cells, size, endpoint=False, dtype=np.float32) + 1
    i = np.floor(at).astype(np.int32); f = at - i
    w = f * f * f * (f * (f * 6 - 15) + 10)
    shape = [1] * a.ndim; shape[axis] = size; w = w.reshape(shape)
    return np.take(a, i, axis) * (1 - w) + np.take(a, i + 1, axis) * w

def noise(rng, shape, extent, size):
    """Soft noise on a grid: `extent` in the units of the picture, `size` how large one bump is."""
    cells = [max(1e-3, e / size) for e in extent]
    a = lattice(rng, cells)
    for axis, (n, c) in sorted(enumerate(zip(shape, cells)), key=lambda one: one[1][0] / max(one[1][1], 1e-3)):
        a = along(a, axis, n, c)
    return a

def puffs(rng, shape, extent, size, octaves, rough=0.5):
    """Round heads with sharp valleys between them, and smaller heads on the large ones."""
    out, strong, total = 0, 1.0, 0
    for k in range(octaves):
        out = out + strong * np.abs(noise(rng, shape, extent, size / 2 ** k)); total += strong; strong *= rough
    return out / total

def soft(rng, shape, extent, size, octaves, rough=0.5):
    out, strong, total = 0, 1.0, 0
    for k in range(octaves):
        out = out + strong * noise(rng, shape, extent, size / 2 ** k); total += strong; strong *= rough
    return out / total

def save(density, voxel, corner, path):
    grid = vdb.FloatGrid(); grid.copyFromArray(density, tolerance=1e-3); grid.name = 'density'
    grid.gridClass = vdb.GridClass.FOG_VOLUME
    grid.transform = vdb.createLinearTransform([[voxel, 0, 0, 0], [0, voxel, 0, 0], [0, 0, voxel, 0], [corner[0], corner[1], corner[2], 1]])
    vdb.write(path, grids=[grid])
