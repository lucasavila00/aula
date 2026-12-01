import { defineChapter, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

export default defineChapter({
  heading: "Moves become pictures",
  metaphor:
    "the socket and the plug: each empty socket of the row column gets an amber plug, a move function, and the violet engine turns the plugged column into a strip of frames.",
  rows: () => [
    paragraph`after the text passes, one animator for each chapter writes the function of each open move.`({
      sources: ["packages/aula-method/SKILL.md", "README.md", "projects/first-video/double-the-side.ts"],
    }),
    say`Now the animators start. Each chapter gets its own animator, and they work at the same time.`,
    show`three row columns with empty sockets stand side by side, each with an animator figure under it`,
    say`An animator gives each show a function. It draws with m, which has the names of the Manim library.`,
    show`amber plugs slide into the empty sockets of all three columns`,
    say`For example, this function makes three squares grow. It draws only what its note says, and it changes no words.`,
    show`the columns move aside, and a code panel opens with one finished show row of the first example: its note and its function`,

    paragraph`the Rust engine, built as WebAssembly, runs each move on its word and records each chapter as one Lottie file.`(
      {
        sources: ["docs/agents/development.md", "crates/aula-wasm/wit/engine.wit", "packages/aula/src/run.ts"],
      },
    ),
    say`The engine is written in Rust and built as WebAssembly. So the same engine runs in Node and in the browser.`,
    show`the code panel leaves; a violet engine box sits on two blue boxes, Node and browser`,
    say`It runs each move on its word, and records the chapter as one Lottie file, an animation that a player draws.`,
    show`a plugged row column slides into the engine box, and a strip of frames comes out of its right side`,
    say`A separate video, about aula's Rust side, shows the engine inside.`,

    paragraph`preview draws a still for each move, and a new reviewer judges the stills with no sound before one polish round.`(
      {
        sources: [
          "packages/aula-method/SKILL.md",
          "packages/aula-method/REVIEW.md",
          "packages/aula-cli/src/commands.ts",
        ],
      },
    ),
    say`aula preview draws the chapter at five frames a second: one still for each move, and contact sheets.`,
    show`the engine and the blue boxes leave, and the strip of frames folds into a grid of stills, a contact sheet`,
    say`A new reviewer looks at the sheets first, with no sound, and says what each chapter shows.`,
    show`a reviewer figure comes in beside the sheet, and a red finding mark lands on one still`,
    say`A blocking finding goes back to the animator. Then one polish round fixes small defects, and it does not block.`,
    show`the red mark travels back to the animator figure, and the marked still is drawn again`,
  ],
});
