# ADR 06: Player buffer

## Context

The web player plays a video while the build makes it. The narrator can be slower than real time, so the build must stay ahead of the position. A chapter is the unit of a drawing: the engine draws a chapter on the clocks of its cues, and the clock of a cue is its speech.

## Decision

1. **All music first.** The music is a small, fast download, so the player loads all the music of the video before it starts. Then the 2 s rule applies.

2. **One start rule: 2 s ready.** The player plays when 2 s after the position are ready, across chapter edges. It holds when fewer are ready. The same rule applies after a pick of a voice, after a seek and in a title card. After the music, there is no other start rule. The pick rule of #1027 waited for the speech of the next chapter. The build did not make that chapter, and the player waited with no end and no error (#1091).

3. **A chapter is all or nothing.** For every voice, the speech of a cue is one unit, its clock and its audio together: a cue has its speech or nothing. A chapter is drawn when all its cues have their speech; after that, it never needs the narrator again for this video and voice.

4. **The build: a deadline for each chapter ([#1172](https://github.com/lucasavila00/aula/issues/1172)).** The build has in work the fewest requests to the narrator that make each chapter of its window ready before the player gets to it, up to the workers of the voice. Each chapter that is not ready is a due: its work is the estimated speech seconds of its cues with no speech, times the measured seconds of work for one second of speech of the voice (the time of all its requests over the speech that they gave); its time left is the time until the player gets to its start, divided by the play speed, less a lead of 20 s. For each due, the count is `ceil(2 × the work up to it / the time left)`, and the build uses the largest. The margin 2 holds an estimate that is 2 times too low; the lead holds the drawing, the mix and the start of a worker. A due with no time left (the chapter at the position, a chapter less than 20 s away) gets all the workers, so a seek, a stall and a new voice get all of them at once. While the player does not play (paused, waiting, or not started), there is no frame to keep smooth: every due gets all the workers. A far chapter gets 1 worker, and the pool starts a worker only for a request, so a player that needs 1 worker loads 1 model. The build stops when every chapter of its window is ready. The window always holds the next chapter, and each chapter whose first cue starts less than 180 s after the position. The window and the kept part use one number, 180 s: the build keeps the drawings and the mixed sound of the chapters from 30 s before the position to 180 s after it. That is about 20 MB of sound for each copy (mono, 24 kHz, 4 bytes a sample); the pictures are scenes, not frames. Made speech is kept for the video: the build keeps the speech of each cue that it made until the video or the voice changes. Speech is slow to make (1–7 s a cue with Phonon) and small (about 6 MB a minute; about 35 MB for the longest example, `bank-funding-and-solvency`, 7 min). A seek back draws the chapter again from it and asks the narrator for nothing.

5. **A stopped build that the player waits for is an error.** When the build stops with less than 2 s ready after its place while the player waits there, the player throws, and the page shows the error screen. It never waits with no end.

## Rejected options

- **A rule in chapters only:** short chapters give too little time ahead, and long chapters give too much work.
- **A rule in seconds only:** with 1 worker, the build cannot always make a whole long chapter before the ready part falls to 20 s, so the player waits at the chapter edge.
- **Two phases by the seconds ready (the rule before #1172):** all the workers until 20 s and the next chapter were ready, then 1 worker to 180 s. The fast fill used every worker also for a chapter that was minutes away, and the steady keep used 1 worker also for a long chapter that 1 worker could not make in time.

## Consequences

The player and the build use one ready rule (`readyParts`). A new wait rule in the player must also be a rule of the build, or the player can wait for work that the build does not do.

`BuildState.pace` (the last measures of the work of the voice, #1394) is a measure for the notice of a slow voice only. The deadlines of the build still read `totals`.
