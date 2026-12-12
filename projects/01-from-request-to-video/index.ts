import { AulaVideo, say } from "@beff/aula";
import { method } from "@beff/aula-method";
import { theme } from "example-kit";
import fourAssetsOneChain from "./four-assets-one-chain.ts";
import oneCheckForEachAsset from "./one-check-for-each-asset.ts";
import feedbackKeepsEarlierAssets from "./feedback-keeps-earlier-assets.ts";
import aNewAgentPaysOff from "./a-new-agent-pays-off.ts";
import twoSkillsAndAWatch from "./two-skills-and-a-watch.ts";

export default AulaVideo({
  base: method(),
  id: "from-request-to-video",
  music: { seed: "from-request-to-video" },
  title: say`From Request to Video`,
  theme,
  storyboard: `How aula makes one video from the new method in packages/aula-method: a chain of four assets (sources, script, storyboard, animation) with the look outside the chain, one check for each finished asset before the next asset builds on it, feedback that remakes a rejected asset and each later one while each earlier one stays, the four cases where a new agent pays off, and the two skills aula-video-research and aula-video. Every claim comes from a file of this repository; each paragraph names its files in \`sources\`.

Recurring objects:
- The chain: four open trays in a row, linked by arrows. The first tray holds a stack of grey source pages. The second holds teal say tiles with word lines under a thin grey paragraph bar. The third holds amber note tiles with empty sockets and a small timing wedge. The fourth holds the same tiles with amber plugs in their sockets.
- A check gate: two posts and a bar between trays, with one lamp. A red lamp is a finding, a green lamp is a pass. The same gate shape stands alone for the look, apart from the chain gates.
- The look frame: one wide grey frame around the four trays, with no arrow touching the chain. It changes colour or lifts clear, and the trays inside stay untouched.
- A context box: a dashed outline box that holds one piece of work by itself. A white agent figure inside it has no memory of the work outside it.
- A skill folder: a grey folder with a tab. The research folder fills a notes folder with source stacks. The video folder feeds the chain at its earliest empty tray.
- The browser window: a blue window with a play bar of blocks. Green fills the blocks as the person watches with narration.
- A thin ring around a tray marks the camera mode of its chapter, and a picture frame filled edge to edge marks its metaphor.
- A finding: a small red mark. A tray that stays full while the trays after it refill is a kept asset.
- Tags: small grey tags clip onto a paragraph bar. They name the mechanism and the sources, and nothing else carries text like them.

Colours: teal is text (the script, its word lines and its tags), amber is the storyboard note and the animation code that runs (note tiles, plugs, move functions and code panels), grey is structure (pages, folders, bars, frames and context boxes), blue is a host or a process (the browser window), red is a finding or a rejection, green is a pass, a kept asset and built play-bar blocks, and white is a person or an agent figure.

Sizes are schematic, except the spoken numbers (four assets, one check, about ten contact sheets for each minute of a chapter, and two skills).`,
  chapters: [
    fourAssetsOneChain,
    oneCheckForEachAsset,
    feedbackKeepsEarlierAssets,
    aNewAgentPaysOff,
    twoSkillsAndAWatch,
  ],
});
