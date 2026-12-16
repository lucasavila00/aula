import { AulaVideo, say } from "@beff/aula";
import { theme } from "example-kit";
import aRequestBecomesAVideo from "./a-request-becomes-a-video.ts";
import sourcesComeFirst from "./sources-come-first.ts";
import wordsAndPicturesTogether from "./words-and-pictures-together.ts";
import codeDrawsEachNote from "./code-draws-each-note.ts";
import theVoiceIsTheClock from "./the-voice-is-the-clock.ts";
import watchThenAsk from "./watch-then-ask.ts";
import { chain } from "./objects.ts";

export default AulaVideo({
  id: "from-request-to-video",
  music: { seed: "from-request-to-video" },
  title: say`From Request to Video`,
  theme,
  storyboard: `How a request in plain words becomes a narrated aula video, at a high level: the person, the agent, the four assets of the method and their checks, the voice as the clock, and the watch. Every claim comes from a file of this repository; each paragraph names its files in \`sources\`.

Recurring objects:
- The person: a small white figure (a circle head over a rounded body) at the left of the frame. The agent: a small white rounded square with two dot eyes. A second agent (the reviewer) is the same figure. Both act: they carry, push and drop objects.
- The request: a short teal line of words that travels from the person to the agent.
- The chain: four rounded tiles in a row from left to right, joined by grey arrows, each with its name above it: Sources (a stack of grey pages), Script (teal lines), Storyboard (teal lines in small frames), Animation (an amber plug). An outline tile is missing; a filled tile is made.
- The check: a short grey bar across the arrow after a tile. It lifts when its tile passes. A finding is a red dot with a dark cross that rolls back into the tile that it rejects.
- The source stack: grey pages; a thin grey thread joins a paragraph to its page.
- The timeline column: a chapter as a vertical stack of tiles, in time order. A paragraph is a thin grey bar, a say is a teal tile with short teal word lines, a show is an amber tile with a socket at its right. An amber plug in the socket is its animation; an empty socket has none yet.
- The video frame: a 16:9 rectangle with a grey play bar, inside a blue browser window.
- The time line: a horizontal line. A green bar is spoken audio, a short white tick is the start of a word, an amber bar under the line is a move.
- aula: one violet box, the commands that read the folder.

Colours: teal is text (the request, say words and notes), amber is code that runs (the animation), green is narration audio, blue is the browser, violet is aula, red is a finding, white is an actor (the person, the agents). Grey is structure.

The spoken numbers are exact: four assets, a tenth of a second before the first word, a wait of one second.`,
  thumbnail: () => chain({ made: 4, named: true }).group,
  chapters: [
    aRequestBecomesAVideo,
    sourcesComeFirst,
    wordsAndPicturesTogether,
    codeDrawsEachNote,
    theVoiceIsTheClock,
    watchThenAsk,
  ],
});
