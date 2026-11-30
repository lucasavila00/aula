import { defineChapter, say, show } from "@beff/aula";

import { kit } from "example-kit";

const RUN = "packages/aula/src/run.ts";
const ENGINE = "packages/aula/src/engine.ts";
const CHAPTERS = "docs/agents/chapters.md";
const COMMANDS = "packages/aula-cli/src/commands.ts";
const TEXTS = "packages/aula-cli/src/texts.ts";

export default defineChapter({
  heading: "Read without running",
  metaphor:
    "the row column slides into the violet engine box: the strings go in, the function plugs stay outside, and the chapter text comes out as a stack of teal blocks.",
  rows: () => [
    kit.paragraph({
      sources: [RUN, ENGINE, CHAPTERS],
      mechanism: "the text pass gives the engine every row in order and never calls a move.",
      labels: ["engine", "text pass"],
    }),
    say("To read a chapter, aula calls its rows function, and gives each row to the engine, in order."),
    show(
      "the row column stands at the left with its plugs; a violet engine box appears at the right; the tiles slide into the engine box one by one, from the top",
    ),
    say("It never calls a move function."),
    show(
      "as each show tile enters the engine box, its amber plug comes off and stays outside, in a small pile at the left of the box",
    ),

    kit.paragraph({
      sources: [ENGINE, "packages/aula/src/text.ts"],
      mechanism: "the engine returns the chapter text, and each paragraph, word and note keeps its place.",
      labels: ["chapter text", "file", "line"],
    }),
    say("Out comes the chapter text: each paragraph, with its words and its notes."),
    show("a stack of teal paragraph blocks slides out of the bottom of the engine box"),
    say("Each of them still knows its file and its line."),
    show("a small grey file and line tag clips onto each teal block"),

    kit.paragraph({
      sources: [COMMANDS, TEXTS, "docs/agents/cli.md"],
      mechanism: "the script, the timeline, the text rules of check and the narration read only the text.",
      labels: ["script", "timeline", "check", "narrate"],
    }),
    say("The script and timeline commands print this text."),
    show("two arrows lead from the teal stack to two blue terminal boxes, script and timeline"),
    say("The text rules of aula check run on it."),
    show("a third arrow leads to a blue check box"),
    say("And the narration starts from it."),
    show("a green arrow leads from the teal stack to a green speaker shape"),
    say("None of these needs animation code, so the script can be finished and narrated before any move exists."),
    show("the pile of amber plugs stays outside, untouched, while the four arrows stay connected"),
  ],
});
