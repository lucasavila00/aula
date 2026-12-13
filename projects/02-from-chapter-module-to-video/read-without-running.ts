import { m, AulaChapter, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

import { kit } from "example-kit";
import { GREY } from "../../packages/example-kit/aula.ts";

const { AUDIO, HOST, TEXT, arrow, box, engineBox, label, timelineColumn, tag } = kit.aula;

const RUN = "packages/aula-core/src/run.ts";
const ENGINE = "packages/aula-core/src/engine.ts";
const CHAPTERS = "docs/agents/chapters.md";
const COMMANDS = "packages/aula-cli-src/src/commands.ts";
const TEXTS = "packages/aula-video/src/chapters.ts";

/** Where the engine box stands. */
const CORE: m.Point = [-1.2, 1.0];

/** One tile of the timeline column with its word lines and its socket, without its plug. */
const tileGroup = (t: kit.aula.Tile): m.Mobject =>
  m.VGroup(...[t.body, t.words, t.socket].filter((x): x is m.Mobject => x != null));

/** A tile slides into the engine box and is gone. */
const intoEngine = (g: m.Mobject): m.Animation => g.animate.moveTo(CORE).scale(0.15).setOpacity(0);

/** One teal paragraph block of the chapter text: two word lines and a note line. */
function textBlock(center: m.Point): m.Mobject {
  const [x, y] = center;
  const w = 2.2;
  const frame = m
    .RoundedRectangle({ width: w, height: 0.7, cornerRadius: 0.08 })
    .setStroke(TEXT, { width: 2.5 })
    .setFill(TEXT, { opacity: 0.25 })
    .moveTo(center);
  const lines = [0.7, 0.5, 0.35].map((f, i) =>
    m
      .Line([x - w / 2 + 0.2, y + 0.16 - i * 0.16], [x - w / 2 + 0.2 + f * (w - 0.4), y + 0.16 - i * 0.16])
      .setStroke(TEXT, { width: 3 }),
  );
  return m.VGroup(frame, ...lines);
}

/** A blue terminal box: a prompt chevron and a cursor inside. */
function terminal(name: string, center: m.Point): m.Mobject {
  const b = box(name, HOST, { width: 2.0, height: 0.75 });
  b.group.moveTo(center);
  const c = b.frame.getCenter();
  const chevron = m
    .VGroup(m.Line(m.add(c, [-0.7, 0.14]), m.add(c, [-0.5, 0])), m.Line(m.add(c, [-0.5, 0]), m.add(c, [-0.7, -0.14])))
    .setStroke(HOST, { width: 3 });
  const cursor = m.Line(m.add(c, [-0.38, -0.14]), m.add(c, [-0.12, -0.14])).setStroke(HOST, { width: 3 });
  return m.VGroup(b.group, chevron, cursor);
}

/** The left middle of a terminal box frame: where an arrow ends. */
const left = (t: m.Mobject): m.Point => [t.left() - 0.05, t.submobjects[0]?.submobjects[0]?.getCenter()[1] ?? 0];

/** A green speaker: a box and a cone, with two sound arcs. */
function speaker(center: m.Point): m.Mobject {
  const body = m
    .Polygon([-0.32, -0.16], [-0.08, -0.16], [0.24, -0.4], [0.24, 0.4], [-0.08, 0.16], [-0.32, 0.16])
    .setStroke(AUDIO, { width: 2.5 })
    .setFill(AUDIO, { opacity: 0.5 });
  const waves = [0.22, 0.4].map((r) =>
    m
      .Arc({ radius: r, startAngle: -m.PI / 4, angle: m.PI / 2 })
      .shift([0.3, 0])
      .setStroke(AUDIO, { width: 3 }),
  );
  return m.VGroup(body, ...waves).moveTo(center);
}

export default AulaChapter({
  id: "read-without-running",
  heading: say`Read without running`,
  metaphor:
    "the timeline column slides into the violet engine box: the strings go in, the function plugs stay outside, and the chapter text comes out as a stack of teal blocks.",
  camera: "push-in",
  timeline: () => {
    const column = timelineColumn(["paragraph", "say", "show", "paragraph", "say", "show"], {
      width: 2.0,
      top: [-5.0, 2.1],
    });
    const tiles = column.tiles.map(tileGroup);
    const plugs = column.tiles.flatMap((t) => (t.plug == null ? [] : [t.plug]));
    const pile: m.Point[] = [
      [-3.05, 0.3],
      [-2.95, 0.58],
    ];
    const engine = engineBox(2.4, 1.8);
    engine.group.shift(m.sub(CORE, engine.frame.getCenter()));

    const blocks = [textBlock([-1.2, -0.3]), textBlock([-1.2, -1.1])];
    const textName = label("chapter text", TEXT, 22).moveTo([-1.2, -1.68]);
    // Fully inside each teal block (left of centre), not clipped across its edge.
    const tags = [tag("chapter.ts:3", 16), tag("chapter.ts:8", 16)].map((t, i) => {
      const block = blocks[i];
      return t.moveTo([block.getCenter()[0] - 0.35, block.getCenter()[1]]);
    });

    const from: m.Point = [0.0, -0.95];
    const script = terminal("script", [4.0, 1.65]);
    const timeline = terminal("timeline", [4.0, 0.45]);
    const check = terminal("check", [4.0, -0.75]);
    const voice = speaker([3.35, -1.8]);
    const narrate = label("narrate", AUDIO, 22).nextTo(voice, m.RIGHT, { buff: 0.3 });

    return [
      paragraph`the text pass gives the engine every item in order and never calls a move.`({
        sources: [RUN, ENGINE, CHAPTERS],
      }),
      say`To read a chapter, aula calls its timeline function and hands each item in turn to the engine.`,
      show`the timeline column stands at the left with its plugs; a violet engine box appears at the right; the tiles slide into the engine box one by one, from the top``55%`(
        (s) => {
          s.play(m.FadeIn(m.VGroup(...tiles, ...plugs)));
          s.play(m.FadeIn(engine.group));
          s.wait();
          for (const g of tiles.slice(0, 2)) s.play(intoEngine(g));
          s.remove(...tiles.slice(0, 2));
        },
      ),
      say`It never calls a move function.`,
      show`as each show tile enters the engine box, its amber plug comes off and stays outside, in a small pile at the left of the box``50%`(
        (s) => {
          const [show1, para2, say2, show2] = tiles.slice(2);
          const [plug1, plug2] = plugs;
          if (!show1 || !para2 || !say2 || !show2 || !plug1 || !plug2) return;
          s.play(
            m.LaggedStart(
              m.AnimationGroup(intoEngine(show1), plug1.animate.moveTo(pile[0] ?? CORE)),
              intoEngine(para2),
              intoEngine(say2),
              m.AnimationGroup(intoEngine(show2), plug2.animate.moveTo(pile[1] ?? CORE)),
              { lagRatio: 0.45 },
            ),
          );
          s.remove(show1, para2, say2, show2);
        },
      ),

      paragraph`the engine returns the chapter text, and each paragraph, say and move keeps its place.`({
        sources: [ENGINE, "packages/aula-core/src/text.ts", "crates/aula-wasm/wit/engine.wit"],
      }),
      say`The engine gives back the chapter text, which holds each paragraph with its words and its notes.`,
      show`a stack of teal paragraph blocks slides out of the bottom of the engine box``40%`((s) => {
        s.play(m.LaggedStart(...blocks.map((b) => m.FadeIn(b, { shift: m.mul(m.DOWN, 0.9) })), { lagRatio: 0.5 }));
        s.play(m.FadeIn(textName));
      }),
      say`Each of them still knows its file and its line.`,
      show`a small grey file and line tag sits on each teal block``25%`((s) => {
        s.play(m.LaggedStart(...tags.map((t) => m.FadeIn(t, { shift: m.mul(m.RIGHT, 0.4) })), { lagRatio: 0.5 }));
      }),

      paragraph`the script, the timeline, the text rules of check and the narration read only the text.`({
        sources: [COMMANDS, TEXTS, "docs/agents/cli.md"],
      }),
      say`The script and timeline commands print this text.`,
      show`two arrows lead from the teal stack to two blue terminal boxes, script and timeline``25%`((s) => {
        s.play(m.FadeIn(script), m.FadeIn(timeline));
        s.play(m.GrowArrow(arrow(from, left(script), GREY)), m.GrowArrow(arrow(from, left(timeline), GREY)));
      }),
      say`aula check runs its text rules on the same text,`,
      show`a third arrow leads to a blue check box``25%`((s) => {
        s.play(m.FadeIn(check));
        s.play(m.GrowArrow(arrow(from, left(check), GREY)));
      }),
      say`and the narration starts from it.`,
      show`a green arrow leads from the teal stack to a green speaker shape``25%`((s) => {
        s.play(m.FadeIn(voice), m.FadeIn(narrate));
        s.play(m.GrowArrow(arrow(from, [voice.left() - 0.05, voice.getCenter()[1]], AUDIO)));
      }),
      say`None of these needs animation code, so you can finish and narrate the script before any move exists.`,
    ];
  },
});
