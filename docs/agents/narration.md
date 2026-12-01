# Narration

`aula web` speaks the script with [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M) v1.0 and the British English voice `bf_emma`. The narration is the clock of the chapters.

## Narrators and backends

A narrator is a model and a voice. A backend is how it runs. Every narrator has its own clock (`time`: the word times, with no audio) and its own speech (`speak`), and each place picks the best backend of the narrator:

| Narrator | CLI | Browser |
| --- | --- | --- |
| Kokoro v1.0, `bf_emma` | `time`: the duration predictor, on ONNX Runtime on the CPU. `speak`: MLX on Apple Silicon, else ONNX Runtime on the CPU. The `aula web` server uses the same backends. | WebGPU, or the narration API of `aula web`. |
| [tiny-voca](https://huggingface.co/n4ze3m/tiny-voca), `M2` and `F2` | ONNX Runtime on the CPU (`createTinyVoca` of `@beff/aula-narration/node`). Its `time` is `speak` without the samples. | WebAssembly. |

All backends of one narrator give the same word times. `packages/dev-scripts/same-times.test.ts` proves it for each backend that CI can run: tiny-voca on the CPU and on WebAssembly give equal word times, and Kokoro's duration predictor gives the clock of the full model. MLX and WebGPU do not run in CI.

The CLI commands `preview`, `timeline` and `export` use Kokoro with the voice `bf_emma`. They have no narrator option. `check` uses no narrator: it needs no clock.

## The script

The narration speaks the title, then for each chapter its heading and its paragraphs. A paragraph is its `say` texts joined with one space. A heading without a final mark ends with a period.

aula keeps no narration on disk:

- `aula web` narrates a cue when it is needed. The browser keeps each narrated cue (in its origin private file system, keyed by the spoken text), so that you can go back and forth without a new narration. Refer to [Web](./web.md).

## Requirements

- The first narration downloads the Kokoro model files into `~/.cache/aula/models/`. The first `preview` or `timeline` downloads the duration predictor (56 MB) there. `check` needs no narration and no clock. Refer to [CLI](./cli.md#files).
- On Apple Silicon, [uv](https://docs.astral.sh/uv/) is on the `PATH`, and uv can get Python 3.11 or later. aula does not install uv. On first use, uv makes the environment of the MLX model.
- On other machines, narration needs only Node.

You need no API key.

## Word timings

aula gives each word of a `say` a start time. The engine starts the move of each `say` on the first word of that `say`. The move takes the share of the `say` that its timing gives (`` `25%` ``), or its seconds (`` `3s` ``), and then the picture holds until the first word of the next `say`. When a move is longer than its `say`, the narration waits: aula puts silence into the audio before the next `say` (`withWaits` of `@beff/aula-narration`). Refer to [Chapters](./chapters.md#how-long-a-move-takes).

`aula check` uses no clock. `aula preview` and `aula timeline` use the predicted clock. Kokoro's duration predictor (the model without its audio decoder) gives the length of each phoneme, and aula gets the word times from these lengths, with the same lead-ins and pauses as the narration. It runs on ONNX Runtime on the CPU on every machine, so the clock is the same on each machine and in CI. A minute of narration takes approximately 0.6 seconds.

On the 94 cues of the real videos, the length of a cue on the predicted clock differs from the real audio by median 0.08 seconds, maximum 0.30 seconds. The start of a word differs by median 0.04 seconds, maximum 0.35 seconds. The difference comes from the silence that the audio cuts at the edges of a cue. So a narration wait near 1 second can be a warning in `preview` and not in the real audio, or the opposite.

With the narrator of the `aula web` server, the page uses the predicted clock for a chapter until its audio is ready. A narrator that runs in the browser (Kokoro on WebGPU, tiny-voca) has no predictor: until a chapter is narrated, the page uses an estimate of approximately 17 characters a second, only for the length of the timeline. Each narrator gives its own clock (`Narrator.time`).

## Math

The text of `say` is the spoken text, and the narration reads it as it is. Write math as words ("P at time t", "return equals the final price over the first price, minus one"), and draw the formula with `m.MathTex` (refer to [API](./api.md#formulas)). A `say` with LaTeX (a backslash command such as `\frac`, or math between `$` signs) is an error, so Kokoro never reads raw notation.

## Reproducibility

The CPU narration gives the same audio and word times on each run on one machine. Refer to [Development](./development.md#the-narration). Text uses a font that aula includes (Nunito Sans), so the frames do not depend on the fonts of the machine.

## Locks

The narration is a heavy job. It waits for the host-wide heavy lock (`~/.cache/aula/heavy.lock`), so one narration or render runs on the machine at a time. Refer to [CLI](./cli.md#locks).
