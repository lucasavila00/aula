import { defineChapter, say, show } from "@beff/aula";

import { kit } from "example-kit";

const BUILD = "packages/aula/scripts/engine-build.ts";
const WIT = "crates/aula-wasm/wit/engine.wit";
const ENGINE = "packages/aula/src/engine.ts";
const HOST = "packages/aula/src/host.ts";
const RUN = "packages/aula/src/run.ts";
const DEVELOPMENT = "docs/agents/development.md";

export default defineChapter({
  heading: "TypeScript over WebAssembly",
  metaphor:
    "a wall between two sides: TypeScript at the left in blue, the violet engine at the right; calls cross the wall as arrows, and handles and numbers come back.",
  rows: () => [
    kit.paragraph({
      sources: [BUILD, WIT, DEVELOPMENT],
      mechanism: "the Rust engine is a WebAssembly component that TypeScript imports through generated bindings.",
      labels: ["TypeScript", "Rust engine", "jco"],
    }),
    say("The engine is written in Rust, and built as a WebAssembly component."),
    show(
      "a vertical grey wall stands at the center; the violet engine box sits at its right, and a blue TypeScript box at its left",
    ),
    say("The jco tool turns the component into a JavaScript module, so Node imports it like any other module."),
    show(
      "a thin grey layer labelled jco grows along the left face of the wall, and an arrow from the TypeScript box connects to it",
    ),

    kit.paragraph({
      sources: [ENGINE, "docs/agents/api.md"],
      mechanism:
        "each m call is a thin wrapper that fills in Manim's defaults and makes one engine call, which returns a handle.",
      labels: ["m.Circle", "handle"],
    }),
    say("The TypeScript layer gives the engine Manim's names and defaults."),
    show(
      "a two-line code panel appears in the TypeScript box: the m.Circle function and the one engine call inside it",
    ),
    say("So m dot Circle fills in the radius, and makes one engine call."),
    show(
      "an arrow crosses the wall from the engine call line into the engine box, and a circle appears inside the engine box",
    ),
    say("What comes back is a handle to the circle, which stays in the engine."),
    show(
      "a small violet handle tag crosses back to the TypeScript box, tied to the circle by a thin line through the wall",
    ),

    kit.paragraph({
      sources: [ENGINE, RUN, WIT],
      mechanism: "each row crosses with its file and line, so an engine error points at the chapter line.",
      labels: ["file", "line", "error"],
    }),
    say("Each row crosses the wall the same way, with its file and its line."),
    show(
      "the code panel leaves; a teal say tile and an amber show tile cross the wall, each with a small grey file and line tag",
    ),
    say("So when the engine refuses a row, its error points at that line of the chapter."),
    show("a red arrow comes back from the engine box and lands on the grey tag of the show tile"),

    kit.paragraph({
      sources: [HOST, WIT, ENGINE],
      mechanism:
        "a JavaScript callback stays on the TypeScript side; the engine holds only its number and asks the host to run it.",
      labels: ["updater", "table", "number"],
    }),
    say(
      "Some calls go the other way. An updater is a JavaScript function, so it stays on this side, in a table, under a number.",
    ),
    show(
      "the tiles leave; an amber function block slides into a small numbered table in the TypeScript box, and only its number crosses the wall into the engine box",
    ),
    say("On each frame, the engine asks the host to run the function with that number."),
    show(
      "an arrow with the number crosses back from the engine box to the table, the function block runs, and a short arrow returns to the engine box",
    ),
    say("If the function throws, the error stays on this side, and aula reports it with its own stack."),
    show(
      "the function block turns red, a red arrow leads from it to the line of the chapter that made it, and the return arrow does not cross",
    ),
  ],
});
