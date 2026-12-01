# Narration

The narrator speaks the script. The narration is the clock of the chapters.

## The narrator of a project

A project names its narrator: a model and one of its voices. It does not name the backend (the place where the model runs), because the model and the voice fix the word times.

```ts
export default defineProject({ title, theme, chapters, narrator: { model: "kokoro-v1.0", voice: "bf_emma" } });
```

| `narrator` | Model | Voice |
| --- | --- | --- |
| `{ model: "tiny-voca", voice: "M2" }` (the default) | [tiny-voca](https://huggingface.co/n4ze3m/tiny-voca) (Apache-2.0) | American English, male. |
| `{ model: "tiny-voca", voice: "F2" }` | tiny-voca | American English, female. |
| `{ model: "kokoro-v1.0", voice: "bf_emma" }` | [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M) v1.0 | British English, female. |

A project with no `narrator` uses tiny-voca with the voice M2: it runs on every machine and in every browser, with a small download. Another value is an error of `defineProject`, with the list. The code pins the revision of each model, not the project.

`check`, `preview`, `timeline` and `export` use the narrator of the project. They have no narrator option. `check`, `preview` and `timeline` use its clock (`time`: the word times, with no audio). `export` speaks with it (`speak`).

A narrator has backends, and each place picks the best backend of the narrator:

| Narrator | CLI (`check`, `preview`, `timeline`) | CLI (`export`) and the `aula web` server | Browser |
| --- | --- | --- | --- |
| Kokoro v1.0 | The duration predictor, on ONNX Runtime on the CPU. | MLX on Apple Silicon, else ONNX Runtime on the CPU. | WebGPU, or the narration API of `aula web`. |
| tiny-voca | ONNX Runtime on the CPU (the model with its audio). | ONNX Runtime on the CPU. | WebAssembly. |

All backends of one narrator give the same word times. `packages/dev-scripts/same-times.test.ts` proves it for each backend that CI can run: tiny-voca on the CPU and on WebAssembly give equal word times, and Kokoro's duration predictor gives the clock of the full model. MLX and WebGPU do not run in CI.

A narrator that cannot run `time` in the CLI cannot be in the list: `check` needs its clock.

The page of `aula web` and the Pages site have their own narrator setting. Refer to [Web](./web.md#the-narrator).

## The script

The narration speaks the title, then for each chapter its heading and its paragraphs. A paragraph is its `say` texts joined with one space. A heading without a final mark ends with a period.

aula keeps no narration on disk:

- `aula web` narrates a cue when it is needed. The browser keeps each narrated cue (in its origin private file system, keyed by the spoken text), so that you can go back and forth without a new narration. Refer to [Web](./web.md).

## Requirements

- The first use of a narrator downloads its pinned model files into `~/.cache/aula/models/`: for tiny-voca 29 MB; for Kokoro the duration predictor (56 MB) for `check`, `preview` and `timeline`, and the model (310 MB) for `export` and `aula web`. Refer to [CLI](./cli.md#files).
- For Kokoro on Apple Silicon, [uv](https://docs.astral.sh/uv/) is on the `PATH`, and uv can get Python 3.11 or later. aula does not install uv. On first use, uv makes the environment of the MLX model.
- On other machines, narration needs only Node.

You need no API key.

## Word timings

aula gives each word of a `say` a start time. The engine starts the move of each `say` on the first word of that `say`. Refer to [Chapters](./chapters.md#timing-on-spoken-words).

`aula check`, `aula preview` and `aula timeline` use the clock of the project's narrator (`Narrator.time`), with the same lead-ins and pauses as the narration. It runs on ONNX Runtime on the CPU on every machine, so the clock is the same on each machine and in CI.

- **tiny-voca**: the model gives the length of each token only with the audio, so its clock is the narration without the samples. The word times are those of the audio. A minute of narration takes approximately 1.5 seconds on an Apple A18 Pro.
- **Kokoro**: the duration predictor (the model without its audio decoder) gives the length of each phoneme, and aula gets the word times from these lengths. A minute of narration takes approximately 0.6 seconds. On the 94 cues of the real videos, the length of a cue on this clock differs from the real audio by median 0.08 seconds, maximum 0.30 seconds. The start of a word differs by median 0.04 seconds, maximum 0.35 seconds. The difference comes from the silence that the audio cuts at the edges of a cue.

With Kokoro on the `aula web` server, the page uses the predictor's clock for a chapter until its audio is ready. A narrator that runs in the browser (Kokoro on WebGPU, tiny-voca) uses an estimate of approximately 17 characters a second until a chapter is narrated, only for the length of the timeline.

## Math

The text of `say` is the spoken text, and the narration reads it as it is. Write math as words ("P at time t", "return equals the final price over the first price, minus one"), and draw the formula with `m.MathTex` (refer to [API](./api.md#formulas)). A `say` with LaTeX (a backslash command such as `\frac`, or math between `$` signs) is an error, so the narrator never reads raw notation.

## Reproducibility

Kokoro on the CPU gives the same audio and word times on each run on one machine. tiny-voca makes its own noise, so its audio differs a little on each run, but its word times do not. Refer to [Development](./development.md#the-narration). Text uses a font that aula includes (Nunito Sans), so the frames do not depend on the fonts of the machine.

## Locks

The narration is a heavy job. It waits for the host-wide heavy lock (`~/.cache/aula/heavy.lock`), so one narration or render runs on the machine at a time. Refer to [CLI](./cli.md#locks).
