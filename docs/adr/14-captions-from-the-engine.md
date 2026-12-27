# ADR 14: The engine lays out and draws captions

The [caption code](../../crates/aula-engine/src/caption.rs) groups written words into blocks at sentence boundaries and where the words exceed two lines. Each block has a start and end on the [video timeline](13-one-clock-and-one-timeline.md). Playback, export and SRT use those blocks so they agree on the words shown at a given time.

The engine shapes the words of the blocks: the outline of each glyph one time, and the places of the glyphs of each word. The [drawing code](../../crates/aula-caption/README.md) makes the box and the lines from this data, with no font. The player runs it in the sampler, and paints the caption on its own canvas over the picture. The caption stays sharp when [the picture has fewer pixels](73-a-slow-computer-gets-fewer-pixels.md). Picture captions in an export use the same code. Keeping captions separate from the chapter lets the viewer change their appearance without rebuilding the scene.

A narrow player can wrap a block onto extra lines to keep the text readable. The words and times of the block stay the same. A subtitle track leaves presentation to the receiving player.
