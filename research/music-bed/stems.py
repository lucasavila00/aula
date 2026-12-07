"""Generate chord-locked stems with Magenta RealTime 2 small (JAX, CPU).

All stems share one chord progression in D major (4 chords x 4 s = 16 s cycle),
given to the model as the per-frame pianoroll (notes) conditioning.
"""
import hashlib
import sys
import time

import numpy as np

from magenta_rt import MagentaRT2Jax
from magenta_rt.config import MUSICCOCA, PIANOROLL_WITH_ONSETS, DRUM_PIANOROLL

OUT = sys.argv[1]
SECONDS = float(sys.argv[2]) if len(sys.argv) > 2 else 40.0
ONLY = sys.argv[3].split(",") if len(sys.argv) > 3 else None
FPS = 25
CHORD_S = 4

# D major, slow: Dmaj9 - Bm7 - Gmaj7 - A(add9)
CHORDS = [
    [50, 57, 61, 64, 66],
    [47, 54, 57, 62, 66],
    [43, 50, 54, 59, 62],
    [45, 52, 57, 59, 61],
]

def piano_notes(ch):  # chord tones in the middle and one octave up
    return sorted({n for n in ch if n >= 50} | {n + 12 for n in ch})

def pad_notes(ch):
    return ch

def drone_notes(ch):  # pedal D and A, all chords
    return [38, 45]

STEMS = {
    "piano": ("soft felt piano, calm, sparse, gentle, ambient documentary score", piano_notes, 3),
    "pad": ("warm ambient synth pad with soft strings, slow, calm, cinematic", pad_notes, 3),
    "drone": ("deep soft low ambient drone, sub bass, very calm", drone_notes, None),
}


def roll(notes, value):
    r = [0] * 128
    for n in notes:
        r[n] = value
    return r


def main():
    mrt = MagentaRT2Jax(size="mrt2_small", cfg_scales={"musiccoca": 3.0, "notes": 2.0, "drums": 1.0})
    n_chords = int(SECONDS // CHORD_S)
    for name, (prompt, notes_fn, mode) in STEMS.items():
        if ONLY and name not in ONLY:
            continue
        emb = mrt.embed_style(prompt, use_mapper=True)
        state = None
        parts = []
        t0 = time.time()
        for i in range(n_chords):
            ch = CHORDS[i % 4]
            notes = notes_fn(ch)
            if mode == 3:
                plan = [(roll(notes, 3), CHORD_S * FPS)]
            else:  # drone: one onset at the very start, then hold
                plan = [(roll(notes, 2 if i == 0 else 1), 1), (roll(notes, 1), CHORD_S * FPS - 1)]
            for pr, frames in plan:
                cond = {MUSICCOCA.key: emb, PIANOROLL_WITH_ONSETS.key: pr, DRUM_PIANOROLL.key: [0]}
                wav, state = mrt.generate(conditioning=cond, frames=frames, state=state)
                parts.append(wav.samples)
        x = np.concatenate(parts, axis=0)
        el = time.time() - t0
        path = f"{OUT}/raw_{name}_{SECONDS:.0f}s.npy"
        np.save(path, x)
        print(f"{name}: {x.shape[0]/48000:.1f}s audio in {el:.0f}s "
              f"(x{x.shape[0]/48000/el:.2f} realtime) sha={hashlib.sha256(x.tobytes()).hexdigest()[:12]}",
              flush=True)


if __name__ == "__main__":
    main()
