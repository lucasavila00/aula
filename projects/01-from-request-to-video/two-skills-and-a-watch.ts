import { AulaChapter, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

export default AulaChapter({
  id: "two-skills-and-a-watch",
  heading: say`Two skills and a watch`,
  metaphor:
    "two skill folders feeding the left end of the chain, and a browser window at the right end where the person watches the finished video.",
  camera: "push-in",
  rows: () => [
    paragraph`aula-video-research finds and saves the sources as extract files, and it writes no script.`({
      sources: ["packages/aula-method/skills/aula-video-research/SKILL.md", "packages/aula-method/METHOD.md"],
    }),
    say`One skill finds the sources. aula-video-research saves one file for each source, with word-for-word extracts.`,
    show`a grey skill folder opens and source pages fly into a notes folder, one stack for each page``50%`,
    say`It writes no script at all. A question with no source stays an open gap.`,
    show`one empty slot stays open in the notes folder while the script tray stays empty``40%`,

    paragraph`aula-video makes or changes a video from the earliest missing or rejected asset onward, and keeps each earlier asset.`(
      {
        sources: ["packages/aula-method/skills/aula-video/SKILL.md", "packages/aula-method/METHOD.md"],
      },
    ),
    say`The second skill makes or changes the video. aula-video remakes the earliest missing or rejected asset and each asset after it.`,
    show`the second skill folder feeds the chain at its earliest empty tray``50%`,
    say`Each earlier asset stays, in the smallest part that holds the problem.`,
    show`that tray and each later tray refill, and the earlier trays stay full``50%`,

    paragraph`with a subject and no sources, aula-video follows the research first and then continues with no stop.`({
      sources: [
        "packages/aula-method/skills/aula-video/SKILL.md",
        "packages/aula-method/skills/aula-video-research/SKILL.md",
      ],
    }),
    say`With a subject and no sources, research comes first.`,
    show`a subject page with no stack beside it turns toward the research folder``40%`,
    say`Research stops when each question has a source, and the report lists each gap.`,
    show`filled extract stacks settle in the notes folder, one empty slot still open``40%`,
    say`aula-video then continues from the saved files, with no extra stop.`,
    show`the stacks flow into the first tray and the chain fills onward``50%`,

    paragraph`the person watches in aula web, feedback returns to the rejected asset, and the video is done when checks pass or open findings are listed.`(
      {
        sources: ["packages/aula-method/METHOD.md"],
      },
    ),
    say`Last, the person watches in the browser. aula web plays the video with its narration.`,
    show`a blue browser window opens at the end of the chain, green filling its play bar``50%`,
    say`Feedback returns to the asset it rejects. A finished video has passed each check, or lists each open finding plainly.`,
    show`a red mark travels from the browser back to one tray, and that tray empties``50%`,

    paragraph`recap: four assets in a chain, one check for each, feedback keeping each earlier asset, two skills feeding the chain and the person watching.`(
      { sources: [] },
    ),
    say`Four assets form one chain, and one check guards each asset.`,
    show`the four trays return side by side, gates between them lighting green in turn``60%`,
    say`Feedback remakes the rejected asset and each later one, and keeps each earlier one.`,
    show`the last tray empties and refills while the earlier trays stay full``50%`,
    say`The two skills feed the chain, and the person watches at the end.`,
    show`two skill folders slide in at the left and the browser play bar fills green at the right``60%`,
  ],
});
