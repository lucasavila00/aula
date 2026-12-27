# ADR 01: The hot paths allocate no memory after their start

A hot path is code that runs for each word or each frame. The memory of WebAssembly never gets smaller: it keeps its largest size until the worker ends. So each hot path has a limit, and uses its buffers again.

1. **The voice and the G2P take their buffers from arenas.** The G2P has its size when it loads. The voice model grows to its longest input, and then stays. A call on a warm model allocates nothing.
2. **Check the size of an input before the model runs, and tell the author the limit.** An arena that is full is a defect of the engine.
3. **The sampler and the drawing allocate nothing after the first frame.**
4. **Memory follows the live objects and what changes.** Release a layer when its times are final, and the objects of a chapter at the end of its run.
5. **Outside the hot paths, write simple allocations.** More complex code there needs a measurement that shows less time.
