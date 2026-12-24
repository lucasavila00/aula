import { AulaChapter, m, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

import { kit } from "example-kit";

import { BG, RED, RENDER, code, frameBox } from "./parts.ts";

const { ENGINE, GREY, INK, arrow, label } = kit.aula;

const ENGINE_WIT = "../../crates/aula-engine/wit/engine.wit";
const RENDER_CRATE = "../../crates/aula-render/src/lib.rs";
const BUILD_HOST = "../../crates/aula-build/src/lib.rs";
const DRAW = "../../crates/aula-build/src/draw.rs";
const WASM = "../../crates/aula-engine/src/lib.rs";
const AGENTS = "../../AGENTS.md";
const ENGINE_BUILD = "../../packages/aula-engine/scripts/engine-build.ts";

/** The imports of the world of crates/aula-engine/wit/engine.wit. */
const ENGINE_IMPORTS = ["import files;", "import host;"].join("\n");
/** The exports of the same world. */
const ENGINE_EXPORTS = ["export engine;", "export tts;", "export music;", "export site;"].join("\n");

/** The WIT tag: the door of the component, a small upright grey plate with the word WIT. */
function witTag(center: m.Point): m.Mobject {
  const plate = m
    .Rectangle({ width: 0.5, height: 1.0 })
    .setStroke(INK, { width: 2 })
    .setFill(GREY, { opacity: 1 })
    .moveTo(center);
  const word = label("WIT", BG).rotate(m.PI / 2);
  return m.VGroup(plate, word.moveTo(center));
}

/** A height of the boxes' middle row, `dy` above it. */
const y = (dy: number): number => 0.3 + dy;

export default AulaChapter({
  id: "one-component",
  heading: say`One component`,
  metaphor:
    "a sealed violet engine box with a WIT tag on its edge as the only door: calls go in and out only through that door. The blue renderer box beside it has no door: it is native code that gets a finished scene.",
  camera: "push-in",
  timeline: () => {
    const engine = frameBox(3.4, 2.0, ENGINE, 0.16).moveTo([-0.5, y(0)]);
    const engineName = label("engine", ENGINE).nextTo(engine, m.UP, { buff: 0.12 });
    const renderer = frameBox(3.0, 2.0, RENDER, 0.16).moveTo([4.0, y(0)]);
    const rendererName = label("renderer", RENDER).nextTo(renderer, m.UP, { buff: 0.12 });
    // Fully outside the component so "WIT" does not cross the box edge.
    const engineDoor = witTag([engine.left() - 0.25, y(0)]);
    const host = frameBox(1.3, 1.3, GREY, 0.3).moveTo([-5.7, y(0)]);
    const hostName = label("host", INK).moveTo(host.getCenter());
    // The two hosts of the component, under the host box.
    const hosts = ["program", "browser"].map((name, i) => label(name, GREY).moveTo([-5.7, -0.75 - i * 0.5]));
    const callIn = arrow([host.right(), y(0.25)], [engineDoor.left(), y(0.25)], INK);
    const returnOut = arrow([engineDoor.left(), y(-0.25)], [host.right(), y(-0.25)], GREY);
    // The callback: a call that starts in the engine, over the door, down to the host.
    const callback = m.VGroup(
      m
        .VMobject()
        .setPointsAsCorners([
          [engineDoor.left() - 0.08, engineDoor.top()],
          [engineDoor.left() - 0.08, 1.7],
          [host.getCenter()[0], 1.7],
        ])
        .setStroke(GREY, { width: 4 }),
      arrow([host.getCenter()[0], 1.7], [host.getCenter()[0], host.top()], GREY),
    );
    const callbackName = label("callback", GREY).moveTo([-4.5, 1.95]);
    // The scene goes out through the door, and under both boxes to the renderer. Nothing goes back.
    const under = -1.69;
    const toRenderer = m.VGroup(
      m
        .VMobject()
        .setPointsAsCorners([
          [engineDoor.getCenter()[0], engineDoor.bottom()],
          [engineDoor.getCenter()[0], under],
          [renderer.getCenter()[0], under],
        ])
        .setStroke(GREY, { width: 4 }),
      arrow([renderer.getCenter()[0], under], [renderer.getCenter()[0], renderer.bottom()], GREY),
    );
    const sceneBlock = m
      .RoundedRectangle({ width: 1.3, height: 0.56, cornerRadius: 0.06 })
      .setStroke(GREY, { width: 2.5 })
      .setFill(GREY, { opacity: 0.3 });
    const scene = m.VGroup(sceneBlock, label("scene", INK)).moveTo([-0.5, y(0)]);
    /** The cores of the processor, each one drawing frames of its own. */
    const cores = [0, 1, 2, 3].map((i) =>
      m
        .Square({ sideLength: 0.42 })
        .setStroke(RENDER, { width: 2.5 })
        .setFill(RENDER, { opacity: 0 })
        .moveTo([3.1 + i * 0.6, y(0.35)]),
    );
    // The lines of the engine world: its imports, then its exports, each a panel of its own.
    const importsPanel = code(ENGINE_IMPORTS);
    importsPanel.moveTo([4.0, y(0)]);
    const exportsPanel = code(ENGINE_EXPORTS);
    exportsPanel.moveTo([4.0, y(0)]);

    // The last paragraph: a result, then a panic.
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
          [engineDoor.left() - 0.08, 1.7],
          [host.getCenter()[0], 1.7],
        ])
        .setStroke(RED, { width: 4 }),
      arrow([host.getCenter()[0], 1.7], [host.getCenter()[0], host.top()], RED),
    );
    const reportName = label("panic", RED).moveTo([-4.5, 1.95]);

    /** A result travels back under the return arrow, with a gap, from the engine's door to the host, and stops clear of the host box and its names. */
    const back = (s: m.Scene, x: m.Mobject): void => {
      x.moveTo([engineDoor.left() - 0.1 - x.width / 2, y(-0.8)]);
      s.play(m.FadeIn(x));
      s.play(x.animate.moveTo([host.right() + 0.45 + x.width / 2, y(-0.8)]));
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
      paragraph`the engine crates build into one WebAssembly component, and its WIT file is its whole interface.`({
        sources: [AGENTS, ENGINE_WIT, ENGINE_BUILD],
      }),
      say`The crates of the engine build into one WebAssembly component.`,
      show`a violet engine box appears at the center``25%`((s) => {
        s.play(m.FadeIn(engine), m.FadeIn(engineName));
      }),
      say`It has a WIT file, a typed list of everything that crosses its edge. Nothing else gets in or out.`,
      show`a WIT tag attaches to the edge of the box, as its only door``25%`((s) => {
        s.play(m.FadeIn(engineDoor, { shift: m.mul(m.RIGHT, 0.4) }));
      }),

      paragraph`the engine world imports files and host, and exports engine, tts, music and site.`({
        sources: [ENGINE_WIT, ENGINE_BUILD],
      }),
      say`This file imports two interfaces, the files and the host.`,
      show`a code panel with the two import lines of the engine world appears at the right of the box; a grey host box at the left sends a call arrow into the engine's door, and a return arrow comes back to the host``25%`(
        (s) => {
          s.play(m.FadeIn(importsPanel));
          s.play(m.FadeIn(host), m.FadeIn(hostName));
          s.play(m.GrowArrow(callIn));
          s.play(m.GrowArrow(returnOut));
        },
      ),
      say`It exports four: the engine, the speech model, the music, and the files of a site.`,
      show`the code panel changes to the four export lines of the engine world``25%`((s) => {
        s.play(m.FadeOut(importsPanel), m.FadeIn(exportsPanel));
      }),

      paragraph`the calls out are the JavaScript callbacks, the panic report and the small files.`({
        sources: [ENGINE_WIT],
      }),
      say`The engine calls out only for a JavaScript callback, a panic report, or a small file.`,
      show`a third arrow, a call that starts at the engine, runs from the engine to the host box``25%`((s) => {
        s.play(m.Create(callback), m.FadeIn(callbackName));
      }),
      say`The host is the aula program, or the browser. Both run this same component.`,
      show`two grey names appear under the host box, program and browser``40%`((s) => {
        s.play(m.LaggedStart(...hosts.map((h) => m.FadeIn(h, { shift: m.mul(m.DOWN, 0.15) })), { lagRatio: 0.5 }));
      }),

      paragraph`the renderer is not a component: it is native Rust in the aula program, and it draws on all the cores.`(
        {
          sources: [RENDER_CRATE, BUILD_HOST, DRAW],
        },
      ),
      say`The renderer is a different crate, and it is not in the component. It is native code in the aula program,`,
      show`the code panel leaves; a blue renderer box with no WIT tag appears at the right``25%`((s) => {
        s.play(m.FadeOut(exportsPanel), m.FadeIn(renderer), m.FadeIn(rendererName));
      }),
      say`so it can draw frames on all the cores of the processor.`,
      show`four small squares, the cores, appear in the renderer box and fill blue one after the other``50%`((s) => {
        s.play(...cores.map((c) => m.FadeIn(c)));
        s.play(m.LaggedStart(...cores.map((c) => c.animate.setFill(RENDER, { opacity: 0.6 })), { lagRatio: 0.3 }));
      }),
      say`All that it gets from the engine is the finished scene.`,
      show`a block with the name scene appears in the engine; a grey path grows from the door under both boxes to the renderer, and the block goes out through the door and along the path into the renderer box``50%`(
        (s) => {
          s.play(m.FadeIn(scene));
          s.play(m.Create(toRenderer));
          const route = m.VMobject().setPointsAsCorners([
            [-0.5, y(0)],
            [engineDoor.getCenter()[0], y(0)],
            [engineDoor.getCenter()[0], under],
            [4.0, under],
            [4.0, y(-0.5)],
          ]);
          s.play(m.MoveAlongPath(scene, route));
        },
      ),

      paragraph`every call that can fail returns a result with a diagnostic, and a panic is reported before the trap.`({
        sources: [ENGINE_WIT, WASM],
      }),
      say`Every engine call that can fail returns a result that holds a value,`,
      show`the renderer, its path and the callback leave; a call goes in through the engine's door, and a grey value travels back along the return arrow to the host``25%`(
        (s) => {
          s.play(
            ...[renderer, rendererName, ...cores, scene, toRenderer, callback, callbackName].map((x) => m.FadeOut(x)),
          );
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
      show`the diagnostic tag leaves; the engine box turns red and a red call arrow carries a report out through the door, up and over to the host box, on the path of the callback, then the engine box goes dark``25%`(
        (s) => {
          s.play(m.FadeOut(diag));
          s.play(engine.animate.setStroke(RED, { width: 3 }).setFill(RED, { opacity: 0.3 }));
          s.play(m.Create(report), m.FadeIn(reportName));
          s.wait();
          s.play(engine.animate.setStroke(GREY, { width: 3, opacity: 0.4 }).setFill("#000000", { opacity: 0.6 }));
        },
      ),
    ];
  },
});
