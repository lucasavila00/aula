---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": patch
---

A project names its narrator: the model and the voice, never the backend. `defineProject({ narrator: { model: "kokoro-v1.0", voice: "bf_emma" } })`, or `{ model: "tiny-voca", voice: "M2" }` or `"F2"`. A project with no `narrator` uses tiny-voca with the voice M2. Another value is an error of `defineProject`, with the list.

- `check`, `preview`, `timeline` and `export` use the project's narrator: its clock (`time`) for the word times, and its speech (`speak`) for the audio of `export`. They have no narrator option. Before, they always used Kokoro.
- tiny-voca now runs in the CLI, on onnxruntime-node. Its first use downloads its two pinned files (29 MB) into `~/.cache/aula/models/tiny-voca/`, with a SHA-256 check.
- The last line of `check` names the narrator: `narration 5.6 min (kokoro-v1.0 bf_emma)`.
- A test checks that every backend of one narrator gives the same word times: tiny-voca on the CPU and on WebAssembly, and Kokoro's duration predictor against the full model.
- The web app no longer says that the pacing of a narrator can differ from `aula check`. No narrator is "the reference".
