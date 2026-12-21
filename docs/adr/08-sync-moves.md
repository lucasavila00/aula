# ADR 08: Moves run synchronously

A move calls `s.play` and `s.wait` in order. Both return void. Updaters, `alwaysRedraw` and checks also run synchronously. The [video run](18-local-video-run.md) loads the engine before the authoring code runs.

A missing `await` in a move or a kit helper could let the next operation start early. Synchronous calls preserve the order even for the last play of a helper. The cost is that a long move occupies its thread until it returns.
