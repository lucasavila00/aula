import { AulaChapter, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

const CHAPTERS = "docs/agents/chapters.md";
const METHOD = "packages/aula-method/METHOD.md";
const RULES = "packages/aula-method/RULES.md";
const NARRATION = "docs/agents/narration.md";
const WATCH = "docs/humans/watch.md";

export default AulaChapter({
  id: "the-voice-is-the-clock",
  heading: say`The voice is the clock`,
  metaphor:
    "the time line: green bars of speech with white word ticks, and amber move bars under the line that start on their words.",
  camera: "drift",
  timeline: () => {
    return [
      paragraph`the narrator speaks each say, and the start of each word becomes a time on the clock of the chapter.`({
        sources: [NARRATION, METHOD],
      }),
      say`The narrator speaks every say, and its voice is the clock of the chapter.`,
      show`the timeline column tips over to lie flat along a horizontal time line, and each teal say tile turns into a green speech bar``90%`,
      say`aula knows when each word starts.`,
      show`white ticks appear along the green bars, one at the start of each word``40%`,

      paragraph`each move starts with its say, a tenth of a second before the first word, and a split moves the start to a later word.`({
        sources: [RULES, CHAPTERS],
      }),
      say`Each move starts with its say, a tenth of a second before the first word.`,
      show`amber move bars drop in under the time line, each starting just left of the first tick of its green bar``60%`,
      say`To start a move on a later word, the agent splits the say at that word.`,
      show`one green bar splits in two at a tick, and its amber bar slides right to start under the new piece``60%`,

      paragraph`a move longer than its say makes the narration wait, and aula warns about a wait of one second or more.`({
        sources: [RULES, METHOD],
      }),
      say`A move longer than its say makes the narration wait.`,
      show`one amber bar stretches past the end of its green bar, and the next green bar slides right, leaving a gap``60%`,
      say`aula warns at a wait of one second or more, and the agent shortens the move.`,
      show`a red dot appears in the gap; then the amber bar shrinks, the next green bar slides back, and the gap and the dot leave``60%`,

      paragraph`aula web and aula export run the same narrator, so the page and the exported file have the same times.`({
        sources: [WATCH, METHOD],
      }),
      say`aula web and aula export run the same narrator.`,
      show`the time line shrinks into the play bar of a video frame inside the blue browser window, and the playhead runs along it``60%`,
      say`So the page in the browser and the exported file have the same times.`,
    ];
  },
});
