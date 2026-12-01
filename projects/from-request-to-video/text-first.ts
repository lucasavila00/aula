import { defineChapter, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

export default defineChapter({
  heading: "Text first",
  metaphor:
    "the row column: a chapter's rows as a stack of tiles, grey paragraph bars, teal say tiles and amber show tiles whose sockets stay empty while only the text exists.",
  rows: () => [
    paragraph`the writer writes each chapter as rows of text, paragraphs, say rows and show notes, with no animation code.`(
      {
        sources: [
          "packages/aula-method/SKILL.md",
          "projects/first-video-draft/double-the-side.ts",
          "docs/agents/chapters.md",
        ],
      },
    ),
    say`The work starts with the writer. It writes each chapter as a list of rows.`,
    show`a code panel slides in with the rows of the first example's draft chapter: two paragraphs, three says and three shows`,
    say`A say row holds the next words of the narration. A show row holds a note: what changes on the screen.`,
    show`the code panel turns into the row column: a grey paragraph bar, then teal say tiles and amber show tiles, each show with an empty socket`,
    say`A show with no function is an open move. The writer writes no functions yet.`,
    show`two more say and show tiles stack under the column, and each new socket stays empty`,

    paragraph`the framework's paragraph carries a mechanism and its sources, and its check flags what is missing.`({
      sources: ["packages/aula-method/src/index.ts", "packages/aula-method/RULES.md", "projects/check-sources.ts"],
    }),
    say`The writer uses the paragraph of the framework, not the one of the core. It names the one mechanism that the viewer must understand, and its sources.`,
    show`two small tags, mechanism and sources, clip onto the grey paragraph bar`,
    say`A paragraph with no mechanism or no sources gets a warning. A check of the workspace makes sure that each source is a file.`,
    show`a second paragraph bar with no sources tag turns red; a sources tag clips onto it, and it turns grey again`,

    paragraph`aula check runs the chapters with every check and draws no frames, on a clock estimated from the text.`({
      sources: [
        "packages/aula-cli/src/commands.ts",
        "packages/aula/src/run.ts",
        "docs/agents/narration.md",
        "crates/aula-project/src/narration.rs",
        "docs/agents/chapters.md",
      ],
    }),
    say`Now the agent runs aula check. It runs each chapter on the engine with every check, and draws no frames. An open move only holds the picture.`,
    show`the row column slides into the violet engine box tile by tile, and the empty sockets pass through as they are`,
    say`There is no narration. Check estimates the word times from the text: about seventeen characters a second, with the pauses of the narration.`,
    show`a time line draws under the engine box, and grey word ticks spread along it at an even pace`,
    say`On this clock, it finds moves of one paragraph that start less than one point two seconds apart. It also counts the open moves, and gives the length of the video.`,
    show`two amber move marks that sit too close on the line turn red; a count of the empty sockets and a length bar grow beside the line`,

    paragraph`a new reviewer reads only the printed script and timeline, edits nothing, and sends findings back until the text passes.`(
      {
        sources: ["packages/aula-method/SKILL.md", "packages/aula-method/REVIEW.md"],
      },
    ),
    say`Then a new agent reviews the text. It reads only what the script and timeline commands print, and the sources.`,
    show`the engine box and the time line leave; a reviewer figure comes in on the right, and the writer figure stands on the left of the row column`,
    say`It edits nothing. It gives its findings to the writer.`,
    show`a red finding mark travels from the reviewer to one say tile; the writer changes the tile, and the mark leaves`,
    say`Each round has a new reviewer, with no memory of the last one. After three rounds that fail, the agent stops and reports the open findings to the person.`,
    show`the reviewer figure leaves and a new reviewer figure comes in its place; a round count beside it goes from one to two`,
  ],
});
