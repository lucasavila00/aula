# ADR 01: Allocation policy

## Context

aula runs two neural models many times for each video: the duration model (`crates/aula-voice-tts`) and the part-of-speech tagger (`crates/aula-voice-g2p`). `aula check` calls them once for each narration text and once for each short cue word. The scene sampler and the draw run once for each frame. These paths are hot. Their shapes are known before the call.

Other paths build many short strings: the tokenizer, the lexicon, the phoneme builder. They are not hot in wall time.

The engine runs in WebAssembly (wasm32). A wasm memory has a 4 GB cap and never gets smaller. Only the end of the process gives it back.

Rust 1.100 made `std::alloc::Allocator` stable for `Vec` and `Box`. It is not stable for `String` or the maps. The toolchain is 1.100.1, edition 2024, with no `#![feature]`.

This file gives the rules. Each rule says what it protects, what it costs and where it applies. Judge a change against these rules.

## Decision

1. **A model sizes its memory once, at load, and one warm inference allocates nothing.** This applies to the duration model (`Engine::durations`) and to the tagger (`Tagger::tag`, `Tagger::tag_documents`). Each model has one work space in one `Arena` block (`crates/aula-kernels/src/arena.rs`), sized from the fixed shapes of the model. The matrix product reads its scratch from that block (`GemmScratch`). There is no heap fallback.
   - Why: these calls run thousands of times for each video. Most calls are short, so a buffer per call costs more than the math. The graph is fixed, so the sizes are known. A zero count is a hard rule that a test can hold, so a regression shows at once. See [#711](https://github.com/lucasavila00/aula/issues/711), [#713](https://github.com/lucasavila00/aula/pull/713).
   - Cost: one `unsafe` bump allocator, and a fixed size limit for each model.

2. **An input limit is an error at the API edge. A full arena is a bug.** Check the size of an input against the limit of the work space before the call, and return an error with the size and the limit. The arena panics only when the code sized a buffer wrong.
   - Why: in WebAssembly a panic is a trap, and the author gets no useful message. aula's limits give a clear error, not a trap (`docs/agents/api.md`, Limits). The duration model does this: `Engine::check` against `MAX_TOKENS` and `MAX_FRAMES`.
   - Cost: the caller must split an input that does not fit, or show the error. The author splits a narration text of more than 4096 tokens (`docs/agents/api.md`, Limits).

3. **Batch many short, independent tagger documents into one call.** `aula check` reads the words of a cue through `timesOfWords` → `phonemize.many` (TS) → `phonemize_many` (wasm and `G2p`) → `G2p::call_many` → `Tagger::tag_documents`. Each result must equal one call for that text alone. The batch uses the same work space as one document, so rule 1 holds.
   - Why: warm `aula check` was about 15% slower without the batch. See [#721](https://github.com/lucasavila00/aula/pull/721), which reverted the removal in [#716](https://github.com/lucasavila00/aula/issues/716).
   - Cost: a second entry point in the tagger, `G2p`, the WIT world and TS.

4. **A path that runs once for each frame sizes its buffers when it loads the scene, and allocates nothing after the first frame.** This applies to the sampler and to aula's part of the draw. See [#826](https://github.com/lucasavila00/aula/issues/826).
   - Why: a chapter has thousands of frames. Export and preview draw each one.
   - Exception: vello_cpu 0.5 makes its own buffers on each render. The check counts them apart.

5. **The memory of a run grows with what is live and what moves, not with the count of frames or the length of the run.** Free a layer when its span is closed and its times are final. Free the objects of a chapter run when the run ends. Store each outline one time, and a straight morph as its two ends and one number for each frame. See [#861](https://github.com/lucasavila00/aula/issues/861), [#901](https://github.com/lucasavila00/aula/issues/901) ([#902](https://github.com/lucasavila00/aula/pull/902), [#921](https://github.com/lucasavila00/aula/pull/921)).
   - Why: a wasm memory never shrinks. A long chapter or many chapters in one process must not reach the cap.
   - Cost: a use of an object of a closed run is an error (`docs/agents/api.md`).

6. **Do not cut small allocations off the hot path.** Do not ship string arenas, compact strings, or borrowed result types (for example `Speech<'a>`) when they cut only a few allocations and do not improve wall time. This applies to the tokenizer, the G2P string pipeline, the speak audio buffers and the TS and wasm boundary. See [#715](https://github.com/lucasavila00/aula/issues/715).
   - Why: each try saved a few allocations and gave no time, or was slower ([#717](https://github.com/lucasavila00/aula/pull/717), [#718](https://github.com/lucasavila00/aula/pull/718), [#719](https://github.com/lucasavila00/aula/pull/719)). The code and the API got harder.
   - When to reopen: only with a profile that shows allocation time as a real share of the run.

7. **Use the `Allocator` trait only for `Vec` and `Box` buffers cut from a model arena.** Today: `Arena`, `GemmScratch`, the duration model `Scratch` and `TaggerScratch`. Do not push it into `String`, maps or the lexicon, and do not add a crate to do it. See [#714](https://github.com/lucasavila00/aula/issues/714).
   - Why: std gives it only for `Vec` and `Box`. Elsewhere rule 6 applies.

8. **Each allocation check is its own test target with `harness = false`, in the crate that it checks.** It uses the counting allocator of `crates/aula-bench/src/alloc.rs`. `cargo test --workspace` (the `rust` job of CI) runs it.
   - Why: the counter is global. A test on another thread changes the count. See [#616](https://github.com/lucasavila00/aula/issues/616).

## Decision rule

An arena or a size-at-load buffer is worth it when large buffers sit on a path that runs many times (per word, per call, per frame) and that path is a large share of the time, or when we need a hard zero-allocation rule that a test holds.

It is not worth it when the allocation count is small, wall time does not improve, or the API gets hard (for example a borrowed `Speech<'a>`).

Prove each change on one input: count the allocations and measure the wall time. Keep the change only if it pays for its code. New speed work shows both numbers.

## Evidence

Numbers marked "old" come from the issue or PR in the row, on its host. They were not measured again: the host was under load on 2026-12-08. On that date, at `e07e1ee`, the tag hash of `tagger_timing` was still `3726890739031413125`, and both `zero_alloc` targets passed (release).

| Rule | Code and checks | Result | Source |
| --- | --- | --- | --- |
| 1 | `Arena::with_bytes`; `Scratch::prepare` (`crates/aula-voice-tts/src/model.rs`); `TaggerScratch::with_limits` (`crates/aula-voice-g2p/src/tagger.rs`); tests `duration_inference_allocates_nothing` (`crates/aula-voice-tts/tests/zero_alloc.rs`) and `tagger_inference_allocates_nothing` (`crates/aula-voice-g2p/tests/zero_alloc.rs`, covers `tag` and `tag_documents`) | 0 allocations per warm inference. 5000 one-word `tag` calls: median 6367 ms before, 900 ms after (old) | [#713](https://github.com/lucasavila00/aula/pull/713) |
| 2 | `Engine::check` (`crates/aula-voice-tts/src/engine.rs`): too many tokens or frames is an `Error`. Tagger: a text of more than `aula_voice_g2p::MAX_TOKENS` (4096) tokens is an `Error` from `G2p::call` and `G2p::call_many`; `call_many` puts its texts in batches that fit. The chapter read gives `limit-narration-text` at the paragraph, heading or title (`narration_limits`, `crates/aula-engine/src/text.rs`), so `aula check`, `aula export`, `aula timeline` and the web player stop at that place before the narrator gets the text. Tests: `a_text_over_the_token_limit_is_an_error`, `phonemize_many_over_one_batch` (`crates/aula-voice-g2p/tests/tagger_speed_identity.rs`), `packages/aula-cli/test/narration-limit.test.ts`, and the player case in `packages/web-tests/tests/node.spec.ts` | Duration model: holds. Tagger: holds | [#944](https://github.com/lucasavila00/aula/issues/944) |
| 3 | `tag_documents_match_one_tag_each` (`crates/aula-voice-g2p/src/tagger.rs`); `phonemize_many_matches_one_each` (`crates/aula-voice-g2p/tests/tagger_speed_identity.rs`) | Warm `aula check` median 2443 ms with the batch, 2822 ms without, 8 alternating runs (old) | [#721](https://github.com/lucasavila00/aula/pull/721) |
| 4 | `the_sampler_does_not_allocate_after_the_first_frame`, `the_draw_does_not_allocate_after_the_first_frame` (`crates/aula-bench/tests/alloc_peak.rs`) | 0 allocations after the first frame in aula's code | [#826](https://github.com/lucasavila00/aula/issues/826) |
| 5 | `crates/aula-scene/tests/lifetime_memory.rs`, `crates/aula-scene/tests/morph_memory.rs`, `packages/dev-scripts/test/runs.test.ts`, the stress budgets of `pnpm bench:stress` (`docs/agents/development.md`) | 50 paragraphs add less than 5 times their scene bytes to the heap (10 times before); engine memory after chapter 20 is at most 1.1 times that after chapter 2; `lines-to-path` with 1200 objects: 621 MiB to 317 MiB (old) | [#902](https://github.com/lucasavila00/aula/pull/902), [#921](https://github.com/lucasavila00/aula/pull/921) |
| 6 | Warm speak scratch | 3 allocations to 0; wall 10.334 ms to 10.339 ms; needs `Speech<'a>` (old) | [#717](https://github.com/lucasavila00/aula/pull/717) |
| 6 | G2P `bumpalo` | About 10 of 68 allocations per word cut; 5000 words about 1175 ms to 1219 ms (old) | [#718](https://github.com/lucasavila00/aula/pull/718) |
| 6 | Tokenizer `compact_str` | About 5 of 89 allocations per word cut; 95.6 ms to 97.5 ms (old) | [#719](https://github.com/lucasavila00/aula/pull/719) |
| 6 | TS and wasm vocab filter | `phonemize` x5000 not faster: 1586 ms vs 1633 to 1706 ms (old) | [#715](https://github.com/lucasavila00/aula/issues/715) |
| 7 | `Allocator` and arena `Vec`s appear only in `crates/aula-kernels` (`arena.rs`, `gemm.rs`), `crates/aula-voice-tts` (`kernels.rs`, `model.rs`) and `crates/aula-voice-g2p/src/tagger.rs` | Fits `Vec` and `Box` scratch; not `String` | [#714](https://github.com/lucasavila00/aula/issues/714) |
| 8 | Five `harness = false` targets: the two `zero_alloc`, `alloc_peak`, `lifetime_memory`, `morph_memory` | Counts are not mixed with other tests | [#616](https://github.com/lucasavila00/aula/issues/616) |
