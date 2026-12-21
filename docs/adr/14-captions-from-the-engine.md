# ADR 14: The engine lays out and draws captions

The [caption code](../../crates/aula-engine/src/caption.rs) groups written words into blocks at sentence boundaries and where the words exceed two lines. Each block has a start and end on the [video timeline](13-one-clock-and-one-timeline.md). Playback, export and SRT use those blocks so they agree on the words shown at a given time.

The engine uses the scene's text shaping and drawing code to produce the caption box and glyphs. The player paints the overlay after the frame. Picture captions in an export use the same commands. Keeping captions separate from the chapter lets the viewer change their appearance without rebuilding the scene.

A narrow player can wrap a block onto extra lines to keep the text readable. The words and times of the block stay the same. A subtitle track leaves presentation to the receiving player.
