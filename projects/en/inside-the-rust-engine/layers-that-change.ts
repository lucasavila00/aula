import { AulaChapter, m, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

import { kit } from "../../../examples/example-kit/index.ts";

import { PIC, VALUE } from "./parts.ts";

const { FAINT, GREY, INK, label } = kit.aula;

const RECORDER = "../../crates/aula-scene/src/record.rs";
const SCENE_LIB = "../../crates/aula-scene/src/lib.rs";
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

/** An amber dot in lane `lane` at frame `i`: a look the recorder kept. */
const dot = (lane: number, i: number): m.Mobject => m.Dot([col(i), LANES[lane] ?? 0], { radius: 0.09 }).setColor(VALUE);

/** An amber path icon in the box lane at frame `i`: a small outline, bowed by `bend`. */
function pathIcon(i: number, bend = 0): m.Mobject {
  const look: Look = { dx: 0, bright: false, bend };
  return miniBox([col(i), LANES[0]], look)
    .scale(0.55)
    .setStroke(VALUE, { width: 3 })
    .setFill(VALUE, { opacity: 0 });
}

/** The recording of paragraph 1: frame 0 is empty, the box appears at frame 1 and gets a brighter
 * fill at frame 3. */
const first = (i: number): Look => ({ dx: 0, bright: i >= 3, bend: 0 });

export default AulaChapter({
  id: "layers-that-change",
  heading: say`Layers that change`,
  metaphor:
    "the recording: a film strip of frames above, and under it one horizontal lane for each leaf node, with amber keyframe dots only where its look changes.",
  camera: "breathe",
  timeline: () => {
    const outlines = Array.from({ length: 8 }, (_, i) =>
      m
        .Rectangle({ width: 1.2, height: 0.72 })
        .setStroke(GREY, { width: 2 })
        .moveTo([col(i), STRIP_Y]),
    );
    const frames = Array.from({ length: 8 }, (_, i) => (i === 0 ? null : contents(i, first(i))));
    const names = LANE_NAMES.map((n, k) => label(n, INK).moveTo([-6.1, LANES[k] ?? 0]));
    const lines = LANES.map((y) => m.Line([col(0) - 0.6, y], [col(7) + 0.6, y]).setStroke(FAINT, { width: 2 }));
    const boxDots = [dot(0, 1), dot(0, 3)];
    const letterDots = [1, 2, 3, 4].map((k) => dot(k, 1));
    const bars = LANES.map((y) =>
      m
        .Rectangle({ width: col(7) + 0.6 - (col(1) - 0.6), height: 0.2 })
        .setStroke(GREY, { width: 0 })
        .setFill(FAINT, { opacity: 1 })
        .moveTo([(col(1) - 0.6 + col(7) + 0.6) / 2, y]),
    );
    // The dots again, as new leaves drawn above the bars.
    const keptBoxDots = boxDots.map((d) => d.copy());
    const keptLetterDots = letterDots.map((d) => d.copy());
    const icon = pathIcon(1);
    const slideDots = [0, 1, 2, 3, 4].flatMap((k) => [dot(k, 4), dot(k, 5)]);
    const bendIcons = [pathIcon(6, 0.08), pathIcon(7, 0.18)];

    // Paragraph 3: the panel of one letter lane.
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
      .Rectangle({ width: col(7) - col(1) + 1.35, height: 0.34 })
      .setStroke(INK, { width: 2 })
      .moveTo([(col(1) + col(7)) / 2, laneY]);
    const link = m
      .VMobject()
      .setPointsAsCorners([
        [col(1) - 0.68, laneY],
        [-3.95, laneY],
        [-3.95, -1.35],
        [-2.3, -1.35],
      ])
      .setStroke(GREY, { width: 2.5 });
    const pathName = label("path", INK).moveTo([-1.1, -1.78]);
    const fillName = label("fill", INK).moveTo([1.1, -1.78]);

    return [
      paragraph`the recorder is the frame sink: on every frame it reads each leaf and keeps its look only when it changes.`(
        {
          sources: [RECORDER, SCENE_LIB],
        },
      ),
      say`The engine hands each frame to a recorder.`,
      show`a film strip of frames runs along the top; each frame shows the teal box and its label``25%`((s) => {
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
      }),
      say`On every frame, the recorder reads each leaf, a node with points. It keeps a leaf's look only when that look changes.`,
      show`under the strip, one lane for the box and one lane for each letter of the label; an amber dot appears in a lane only on the frames where that leaf changed``25%`(
        (s) => {
          s.play(...names.map((n) => m.FadeIn(n)), ...lines.map((l) => m.Create(l)));
          s.play(m.LaggedStart(...[...boxDots, ...letterDots].map((d) => m.GrowFromCenter(d)), { lagRatio: 0.2 }));
        },
      ),

      paragraph`each stretch of frames that a leaf is on screen becomes one layer of the scene, one binary file.`({
        sources: [RECORDER, SCENE_LIB],
      }),
      say`Each stretch of frames that a leaf is on screen becomes one layer of the scene. The scene is one binary file.`,
      show`each lane becomes a solid bar from the frame where the leaf appears to the frame where it leaves``40%`(
        (s) => {
          s.play(
            ...lines.map((l) => m.FadeOut(l)),
            ...bars.map((b) => m.GrowFromEdge(b, m.LEFT)),
            ...[...boxDots, ...letterDots].map((d) => m.FadeOut(d)),
            ...[...keptBoxDots, ...keptLetterDots].map((d) => m.FadeIn(d)),
          );
        },
      ),

      paragraph`a move or a scale becomes keyframes of the layer's transform; any other change keyframes the path itself.`(
        { sources: [RECORDER] },
      ),
      say`A change that only moves or scales the outline leaves the path fixed. The layer gets position and scale keyframes.`,
      show`the box slides right in the strip; its lane keeps one path icon, and an amber position keyframe dot appears on each frame of the slide``25%`(
        (s) => {
          const firstDot = keptBoxDots[0] ?? icon;
          s.play(m.ReplacementTransform(firstDot, icon));
          const moved = [4, 5, 6, 7].map((i) => {
            const f = frames[i];
            const to = contents(i, { dx: i === 4 ? 0.16 : 0.32, bright: true, bend: 0 });
            return f === null || f === undefined ? [] : [f.box.animate.become(to.box), f.bar.animate.become(to.bar)];
          });
          s.play(...moved.flat());
          s.play(m.LaggedStart(...slideDots.map((d) => m.GrowFromCenter(d)), { lagRatio: 0.1 }));
        },
      ),
      say`Any other change keyframes the path.`,
      show`the box bends into a new outline over several frames; in its lane, an amber path keyframe appears on each frame of the bend``35%`(
        (s) => {
          const bent = [6, 7].map((i) => {
            const f = frames[i];
            const to = contents(i, { dx: 0.32, bright: true, bend: i === 6 ? 0.08 : 0.18 });
            return f === null || f === undefined ? [] : [f.box.animate.become(to.box)];
          });
          s.play(...bent.flat());
          s.play(m.LaggedStart(...bendIcons.map((b) => m.FadeIn(b, { scale: 0.5 })), { lagRatio: 0.4 }));
        },
      ),

      paragraph`text is already glyph outlines, so the scene has no fonts and no text layers: a letter is a path and a fill colour.`(
        {
          sources: [RECORDER, TEXT],
        },
      ),
      say`Text is already letter outlines, so the scene has no fonts and no text layers. A letter is only a path and a fill colour.`,
      show`one letter lane opens: inside it are only a path of the letter's outline and a fill colour``25%`((s) => {
        const lane = bars[1] ?? panel;
        s.play(m.Create(laneMark));
        s.play(m.TransformFromCopy(lane, panel), m.Create(link));
        s.play(m.Create(glyph), m.FadeIn(pathName));
        s.play(m.FadeIn(swatch), m.FadeIn(fillName));
      }),
    ];
  },
});
