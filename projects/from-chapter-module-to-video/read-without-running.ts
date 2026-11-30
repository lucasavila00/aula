import { m, defineChapter, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

import { AUDIO, HOST, TEXT, arrow, box, engineBox, label, rowColumn, tag, type Tile } from "./parts.ts";

const RUN = "packages/aula/src/run.ts";
const ENGINE = "packages/aula/src/engine.ts";
const CHAPTERS = "docs/agents/chapters.md";
const COMMANDS = "packages/aula-cli/src/commands.ts";
const TEXTS = "packages/aula-cli/src/texts.ts";

/** Where the engine box stands. */
const CORE: m.Point = [-1.2, 1.0];

/** One tile of the row column with its word lines and its socket, without its plug. */
const tileGroup = (t: Tile): m.Mobject =>
  m.VGroup(...[t.body, t.words, t.socket].filter((x): x is m.Mobject => x !== undefined));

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

export default defineChapter({
  heading: "Read without running",
  metaphor:
    "the row column slides into the violet engine box: the strings go in, the function plugs stay outside, and the chapter text comes out as a stack of teal blocks.",
  rows: () => {
    const column = rowColumn(["paragraph", "say", "show", "paragraph", "say", "show"], {
      width: 2.0,
      top: [-5.0, 2.1],
    });
    const tiles = column.tiles.map(tileGroup);
    const plugs = column.tiles.flatMap((t) => (t.plug === undefined ? [] : [t.plug]));
    const pile: m.Point[] = [
      [-3.05, 0.3],
      [-2.95, 0.58],
    ];
    const engine = engineBox(2.4, 1.8);
    engine.group.shift(m.sub(CORE, engine.frame.getCenter()));

    const blocks = [textBlock([-1.2, -0.55]), textBlock([-1.2, -1.4])];
    const textName = label("chapter text", TEXT).moveTo([-1.2, -2.15]);
    const tags = [tag("chapter.ts:3"), tag("chapter.ts:8")].map((t, i) =>
      t.moveTo([-2.3 - t.width / 2 + 0.15, i === 0 ? -0.55 : -1.4]),
    );

    const from: m.Point = [0.0, -0.95];
    const script = terminal("script", [4.0, 1.55]);
    const timeline = terminal("timeline", [4.0, 0.2]);
    const check = terminal("check", [4.0, -1.15]);
    const voice = speaker([3.4, -2.85]);
    const narrate = label("narrate", AUDIO).nextTo(voice, m.RIGHT, { buff: 0.3 });

    return [
      paragraph({
        sources: [RUN, ENGINE, CHAPTERS],
        mechanism: "the text pass gives the engine every row in order and never calls a move.",
        labels: ["engine", "text pass"],
      }),
      say("To read a chapter, aula calls its rows function, and gives each row to the engine, in order."),
      show(
        "the row column stands at the left with its plugs; a violet engine box appears at the right; the tiles slide into the engine box one by one, from the top",
        (s) => {
          s.play(m.FadeIn(m.VGroup(...tiles, ...plugs)), { runTime: 0.8 });
          s.play(m.FadeIn(engine.group), { runTime: 0.6 });
          s.wait(0.4);
          for (const g of tiles.slice(0, 2)) s.play(intoEngine(g), { runTime: 1.3 });
          s.remove(...tiles.slice(0, 2));
        },
      ),
      say("It never calls a move function."),
      show(
        "as each show tile enters the engine box, its amber plug comes off and stays outside, in a small pile at the left of the box",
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
            { runTime: 1.8 },
          );
          s.remove(show1, para2, say2, show2);
        },
      ),

      paragraph({
        sources: [ENGINE, "packages/aula/src/text.ts"],
        mechanism: "the engine returns the chapter text, and each paragraph, word and note keeps its place.",
        labels: ["chapter text", "file", "line"],
      }),
      say("Out comes the chapter text: each paragraph, with its words and its notes."),
      show("a stack of teal paragraph blocks slides out of the bottom of the engine box", (s) => {
        s.play(m.LaggedStart(...blocks.map((b) => m.FadeIn(b, { shift: m.mul(m.DOWN, 0.9) })), { lagRatio: 0.5 }), {
          runTime: 1.4,
        });
        s.play(m.FadeIn(textName), { runTime: 0.6 });
      }),
      say("Each of them still knows its file and its line."),
      show("a small grey file and line tag clips onto each teal block", (s) => {
        s.play(m.LaggedStart(...tags.map((t) => m.FadeIn(t, { shift: m.mul(m.RIGHT, 0.4) })), { lagRatio: 0.5 }), {
          runTime: 1.2,
        });
      }),

      paragraph({
        sources: [COMMANDS, TEXTS, "docs/agents/cli.md"],
        mechanism: "the script, the timeline, the text rules of check and the narration read only the text.",
        labels: ["script", "timeline", "check", "narrate"],
      }),
      say("The script and timeline commands print this text."),
      show("two arrows lead from the teal stack to two blue terminal boxes, script and timeline", (s) => {
        s.play(m.FadeIn(script), m.FadeIn(timeline), { runTime: 0.8 });
        s.play(m.GrowArrow(arrow(from, left(script))), m.GrowArrow(arrow(from, left(timeline))), { runTime: 0.8 });
      }),
      say("The text rules of aula check run on it."),
      show("a third arrow leads to a blue check box", (s) => {
        s.play(m.FadeIn(check), { runTime: 0.6 });
        s.play(m.GrowArrow(arrow(from, left(check))), { runTime: 0.6 });
      }),
      say("And the narration starts from it."),
      show("a green arrow leads from the teal stack to a green speaker shape", (s) => {
        s.play(m.FadeIn(voice), m.FadeIn(narrate), { runTime: 0.6 });
        s.play(m.GrowArrow(arrow(from, [voice.left() - 0.05, voice.getCenter()[1]], AUDIO)), { runTime: 0.7 });
      }),
      say("None of these needs animation code, so the script can be finished and narrated before any move exists."),
    ];
  },
});
