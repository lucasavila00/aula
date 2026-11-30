import { defineChapter, m, say, show } from "@beff/aula";

import { kit } from "example-kit";

import { CODE, ENGINE, ERROR, GREY, HOST, INK, arrow, box, code, label, rowColumn, tag } from "./parts.ts";

const BUILD = "packages/aula/scripts/engine-build.ts";
const WIT = "crates/aula-wasm/wit/engine.wit";
const ENGINE_TS = "packages/aula/src/engine.ts";
const HOST_TS = "packages/aula/src/host.ts";
const RUN = "packages/aula/src/run.ts";
const DEVELOPMENT = "docs/agents/development.md";

/** The x of the wall between the TypeScript side and the engine side. */
const WALL_X = 1;
/** The middle height of the two sides. */
const MID_Y = -0.6;
/** The height of the wall and of the two boxes. */
const SIDE_H = 5.2;

/** The Circle function of packages/aula/src/engine.ts, wrapped to fit one side. */
const CIRCLE = [
  "export function Circle(",
  "  opts: { radius?: number } = {},",
  "): Mobject {",
  "  return shape(() =>",
  "    engine.circle(opts.radius ?? 1));",
  "}",
].join("\n");

/** A small violet tag: a value that the engine gives back. */
function handleTag(text: string): m.Mobject {
  const words = label(text, INK, 18);
  const frame = m
    .RoundedRectangle({ width: words.width + 0.3, height: words.height + 0.2, cornerRadius: 0.06 })
    .setStroke(ENGINE, { width: 2.5 })
    .setFill(ENGINE, { opacity: 0.35 })
    .moveTo(words.getCenter());
  return m.VGroup(frame, words);
}

export default defineChapter({
  heading: "TypeScript over WebAssembly",
  metaphor:
    "a wall between two sides: TypeScript at the left in blue, the violet engine at the right; calls cross the wall as arrows, and handles and numbers come back.",
  rows: () => {
    const wall = m
      .Rectangle({ width: 0.16, height: SIDE_H + 0.4 })
      .setStroke(GREY, { width: 0 })
      .setFill(GREY, { opacity: 1 })
      .moveTo([WALL_X, MID_Y]);
    const jco = m
      .Rectangle({ width: 0.2, height: SIDE_H + 0.4 })
      .setStroke(GREY, { width: 0 })
      .setFill(GREY, { opacity: 0.45 })
      .moveTo([WALL_X - 0.22, MID_Y]);
    const jcoName = label("jco", GREY).nextTo(jco, m.UP, { buff: 0.12 });
    const ts = box("TypeScript", HOST, { width: 7, height: SIDE_H });
    ts.group.shift(m.sub([-3, MID_Y], ts.frame.getCenter()));
    const engine = box("Rust engine", ENGINE, { width: 5, height: SIDE_H, fill: 0.16 });
    engine.group.shift(m.sub([4, MID_Y], engine.frame.getCenter()));
    const tsLeft = ts.frame.left();
    const tsRight = ts.frame.right();
    const engineLeft = engine.frame.left();

    let link: m.Mobject;
    let panel: m.CodeMobject;
    let call: m.Mobject;
    let circle: m.Mobject;
    let handle: m.Mobject;
    let thread: m.Mobject;
    let tiles: m.Mobject;
    let showTag: m.Mobject;
    let showBody: m.Mobject;
    let kept: m.Mobject;
    let refusal: m.Mobject;
    let table: m.Mobject;
    let block: m.Mobject;
    let blockFrame: m.Mobject;
    let slotY = 0;
    let slotRight = 0;
    let parked: m.Mobject;
    let ask: m.Mobject;
    let askNumber: m.Mobject;
    let run: m.Mobject;
    let back: m.Mobject;

    return [
      kit.paragraph({
        sources: [BUILD, WIT, DEVELOPMENT],
        mechanism: "the Rust engine is a WebAssembly component that TypeScript imports through generated bindings.",
        labels: ["TypeScript", "Rust engine", "jco"],
      }),
      say("The engine is written in Rust, and built as a WebAssembly component."),
      show(
        "a vertical grey wall stands at the center; the violet engine box sits at its right, and a blue TypeScript box at its left",
        (s) => {
          s.play(m.GrowFromEdge(wall, m.DOWN), { runTime: 0.8 });
          s.play(m.FadeIn(engine.group, { shift: m.LEFT }), m.FadeIn(ts.group, { shift: m.RIGHT }), { runTime: 1 });
        },
      ),
      say("The jco tool turns the component into a JavaScript module, so Node imports it like any other module."),
      show(
        "a thin grey layer labelled jco grows along the left face of the wall, and an arrow from the TypeScript box connects to it",
        (s) => {
          s.play(m.GrowFromEdge(jco, m.DOWN), m.FadeIn(jcoName), { runTime: 1 });
          link = arrow([-2.4, MID_Y], [jco.left() - 0.02, MID_Y], HOST);
          s.play(m.GrowArrow(link), { runTime: 0.8 });
        },
      ),

      kit.paragraph({
        sources: [ENGINE_TS, "docs/agents/api.md"],
        mechanism:
          "each m call is a thin wrapper that fills in Manim's defaults and makes one engine call, which returns a handle.",
        labels: ["m.Circle", "handle"],
      }),
      say("The TypeScript layer gives the engine Manim's names and defaults."),
      show(
        "a two-line code panel appears in the TypeScript box: the m.Circle function and the one engine call inside it",
        (s) => {
          panel = code(CIRCLE, 18);
          if (panel.width > tsRight - tsLeft - 0.4) panel.scaleToFitWidth(tsRight - tsLeft - 0.4);
          panel.moveTo([(tsLeft + tsRight) / 2, 0.25]);
          s.play(m.FadeOut(link), m.FadeIn(panel), { runTime: 1 });
        },
      ),
      say("So m dot Circle fills in the radius, and makes one engine call."),
      show(
        "an arrow crosses the wall from the engine call line into the engine box, and a circle appears inside the engine box",
        (s) => {
          const line = panel.codeLines.submobjects[4] ?? panel;
          const y = line.getCenter()[1];
          circle = m
            .Circle({ radius: 0.6 })
            .setStroke(INK, { width: 4 })
            .moveTo([engineLeft + 2.2, y]);
          call = arrow([line.right() + 0.1, y], [circle.left() - 0.1, y], INK);
          s.play(m.GrowArrow(call), { runTime: 1 });
          s.play(m.Create(circle), { runTime: 0.8 });
        },
      ),
      say("What comes back is a handle to the circle, which stays in the engine."),
      show(
        "a small violet handle tag crosses back to the TypeScript box, tied to the circle by a thin line through the wall",
        (s) => {
          handle = handleTag("handle");
          const start: m.Point = [circle.getCenter()[0], circle.bottom()];
          const end: m.Point = [(tsLeft + tsRight) / 2 + handle.width / 2, panel.bottom() - 0.55];
          handle.moveTo([start[0] - handle.width / 2, start[1]]);
          thread = m.Line(start, end).setStroke(ENGINE, { width: 2.5 });
          s.play(m.FadeIn(handle), m.Create(thread), handle.animate.moveTo([end[0] - handle.width / 2, end[1]]), {
            runTime: 1.4,
          });
        },
      ),

      kit.paragraph({
        sources: [ENGINE_TS, RUN, WIT],
        mechanism: "each row crosses with its file and line, so an engine error points at the chapter line.",
        labels: ["file", "line", "error"],
      }),
      say("Each row crosses the wall the same way, with its file and its line."),
      show(
        "the code panel leaves; a teal say tile and an amber show tile cross the wall, each with a small grey file and line tag",
        (s) => {
          s.play(...[panel, call, circle, handle, thread].map((x) => m.FadeOut(x)), { runTime: 0.6 });
          const column = rowColumn(["say", "show"], { width: 1.6, top: [-4.4, 0.4] });
          const [sayTile, showTile] = column.tiles;
          if (sayTile === undefined || showTile === undefined) return;
          const sayGroup = m.VGroup(sayTile.body, ...(sayTile.words ? [sayTile.words] : []));
          showBody = showTile.body;
          // The move function stays on the TypeScript side, in its socket: only the tiles and their tags cross.
          kept = m.VGroup(...(showTile.socket ? [showTile.socket] : []), ...(showTile.plug ? [showTile.plug] : []));
          const sayTag = tag("chapter.ts:12").nextTo(sayTile.body, m.RIGHT, { buff: 0.62 });
          showTag = tag("chapter.ts:13").nextTo(showTile.body, m.RIGHT, { buff: 0.62 });
          const crossing = m.VGroup(sayGroup, sayTag, showBody, showTag);
          tiles = crossing;
          s.play(m.FadeIn(crossing), m.FadeIn(kept), { runTime: 0.6 });
          s.play(crossing.animate.shift([7.2, 0]), kept.animate.shift([-0.5, 0]), { runTime: 1.6 });
        },
      ),
      say("So when the engine refuses a row, its error points at that line of the chapter."),
      show("a red arrow comes back from the engine box and lands on the grey tag of the show tile", (s) => {
        s.play(showBody.animate.setStroke(ERROR, { width: 2.5 }).setFill(ERROR, { opacity: 0.22 }), { runTime: 0.6 });
        const y = showTag.getCenter()[1];
        refusal = arrow([showBody.right() + 0.04, y], [showTag.left() - 0.04, y], ERROR);
        s.play(m.GrowArrow(refusal), { runTime: 0.8 });
      }),

      kit.paragraph({
        sources: [HOST_TS, WIT, ENGINE_TS],
        mechanism:
          "a JavaScript callback stays on the TypeScript side; the engine holds only its number and asks the host to run it.",
        labels: ["updater", "table", "number"],
      }),
      say(
        "Some calls go the other way. An updater is a JavaScript function, so it stays on this side, in a table, under a number.",
      ),
      show(
        "the tiles leave; an amber function block slides into a small numbered table in the TypeScript box, and only its number crosses the wall into the engine box",
        (s) => {
          s.play(m.FadeOut(tiles), m.FadeOut(refusal), { runTime: 0.6 });
          const cx = -2.2;
          const rows = [1, 2, 3].map((n, i) => {
            const y = 0.4 - i * 0.6;
            const cell = m
              .Rectangle({ width: 0.55, height: 0.6 })
              .setStroke(GREY, { width: 2 })
              .moveTo([cx - 1.2, y]);
            const slot = m
              .Rectangle({ width: 2, height: 0.6 })
              .setStroke(GREY, { width: 2 })
              .moveTo([cx + 0.075, y]);
            const digit = label(String(n), INK, 22).moveTo(cell.getCenter());
            return { cell, slot, digit };
          });
          const first = rows[0];
          if (first === undefined) return;
          slotY = first.slot.getCenter()[1];
          slotRight = first.slot.right();
          const tableName = label("table", GREY).nextTo(first.slot, m.UP, { buff: 0.12 });
          table = m.VGroup(...rows.flatMap((r) => [r.cell, r.slot, r.digit]), tableName);
          blockFrame = m
            .RoundedRectangle({ width: 1.8, height: 0.46, cornerRadius: 0.06 })
            .setStroke(CODE, { width: 2.5 })
            .setFill(CODE, { opacity: 0.35 });
          block = m.VGroup(blockFrame, label("updater", INK, 18)).moveTo([tsLeft + 1.3, -2.4]);
          // The parked move function becomes the updater block.
          s.play(m.FadeIn(table), m.ReplacementTransform(kept, block), { runTime: 0.8 });
          s.play(block.animate.moveTo(first.slot.getCenter()), { runTime: 1 });
          parked = first.digit.copy();
          s.play(parked.animate.moveTo([engineLeft + 1.6, slotY]).scale(1.3), { runTime: 1.2 });
        },
      ),
      say("On each frame, the engine asks the host to run the function with that number."),
      show(
        "an arrow with the number crosses back from the engine box to the table, the function block runs, and a short arrow returns to the engine box",
        (s) => {
          ask = arrow([parked.left() - 0.1, slotY + 0.14], [slotRight - 0.05, slotY + 0.14], ENGINE);
          askNumber = parked.copy().scale(0.8);
          askNumber.moveTo([slotRight + 0.6, slotY + 0.5]);
          s.play(m.GrowArrow(ask), { runTime: 0.9 });
          s.play(m.FadeIn(askNumber), { runTime: 0.4 });
          run = m
            .Rectangle({ width: blockFrame.width - 0.2, height: 0.07 })
            .setStroke(CODE, { width: 0 })
            .setFill(CODE, { opacity: 1 })
            .moveTo([blockFrame.getCenter()[0], blockFrame.bottom() + 0.08]);
          s.play(m.GrowFromEdge(run, m.LEFT), { runTime: 0.9 });
          back = arrow([slotRight - 0.05, slotY - 0.14], [parked.left() - 0.1, slotY - 0.14], CODE);
          s.play(m.GrowArrow(back), { runTime: 0.8 });
        },
      ),
      say("If the function throws, the error stays on this side, and aula reports it with its own stack."),
      show(
        "the function block turns red, a red arrow leads from it to the line of the chapter that made it, and the return arrow does not cross",
        (s) => {
          s.play(
            m.FadeOut(back),
            m.FadeOut(ask),
            m.FadeOut(askNumber),
            blockFrame.animate.setStroke(ERROR, { width: 2.5 }).setFill(ERROR, { opacity: 0.35 }),
            run.animate.setFill(ERROR, { opacity: 1 }),
            { runTime: 0.8 },
          );
          const x = block.getCenter()[0];
          const line = tag("chapter.ts:31").moveTo([x, -2.5]);
          const blame = arrow([x, block.bottom()], [x, line.top()], ERROR);
          s.play(m.FadeIn(line), m.GrowArrow(blame), { runTime: 1 });
          const stub = arrow([slotRight - 0.05, slotY - 0.14], [jco.left() - 0.3, slotY - 0.14], CODE);
          s.play(m.GrowArrow(stub), { runTime: 0.8 });
        },
      ),
    ];
  },
});
