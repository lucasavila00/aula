import { AulaChapter, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

const WATCH = "docs/humans/watch.md";
const WHAT = "docs/humans/what-is-aula.md";
const METHOD = "packages/aula-method/METHOD.md";
const SKILL = "packages/aula-method/skills/aula-video/SKILL.md";
const NARRATION = "docs/agents/narration.md";

export default AulaChapter({
  id: "watch-then-ask",
  heading: say`Watch, then ask`,
  metaphor:
    "the chain of four tiles at the top and the browser window below it: a change request travels back along the chain to the tile that it rejects, and the tiles after it fill again.",
  camera: "breathe",
  timeline: () => {
    return [
      paragraph`the agent gives the person the address of aula web, and the person watches there and asks for changes in plain words.`({
        sources: [WATCH, METHOD],
      }),
      say`When the checks pass, the agent starts aula web and gives the person its address.`,
      show`the chain sits at the top with every check bar lifted; the person figure at the left and the agent beside it; the agent hands a short grey link line to the person``40%`,
      say`The person watches the video there, and asks for changes in plain words.`,
      show`the blue browser window grows in the center and its playhead runs; then a teal line of words travels from the person to the agent``60%`,

      paragraph`a change goes back to the latest asset that is wrong, and the agent makes that asset and the ones after it again.`({
        sources: [SKILL, METHOD],
      }),
      say`A request for a change goes back to the latest asset that is wrong.`,
      show`the teal line of words leaves the agent and runs along the chain from the right, and stops at the Storyboard tile``60%`,
      say`For new pictures, the agent makes the storyboard and the animation again, and keeps the script.`,
      show`the Storyboard and Animation tiles empty to outlines and fill again; the Sources and Script tiles stay filled``100%`,

      paragraph`the page builds the changed chapter again and keeps the place of the playhead.`({
        sources: [WATCH, METHOD],
      }),
      say`The page builds the changed chapter again, and the playhead keeps its place.`,
      show`in the video frame, one section of the play bar redraws while the playhead stays where it is``60%`,
      say`The person sees the change at once, with no reload.`,

      paragraph`when the person likes the video the work is done, and the agent exports one MP4 file to send it.`({
        sources: [WATCH, METHOD],
      }),
      say`When the person likes the video, the work is done.`,
      show`the playhead runs to the end of the play bar, and the agent figure turns to the person``40%`,
      say`To send it to other people, the agent exports one MP4 file.`,
      show`the agent carries a small grey file tile from the end of the chain to the person``40%`,

      paragraph`recap: a request becomes four checked assets in a chain, the voice keeps the clock, and a change goes back only as far as it must.`({
        sources: [METHOD, WHAT, NARRATION],
      }),
      say`A request becomes four assets in a chain, and each one passes its check.`,
      show`the browser and the file leave; the chain moves to the left half and fills again tile by tile, each check bar lifting``100%`,
      say`The voice keeps the clock, so each picture moves on its words.`,
      show`at the right half, a small time line returns with its green bars and white ticks, and its amber bars drop in under their first ticks``60%`,
      say`The person watches, and a change goes back only as far as it must.`,
      show`a teal line runs from the person back along the chain to the Storyboard tile, and the last two tiles empty and fill again``60%`,
    ];
  },
});
