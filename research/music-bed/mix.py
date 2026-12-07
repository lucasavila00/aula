"""Make seamless 32 s loops from the raw stems and a deterministic demo mix.

Loop: x[4 s : 36 s] (two full 16 s chord cycles, from Bm7), with the first 1 s
crossfaded (equal power) with x[36 s : 37 s], so loop end -> loop start is
continuous.  The mix is sample-indexed gain curves only: music(t) depends on t.
"""
import subprocess
import sys

import numpy as np
import soundfile as sf

RAW, OUT = sys.argv[1], sys.argv[2]
SR = 48000
A, B, XF = 4 * SR, 36 * SR, 1 * SR


def make_loop(x):
    body = x[A:B].copy()
    t = np.linspace(0, np.pi / 2, XF)[:, None]
    body[:XF] = x[A:A + XF] * np.sin(t) + x[B:B + XF] * np.cos(t)
    return body


def db(g):
    return 10 ** (g / 20)


def curve(points, n):
    """Piecewise-linear gain in dB from (seconds, dB) points."""
    ts = np.array([p[0] for p in points]) * SR
    gs = np.array([p[1] for p in points])
    return db(np.interp(np.arange(n), ts, gs))[:, None]


def tile(loop, n):
    reps = -(-n // len(loop))
    return np.tile(loop, (reps, 1))[:n]


def write(name, x):
    x = np.clip(x, -1, 1).astype(np.float32)
    wav = f"{OUT}/{name}.wav"
    sf.write(wav, x, SR, subtype="PCM_16")
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", wav, "-c:a", "libopus",
                    "-b:a", "64k", f"{OUT}/{name}.opus"], check=True)


stems = {k: make_loop(np.load(f"{RAW}/raw_{k}_40s.npy")) for k in ("drone", "pad", "piano")}
for k, v in stems.items():
    v = v / (np.abs(v).max() + 1e-9) * 0.7
    stems[k] = v
    write(f"stem_{k}_D-major_32s_loop", v)

N = 72 * SR
# Layer levels (dB) over time: a title card, two narrated stretches, a chapter card.
drone = curve([(0, -60), (3, -6), (72, -6)], N)
pad = curve([(0, -60), (2, -60), (6, -4), (72, -4)], N)
piano = curve([(0, -60), (8, -60), (11, 0), (40, 0), (44, -60), (48, 0), (72, 0)], N)
# Ducking from a fake narration timeline: speech in these spans.
speech = [(12, 18), (19, 26), (27, 33), (44.5, 52), (53, 60), (61, 66)]
duck_pts = [(0, 0)]
for s, e in speech:
    duck_pts += [(s - 0.3, 0), (s, -15), (e, -15), (e + 0.8, 0)]
duck_pts += [(72, 0)]
duck = curve(duck_pts, N)
master = curve([(0, -3), (66, -3), (72, -60)], N)
mix = (tile(stems["drone"], N) * drone + tile(stems["pad"], N) * pad
       + tile(stems["piano"], N) * piano) * duck * master * 0.5
write("demo_mix_72s_title-narration-chapter-card_ducked", mix)
full = (tile(stems["drone"], 2 * len(stems["drone"])) * db(-6) + tile(stems["pad"], 2 * len(stems["pad"])) * db(-4)
        + tile(stems["piano"], 2 * len(stems["piano"]))) * 0.5
write("demo_all_stems_64s_no-ducking_loop-seam-at-32s", full)
print("ok")
