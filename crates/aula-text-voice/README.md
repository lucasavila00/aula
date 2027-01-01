# aula-text-voice

<!-- cargo-rdme start -->

## What it is

A voice for a web page that speaks a text of a person: a core WebAssembly module, with no component model.
The package `@beff/aula-voice` ([`packages/aula-voice`](../../packages/aula-voice)) loads it in a worker.

It becomes two modules with the same exports. The one of the target `wasm32-unknown-unknown` has one thread and no imports. The one
of `wasm32-wasip1-threads` has threads: it imports its memory, what starts a thread, and some functions of WASI.

It is one crate because it is a module of its own. It has the model that reads a text, and a page that plays a video must
not download that model: such a page loads `aula-browser-voice`.

## What it refuses

- **A rule of the text.** How a word sounds and what a text must not have look right here, but `aula-narration` has them for the
  `aula` program and for the speech servers. This crate only calls it, so a page and a program read a text in the same way.
- **A place in the sound for each word.** A page that only speaks does not use it.

Its API has no address of a page, no speaker and no cache: the worker gives the bytes of the files that it names.

## What it exports

The exports, in the order of use. A negative status is an error: the bytes at `error_ptr()` (`error_len()` of them, UTF-8)
say why, in the words of aula.

- `start_threads(count)`: only in the module with threads. It starts `count` threads, with the one that calls, and waits until they run.
- `stage(len) -> ptr`: the place in memory where the caller writes `len` bytes for the next call.
- `open_voice() -> len`: takes the staged JSON, the options of the page (`VoiceOptions`). The `len` bytes at
  `files_ptr()` are the JSON of its two files (`ModelFile`): the text model, then the voice.
- `load_text_model() -> status` and `load_voice() -> status`: each takes the staged bytes of its file.
- `read_text() -> n`: takes the staged JSON, the sentences of a text and the sounds of its words (`SpokenText`), and gives the number of the
  sentences to speak. A sentence with nothing to say is not one of them, and a text with no other sentence is one silence.
- `speak(sentence) -> n`: speaks the sentence `sentence` of the text, from 0. The `n` samples (`f32`, mono, 48,000 a
  second) are at `samples_ptr()` until the next call. They end with the silence before the next sentence.
- `pack(start) -> n`: the samples of the last `speak` as `n` bytes of FLAC (the module `flac` of `aula-sound`) at `packed_ptr()`. They are
  at the sample `start` of the sound that the page plays.

The program `text-voice-types` writes the types of the JSON as TypeScript.

The pointers are byte addresses in the memory of the module. The memory can grow in each call: after it, the caller makes
its views of the memory again.

The functions are safe Rust. Only the names of the exports need `no_mangle`, which the workspace lint
`unsafe_code` counts as unsafe.

## What it does not do

| Work | Who does it |
| --- | --- |
| Read a text, and speak a sentence | `aula-narration`, with the two models |
| Download the files, and keep them | The package `@beff/aula-voice` |
| Play the samples | The package `@beff/aula-voice` |

<!-- cargo-rdme end -->
