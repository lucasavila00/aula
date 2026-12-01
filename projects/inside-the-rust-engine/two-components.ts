import { defineChapter, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

const ENGINE_WIT = "crates/aula-wasm/wit/engine.wit";
const RENDER_WIT = "crates/aula-render/wit/render.wit";
const WASM = "crates/aula-wasm/src/lib.rs";
const DEVELOPMENT = "docs/agents/development.md";

export default defineChapter({
  heading: "Two components",
  metaphor:
    "two sealed boxes, the violet engine and the blue renderer, each with a WIT tag on its edge as the only door; calls go in and out only through that door.",
  rows: () => {
    return [
      paragraph`the crates build into two WebAssembly components, and a WIT file is the whole interface of each.`({
        sources: [DEVELOPMENT, ENGINE_WIT, RENDER_WIT],
      }),
      say`The crates build into two WebAssembly components: the engine and the renderer.`,
      show`a violet engine box and a blue renderer box appear side by side`,
      say`Each has a WIT file, a typed list of everything that crosses its edge. Nothing else gets in or out.`,
      show`a WIT tag attaches to the edge of each box, as its only door`,

      paragraph`the engine world imports the host and exports the engine; the renderer imports nothing.`({
        sources: [ENGINE_WIT, RENDER_WIT],
      }),
      say`The engine's world imports one interface, the host, and exports one, the engine.`,
      show`a code panel with the four lines of the engine world appears above the boxes; a grey host box at the left connects an arrow into the engine's door, and an arrow comes out`,
      say`The host interface lists the only calls out: the JavaScript callbacks, and the panic report.`,
      show`a grey arrow runs from the engine's door back to the host box`,
      say`The renderer's world only exports. It cannot call anything outside itself.`,
      show`the code panel changes to the three lines of the renderer world; the host sends a call arrow into the renderer's door and a return arrow comes back, but no call starts from the renderer`,

      paragraph`every call that can fail returns a result with a diagnostic, and a panic is reported before the trap.`({
        sources: [ENGINE_WIT, WASM],
      }),
      say`In the engine, every call that can fail returns a result: a value, or a diagnostic with its place and its fix.`,
      show`the code panel leaves; a call arrow enters the engine box, and two return paths leave it: a grey value, and a red diagnostic tag`,
      say`A Rust panic is an engine bug. A hook reports it to the host first, and then the instance stops.`,
      show`the engine box turns red and a red arrow carries a report to the host box, then the engine box goes dark`,
    ];
  },
});
