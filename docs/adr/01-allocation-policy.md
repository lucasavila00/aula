# ADR 01: Allocation policy

WebAssembly memory can grow during a run. Releasing a buffer lets the engine reuse that space, but the memory stays large until the worker ends. Bound the peak where the same code runs for many words or frames.

1. Size the workspaces of the duration model and the neural G2P at load. Each model takes its scratch buffers from one [arena](../../crates/aula-kernels/src/arena.rs). Warm inference allocates nothing.
2. Check input sizes before inference and report the limit to the author. A full arena means a sizing error in the engine. A panic in WebAssembly gives the author no useful diagnostic.
3. Reuse the sampler and drawing buffers across frames. After the first frame, aula allocates nothing on these paths. Count the renderer's own allocations separately.
4. Keep memory proportional to live objects and changes. Release closed layers when their times are final and release chapter objects when their run ends. Store an outline once and represent a straight morph by its endpoints and progress.
5. Keep simple allocations outside the hot paths. Require a profile that shows a wall time benefit before adding complexity to strings, speech buffers or the WebAssembly interface.
6. Use `Allocator` for the `Vec` and `Box` buffers of a model arena. Their sizes follow from the model shapes.
7. Give each allocation test its own Cargo target with `harness = false`. The counter is global and another test would change the count.

See [the allocation checks and stress benchmarks](../../packages/dev-scripts/README.md).
