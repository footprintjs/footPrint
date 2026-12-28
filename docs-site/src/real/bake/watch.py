"""A stopwatch that lies on the ground, without its hand: the page turns that."""
import os, sys; sys.dont_write_bytecode = True; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from studio import *
out, P = given()
S = P.get('px', 420); fresh(S, S, P.get('samples', 64), film=True); above(P.get('across', 10.4), at=(0.35, 0.05))
sun(38, 128, 3.0, 2.5); air((0.55, 0.68, 0.95), 0.75); panel((14, 14), (-10, 14, 26), (0, 0, 0), 900, (1, 0.97, 0.92))
catcher()
steel, dark, white, black, red = paint('steel', (0.62, 0.64, 0.67), 0.22, 1.0), paint('dark', (0.05, 0.055, 0.06), 0.4, 0.6), paint('dial', (0.86, 0.87, 0.85), 0.55), paint('black', (0.012, 0.013, 0.016), 0.5), paint('red', (0.62, 0.05, 0.02), 0.45)
rod(3.05, 1.2, (0, 0, 0.6), steel, 0.28)
ring(2.74, 0.17, (0, 0, 1.24), steel)
rod(2.62, 0.05, (0, 0, 1.2), white)
for i in range(60):
    a = math.radians(i * 6); long = 0.42 if i % 5 == 0 else 0.2
    r = 2.5 - long / 2
    box((0.075 if i % 5 == 0 else 0.03, long, 0.012), (math.sin(a) * r, math.cos(a) * r, 1.235), black, turned=-i * 6)
for i, text in enumerate(('60', '15', '30', '45')):
    a = math.radians(i * 90); words(text, 0.62, (math.sin(a) * 1.72, math.cos(a) * 1.72, 1.235), black)
words('TIME', 0.42, (0, -0.85, 1.235), red, tight=1.12)
# the crown, its stem and a loop, and a button on each side
rod(0.34, 0.8, (0, 3.35, 0.62), steel, 0.05, lies=(math.radians(90), 0, 0))
rod(0.56, 0.62, (0, 3.86, 0.62), dark, 0.08, lies=(math.radians(90), 0, 0))
ring(0.86, 0.1, (0, 3.98, 0.5), steel, lies=(0, 0, 0))
for a in (-40, 40):
    x, y = math.sin(math.radians(a)), math.cos(math.radians(a))
    rod(0.27, 0.8, (x * 3.3, y * 3.3, 0.62), steel, 0.05, lies=(math.radians(90), 0, math.radians(-a)))
draw(out, True)
