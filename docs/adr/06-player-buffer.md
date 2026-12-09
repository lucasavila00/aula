# ADR 06: Player buffer

## Context

The web player plays a video while the build makes it. The narrator can be slower than real time, so the build must stay ahead of the position. A chapter is the unit of a drawing: the engine draws a chapter on the clocks of its cues, and the clock of a cue is its speech.

## Decision

1. **All music first.** The music is a small, fast download, so the player loads all the music of the video before it starts. Then the 2 s rule applies.

2. **One start rule: 2 s ready.** The player plays when 2 s after the position are ready, across chapter edges. It holds when fewer are ready. The same rule applies after a pick of a voice, after a seek and in a title card. After the music, there is no other start rule. The pick rule of #1027 waited for the speech of the next chapter. The build did not make that chapter, and the player waited with no end and no error (#1091).

3. **A chapter is all or nothing.** For every voice, the speech of a cue is one unit, its clock and its audio together: a cue has its speech or nothing. A chapter is drawn when all its cues have their speech; after that, it never needs the narrator again for this video and voice.

4. **The build: seconds ready and the next chapter.** The build uses every worker of the voice until more than 20 s after the position are ready and the next chapter is ready. Then it uses 1 worker. It stops when more than 180 s are ready and the next chapter is ready. The next chapter is the first chapter after the chapter at the position. The window of the build always holds it. The window and the stop use one number, 180 s: the build keeps the drawings and the mixed sound of the chapters from 30 s before the position to 180 s after it. That is about 20 MB of sound for each copy (mono, 24 kHz, 4 bytes a sample); the pictures are scenes, not frames. Made speech is kept for the video: the build keeps the speech of each cue that it made until the video or the voice changes. Speech is slow to make (1–7 s a cue with Phonon) and small (about 6 MB a minute; about 35 MB for the longest example, `bank-funding-and-solvency`, 7 min). A seek back draws the chapter again from it and asks the narrator for nothing.

5. **A stopped build that the player waits for is an error.** When the build stops with less than 2 s ready after its place while the player waits there, the player throws, and the page shows the error screen. It never waits with no end.

## Rejected options

- **A rule in chapters only:** short chapters give too little time ahead, and long chapters give too much work.
- **A rule in seconds only:** with 1 worker, the build cannot always make a whole long chapter before the ready part falls to 20 s, so the player waits at the chapter edge.

## Consequences

The player and the build use one ready rule (`readyParts`). A new wait rule in the player must also be a rule of the build, or the player can wait for work that the build does not do.
