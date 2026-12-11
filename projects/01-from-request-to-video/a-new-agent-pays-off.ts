import { AulaChapter, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

export default AulaChapter({
  id: "a-new-agent-pays-off",
  heading: say`When a new agent pays off`,
  metaphor:
    "separate dashed context boxes, one for each piece of work; chapter boxes side by side fill in parallel, and a blank box holds no old version.",
  camera: "drift",
  rows: () => [
    paragraph`no role is fixed, and the work divides by the context that each part needs.`({
      sources: ["packages/aula-method/METHOD.md", "packages/aula-method/skills/aula-video/SKILL.md"],
    }),
    say`No role stays fixed in this method. The work divides by the context that each part needs.`,
    show`four dashed context boxes open in a row, empty and separate``40%`,
    say`A fresh context pays off at checks, chapter pictures and new versions.`,
    show`one white figure steps into a box by itself, away from the others``40%`,

    paragraph`a check runs in a context that did not make the asset, because the maker reads the intent and misses the evidence.`(
      {
        sources: ["packages/aula-method/METHOD.md", "packages/aula-method/REVIEW.md"],
      },
    ),
    say`A check needs no memory of the making. The maker reads what the work meant, and misses what the work shows.`,
    show`a figure that built a tray steps away, and a fresh figure enters its empty context box``50%`,
    say`A new agent reads the finished asset and the sources, with no making behind it.`,
    show`the fresh figure opens the tray alone, the sources beside it open too``40%`,

    paragraph`chapter pictures fill a context with about ten contact sheets a minute, so one agent holds a chapter or two.`(
      {
        sources: ["packages/aula-method/METHOD.md"],
      },
    ),
    say`The pictures of one chapter can fill a context. Preview writes about ten contact sheets for each minute of a chapter.`,
    show`contact sheets with tiny frames pile up inside one context box``50%`,
    say`One agent holds a chapter or two. A whole video overflows one context.`,
    show`more sheets spill over the box edge and drift away``40%`,

    paragraph`chapters are independent after the storyboard, so they animate and review in parallel without waiting for a group.`(
      {
        sources: ["packages/aula-method/METHOD.md", "packages/aula-method/skills/aula-video/SKILL.md"],
      },
    ),
    say`Chapters stand independent after the storyboard. Agents animate and review them in parallel.`,
    show`three chapter contexts fill with plugs at the same time, side by side``60%`,
    say`Each chapter moves on as its agent finishes, with no waiting for a group.`,
    show`the first chapter steps through its gate while the other two still fill``40%`,

    paragraph`kit functions for recurring objects are made first, so chapters agree through the header with no whole-video review.`(
      {
        sources: ["packages/aula-method/METHOD.md", "packages/aula-method/REVIEW.md"],
      },
    ),
    say`Kit functions for recurring objects come first. Each chapter then draws the same object the same way.`,
    show`one kit shape grows at the side, then copies of it settle into each chapter column``50%`,
    say`The chapters agree through the header, with no review of the whole video.`,
    show`three chapter columns show the identical object, a green gate lamp over each``40%`,

    paragraph`a new version needs a context with no old version, or it becomes a small variation of the old one.`({
      sources: ["packages/aula-method/METHOD.md", "packages/aula-method/skills/aula-video/SKILL.md"],
    }),
    say`A new version needs a blank context. An agent that reads the old version makes a small variation of it.`,
    show`the old tray slides behind a partition and fades from the new context box``50%`,
    say`The brief gives the goal and the reasons, and the old version stays outside.`,
    show`a goal arrow enters the blank box and a fresh tray grows from it``40%`,
  ],
});
