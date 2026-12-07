# Music bed research (#758)

Research code for #758. It is here to save the code. It is not for merge.

The idea: make a small library of music **stems** offline with
[Magenta RealTime 2](https://huggingface.co/google/magenta-realtime-2) (MRT2), the
230M "small" model. All stems use the same key and the same chords, so aula can layer
them, loop them and duck them in its own engine. No model ships with aula.

## What the scripts do

- `stems.py` makes three stems (felt piano, warm pad, low drone) of 40 s each. All
  stems follow one chord cycle in D major: Dmaj9, Bm7, Gmaj7, A(add9), 4 s each
  (16 s cycle). The chords go to MRT2 as its notes input (a 128-pitch piano roll at
  25 frames per second). Drums are off. The text prompt sets the sound of each stem.
- `mix.py` cuts a seamless 32 s loop from each stem (two chord cycles, from 4 s to
  36 s, with a 1 s equal-power crossfade at the seam). Then it makes two demos:
  a 72 s mix with a title card, narration (ducked by 15 dB, 0.3 s ramp down,
  0.8 s ramp up, from a fake speech timeline) and a chapter card, and a 64 s mix of
  all stems with no ducking. The mix uses only gain curves on time, so it is
  deterministic.

## How to run

The model files are about 2.4 GB (MRT2 small checkpoint 1.1 GB, MusicCoCa and
SpectroStream). They go in `$MAGENTA_HOME`. Do not commit them.

```bash
cd research/music-bed
export MAGENTA_HOME=/some/scratch/magenta_home JAX_PLATFORMS=cpu
uv run --frozen mrt models init
uv run --frozen mrt checkpoints download mrt2_small
mkdir -p out
uv run --frozen python -I stems.py out 40        # about 25 min on a 16-thread CPU
uv run --frozen python -I mix.py out out         # needs ffmpeg with libopus
```

On CPU, MRT2 small makes audio at 0.08 to 0.16 times real time (a 40 s stem takes 7 to 9 min). The same seed on
the same machine gives the same bytes (tested twice). Across machines or GPUs, the
bytes can change, so aula must ship the rendered stems, not the model.

## Samples

The samples are not in git. On the owner's machine they are in:

`/tmp/claude-1000/-home-lucas-fluff-aula-voice/fed8fd50-7358-4925-bc5b-a88d7b67360c/scratchpad/music-research/out/samples/`

- `stem_piano_D-major_32s_loop.{wav,opus}`
- `stem_pad_D-major_32s_loop.{wav,opus}`
- `stem_drone_D-major_32s_loop.{wav,opus}`
- `demo_mix_72s_title-narration-chapter-card_ducked.{wav,opus}`
- `demo_all_stems_64s_no-ducking_loop-seam-at-32s.{wav,opus}`

## License

MRT2 code is Apache-2.0. The weights are CC BY 4.0. Google claims no rights in the
outputs. Credit: "Music made with Magenta RealTime 2 (Google)".
