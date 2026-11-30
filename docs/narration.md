# Narration

`lonim narrate` and `lonim build` speak the script with [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M) v1.0 and the British English voice `bf_emma`. The narration is the clock of the scenes.

## The environment

The narration is a Python script, `narrate.py`, in `@beff/lonim-cli` (`packages/lonim-cli/narration/`, a uv project with a lock file). The CLI runs it with `uv run --locked`. lonim makes these assumptions:

- [uv](https://docs.astral.sh/uv/) is on the `PATH`. lonim does not install it.
- uv can get Python 3.11 or later. On first use, uv makes the locked environment.
- The first narration can download files. The script downloads the Kokoro model files into `.cache/lonim/models/` in the project root.

`narrate.py` examines its environment when it starts. When the Python version is too old or a package is missing, it stops with a message that gives the fix. You need no API key.

## The backends

- On Apple Silicon, Kokoro runs on the GPU with MLX (`mlx-audio`, pinned weights revision). It is approximately four times faster than the CPU.
- On other machines, Kokoro runs on ONNX Runtime's CPU provider, with four threads, at full precision.

Both paths use kokoro-onnx for the phonemes, the batching, the pauses and the phoneme timings. Only the model inference is different. `narration.meta.json` records the backend.

Headings use speed 0.9, with a lead-in and a chapter pause. The body uses speed 1.0. A new paragraph adds a short pause.

## Word timings

Kokoro reports when it speaks each phoneme. `align.py` maps these phoneme durations to each source word, with no second speech model:

1. Spaces in Kokoro's phoneme stream separate the spoken words.
2. Each source word is phonemized alone, to count its spoken words. For example, "2023," gives five spoken words.
3. The two sequences are walked in order, to give each source word a start and an end.

`narration.meta.json` keeps the cues, the sections and the word times, in audio samples:

<!-- snippet: packages/lonim-cli/src/parsers.ts#NarrationWord,NarrationCue,NarrationSection,NarrationMeta -->
```ts
/** One spoken word of a cue. */
export interface NarrationWord {
  text: string;
  /** Character index of the word in the cue text. */
  char: number;
  start_frame: number;
}

/** One narration cue: a heading, a paragraph, a list item, a table row or an equation. */
export interface NarrationCue {
  text: string;
  start_frame: number;
  speech_start_frame?: number | null;
  end_frame: number;
  words?: NarrationWord[] | null;
}

/** One section: a `#` or `##` heading and its cues. */
export interface NarrationSection {
  first_cue: number;
  start_frame?: number | null;
  end_frame?: number | null;
}

/** `narration.meta.json`, or its estimate from the script. */
export interface NarrationMeta {
  sample_rate: number;
  duration_seconds: number;
  cues: NarrationCue[];
  sections: NarrationSection[];
  estimated?: boolean;
}
```

The engine starts the code below each `s.say` on the first word of that `say`. Refer to [Scenes](./scenes.md#timing-on-spoken-words).

Before narration, `lonim check`, `lonim timeline` and `lonim web` estimate the word times from the text, at Kokoro's measured rate (approximately 17 characters a second). The estimate has `"estimated": true`.

## Math

Kokoro must not read raw LaTeX. A script with math needs a reviewed spoken form for each expression. The readings have two parts:

- `inline`: a map from each inline expression to its spoken form.
- `equations`: a list of entries, each with the original `latex` and the English `speech`.

When a reading is missing, the narration stops with `E-READINGS`. lonim does not omit an equation silently. Until [lonim#12](https://github.com/lucasavila00/lonim/issues/12) is merged, the readings are in `readings.json` in the video folder. #12 makes them the `readings` field of the video module.

## Reproducibility

The CPU paths are the reference. Two tests examine the determinism on one machine, and CI runs both:

- `packages/lonim-cli/narration/tests/test_reproducibility.py` narrates one sentence two times on the CPU, and compares the samples and the word timings.
- `crates/lonim-render` draws one frame of the `two-columns` example two times, and compares the pixels.

The MLX path is faster, but it is not the reference. Text uses the vendored Nunito Sans font (`crates/lonim-core/fonts/`, SIL OFL), so the frames do not depend on the fonts of the machine.

## Locks

The narration is a heavy job. It waits for the host-wide heavy lock (`~/.cache/lonim/heavy.lock`), so one narration or render runs on the machine at a time. Refer to [CLI](./cli.md#locks).
