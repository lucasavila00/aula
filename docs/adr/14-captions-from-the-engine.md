# ADR 14: The engine lays out and draws the captions

## Context

The caption blocks and their line breaks were in TypeScript (`srt.ts`), with widths as counts of characters and its own rule for the end of a sentence. The player wrapped the lines again in CSS, so a narrow player or the large size gave three or more lines, outside the caption band that `aula check` reads. The captions in the picture of `aula export` ([#1628](https://github.com/lucasavila00/aula/issues/1628)) would be a third layout ([#1643](https://github.com/lucasavila00/aula/issues/1643)).

## Decision

1. **All caption logic is in Rust** (`crates/aula-engine/src/caption.rs`): the blocks, the line breaks, the times, the box and the text of the SRT file. TypeScript writes the bytes, paints the commands, and compares its clock with the times of the blocks.

2. **The blocks are a part of the timeline of the video** ([ADR 13](./13-one-clock-and-one-timeline.md)): `video-chapter.captions`. There is no other source, and no caller adds a chapter start. A block ends at the end of a sentence (the rule of `aula-script`) or before a word that does not fit on two lines. A line is measured with the engine's fonts, in ems.

3. **A caption is draw commands, as a frame is.** The engine gives the box and the glyphs as fill commands in the pixels of the scene (`caption-picture`). The player paints them with Canvas 2D, after the frame, with the painter of the frames. The export fills them with vello. The player has no DOM or CSS caption: only a hidden live region with the text, for a screen reader.

4. **The captions use the engine's text and path code.** The lines are `Text` objects in the house font, the box is a rounded rectangle, and the commands come from the recorder and the sampler. The commands of the recorded frame are copied out by `aula_scene::overlay`, the copy loop of the text of a slide. Caption code writes no outline and no command. It measures a line with `text_width`, the shaper of the text with no outlines. Its own code is the line break (`break_lines`), the blocks, the constants of the look and the SRT format.

5. **The size scales; it does not break the lines again.** A line has the same words at each size, and the box is inside the caption band at each size.

6. **`aula export --captions picture|track|srt|off`.** `picture` is the default: the captions are in the picture, as the player shows them.

## Rejected options

- **Blocks from the engine, drawn by each renderer (CSS in the player, a drawing filter in the export):** two renderers break and place the lines in two ways, and the fonts differ.
- **A caption renderer of its own in the engine (its own shaper, outlines and commands):** it repeats the text path of the scene, and the two can differ.
- **The captions as objects of the scene of a chapter:** the captions depend on the voice of the run and on the viewer's settings (on, size, colours), so each change would draw the chapter again.
- **Only a subtitle track in the MP4:** the viewer's player lays it out, and many players and chat apps do not show it.

## Consequences

The player, the export and the SRT show the same blocks and the same lines. A change of the line breaks is a change of one Rust function. The render worker of the player loads the engine at its first caption. A caption style that CSS could give (a font of the page, a blur) is not available: a new look is a change of the engine.
