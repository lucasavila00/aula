import { AulaChapter, m, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";
import { kit } from "example-kit";

import { arrow, code, frameBox, label } from "./parts.ts";

const ENGINE_WIT = "crates/aula-wasm/wit/engine.wit";
const RENDER_WIT = "crates/aula-render/wit/render.wit";
const WASM = "crates/aula-wasm/src/lib.rs";
const DEVELOPMENT = "docs/agents/development.md";
const COMPOSE = "crates/aula-compose/src/main.rs";
const ENGINE_BUILD = "packages/aula-core/scripts/engine-build.ts";

/** The world of crates/aula-wasm/wit/engine.wit. */
const ENGINE_WORLD = [
  "world aula {",
  "  import host;",
  "  import aula:espeak/espeak;",
  "  export engine;",
  "  export tts;",
  "  export music;",
  "}",
].join("\n");
/** The world of crates/aula-render/wit/render.wit. */
const RENDER_WORLD = ["world aula-render {", "  export render;", "}"].join("\n");

/** A WIT tag: the door of a component, a small grey plate with the word WIT. */
function witTag(center: m.Point, vertical: boolean): m.Mobject {
  const plate = m
    .Rectangle({ width: vertical ? 0.36 : 0.9, height: vertical ? 0.9 : 0.36 })
    .setStroke(kit.INK, { width: 2 })
    .setFill(kit.DIM, { opacity: 1 })
    .moveTo(center);
  const word = label("WIT", kit.BG, 16);
  if (vertical) word.rotate(m.PI / 2);
  return m.VGroup(plate, word.moveTo(center));
}

/** A height of the boxes' middle row, `dy` above it. */
const y = (dy: number): number => -0.15 + dy;

export default AulaChapter({
  id: "two-components",
  heading: say`Two components`,
  metaphor:
    "two sealed boxes, the violet engine and the blue renderer, each with a WIT tag on its edge as the only door; calls go in and out only through that door.",
  camera: "push-in",
  timeline: () => {
    const engine = frameBox(3.4, 2.6, kit.VIOLET, 0.16).moveTo([-1.2, -0.15]);
    const engineName = label("engine", kit.VIOLET, 22).nextTo(engine, m.UP, { buff: 0.12 });
    const renderer = frameBox(3.0, 2.6, kit.LIAB, 0.16).moveTo([4.0, -0.15]);
    const rendererName = label("renderer", kit.LIAB, 22).nextTo(renderer, m.UP, { buff: 0.12 });
    // Fully outside each component so "WIT" does not cross the box edge.
    const engineDoor = witTag([engine.left() - 0.2, -0.15], true);
    const rendererDoor = witTag([4.0, renderer.bottom() - 0.2], false);
    const host = frameBox(1.7, 1.3, kit.DIM, 0.3).moveTo([-5.6, -0.15]);
    const hostName = label("host", kit.INK, 22).moveTo(host.getCenter());
    const callIn = arrow([host.right(), y(0.25)], [engineDoor.left(), y(0.25)], kit.INK);
    const returnOut = arrow([engineDoor.left(), y(-0.25)], [host.right(), y(-0.25)], kit.DIM);
    // The callback: a call that starts in the engine, over the door, down to the host.
    const callback = m.VGroup(
      m
        .VMobject()
        .setPointsAsCorners([
          [engineDoor.left() - 0.08, engineDoor.top()],
          [engineDoor.left() - 0.08, 1.4],
          [host.getCenter()[0], 1.4],
        ])
        .setStroke(kit.DIM, { width: 4 }),
      arrow([host.getCenter()[0], 1.4], [host.getCenter()[0], host.top()], kit.DIM),
    );
    const callbackName = label("callback", kit.DIM, 18).moveTo([-3.6, 1.65]);
    // The host to the renderer: down from the host, under the engine, and up into the door.
    const under = -3.1;
    const rx = 4.0;
    const toRenderer = m.VGroup(
      m
        .VMobject()
        .setPointsAsCorners([
          [host.getCenter()[0] + 0.2, host.bottom()],
          [host.getCenter()[0] + 0.2, under],
          [rx - 0.25, under],
        ])
        .setStroke(kit.INK, { width: 4 }),
      arrow([rx - 0.25, under], [rx - 0.25, rendererDoor.bottom()], kit.INK),
    );
    const fromRenderer = m.VGroup(
      m
        .VMobject()
        .setPointsAsCorners([
          [rx + 0.25, rendererDoor.bottom()],
          [rx + 0.25, under - 0.35],
          [host.getCenter()[0] - 0.2, under - 0.35],
        ])
        .setStroke(kit.DIM, { width: 4 }),
      arrow([host.getCenter()[0] - 0.2, under - 0.35], [host.getCenter()[0] - 0.2, host.bottom()], kit.DIM),
    );
    const enginePanel = code(ENGINE_WORLD, { size: 14 });
    enginePanel.moveTo([1.4, 2.55]);
    // eSpeak NG: a small violet box that the build plugs into the engine box, where it stays.
    const espeak = m
      .VGroup(frameBox(1.3, 0.46, kit.VIOLET, 0.35), label("eSpeak NG", kit.INK, 16))
      .moveTo([-0.15, -1.0]);
    const renderPanel = code(RENDER_WORLD, { size: 20 });
    renderPanel.moveTo([4.0, 2.4]);

    // Paragraph 3: a result, then a panic.
    const value = m
      .Circle({ radius: 0.22 })
      .setStroke(kit.DIM, { width: 3 })
      .setFill(kit.DIM, { opacity: 0.8 })
      .moveTo([-1.2, 0.0]);
    const diag = m
      .VGroup(
        m
          .RoundedRectangle({ width: 1.55, height: 0.44, cornerRadius: 0.06 })
          .setStroke(kit.LOSS, { width: 2.5 })
          .setFill(kit.LOSS, { opacity: 0.3 }),
        label("diagnostic", kit.INK, 18),
      )
      .moveTo([-1.2, -0.9]);
    // The panic report is a call out: it takes the path of the callback, over the door, down to the host.
    const report = m.VGroup(
      m
        .VMobject()
        .setPointsAsCorners([
          [engineDoor.left() - 0.08, engineDoor.top()],
          [engineDoor.left() - 0.08, 1.4],
          [host.getCenter()[0], 1.4],
        ])
        .setStroke(kit.LOSS, { width: 4 }),
      arrow([host.getCenter()[0], 1.4], [host.getCenter()[0], host.top()], kit.LOSS),
    );
    const reportName = label("panic", kit.LOSS, 18).moveTo([-3.6, 1.65]);

    /** A result travels back just under the return arrow, from the engine's door to the host, and stops clear of the host box. */
    const back = (s: m.Scene, x: m.Mobject): void => {
      x.moveTo([engineDoor.left() - 0.1 - x.width / 2, y(-0.55)]);
      s.play(m.FadeIn(x));
      s.play(x.animate.moveTo([host.right() + 0.4 + x.width / 2, y(-0.55)]));
    };
    /** A call: a white dot goes from the host into the engine's door. */
    const call = (s: m.Scene): void => {
      const dot = m
        .Dot([host.right() + 0.1, y(0.25)], { radius: 0.09 })
        .setFill(kit.INK, { opacity: 1 })
        .setStroke(kit.INK, { width: 0 });
      s.play(m.FadeIn(dot));
      s.play(dot.animate.moveTo([engineDoor.left() - 0.1, y(0.25)]));
      s.play(m.FadeOut(dot));
    };

    return [
      paragraph`the crates build into two WebAssembly components, and a WIT file is the whole interface of each.`({
        sources: [DEVELOPMENT, ENGINE_WIT, RENDER_WIT],
      }),
      say`The crates build into two WebAssembly components, the engine and the renderer.`,
      show`a violet engine box and a blue renderer box appear side by side``25%`((s) => {
        s.play(m.FadeIn(engine), m.FadeIn(engineName));
        s.play(m.FadeIn(renderer), m.FadeIn(rendererName));
      }),
      say`Each has a WIT file, a typed list of everything that crosses its edge. Nothing else gets in or out.`,
      show`a WIT tag attaches to the edge of each box, as its only door``25%`((s) => {
        s.play(
          m.FadeIn(engineDoor, { shift: m.mul(m.RIGHT, 0.4) }),
          m.FadeIn(rendererDoor, { shift: m.mul(m.UP, 0.4) }),
        );
      }),

      paragraph`the engine world imports the host and eSpeak NG, and exports the engine, tts and music.`({
        sources: [ENGINE_WIT, RENDER_WIT, COMPOSE, ENGINE_BUILD],
      }),
      say`The engine's world imports two interfaces, the host and eSpeak N G. Its three exports are the engine, the music bed, and T T S, the narrator's inference.`,
      show`a code panel with the seven lines of the engine world appears above the boxes; a grey host box at the left sends a call arrow into the engine's door, and a return arrow comes back to the host``25%`(
        (s) => {
          s.play(m.FadeIn(enginePanel));
          s.play(m.FadeIn(host), m.FadeIn(hostName));
          s.play(m.GrowArrow(callIn));
          s.play(m.GrowArrow(returnOut));
        },
      ),

      paragraph`the build plugs eSpeak NG into the engine, so the host interface has the only calls out.`({
        sources: [ENGINE_WIT, RENDER_WIT, COMPOSE, ENGINE_BUILD],
      }),
      say`The build plugs the eSpeak N G component into the engine.`,
      show`a small violet box, eSpeak NG, rises from below the frame into the engine box, and stays in its lower right corner``25%`(
        (s) => {
          s.play(m.FadeIn(espeak, { shift: m.mul(m.UP, 1.6) }));
        },
      ),
      say`So the only calls out are the host interface's JavaScript callbacks and its panic report.`,
      show`a third arrow, a call that starts at the engine, runs from the engine to the host box``25%`((s) => {
        s.play(m.Create(callback), m.FadeIn(callbackName));
      }),

      paragraph`the renderer's world imports nothing: it cannot call anything outside itself.`({
        sources: [ENGINE_WIT, RENDER_WIT, COMPOSE, ENGINE_BUILD],
      }),
      say`The renderer's world imports nothing, so the renderer can make no call out.`,
      show`the code panel changes to the three lines of the renderer world; the host sends a call arrow into the renderer's door and a return arrow comes back, but no call starts from the renderer``50%`(
        (s) => {
          s.play(m.FadeOut(enginePanel), m.FadeIn(renderPanel));
          s.play(m.Create(toRenderer));
          s.play(m.Create(fromRenderer));
        },
      ),

      paragraph`every call that can fail returns a result with a diagnostic, and a panic is reported before the trap.`({
        sources: [ENGINE_WIT, WASM],
      }),
      say`Every engine call that can fail returns a result that holds a value,`,
      show`the code panel leaves; a call goes in through the engine's door, and a grey value travels back along the return arrow to the host``25%`(
        (s) => {
          s.play(...[renderPanel, toRenderer, fromRenderer, callback, callbackName].map((x) => m.FadeOut(x)));
          call(s);
          back(s, value);
        },
      ),
      say`or a diagnostic with its place and its fix.`,
      show`the value leaves; a second call goes in, and a red diagnostic tag travels back to the host``25%`((s) => {
        s.play(m.FadeOut(value, { shift: m.mul(m.LEFT, 0.3) }));
        call(s);
        diag.scale(0.8);
        back(s, diag);
      }),
      say`A Rust panic is an engine bug. A hook reports it to the host, and then the instance stops.`,
      show`the engine box turns red and a red call arrow carries a report out through the door, up and over to the host box, on the path of the callback, then the engine box and the eSpeak NG box in it go dark``25%`(
        (s) => {
          s.play(m.FadeOut(diag), engine.animate.setStroke(kit.LOSS, { width: 3 }).setFill(kit.LOSS, { opacity: 0.3 }));
          s.play(m.Create(report), m.FadeIn(reportName));
          s.wait();
          s.play(
            engine.animate.setStroke(kit.DIM, { width: 3, opacity: 0.4 }).setFill("#000000", { opacity: 0.6 }),
            espeak.submobjects[0].animate.setOpacity(0.3),
          );
        },
      ),
    ];
  },
});
