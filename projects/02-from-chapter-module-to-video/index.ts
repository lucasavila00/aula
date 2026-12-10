import { AulaVideo, say } from "@beff/aula";
import { lexicon, theme } from "example-kit";
import rowsAreData from "./rows-are-data.ts";
import readWithoutRunning from "./read-without-running.ts";
import wordsBecomeTimes from "./words-become-times.ts";
import drawingOnTheClock from "./drawing-on-the-clock.ts";
import typescriptOverWebassembly from "./typescript-over-webassembly.ts";
import theSameEngineInABrowser from "./the-same-engine-in-a-browser.ts";

export default AulaVideo({
  id: "from-chapter-module-to-video",
  music: { seed: "from-chapter-module-to-video" },
  title: say`From Chapter Module to Video`,
  theme,
  lexicon,
  storyboard: `How aula's Node.js side turns a chapter module into a narrated video. Every claim comes from a file of this repository; each paragraph names its files in \`sources\`.

Recurring objects:
- The row column: a chapter's rows as a vertical stack of tiles, in time order. A paragraph row is a thin grey bar, a say row is a teal tile with short teal lines for its words, a show row is an amber tile. A show tile has a socket at its right; a move function is an amber plug in the socket. An empty socket is an open move.
- The engine: one violet box. It is the same box in every chapter, also inside the browser.
- The time line: a horizontal line with ticks. A green segment is spoken audio, a gap is silence, a short white tick is the start of a word.
- Code panels: m.Code excerpts, a few lines each. The aula code is a module in samples/ that tsc checks, read with \`?raw\`; the other code is from the real files.

Colours: teal is text (say words and notes), amber is code that runs (move functions, callbacks), violet is the engine, green is narration audio, blue is a process or a host (Node, the server, the browser), red is an error. Grey is structure.

Sizes are schematic. The spoken numbers are exact: one frame each half second, one second of narration wait.`,
  chapters: [
    rowsAreData,
    readWithoutRunning,
    wordsBecomeTimes,
    drawingOnTheClock,
    typescriptOverWebassembly,
    theSameEngineInABrowser,
  ],
});
