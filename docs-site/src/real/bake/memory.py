"""A memory module as it is in a computer: nine chips, and contacts of gold."""
import os, sys; sys.dont_write_bytecode = True; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from studio import *
out, P = given()
W = P.get('px', 760); fresh(W, int(W * 0.34), P.get('samples', 64), film=True); above(P.get('across', 15.2), at=(0.25, -0.1))
sun(38, 128, 3.0, 2.5); air((0.55, 0.68, 0.95), 0.75); panel((14, 14), (-10, 14, 26), (0, 0, 0), 900, (1, 0.97, 0.92))
catcher()
board, chip, gold, tin, ink = paint('board', (0.012, 0.12, 0.075), 0.3, Coat_Weight=0.6, Coat_Roughness=0.15), paint('chip', (0.018, 0.019, 0.022), 0.42), paint('gold', (0.83, 0.55, 0.16), 0.22, 1.0), paint('tin', (0.62, 0.55, 0.42), 0.4, 0.2), paint('ink', (0.75, 0.8, 0.78), 0.6)
Z = 0.35 # it lies on its contacts and its chips, a little above the ground
box((13.3, 2.55, 0.13), (0, 0.27, Z), board, 0.04)
for x, w in ((-3.25, 6.8), (3.6, 6.1)): box((w, 0.62, 0.13), (x, -1.25, Z), board, 0.02)
for i in range(64):
    x = -6.5 + i * 0.205
    if 0.05 < x < 0.65: continue
    box((0.13, 0.5, 0.02), (x, -1.22, Z + 0.07), gold, 0.004)
for i in range(9):
    x = -5.5 + i * 1.375
    box((1.02, 1.24, 0.13), (x, 0.52, Z + 0.13), chip, 0.02)
    box((0.62, 0.05, 0.004), (x, 0.72, Z + 0.198), ink); box((0.42, 0.05, 0.004), (x - 0.1, 0.58, Z + 0.198), ink)
    rod(0.045, 0.004, (x - 0.38, 0.98, Z + 0.198), ink, sides=20)
    for k in range(3): box((0.17, 0.09, 0.07), (x - 0.3 + k * 0.3, -0.38, Z + 0.09), tin, 0.01)
words('MEMORY', 0.4, (-5.2, -0.72, Z + 0.069), ink, tight=1.15)
draw(out, True)
