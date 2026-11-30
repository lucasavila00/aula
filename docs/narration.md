# Narration

`lonim narrate`, `lonim preview` and `lonim render` speak the script with [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M) v1.0 and the British English voice `bf_emma`. The narration is the clock of the chapters.

## The script

The narration speaks the title, then for each chapter its heading and its paragraphs. A paragraph is its `say` texts joined with one space. A heading without a final mark ends with a period.

`narrate` writes the audio and the word times to lonim's cache folder, keyed by the spoken text. When the cache has the narration of the current text, `narrate` does nothing. Refer to [CLI](./cli.md#files).

## Requirements

- [uv](https://docs.astral.sh/uv/) is on the `PATH`. lonim does not install it.
- uv can get Python 3.11 or later. On first use, uv makes the narration environment.
- The first narration downloads the Kokoro model files into `.cache/lonim/models/` in the workspace root.

When the Python version is too old or a package is missing, the narration stops with a message that gives the fix. You need no API key.

## Speed and voice

- On Apple Silicon, Kokoro runs on the GPU with MLX. It is approximately four times faster than the CPU.
- On other machines, Kokoro runs on the CPU.

Headings use speed 0.9, with a lead-in and a chapter pause. The body uses speed 1.0. A new paragraph adds a short pause.

## Word timings

lonim gives each word of a `say` a start time, from the durations that Kokoro reports. The engine starts the move of each `say` on the first word of that `say`. Refer to [Chapters](./chapters.md#timing-on-spoken-words).

Before narration, `lonim check`, `lonim timeline` and `lonim web` estimate the word times from the text, at approximately 17 characters a second.

## Math

The text of `say` is the spoken text, and the narration reads it as it is. Write math as words ("P at time t", "return equals the final price over the first price, minus one"), and draw the formula with `m.MathTex` (refer to [API](./api.md#formulas)). A `say` with LaTeX (a backslash command such as `\frac`, or math between `$` signs) is an error, `E-CHAPTER-SAY-LATEX`, so Kokoro never reads raw notation.

## Reproducibility

The CPU narration gives the same samples and word times on each run on one machine. The MLX path is faster, but it is not the reference. Text uses a font that lonim includes (Nunito Sans), so the frames do not depend on the fonts of the machine.

## Locks

The narration is a heavy job. It waits for the host-wide heavy lock (`~/.cache/lonim/heavy.lock`), so one narration or render runs on the machine at a time. Refer to [CLI](./cli.md#locks).
