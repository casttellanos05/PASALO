# Musiquita original y bajita de la paquetería (se repite sin corte). Correr desde pasalo/
import numpy as np, wave
R = 16000; N = .25; T = int(R * N * 64); o = np.zeros(T)

def nota(t, m, d, v, tipo):
    n = int(R * d); x = np.arange(n) / R; f = 440 * 2 ** ((m - 69) / 12)
    y = np.sin(2 * np.pi * f * x) + (.35 * np.sin(4 * np.pi * f * x) if tipo else .15 * np.sin(6 * np.pi * f * x))
    y *= v * np.minimum(x / .008, 1) * np.exp(-x * (5 if tipo else 3))
    np.add.at(o, (int(t * N * R) + np.arange(n)) % T, y)

acordes = [(48, [60, 64, 67]), (45, [60, 64, 69]), (41, [60, 65, 69]), (43, [59, 62, 67])] * 2
melodia = [76,0,79,76,0,74,72,0, 72,74,76,0,72,0,69,0, 69,72,77,0,76,74,72,0, 74,0,71,74,79,0,0,0,
           76,79,84,0,79,0,76,0, 72,0,76,74,72,69,0,0, 77,76,74,72,69,0,72,0, 74,71,74,79,0,0,67,0]
for c, (bajo, notas) in enumerate(acordes):
    for k in (0, 4): nota(c * 8 + k, bajo, .7, .5, 0)
    for k in (2, 6):
        for m in notas: nota(c * 8 + k, m, .35, .14, 1)
for t, m in enumerate(melodia):
    if m: nota(t, m, .6, .32, 1)
o = o / np.abs(o).max() * .16
with wave.open('img/radio.wav', 'wb') as w:
    w.setnchannels(1); w.setsampwidth(2); w.setframerate(R); w.writeframes((o * 32767).astype('<i2').tobytes())
