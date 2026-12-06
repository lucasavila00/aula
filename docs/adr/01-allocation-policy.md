# ADR 01: Allocation policy

## Context

We need a clear rule for heap memory on the hot path. The duration model and the tagger have a known graph. Other paths build many short strings. Rust 1.100 lets `Vec` and `Box` take a custom allocator. `String` does not.

## Decision

1. Preallocate once at load for both neural models. One scratch arena per model. Zero heap allocation per warm inference. Share the short-row gemm. See [#711](https://github.com/lucasavila00/aula/issues/711) and [#713](https://github.com/lucasavila00/aula/pull/713).

2. Keep a tagger document batch for many short cue words. `aula check` tags many short words through `timesOfWords` → `phonemize.many` → `tag_documents`. After a fair A/B on one host (alternating builds, n=8, same project), warm `aula check` was about 15% slower without the batch (median 2443 ms with batch, 2822 ms without). Micro timings for one-word `tag` and for 40-token cues stay the same. Keep `tag_documents`, `phonemize_many`, and `phonemize.many`. See [#716](https://github.com/lucasavila00/aula/issues/716).

3. Do not ship string arenas, compact strings, or borrow lifetimes for speak when they cut only a few allocations and do not improve wall time. Closed work: [#717](https://github.com/lucasavila00/aula/pull/717), [#718](https://github.com/lucasavila00/aula/pull/718), [#719](https://github.com/lucasavila00/aula/pull/719). Dropped: TS and wasm vocab filter. Summary: [#715](https://github.com/lucasavila00/aula/issues/715).

4. Use the Rust 1.100 `Allocator` trait only where gemm and the model arenas need `Vec` and `Box` on a sized block. Do not push it into `String`, maps, or the lexicon. See [#714](https://github.com/lucasavila00/aula/issues/714).

## Decision rule

An arena or prealloc is worth it when large buffers sit on a hot path that dominates time, or when we need a hard zero-allocation invariant.

It is not worth it when the count of allocations is small, wall time does not improve, or the API grows hard (for example borrowed `Speech<'a>` lifetimes).

Prove each change: count allocations and measure wall time on the same input. Keep the change only if it pays for its code.

## Evidence

| Work | Result | Keep? |
| --- | --- | --- |
| Zero-alloc duration + tagger ([#713](https://github.com/lucasavila00/aula/pull/713)) | Known graph; scratch at load; 0 allocs per warm inference; alone_words median about 900 ms vs about 6367 ms before | Yes |
| Tagger batch for short cue words ([#716](https://github.com/lucasavila00/aula/issues/716)) | Warm `aula check` median 2443 ms with batch vs 2822 ms without (~15% slower); micro `tag` paths equal | Yes |
| Warm speak scratch ([#717](https://github.com/lucasavila00/aula/pull/717)) | 3 allocs to 0; wall 10.334 ms to 10.339 ms; `Speech<'a>` | No |
| G2P bumpalo ([#718](https://github.com/lucasavila00/aula/pull/718)) | About 10 of 68 allocs per word cut; 5000 words about 1175 ms to 1219 ms | No |
| Tokenizer `compact_str` ([#719](https://github.com/lucasavila00/aula/pull/719)) | About 5 of 89 allocs per word; 95.6 ms to 97.5 ms | No |
| TS / wasm vocab filter | No `phonemize` wall gain | No |
| `Allocator` on gemm / arenas ([#714](https://github.com/lucasavila00/aula/issues/714)) | Fits `Vec`/`Box` scratch; not `String` | Yes there; no elsewhere |

## Consequences

New speed work must show alloc counts and wall time on one input. Do not reopen the closed #715 items without a profile that shows allocation time as a real share of the run. Docs only: this file records the rule.
