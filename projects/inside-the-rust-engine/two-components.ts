import { defineChapter, m, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

import { ENGINE, GREY, INK, RED, RENDER, arrow, code, frameBox, label } from "./parts.ts";

const ENGINE_WIT = "crates/aula-wasm/wit/engine.wit";
const RENDER_WIT = "crates/aula-render/wit/render.wit";
const WASM = "crates/aula-wasm/src/lib.rs";
const DEVELOPMENT = "docs/agents/development.md";

/** The world of crates/aula-wasm/wit/engine.wit. */
const ENGINE_WORLD = ["world aula {", "  import host;", "  export engine;", "}"].join("\n");
/** The world of crates/aula-render/wit/render.wit. */
const RENDER_WORLD = ["world aula-render {", "  export render;", "}"].join("\n");

/** A WIT tag: the door of a component, a small grey plate with the word WIT. */
function witTag(center: m.Point, vertical: boolean): m.Mobject {
  const plate = m
    .Rectangle({ width: vertical ? 0.36 : 0.9, height: vertical ? 0.9 : 0.36 })
    .setStroke(INK, { width: 2 })
    .setFill(GREY, { opacity: 1 })
    .moveTo(center);
  const word = label("WIT", INK, 16);
  if (vertical) word.rotate(m.PI / 2);
  return m.VGroup(plate, word.moveTo(center));
}

/** A height of the boxes' middle row, `dy` above it. */
const y = (dy: number): number => -0.5 + dy;

export default defineChapter({
  heading: "Two components",
  metaphor:
    "two sealed boxes, the violet engine and the blue renderer, each with a WIT tag on its edge as the only door; calls go in and out only through that door.",
  rows: () => {
    const engine = frameBox(3.4, 2.6, ENGINE, 0.16).moveTo([-1.2, -0.5]);
    const engineName = label("engine", ENGINE).nextTo(engine, m.UP, { buff: 0.12 });
    const renderer = frameBox(3.0, 2.6, RENDER, 0.16).moveTo([4.0, -0.5]);
    const rendererName = label("renderer", RENDER).nextTo(renderer, m.UP, { buff: 0.12 });
    const engineDoor = witTag([engine.left(), -0.5], true);
    const rendererDoor = witTag([4.0, renderer.bottom()], false);
    const host = frameBox(1.7, 1.3, GREY, 0.3).moveTo([-5.6, -0.5]);
    const hostName = label("host", INK).moveTo(host.getCenter());
    const callIn = arrow([host.right(), y(0.25)], [engineDoor.left(), y(0.25)], INK);
    const returnOut = arrow([engineDoor.left(), y(-0.25)], [host.right(), y(-0.25)], GREY);
    // The callback: a call that starts in the engine, over the door, down to the host.
    const callback = m.VGroup(
      m
        .Polyline([
          [engineDoor.left() - 0.08, engineDoor.top()],
          [engineDoor.left() - 0.08, 1.4],
          [host.getCenter()[0], 1.4],
        ])
        .setStroke(GREY, { width: 4 }),
      arrow([host.getCenter()[0], 1.4], [host.getCenter()[0], host.top()], GREY),
    );
    const callbackName = label("callback", GREY, 18).moveTo([-3.6, 1.65]);
    // The host to the renderer: down from the host, under the engine, and up into the door.
    const under = -3.1;
    const rx = 4.0;
    const toRenderer = m.VGroup(
      m
        .Polyline([
          [host.getCenter()[0] - 0.2, host.bottom()],
          [host.getCenter()[0] - 0.2, under],
          [rx - 0.25, under],
        ])
        .setStroke(INK, { width: 4 }),
      arrow([rx - 0.25, under], [rx - 0.25, rendererDoor.bottom()], INK),
    );
    const fromRenderer = m.VGroup(
      m
        .Polyline([
          [rx + 0.25, rendererDoor.bottom()],
          [rx + 0.25, under - 0.35],
          [host.getCenter()[0] + 0.2, under - 0.35],
        ])
        .setStroke(GREY, { width: 4 }),
      arrow([host.getCenter()[0] + 0.2, under - 0.35], [host.getCenter()[0] + 0.2, host.bottom()], GREY),
    );
    const enginePanel = code(ENGINE_WORLD, { size: 20 });
    enginePanel.moveTo([1.4, 2.35]);
    const renderPanel = code(RENDER_WORLD, { size: 20 });
    renderPanel.moveTo([4.0, 2.4]);

    // Paragraph 3: a result, then a panic.
    const value = m
      .Circle({ radius: 0.22 })
      .setStroke(GREY, { width: 3 })
      .setFill(GREY, { opacity: 0.8 })
      .moveTo([-1.2, 0.0]);
    const diag = m
      .VGroup(
        m
          .RoundedRectangle({ width: 1.55, height: 0.44, cornerRadius: 0.06 })
          .setStroke(RED, { width: 2.5 })
          .setFill(RED, { opacity: 0.3 }),
        label("diagnostic", INK, 18),
      )
      .moveTo([-1.2, -0.9]);
    const report = arrow([engineDoor.left(), y(-0.25)], [host.right(), y(-0.25)], RED);
    const reportName = label("panic", RED, 18).nextTo(report, m.DOWN, { buff: 0.1 });

    return [
      paragraph`the crates build into two WebAssembly components, and a WIT file is the whole interface of each.`({
        sources: [DEVELOPMENT, ENGINE_WIT, RENDER_WIT],
      }),
      say`The crates build into two WebAssembly components: the engine and the renderer.`,
      show`a violet engine box and a blue renderer box appear side by side`((s) => {
        s.play(m.FadeIn(engine), m.FadeIn(engineName), { runTime: 0.7 });
        s.play(m.FadeIn(renderer), m.FadeIn(rendererName), { runTime: 0.7 });
      }),
      say`Each has a WIT file, a typed list of everything that crosses its edge. Nothing else gets in or out.`,
      show`a WIT tag attaches to the edge of each box, as its only door`((s) => {
        s.play(
          m.FadeIn(engineDoor, { shift: m.mul(m.RIGHT, 0.4) }),
          m.FadeIn(rendererDoor, { shift: m.mul(m.UP, 0.4) }),
          {
            runTime: 0.9,
          },
        );
      }),

      paragraph`the engine world imports the host and exports the engine; the renderer imports nothing.`({
        sources: [ENGINE_WIT, RENDER_WIT],
      }),
      say`The engine's world imports one interface, the host, and exports one, the engine.`,
      show`a code panel with the four lines of the engine world appears above the boxes; a grey host box at the left sends a call arrow into the engine's door, and a return arrow comes back to the host`(
        (s) => {
          s.play(m.FadeIn(enginePanel), { runTime: 0.7 });
          s.play(m.FadeIn(host), m.FadeIn(hostName), { runTime: 0.6 });
          s.play(m.GrowArrow(callIn), { runTime: 0.6 });
          s.play(m.GrowArrow(returnOut), { runTime: 0.6 });
        },
      ),
      say`The host interface lists the only calls out: the JavaScript callbacks, and the panic report.`,
      show`a third arrow, a call that starts at the engine, runs from the engine to the host box`((s) => {
        s.play(m.Create(callback), m.FadeIn(callbackName), { runTime: 1.0 });
      }),
      say`The renderer's world only exports. It cannot call anything outside itself.`,
      show`the code panel changes to the three lines of the renderer world; the host sends a call arrow into the renderer's door and a return arrow comes back, but no call starts from the renderer`(
        (s) => {
          s.play(m.FadeOut(enginePanel), m.FadeIn(renderPanel), { runTime: 0.7 });
          s.play(m.Create(toRenderer), { runTime: 0.9 });
          s.play(m.Create(fromRenderer), { runTime: 0.9 });
        },
      ),

      paragraph`every call that can fail returns a result with a diagnostic, and a panic is reported before the trap.`({
        sources: [ENGINE_WIT, WASM],
      }),
      say`In the engine, every call that can fail returns a result: a value, or a diagnostic with its place and its fix.`,
      show`the code panel leaves; a first call goes in through the engine's door and a grey value travels back along the return arrow to the host; then a second call goes in and a red diagnostic tag travels back to the host`(
        (s) => {
          s.play(...[renderPanel, toRenderer, fromRenderer, callback, callbackName].map((x) => m.FadeOut(x)), {
            runTime: 0.6,
          });
          const back = (x: m.Mobject): void => {
            x.moveTo([engineDoor.left() - 0.2 - x.width / 2, y(-0.7)]);
            s.play(m.FadeIn(x), { runTime: 0.3 });
            s.play(x.animate.moveTo([host.getCenter()[0], y(-0.7)]), { runTime: 0.8 });
            s.wait(0.5);
            s.play(m.FadeOut(x, { shift: m.mul(m.LEFT, 0.3) }), { runTime: 0.3 });
          };
          const call = (): void => {
            const dot = m
              .Dot([host.right() + 0.1, y(0.25)], { radius: 0.09 })
              .setFill(INK, { opacity: 1 })
              .setStroke(INK, { width: 0 });
            s.play(m.FadeIn(dot), { runTime: 0.2 });
            s.play(dot.animate.moveTo([engineDoor.left() - 0.1, y(0.25)]), { runTime: 0.5 });
            s.play(m.FadeOut(dot), { runTime: 0.2 });
          };
          call();
          back(value);
          call();
          diag.scale(0.8);
          back(diag);
        },
      ),
      say`A Rust panic is an engine bug. A hook reports it to the host first, and then the instance stops.`,
      show`the engine box turns red and a red arrow carries a report to the host box, then the engine box goes dark`(
        (s) => {
          s.play(m.FadeOut(returnOut), engine.animate.setStroke(RED, { width: 3 }).setFill(RED, { opacity: 0.3 }), {
            runTime: 0.7,
          });
          s.play(m.GrowArrow(report), m.FadeIn(reportName), { runTime: 0.7 });
          s.wait(0.6);
          s.play(engine.animate.setStroke(GREY, { width: 3, opacity: 0.4 }).setFill("#000000", { opacity: 0.6 }), {
            runTime: 0.8,
          });
        },
      ),
    ];
  },
});
