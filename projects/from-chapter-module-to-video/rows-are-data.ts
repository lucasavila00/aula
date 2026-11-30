import { defineChapter, say, show } from "@beff/aula";

import { kit } from "example-kit";

const ENGINE = "packages/aula/src/engine.ts";
const CHAPTERS = "docs/agents/chapters.md";
const RUNNER = "packages/aula-cli/src/runner.ts";
const PROJECT = "packages/aula-cli/src/project.ts";

export default defineChapter({
  heading: "Rows are data",
  metaphor:
    "the row column: a chapter's rows as a vertical stack of tiles, grey paragraph bars, teal say tiles and amber show tiles, each show tile with a socket that holds a function plug or stays empty.",
  rows: () => [
    kit.paragraph({
      sources: [CHAPTERS, ENGINE],
      mechanism: "a chapter module goes in and a narrated video comes out.",
      labels: ["chapter module", "video"],
    }),
    say("A chapter of an aula video is one TypeScript module."),
    show(
      "a code panel fades in at the left: a short defineChapter excerpt with a heading, a metaphor and a rows function",
    ),
    say("How does this file become a narrated video, with pictures that move on the right words?"),
    show(
      "a blank video frame with a play bar appears at the right, and a long grey arrow grows from the code panel to it",
    ),

    kit.paragraph({
      sources: [RUNNER, PROJECT, "docs/agents/getting-started.md"],
      mechanism: "the command line tool finds every chapter by importing one entry module.",
      labels: ["package.json", "entry", "project", "chapter"],
    }),
    say("A project module lists its chapters in order."),
    show("the code panel and the video frame leave; three small chapter tiles stack inside a grey project box"),
    say("An entry module lists the projects, and the aula field of package dot json names the entry module."),
    show(
      "the project box sits inside a larger entry box, and a small package.json tile points an arrow at the entry box",
    ),
    say("The command line tool imports only that entry module, and with it every module that it imports."),
    show(
      "a blue Node box at the left sends an arrow into the entry box; the project box, then each chapter tile, turns from outline to solid in import order",
    ),

    kit.paragraph({
      sources: [ENGINE],
      mechanism: "defineChapter stores the fields and the place of its call, and runs nothing.",
      labels: ["file", "line"],
    }),
    say("Define chapter makes no engine call."),
    show("the boxes leave; the defineChapter code panel comes back at the center"),
    say("It keeps the fields, and the file and line of its own call, which it reads from the call stack."),
    show("a small grey tag with a file name and a line number clips onto the first line of the code panel"),

    kit.paragraph({
      sources: [CHAPTERS, ENGINE],
      mechanism: "rows returns an ordered list of rows, and each show may carry a move function.",
      labels: ["paragraph", "say", "show", "open move"],
    }),
    say("The rows function returns the rows, in time order."),
    show(
      "the code panel moves to the left; at the right, the row column builds from the top: a grey paragraph bar, then teal say tiles and amber show tiles in the order of the code lines",
    ),
    say("A say row holds the next words of the narration."),
    show("short teal lines fill each say tile, one line for each phrase"),
    say("A show row holds a note, and can hold a function that changes the picture."),
    show("each amber show tile gets an empty socket at its right; amber plugs slide into two of the sockets"),
    say("A show with no function is an open move. Until someone writes it, the picture holds still."),
    show("the third socket stays empty, and the tile of that show turns from solid to outline"),
  ],
});
