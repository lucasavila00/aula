# ADR 06: Player buffer

## Context

The web player plays a video while the build makes it. The narrator can be slower than real time, so the build must stay ahead of the position. A chapter is the unit of a drawing: the engine draws a chapter on the clocks of its cues, and the clock of a cue is its speech.

## Decision

1. **All music first.** The music is a small, fast download, so the player loads all the music of the video before it starts. Then the 2 s rule applies.

2. **One start rule: 2 s ready.** The player plays when 2 s after the position are ready, across chapter edges. It holds when fewer are ready. The same rule applies after a pick of a voice, after a seek and in a title card.

3. **A chapter is all or nothing.** For every voice, the speech of a cue is one unit, its clock and its audio together: a cue has its speech or nothing. A chapter is drawn when all its cues have their speech; after that, it never needs the narrator again for this video and voice.

4. **Schedule narration by chapter deadline.** The [build](../../packages/aula-project/src/videos.ts) includes the current and next chapters and those whose first cue starts within 180 seconds. It estimates the remaining speech work from the voice's measured speed. The [scheduler](../../packages/aula-project/src/schedule.ts) allows twice that work and a 20 second lead for drawing, mixing and worker startup. It uses all available narration workers when a deadline is due or playback is paused. Distant chapters can use fewer workers and load fewer models.

   Drop drawings and mixes outside the window from 30 seconds behind to 180 seconds ahead. Keep each cue's speech and timing for the open video and voice. A seek back can redraw a chapter without another narration request.

5. **A stopped build that the player waits for is an error.** When the build stops with less than 2 s ready after its place while the player waits there, the player throws, and the page shows the error screen. It never waits with no end.

## Consequences

The player and the build use one ready rule (`readyParts`). A new wait rule in the player must also be a rule of the build, or the player can wait for work that the build does not do.
