import { AulaChapter, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

const README = "README.md";
const WHAT = "docs/humans/what-is-aula.md";
const METHOD = "packages/aula-method/METHOD.md";
const SKILL = "packages/aula-method/skills/aula-video/SKILL.md";

export default AulaChapter({
  id: "a-request-becomes-a-video",
  heading: say`A request becomes a video`,
  metaphor:
    "the chain: a person at the left, a browser window at the right, and four asset tiles in a row between them, each made from the one before and held by a check.",
  camera: "push-in",
  timeline: () => {
    return [
      paragraph`a person asks a coding agent for a video in plain words, and watches the result in a browser.`({
        sources: [README, WHAT],
      }),
      say`A person asks a coding agent for a video, in plain words.`,
      show`the white person figure appears at the left and the white agent figure at the center; a short teal line of words travels from the person to the agent``40%`,
      say`The agent makes the video with aula, and the person watches it in a browser.`,
      show`a blue browser window with an empty video frame appears at the right, and a grey arrow grows from the agent to it``60%`,

      paragraph`between the request and the screen, the agent makes four assets in a chain, each from the one before.`({
        sources: [METHOD, SKILL],
      }),
      say`This video follows the work between the request and the screen.`,
      show`the grey arrow shrinks back into the agent, and the agent moves left, so the gap between it and the browser widens``30%`,
      say`There the agent makes four assets in a chain: the sources, the script, the storyboard and the animation.`,
      show`four outline tiles grow out of the agent and slide right into a row in the gap, each with its name above it as it is spoken, joined by grey arrows``100%`,
      say`The agent makes each one from the one before it.`,
      show`the tiles fill one at a time from left to right, each fill starting when the tile before it is full``60%`,

      paragraph`each asset passes a check before the next one is built on it, and a problem goes back to the asset that holds it.`({
        sources: [METHOD, WHAT],
      }),
      say`Each asset passes a check before the agent builds on it.`,
      show`a grey check bar drops after each tile: across each of the three arrows, and one at the right end of the Animation tile; the four tiles go back to outlines and fill again from the left, each check bar lifting as its tile fills``100%`,
      say`A problem goes back to the asset that holds it, and the agent fixes it there.`,
      show`a red dot appears at the check bar after the Script tile and rolls back into the Script tile; the tile empties to an outline, fills again, and the bar lifts``60%`,
      say`The video reaches the person only after the last check.`,
      show`a grey arrow grows from the last check bar to the browser, and the play bar of the video frame fills``50%`,
    ];
  },
});
