import { AulaChapter, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

export default AulaChapter({
  id: "feedback-keeps-earlier-assets",
  heading: say`Feedback keeps earlier assets`,
  metaphor:
    "the chain again, with a red reject mark on one tray; that tray and each tray after it empty and refill, while the earlier trays stay full.",
  camera: "breathe",
  rows: () => [
    paragraph`feedback names which asset is wrong and where, at the latest wrong asset in the smallest part.`({
      sources: ["packages/aula-method/METHOD.md", "packages/aula-method/skills/aula-video/SKILL.md"],
    }),
    say`Feedback names the wrong asset and its place in the video.`,
    show`a red mark drops onto the animation tray of the chain``25%`,
    say`The remake starts at the latest wrong asset, in the smallest part that holds the problem.`,
    show`the mark shrinks onto one small section of that tray, framed by two ticks``40%`,

    paragraph`a rejected asset and each later asset are made again, and each earlier asset stays.`({
      sources: ["packages/aula-method/METHOD.md", "packages/aula-method/skills/aula-video/SKILL.md"],
    }),
    say`Feedback remakes the rejected asset first, and each later asset goes with it.`,
    show`that tray and each tray after it empty, then refill in order``60%`,
    say`Each earlier asset stays as it is, because nobody rejected it.`,
    show`the earlier trays stay full while the later trays refill behind them``40%`,

    paragraph`wrong rows remake only those rows with the checks for a small change, at the lowest cost.`({
      sources: ["packages/aula-method/METHOD.md"],
    }),
    say`Wrong rows cost the least of all. Only those rows get made again.`,
    show`one teal tile leaves its tray and a fresh tile drops into its slot``40%`,
    say`A small change gets the checks for what it changed, and nothing more.`,
    show`a tiny gate lamp flashes green over the changed tile only``25%`,

    paragraph`a rejected look remakes only the video module, the pictures redraw, and nothing rewrites.`({
      sources: ["packages/aula-method/METHOD.md"],
    }),
    say`A rejected look costs little more. The video module alone changes.`,
    show`the outer frame changes colour around the untouched chain``40%`,
    say`Each picture draws again under the new look, and no word changes.`,
    show`fresh pictures redraw inside the trays while every tile and note stays in place``40%`,

    paragraph`rejecting the animation keeps the notes, and rejecting the pictures remakes storyboard and animation at medium cost.`(
      {
        sources: ["packages/aula-method/METHOD.md", "packages/aula-method/REVIEW.md"],
      },
    ),
    say`Bad moves with good notes keep the storyboard. A new animation replaces the old one, and picture reviews take most of the time.`,
    show`the amber plugs leave the note tiles and new plugs slide in, the notes unchanged``50%`,
    say`Bad pictures reject the storyboard too. New notes get a text review, and then fresh animation follows them.`,
    show`the note tiles empty and refill as new notes, and new plugs slide into them``60%`,

    paragraph`rejecting the script remakes script, storyboard and animation and keeps the sources, and rejecting the research remakes everything.`(
      {
        sources: ["packages/aula-method/METHOD.md", "packages/aula-method/skills/aula-video/SKILL.md"],
      },
    ),
    say`A wrong script takes the storyboard and the animation with it. The sources stay, and the cost runs high.`,
    show`the script tray empties, and the storyboard and animation trays empty behind it``50%`,
    say`Wrong research rejects everything at once. The remake makes each asset again, and nothing stays.`,
    show`the source stack empties last, and all four trays stand bare``40%`,

    paragraph`the right remake is the latest wrong asset in the smallest part, too far back wastes work and too near loops.`(
      {
        sources: ["packages/aula-method/METHOD.md"],
      },
    ),
    say`A remake too far back wastes the good work.`,
    show`a rewind arrow sweeps past good trays and they crumble away``40%`,
    say`A remake too near brings the same defect back, move after move.`,
    show`one plug gets patched, then a red mark appears on the next plug, then on the next``60%`,
  ],
});
