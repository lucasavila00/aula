import { AulaChapter, m, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

import { kit } from "example-kit";

import { PIC, VALUE } from "./parts.ts";

const { CODE, FAINT, GREY, INK, label } = kit.aula;

const RECORDER = "../../crates/aula-scene/src/record.rs";
const SCENE_LIB = "../../crates/aula-scene/src/lib.rs";
const SCENE = "../../crates/aula-scene/src/scene.rs";
const DECLARE = "../../crates/aula-mobject/src/declare.rs";
const TEXT = "../../crates/aula-mobject/src/text.rs";

/** The x of frame `i` of the film strip, and of its column in the lanes. */
const col = (i: number): number => -4.4 + i * 1.35;
/** The height of the film strip. */
const STRIP_Y = 2.15;
/** The heights of the lanes: the box, then the letters a, u, l, a. */
const LANES = [1.05, 0.55, 0.05, -0.45, -0.95] as const;
const LANE_NAMES = ["box", "a", "u", "l", "a"] as const;

/** The look of the box in one strip frame. */
interface Look {
  /** Right shift of the box and its label. */
  dx: number;
  /** A brighter fill. */
  bright: boolean;
  /** How much the top of the box bends up (0: a rectangle). */
  bend: number;
}

/** The mini box of a strip frame: a rectangle whose top bows up by `bend`. */
function miniBox(center: m.Point, look: Look): m.Mobject {
  const [x, y] = center;
  const w = 0.24;
  const h = 0.17;
  const top = (t: number): m.Point => [x - w + 2 * w * t, y + h + look.bend * Math.sin(Math.PI * t)];
  const points: m.Point[] = [[x - w, y - h], [x + w, y - h], ...[1, 0.75, 0.5, 0.25, 0].map(top)];
  return m
    .Polygon(points)
    .setStroke(PIC, { width: 2.5 })
    .setFill(PIC, { opacity: look.bright ? 0.85 : 0.35 });
}

/** The contents of strip frame `i`: the mini box and the white bar of its label. */
function contents(i: number, look: Look): { box: m.Mobject; bar: m.Mobject } {
  const center: m.Point = [col(i) + look.dx, STRIP_Y];
  const box = miniBox(center, look);
  const bar = m.Line([center[0] - 0.13, STRIP_Y], [center[0] + 0.13, STRIP_Y]).setStroke(INK, { width: 4 });
  return { box, bar };
}

/** An amber dot in lane `lane` at frame `i`: a look of the leaf on that frame. */
const dot = (lane: number, i: number): m.Mobject => m.Dot([col(i), LANES[lane] ?? 0], { radius: 0.09 }).setColor(VALUE);

/** An amber segment in lane `lane`, from frame `from` to frame `to`, with a small speed curve in it. */
function segmentBar(lane: number, from: number, to: number): m.Mobject {
  const y = LANES[lane] ?? 0;
  const [x0, x1] = [col(from) - 0.2, col(to) + 0.2];
  const bar = m
    .RoundedRectangle({ width: x1 - x0, height: 0.34, cornerRadius: 0.06 })
    .setStroke(VALUE, { width: 2.5 })
    .setFill(VALUE, { opacity: 0.3 })
    .moveTo([(x0 + x1) / 2, y]);
  const curve = m
    .VMobject()
    .setPointsSmoothly(
      Array.from({ length: 9 }, (_, i): m.Point => {
        const t = i / 8;
        return [x0 + 0.15 + (x1 - x0 - 0.3) * t, y - 0.1 + 0.2 * t * t * (3 - 2 * t)];
      }),
    )
    .setStroke(VALUE, { width: 3 });
  return m.VGroup(bar, curve);
}

/** The look of the box on frame `i` after each step: the slide (frames 2 and 3), the bend (frames 4
 * and 5), and the fill that a function of the chapter changes (frames 6 and 7). */
const BASE: Look = { dx: 0, bright: false, bend: 0 };
const slid = (i: number): Look => ({ ...BASE, dx: i < 2 ? 0 : i === 2 ? 0.13 : 0.26 });
const bent = (i: number): Look => ({ ...slid(i), bend: i < 4 ? 0 : i === 4 ? 0.08 : 0.18 });
const lit = (i: number): Look => ({ ...bent(i), bright: i === 6 });

export default AulaChapter({
  id: "layers-that-change",
  heading: say`Layers that change`,
  metaphor:
    "the recording: a film strip of frames above, and under it one horizontal lane for each leaf node; an animation is one amber bar in a lane, and a change that a function makes is an amber dot on its frame.",
  camera: "breathe",
  timeline: () => {
    const outlines = Array.from({ length: 8 }, (_, i) =>
      m
        .Rectangle({ width: 1.2, height: 0.72 })
        .setStroke(GREY, { width: 2 })
        .moveTo([col(i), STRIP_Y]),
    );
    // The first frame is empty: the box and its label appear on the next one.
    const frames = Array.from({ length: 8 }, (_, i) => (i === 0 ? null : contents(i, BASE)));
    const names = LANE_NAMES.map((n, k) => label(n, INK).moveTo([-6.1, LANES[k] ?? 0]));
    const [barLeft, barRight] = [col(1) - 0.6, col(7) + 0.6];
    const bars = LANES.map((y) =>
      m
        .Rectangle({ width: barRight - barLeft, height: 0.2 })
        .setStroke(GREY, { width: 0 })
        .setFill(FAINT, { opacity: 1 })
        .moveTo([(barLeft + barRight) / 2, y]),
    );
    const slideDots = LANES.map((_, k) => m.VGroup(dot(k, 2), dot(k, 3)));
    const slideSegments = LANES.map((_, k) => segmentBar(k, 2, 3));
    const bendSegment = segmentBar(0, 4, 5);
    const functionDots = [dot(0, 6), dot(0, 7)];
    const functionName = label("updater", CODE).moveTo([(col(6) + col(7)) / 2, STRIP_Y + 0.75]);

    /** The changes of the strip from its picture now to the looks of `look`, on the frames from `from`. */
    const change = (from: number, look: (i: number) => Look): m.Animation[] =>
      frames.flatMap((f, i) => {
        if (f === null || i < from) return [];
        const to = contents(i, look(i));
        return [f.box.animate.become(to.box), f.bar.animate.become(to.bar)];
      });

    // The panel of one letter lane.
    const glyph = m.Text("aula", { fontSize: 110, color: INK }).submobjects[0] ?? m.VGroup();
    glyph.setFill(INK, { opacity: 0 }).setStroke(INK, { width: 3 }).moveTo([-1.1, -1.1]);
    const swatch = m
      .Square({ sideLength: 0.7 })
      .setStroke(GREY, { width: 2 })
      .setFill(INK, { opacity: 1 })
      .moveTo([1.1, -1.1]);
    const panel = m
      .RoundedRectangle({ width: 4.6, height: 1.75, cornerRadius: 0.1 })
      .setStroke(GREY, { width: 2.5 })
      .setFill(FAINT, { opacity: 0.4 })
      .moveTo([0, -1.35]);
    // The opened lane stays marked: an outline around it and a grey link down to the panel.
    const laneY = LANES[1];
    const laneMark = m
      .Rectangle({ width: barRight - barLeft + 0.15, height: 0.44 })
      .setStroke(INK, { width: 2 })
      .moveTo([(barLeft + barRight) / 2, laneY]);
    const link = m
      .VMobject()
      .setPointsAsCorners([
        [barLeft - 0.08, laneY],
        [-3.95, laneY],
        [-3.95, -1.35],
        [-2.3, -1.35],
      ])
      .setStroke(GREY, { width: 2.5 });
    const pathName = label("path", INK).moveTo([-1.1, -1.78]);
    const fillName = label("fill", INK).moveTo([1.1, -1.78]);

    return [
      paragraph`the recorder turns the frames of a chapter into layers, one for each stretch of frames that a leaf is on screen.`(
        {
          sources: [RECORDER, SCENE_LIB],
        },
      ),
      say`A recorder turns the frames of a chapter into layers.`,
      show`a film strip of frames runs along the top; the first frame is empty, and each later one shows the teal box and its label``40%`(
        (s) => {
          s.play(
            m.LaggedStart(
              ...outlines.map((o, i) => {
                const f = frames[i];
                return f === null || f === undefined
                  ? m.FadeIn(o)
                  : m.AnimationGroup(m.FadeIn(o), m.FadeIn(f.box), m.FadeIn(f.bar));
              }),
              { lagRatio: 0.25 },
            ),
          );
        },
      ),
      say`Each node with points is a leaf. A leaf gets one layer for the time that it is on screen.`,
      show`under the strip, one lane for the box and one lane for each letter of the label; each lane is a solid bar from the frame where the leaf appears``40%`(
        (s) => {
          s.play(...names.map((n) => m.FadeIn(n)));
          s.play(m.LaggedStart(...bars.map((b) => m.GrowFromEdge(b, m.LEFT)), { lagRatio: 0.2 }));
        },
      ),

      paragraph`an animation is stored one time, as a segment with its start, its end and its speed, and not as a look for each frame.`(
        { sources: [RECORDER, DECLARE, SCENE] },
      ),
      say`Now the box slides to the right, and its place is new on each frame.`,
      show`in the strip, the box and its label slide right over two frames; an amber dot appears in each lane on each of these frames``40%`(
        (s) => {
          s.play(...change(2, slid));
          s.play(m.LaggedStart(...slideDots.map((d) => m.FadeIn(d)), { lagRatio: 0.1 }));
        },
      ),
      say`The engine knows the animation, so it describes it one time: the start, the end and the speed.`,
      show`in each lane, the two dots merge into one amber bar with a small speed curve in it``35%`((s) => {
        s.play(...slideDots.map((d, k) => m.ReplacementTransform(d, slideSegments[k] ?? d)));
      }),
      say`This description is a segment.`,

      paragraph`a morph into a new outline is one segment too.`({ sources: [RECORDER, DECLARE, SCENE] }),
      say`A new outline works the same way. The top of the box bends up, and the box gets one more segment.`,
      show`in the strip, the top of the box bends up over the next two frames; a second amber bar appears in the lane of the box, and none in the lanes of the letters``40%`(
        (s) => {
          s.play(...change(4, bent));
          s.play(m.GrowFromEdge(bendSegment, m.LEFT));
        },
      ),

      paragraph`a change that a function of the chapter makes has no segment: the recorder reads the leaf, and keeps each new look.`(
        { sources: [RECORDER, DECLARE] },
      ),
      say`A chapter can also change a picture with its own function, such as an updater. The engine cannot describe that function.`,
      show`the word updater appears in amber above the last two frames of the strip, and in these frames the fill of the box changes``30%`(
        (s) => {
          s.play(m.FadeIn(functionName, { shift: m.mul(m.DOWN, 0.15) }));
          s.play(...change(6, lit));
        },
      ),
      say`So the recorder reads what the function changed, frame by frame, and keeps each new look.`,
      show`an amber dot appears in the lane of the box on each of these two frames``35%`((s) => {
        for (const d of functionDots) s.play(m.GrowFromCenter(d));
      }),

      paragraph`text is already glyph outlines, so the scene has no fonts: a letter is a path and a fill colour.`({
        sources: [RECORDER, TEXT],
      }),
      say`Text is already letter outlines, so a letter is only a path and a fill colour. The scene has no fonts.`,
      show`one letter lane opens: inside it are only a path of the letter's outline and a fill colour``40%`((s) => {
        const lane = bars[1] ?? panel;
        s.play(...[2, 3, 4].flatMap((k) => [bars[k], slideSegments[k], names[k]]).map((x) => m.FadeOut(x ?? panel)));
        s.play(m.Create(laneMark));
        s.play(m.TransformFromCopy(lane, panel), m.Create(link));
        s.play(m.Create(glyph), m.FadeIn(pathName), m.FadeIn(swatch), m.FadeIn(fillName));
      }),

      paragraph`the layers of a chapter are one scene, one binary file, and any frame can be drawn from it.`({
        sources: [SCENE, SCENE_LIB],
      }),
      say`All the layers of the chapter are one binary file, the scene.`,
      show`the panel and the strip leave; the lanes shrink together into one grey file block with the name scene``40%`(
        (s) => {
          const strip = [...outlines, ...frames.flatMap((f) => (f === null ? [] : [f.box, f.bar]))];
          s.play(
            ...[...strip, functionName, panel, glyph, swatch, pathName, fillName, laneMark, link].map((x) =>
              m.FadeOut(x),
            ),
          );
          const block = m
            .RoundedRectangle({ width: 2.6, height: 1.5, cornerRadius: 0.1 })
            .setStroke(GREY, { width: 3 })
            .setFill(GREY, { opacity: 0.2 })
            .moveTo([0, 0.1]);
          const lanes = [
            bars[0],
            bars[1],
            names[0],
            names[1],
            ...slideSegments.slice(0, 2),
            bendSegment,
            ...functionDots,
          ];
          s.play(
            m
              .VGroup(...lanes.filter((x): x is m.Mobject => x !== undefined))
              .animate.scale(0.15)
              .moveTo([0, 0.1])
              .setOpacity(0),
            m.FadeIn(block),
          );
          s.play(m.FadeIn(label("scene", INK).moveTo([0, 0.1])));
        },
      ),
    ];
  },
});
