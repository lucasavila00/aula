import { AulaVideo, say } from "@beff/aula";
import { lexicon, theme } from "example-kit";
import oneRequestThreeLayers from "./one-request-three-layers.ts";
import textFirst from "./text-first.ts";
import wordsSetTheClock from "./words-set-the-clock.ts";
import movesBecomePictures from "./moves-become-pictures.ts";
import watchInTheBrowser from "./watch-in-the-browser.ts";

export default AulaVideo({
  id: "from-request-to-video",
  music: { seed: "from-request-to-video" },
  title: say`From Request to Video`,
  theme,
  lexicon,
  storyboard: `How aula makes one video, end to end: from a person's request to the video that the person watches in the browser, through the three layers (core, framework, project), the text review, the word clock, the moves and the picture review. Every claim comes from a file of this repository; each paragraph names its files in \`sources\`. Two other videos give the detail: "From Chapter Module to Video" (the Node.js side) and "Inside the Rust Engine" (the Rust side).

Recurring objects:
- People: the person is a white figure on the left. Agents are white figures with a name under them (agent, writer, reviewer, animator). A reviewer is a new figure in each round.
- The layer stack: three grey slabs, core at the bottom, framework in the middle, project on top.
- The row column: a chapter's rows as a stack of tiles, in time order. A paragraph row is a thin grey bar, a say row is a teal tile with short teal lines for its words, a show row is an amber tile with a socket at its right. A move function is an amber plug in the socket. An empty socket is an open move.
- The engine: one violet box.
- The time line: a horizontal line. A green segment is narration audio, a short white tick is the start of a word. A grey tick is a word start on the narrator's clock, with no audio: it sits just above its white tick. An amber move block hangs from the first tick of its say and is a quarter of the time until the next say starts; a gap in the green audio is the narration that waits for a longer move.
- The browser window: a blue window with a play bar of chapter blocks. A grey block is not built yet; green fills a block in steps, one for each narrated cue (a heading or a paragraph), and a full green block is a chapter that the page drew and can play.
- A finding: a small red mark that travels from a reviewer to the tile or still that it is about.
- Code panels: m.Code excerpts, a few lines each. The aula code is a module in samples/ that tsc checks, read with \`?raw\`; the other code is from the real files.

Colours: teal is text (say words and notes), amber is code that runs (move functions, checks), violet is the engine, green is narration audio and narrated, built parts of the play bar, blue is a process or a host (the command line tool, the narrator, the browser), red is an error or a finding, white is a person or an agent, and also a word start (a tick) and the playhead, which are thin lines. Grey is structure, and a time or a chapter with no audio yet (the clock ticks, the blocks that are not built).

Sizes are schematic, except the spoken numbers (ten steps, three layers, three rounds, a quarter of a say).`,
  chapters: [oneRequestThreeLayers, textFirst, wordsSetTheClock, movesBecomePictures, watchInTheBrowser],
});
