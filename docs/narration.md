# Narration

`lonim narrate` and `lonim build` speak the script with [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M) v1.0 and the British English voice `bf_emma`. The narration is the clock of the chapters.

## The script

The narration speaks the title, then for each chapter its heading and its paragraphs. A paragraph is its `say` texts joined with one space. A heading without a final mark ends with a period.

`narrate` writes `narration.wav` and `narration.meta.json` (the word timings) to `<output>/<slug>/`.

## Requirements

- The first narration downloads the Kokoro model files into `.cache/lonim/models/` in the workspace root.
- On Apple Silicon, [uv](https://docs.astral.sh/uv/) is on the `PATH`, and uv can get Python 3.11 or later. lonim does not install uv. On first use, uv makes the environment of the MLX model.
- On other machines, narration needs only Node.

You need no API key.

## Speed and voice

- On Apple Silicon, Kokoro runs on the GPU with MLX. It is approximately five times faster than real time.
- On other machines, Kokoro runs on the CPU. On Apple Silicon, the CPU is approximately as fast as real time.

Headings use speed 0.9, with a lead-in and a chapter pause. The body uses speed 1.0. A new paragraph adds a short pause.

## Word timings

lonim gives each word of a `say` a start time, from the durations that Kokoro reports. `lonim narrate`, `lonim web` and the web app use the same word times. The engine starts the move of each `say` on the first word of that `say`. Refer to [Chapters](./chapters.md#timing-on-spoken-words).

Before narration, `lonim check`, `lonim timeline` and `lonim web` estimate the word times from the text, at approximately 17 characters a second.

## Math

The text of `say` is the spoken text, and the narration reads it as it is. Write math as words ("P at time t", "return equals the final price over the first price, minus one"), and draw the formula with `m.MathTex` (refer to [API](./api.md#formulas)). A `say` with LaTeX (a backslash command such as `\frac`, or math between `$` signs) is an error, `E-CHAPTER-SAY-LATEX`, so Kokoro never reads raw notation.

## Reproducibility

The CPU narration gives the same samples and word times on each run on one machine. The MLX path is faster, but it is not the reference. Text uses a font that lonim includes (Nunito Sans), so the frames do not depend on the fonts of the machine.

## Locks

The narration is a heavy job. It waits for the host-wide heavy lock (`~/.cache/lonim/heavy.lock`), so one narration or render runs on the machine at a time. Refer to [CLI](./cli.md#locks).
