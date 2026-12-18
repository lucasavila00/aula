import { AulaChapter, m, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

import { kit } from "example-kit";

import { BG, RED, RENDER, code, frameBox } from "./parts.ts";

const { ENGINE, GREY, INK, arrow, label } = kit.aula;

const ENGINE_WIT = "../../crates/aula-engine/wit/engine.wit";
const RENDER_WIT = "../../crates/aula-render/wit/render.wit";
const WASM = "../../crates/aula-engine/src/lib.rs";
const DEVELOPMENT = "../../docs/agents/development.md";
const COMPOSE = "../../crates/aula-compose/src/main.rs";
const ENGINE_BUILD = "../../packages/aula-engine/scripts/engine-build.ts";

/** The imports of the world of crates/aula-engine/wit/engine.wit. */
const ENGINE_IMPORTS = ["import host;", "import aula:espeak/espeak;"].join("\n");
/** The exports of the same world. */
const ENGINE_EXPORTS = ["export engine;", "export tts;", "export music;"].join("\n");
/** The world of crates/aula-render/wit/render.wit. */
const RENDER_WORLD = ["world aula-render {", "  export render;", "}"].join("\n");

/** A WIT tag: the door of a component, a small grey plate with the word WIT. */
function witTag(center: m.Point, vertical: boolean): m.Mobject {
  const plate = m
    .Rectangle({ width: vertical ? 0.5 : 1.0, height: vertical ? 1.0 : 0.5 })
    .setStroke(INK, { width: 2 })
    .setFill(GREY, { opacity: 1 })
    .moveTo(center);
  const word = label("WIT", BG);
  if (vertical) word.rotate(m.PI / 2);
  return m.VGroup(plate, word.moveTo(center));
}

/** A height of the boxes' middle row, `dy` above it. */
const y = (dy: number): number => -0.3 + dy;

export default AulaChapter({
  id: "two-components",
  heading: say`Two components`,
  metaphor:
    "two sealed boxes, the violet engine and the blue renderer, each with a WIT tag on its edge as the only door; calls go in and out only through that door.",
  camera: "push-in",
  timeline: () => {
    const engine = frameBox(3.4, 2.0, ENGINE, 0.16).moveTo([-0.5, y(0)]);
    const engineName = label("engine", ENGINE).nextTo(engine, m.UP, { buff: 0.12 });
    const renderer = frameBox(3.0, 2.0, RENDER, 0.16).moveTo([4.0, y(0)]);
    const rendererName = label("renderer", RENDER).nextTo(renderer, m.UP, { buff: 0.12 });
    // Fully outside each component so "WIT" does not cross the box edge.
    const engineDoor = witTag([engine.left() - 0.25, y(0)], true);
    const rendererDoor = witTag([4.0, renderer.bottom() - 0.25], false);
    const host = frameBox(1.3, 1.3, GREY, 0.3).moveTo([-5.7, y(0)]);
    const hostName = label("host", INK).moveTo(host.getCenter());
    const callIn = arrow([host.right(), y(0.25)], [engineDoor.left(), y(0.25)], INK);
    const returnOut = arrow([engineDoor.left(), y(-0.25)], [host.right(), y(-0.25)], GREY);
    // The callback: a call that starts in the engine, over the door, down to the host.
    const callback = m.VGroup(
      m
        .VMobject()
        .setPointsAsCorners([
          [engineDoor.left() - 0.08, engineDoor.top()],
          [engineDoor.left() - 0.08, 1.1],
          [host.getCenter()[0], 1.1],
        ])
        .setStroke(GREY, { width: 4 }),
      arrow([host.getCenter()[0], 1.1], [host.getCenter()[0], host.top()], GREY),
    );
    const callbackName = label("callback", GREY).moveTo([-4.5, 1.35]);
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
        .setStroke(INK, { width: 4 }),
      arrow([rx - 0.25, under], [rx - 0.25, rendererDoor.bottom()], INK),
    );
    const fromRenderer = m.VGroup(
      m
        .VMobject()
        .setPointsAsCorners([
          [rx + 0.25, rendererDoor.bottom()],
          [rx + 0.25, under - 0.35],
          [host.getCenter()[0] - 0.2, under - 0.35],
        ])
        .setStroke(GREY, { width: 4 }),
      arrow([host.getCenter()[0] - 0.2, under - 0.35], [host.getCenter()[0] - 0.2, host.bottom()], GREY),
    );
    // The engine world is seven lines: its imports, then its exports, each a panel of its own.
    const importsPanel = code(ENGINE_IMPORTS);
    importsPanel.moveTo([1.8, 2.35]);
    const exportsPanel = code(ENGINE_EXPORTS);
    exportsPanel.moveTo([1.8, 2.35]);
    // eSpeak NG: a small violet box that the build plugs into the engine box, where it stays.
    const espeakName = label("eSpeak NG", INK);
    const espeak = m.VGroup(frameBox(espeakName.width + 0.3, 0.56, ENGINE, 0.35), espeakName).moveTo([-0.05, y(-0.6)]);
    const renderPanel = code(RENDER_WORLD);
    renderPanel.moveTo([4.0, 2.35]);

    // Paragraph 3: a result, then a panic.
    const value = m
      .Circle({ radius: 0.22 })
      .setStroke(GREY, { width: 3 })
      .setFill(GREY, { opacity: 0.8 })
      .moveTo([-0.5, y(0.15)]);
    const diag = m
      .VGroup(
        m
          .RoundedRectangle({ width: 2.0, height: 0.56, cornerRadius: 0.06 })
          .setStroke(RED, { width: 2.5 })
          .setFill(RED, { opacity: 0.3 }),
        label("diagnostic", INK),
      )
      .moveTo([-0.5, y(-0.75)]);
    // The panic report is a call out: it takes the path of the callback, over the door, down to the host.
    const report = m.VGroup(
      m
        .VMobject()
        .setPointsAsCorners([
          [engineDoor.left() - 0.08, engineDoor.top()],
          [engineDoor.left() - 0.08, 1.1],
          [host.getCenter()[0], 1.1],
        ])
        .setStroke(RED, { width: 4 }),
      arrow([host.getCenter()[0], 1.1], [host.getCenter()[0], host.top()], RED),
    );
    const reportName = label("panic", RED).moveTo([-4.5, 1.35]);

    /** A result travels back just under the return arrow, from the engine's door to the host, and stops clear of the host box. */
    const back = (s: m.Scene, x: m.Mobject): void => {
      x.moveTo([engineDoor.left() - 0.1 - x.width / 2, y(-0.55)]);
      s.play(m.FadeIn(x));
      s.play(x.animate.moveTo([host.right() + 0.15 + x.width / 2, y(-0.55)]));
    };
    /** A call: a white dot goes from the host into the engine's door. */
    const call = (s: m.Scene): void => {
      const dot = m
        .Dot([host.right() + 0.1, y(0.25)], { radius: 0.09 })
        .setFill(INK, { opacity: 1 })
        .setStroke(INK, { width: 0 });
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
      say`The engine's world imports two interfaces, the host and eSpeak N G.`,
      show`a code panel with the two import lines of the engine world appears above the boxes; a grey host box at the left sends a call arrow into the engine's door, and a return arrow comes back to the host``25%`(
        (s) => {
          s.play(m.FadeIn(importsPanel));
          s.play(m.FadeIn(host), m.FadeIn(hostName));
          s.play(m.GrowArrow(callIn));
          s.play(m.GrowArrow(returnOut));
        },
      ),
      say`Its three exports are the engine, the music bed, and T T S, the narrator's inference.`,
      show`the code panel changes to the three export lines of the engine world``25%`((s) => {
        s.play(m.FadeOut(importsPanel), m.FadeIn(exportsPanel));
      }),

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
          s.play(m.FadeOut(exportsPanel), m.FadeIn(renderPanel));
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
        back(s, diag);
      }),
      say`A Rust panic is an engine bug. A hook reports it to the host, and then the instance stops.`,
      show`the engine box turns red and a red call arrow carries a report out through the door, up and over to the host box, on the path of the callback, then the engine box and the eSpeak NG box in it go dark``25%`(
        (s) => {
          s.play(engine.animate.setStroke(RED, { width: 3 }).setFill(RED, { opacity: 0.3 }));
          s.play(m.Create(report), m.FadeIn(reportName));
          s.wait();
          s.play(
            engine.animate.setStroke(GREY, { width: 3, opacity: 0.4 }).setFill("#000000", { opacity: 0.6 }),
            espeak.submobjects[0].animate.setOpacity(0.3),
          );
        },
      ),
    ];
  },
});
