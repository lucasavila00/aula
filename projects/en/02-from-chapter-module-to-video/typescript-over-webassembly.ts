import { AulaChapter, m, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

import { kit } from "example-kit";

const { arrow, box, code, label, timelineColumn, tag } = kit.aula;
const { EQUITY: CODE, VIOLET: ENGINE, LOSS: ERROR, DIM: GREY, LIAB: HOST, INK } = kit;

const BUILD = "packages/aula-core/scripts/engine-build.ts";
const WIT = "crates/aula-wasm/wit/engine.wit";
const ENGINE_TS = "packages/aula-core/src/engine.ts";
const GEOMETRY_TS = "packages/aula-core/src/geometry.ts";
const HOST_TS = "packages/aula-core/src/host.ts";
const RUN = "packages/aula-core/src/run.ts";
const DEVELOPMENT = "docs/agents/development.md";

/** The x of the wall between the TypeScript side and the engine side. */
const WALL_X = 1;
/** The middle height of the two sides. */
const MID_Y = -0.6;
/** The height of the wall and of the two boxes. */
const SIDE_H = 5.2;

/** The Circle function of packages/aula-core/src/geometry.ts, without its style type, wrapped to fit one side. */
const CIRCLE = [
  "export function Circle(",
  "  opts: { radius?: number } = {},",
  "): CircleMobject {",
  "  const { radius = 1, ...style } = opts;",
  "  return styled(new CircleMobject(",
  "    engine.circle(radius)),",
  "    { color: RED, ...style });",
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

export default AulaChapter({
  id: "typescript-over-webassembly",
  heading: say`TypeScript over WebAssembly`,
  metaphor:
    "a wall between two sides: TypeScript at the left in blue, the violet engine at the right; calls cross the wall as arrows, and handles and numbers come back.",
  camera: "push-in",
  timeline: () => {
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
    const jcoName = label("jco", GREY, 22).nextTo(jco, m.UP, { buff: 0.12 });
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
      paragraph`the Rust engine is a WebAssembly component that TypeScript imports through generated bindings.`({
        sources: [BUILD, WIT, DEVELOPMENT],
      }),
      say`The engine is Rust, built as a WebAssembly component.`,
      show`a vertical grey wall stands at the center; the violet engine box sits at its right, and a blue TypeScript box at its left``25%`(
        (s) => {
          s.play(m.GrowFromEdge(wall, m.DOWN));
          s.play(m.FadeIn(engine.group, { shift: m.LEFT }), m.FadeIn(ts.group, { shift: m.RIGHT }));
        },
      ),
      say`The jco tool turns the component into a JavaScript module, so Node imports it like any other module.`,
      show`a thin grey layer labelled jco grows along the left face of the wall, and an arrow from the TypeScript box connects to it``25%`(
        (s) => {
          s.play(m.GrowFromEdge(jco, m.DOWN), m.FadeIn(jcoName));
          link = arrow([-2.4, MID_Y], [jco.left() - 0.02, MID_Y], HOST);
          s.play(m.GrowArrow(link));
        },
      ),

      paragraph`each m call is a thin wrapper that fills in Manim's defaults and calls the engine, which returns a handle.`(
        { sources: [GEOMETRY_TS, "docs/agents/api.md"] },
      ),
      say`The TypeScript layer gives the engine Manim's names and defaults.`,
      show`a short code panel appears in the TypeScript box: the m.Circle function and the engine.circle call inside it``25%`(
        (s) => {
          panel = code(CIRCLE, 18);
          if (panel.width > tsRight - tsLeft - 0.4) panel.scaleToFitWidth(tsRight - tsLeft - 0.4);
          panel.moveTo([(tsLeft + tsRight) / 2, 0.25]);
          s.play(m.FadeOut(link), m.FadeIn(panel));
        },
      ),
      say`So m dot Circle fills in the radius and the colour, and calls the engine to make the circle.`,
      show`an arrow crosses the wall from the engine.circle line into the engine box, and a circle appears inside the engine box``25%`(
        (s) => {
          const line = panel.codeLines.submobjects[5] ?? panel;
          const y = line.getCenter()[1];
          circle = m
            .Circle({ radius: 0.6 })
            .setStroke(INK, { width: 4 })
            .moveTo([engineLeft + 2.2, y]);
          call = arrow([panel.right() + 0.1, y], [circle.left() - 0.1, y], INK);
          s.play(m.GrowArrow(call));
          s.play(m.Create(circle));
        },
      ),
      say`The engine keeps the circle, and gives back only a handle.`,
      show`a small violet handle tag crosses back to the TypeScript box, tied to the circle by a thin line through the wall``60%`(
        (s) => {
          handle = handleTag("handle");
          const start: m.Point = [circle.getCenter()[0], circle.bottom()];
          const end: m.Point = [(tsLeft + tsRight) / 2 + handle.width / 2, panel.bottom() - 0.15];
          handle.moveTo([end[0] - handle.width / 2, end[1]]);
          thread = m.Line(start, end).setStroke(ENGINE, { width: 2.5 });
          s.play(m.FadeIn(handle, { shift: [end[0] - start[0], end[1] - start[1]] }), m.Create(thread));
        },
      ),

      paragraph`each item crosses with its file and line, so an engine error points at the chapter line.`({
        sources: [ENGINE_TS, RUN, WIT],
      }),
      say`Each item crosses the wall the same way, with its file and its line.`,
      show`the code panel leaves; a teal say tile and an amber show tile cross the wall, each with a small grey file and line tag; the amber plug of the show tile stays in the TypeScript box``50%`(
        (s) => {
          s.play(...[panel, call, circle, handle, thread].map((x) => m.FadeOut(x)));
          const column = timelineColumn(["say", "show"], { width: 1.6, top: [-4.4, 0.4] });
          const [sayTile, showTile] = column.tiles;
          if (sayTile == null || showTile == null) return;
          const sayGroup = m.VGroup(sayTile.body, ...(sayTile.words ? [sayTile.words] : []));
          showBody = showTile.body;
          // The move function stays on the TypeScript side, in its socket: only the tiles and their tags cross.
          kept = m.VGroup(...(showTile.socket ? [showTile.socket] : []), ...(showTile.plug ? [showTile.plug] : []));
          const sayTag = tag("chapter.ts:12", 16).nextTo(sayTile.body, m.RIGHT, { buff: 0.9 });
          showTag = tag("chapter.ts:13", 16).nextTo(showTile.body, m.RIGHT, { buff: 0.9 });
          const crossing = m.VGroup(sayGroup, sayTag, showBody, showTag);
          tiles = crossing;
          s.play(m.FadeIn(crossing), m.FadeIn(kept));
          s.play(crossing.animate.shift([7.0, 0]), kept.animate.shift([-0.5, 0]));
        },
      ),
      say`So an engine error points at the item's line in the chapter.`,
      show`a red arrow comes back from the engine box and lands on the grey tag of the show tile``40%`((s) => {
        s.play(showBody.animate.setStroke(ERROR, { width: 2.5 }).setFill(ERROR, { opacity: 0.22 }));
        const y = showTag.getCenter()[1];
        refusal = arrow([showBody.right() + 0.04, y], [showTag.left() - 0.04, y], ERROR);
        s.play(m.GrowArrow(refusal));
      }),

      paragraph`a JavaScript callback stays on the TypeScript side; the engine holds only its number and asks the host to run it on each frame.`(
        { sources: [HOST_TS, WIT, ENGINE_TS] },
      ),
      say`Some calls go the other way. An updater is a JavaScript function, so it stays on this side in a numbered table.`,
      show`the tiles leave; an amber function block slides into a small numbered table in the TypeScript box, and only its number crosses the wall into the engine box``35%`(
        (s) => {
          s.play(m.FadeOut(tiles), m.FadeOut(refusal));
          const cx = -2.2;
          const rows = [1, 2].map((n, i) => {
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
          if (first == null) return;
          slotY = first.slot.getCenter()[1];
          slotRight = first.slot.right();
          table = m.VGroup(...rows.flatMap((r) => [r.cell, r.slot, r.digit]));
          blockFrame = m
            .RoundedRectangle({ width: 1.8, height: 0.46, cornerRadius: 0.06 })
            .setStroke(CODE, { width: 2.5 })
            .setFill(CODE, { opacity: 0.35 });
          block = m.VGroup(blockFrame, label("updater", INK, 18)).moveTo([tsLeft + 1.3, -1.1]);
          // The parked move function becomes the updater block.
          s.play(m.FadeIn(table), m.ReplacementTransform(kept, block));
          s.play(block.animate.moveTo(first.slot.getCenter()));
          parked = first.digit.copy();
          s.play(parked.animate.moveTo([engineLeft + 1.6, slotY]).scale(1.3));
        },
      ),
      say`The engine sends the number back, and the host runs that function on each frame.`,
      show`an arrow with the number crosses back from the engine box to the table, the function block runs, and a short arrow returns to the engine box``25%`(
        (s) => {
          ask = arrow([parked.left() - 0.1, slotY + 0.14], [slotRight - 0.05, slotY + 0.14], ENGINE);
          askNumber = parked.copy().scale(0.8);
          askNumber.moveTo([slotRight + 0.6, slotY + 0.5]);
          s.play(m.GrowArrow(ask));
          s.play(m.FadeIn(askNumber));
          run = m
            .Rectangle({ width: blockFrame.width - 0.2, height: 0.07 })
            .setStroke(CODE, { width: 0 })
            .setFill(CODE, { opacity: 1 })
            .moveTo([blockFrame.getCenter()[0], blockFrame.bottom() + 0.08]);
          s.play(m.GrowFromEdge(run, m.LEFT));
          back = arrow([slotRight - 0.05, slotY - 0.14], [parked.left() - 0.1, slotY - 0.14], CODE);
          s.play(m.GrowArrow(back));
        },
      ),

      paragraph`an error in the function stays on the TypeScript side, and aula reports it with its own stack.`({
        sources: [HOST_TS, WIT, ENGINE_TS],
      }),
      say`An error in the function stays on this side. aula reports it with its own stack.`,
      show`the function block turns red, a red arrow leads from it to the line of the chapter that made it, and the return arrow does not cross``25%`(
        (s) => {
          s.play(
            m.FadeOut(back),
            m.FadeOut(ask),
            m.FadeOut(askNumber),
            blockFrame.animate.setStroke(ERROR, { width: 2.5 }).setFill(ERROR, { opacity: 0.35 }),
            run.animate.setFill(ERROR, { opacity: 1 }),
          );
          const x = block.getCenter()[0];
          const line = tag("chapter.ts:31", 16).moveTo([x, 1.7]);
          const blame = arrow([x, block.top() + 0.05], [x, line.bottom()], ERROR);
          s.play(m.FadeIn(line), m.GrowArrow(blame));
          const stub = arrow([slotRight - 0.05, slotY - 0.14], [jco.left() - 0.3, slotY - 0.14], CODE);
          s.play(m.GrowArrow(stub));
        },
      ),
    ];
  },
});
