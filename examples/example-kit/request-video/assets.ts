// The objects that come back in From Request to Video. The `storyboard` of each video's index.ts gives the meaning of
// each one, and asset-examples.ts draws all of them in one picture. Nothing here is added to a scene: a move does it.
import { type Asset, m } from "@beff/aula";

import clipboardSvg from "./pictures/clipboard.svg";
import codeSvg from "./pictures/code.svg";
import crossSvg from "./pictures/cross.svg";
import earthSketchSvg from "./pictures/earth-sketch.svg";
import earthSvg from "./pictures/earth.svg";
import magnifierSvg from "./pictures/magnifier.svg";
import moonSketchSvg from "./pictures/moon-sketch.svg";
import moonSvg from "./pictures/moon.svg";
import pageSvg from "./pictures/page.svg";
import personSvg from "./pictures/person.svg";
import robotSvg from "./pictures/robot.svg";
import speakerSvg from "./pictures/speaker.svg";
import sunOrangeSvg from "./pictures/sun-orange.svg";
import sunSketchSvg from "./pictures/sun-sketch.svg";
import sunSvg from "./pictures/sun.svg";
import tickSvg from "./pictures/tick.svg";

/** White: the actors, the marks and the drawn lines. */
export const INK = "#EEEAE2";
/** Grey: structure. */
export const GREY = "#808C98";
/** Teal: the words of the script. */
export const WORDS = "#52B69C";
/** Green: sound. */
export const SOUND = "#A8DB7D";
/** The dark inside of a screen, a panel and a bubble. */
export const INSIDE = "#1C2430";

const icon =
  (file: Asset) =>
  (height: number): m.Mobject =>
    m.Image(file, { height });

export const person = icon(personSvg);
/** The agent. The reviewer is a second one. */
export const robot = icon(robotSvg);
/** The check: an agent moves it over the thing that it checks. */
export const magnifier = icon(magnifierSvg);
/** A source. */
export const page = icon(pageSvg);
/** The code of a picture. */
export const code = icon(codeSvg);
export const speaker = icon(speakerSvg);
/** The mark of a check: passed, or a finding. */
export const mark = (passed: boolean, height = 0.5): m.Mobject => m.Image(passed ? tickSvg : crossSvg, { height });

/** A thing of the example video: a pencil sketch, or the finished object. */
export type Look = "sketch" | "finished";
const SUNS = { sketch: sunSketchSvg, finished: sunSvg, orange: sunOrangeSvg };
/** The Sun. `orange` is the change that the person asks for. */
export const sun = (height: number, look: Look | "orange" = "finished"): m.Mobject => m.Image(SUNS[look], { height });
export const earth = (height: number, look: Look = "finished"): m.Mobject =>
  m.Image(look === "sketch" ? earthSketchSvg : earthSvg, { height });
/** The Moon. The Sun is at its left, so its left half is lit. `wrong` lights the other half. */
export const moon = (height: number, look: Look | "wrong" = "finished"): m.Mobject => {
  const picture = m.Image(look === "sketch" ? moonSketchSvg : moonSvg, { height });
  return look === "wrong" ? picture.rotate(m.PI) : picture;
};

/** A speech bubble with `content` in it: what a person or an agent asks. Its tail is at the lower `side`. */
export function bubble(content: m.Mobject, side: "left" | "right" = "left"): m.Mobject {
  const width = content.width + 0.7;
  const height = content.height + 0.5;
  const s = side === "left" ? -1 : 1;
  const radius = Math.min(width, height) * 0.28;
  const box = m.RoundedRectangle({ width, height, cornerRadius: radius });
  const x = (s * width) / 2;
  const root: [m.Point, m.Point] = [
    [x - s * (radius + 0.45), -height / 2 + 0.1],
    [x - s * radius, -height / 2 + 0.1],
  ];
  // The two shapes of a union turn the same way round.
  const tail = m.Polygon(...(s > 0 ? root.toReversed() : root), [x - s * radius * 0.5, -height / 2 - 0.4]);
  const shape = m.Union(box, tail).setStroke(INK, { width: 4 }).setFill(INSIDE, { opacity: 1 });
  return m.VGroup(shape, content.moveTo([0, 0]));
}

/** Words of the script, too small to read: teal dashes in a row. */
export function words(width: number, thickness = 0.1): m.Mobject {
  const parts = [0.2, 0.3, 0.14, 0.24];
  const gap = (width * (1 - parts.reduce((a, b) => a + b))) / (parts.length - 1);
  return m
    .VGroup(
      ...parts.map((part) =>
        m
          .RoundedRectangle({ width: part * width, height: thickness, cornerRadius: thickness / 2 })
          .setStroke({ width: 0 })
          .setFill(WORDS, { opacity: 1 }),
      ),
    )
    .arrange(m.RIGHT, { buff: gap });
}

/** One real sentence of the script. */
export const sentence = (text: string, fontSize = 40): m.Mobject => m.Text(text, { fontSize, color: WORDS });

/** The parts of a panel. */
export type Panel = m.Mobject & {
  frame: m.Mobject;
  sun: m.Mobject;
  earth: m.Mobject;
  moon: m.Mobject;
  orbit: m.Mobject;
  /** The four parts of the picture, with no frame. */
  picture: m.Mobject;
};

/** One picture of the example video, `width` wide: the Moon goes around the Earth, and the Sun is at the left.
 * `angle` is the place of the Moon on its orbit. The empty frame is `panel(3).frame`. */
export function panel(width: number, look: Look = "finished", angle = 0.9): Panel {
  const height = (width * 9) / 16;
  const frame = m
    .RoundedRectangle({ width, height, cornerRadius: width * 0.03 })
    .setStroke(GREY, { width: 4 })
    .setFill(INSIDE, { opacity: 1 });
  const centre: m.Point = [width * 0.16, 0];
  const radius = width * 0.2;
  const orbit = m
    .Circle({ radius })
    .moveTo(centre)
    .setStroke(look === "sketch" ? INK : GREY, { width: 2.5 });
  const theSun = sun(width * 0.23, look).moveTo([-width * 0.32, 0]);
  const theEarth = earth(width * 0.17, look).moveTo(centre);
  const theMoon = moon(width * 0.13, look).moveTo([
    centre[0] + radius * Math.cos(angle),
    centre[1] + radius * Math.sin(angle),
  ]);
  const picture = m.VGroup(orbit, theSun, theEarth, theMoon);
  return Object.assign(m.VGroup(frame, picture), {
    frame,
    sun: theSun,
    earth: theEarth,
    moon: theMoon,
    orbit,
    picture,
  });
}

/** The Moon of a panel goes `turn` radians around the Earth, from the angle `start`. It does not rotate, so its lit
 * half stays at the side of the Sun. */
export function goAround(
  shown: Pick<Panel, "moon" | "orbit">,
  start: number,
  turn: number,
  opts: { runTime?: number; rateFunc?: (t: number) => number } = {},
): m.Animation {
  const path = m.Arc({
    radius: shown.orbit.width / 2,
    startAngle: start,
    angle: turn,
    arcCenter: shown.orbit.getCenter(),
  });
  return m.MoveAlongPath(shown.moon, path, opts);
}

/** `object` comes out of `source` and goes to its own place. */
export const comeOut = (object: m.Mobject, source: m.Mobject | m.Point, runTime = 1): m.Animation =>
  m.FadeIn(object, { targetPosition: source, scale: 0.3, runTime });

/** `object` goes into `target`, and is gone. */
export const goInto = (object: m.Mobject, target: m.Mobject | m.Point, runTime = 1): m.Animation =>
  m.FadeOut(object, { targetPosition: target, scale: 0.3, runTime });

/** `animation` starts `seconds` after the start of its group. */
export const after = (seconds: number, animation: m.Animation): m.Animation =>
  seconds === 0 ? animation : m.Succession(m.Wait(seconds), animation);

/** A laptop whose screen shows a panel: the place where the person watches. `width` is the width of the panel. */
export function laptop(width: number): m.Mobject & { screen: Panel; body: m.Mobject } {
  const screen = panel(width);
  const height = (width * 9) / 16;
  const lid = m
    .RoundedRectangle({ width: width * 1.08, height: height + width * 0.08, cornerRadius: width * 0.045 })
    .setStroke({ width: 0 })
    .setFill("#A9B4C2", { opacity: 1 });
  const y = -height / 2 - width * 0.04;
  const base = m
    .Polygon(
      [-width * 0.54, y],
      [width * 0.54, y],
      [width * 0.66, y - width * 0.075],
      [-width * 0.66, y - width * 0.075],
    )
    .setStroke(INK, { width: 3 })
    .setFill(INK, { opacity: 1 });
  const body = m.VGroup(lid, base);
  return Object.assign(m.VGroup(body, screen), { screen, body });
}

/** The plan: a clipboard with the three things of the example video as sketches. */
export function plan(height: number): m.Mobject & { board: m.Mobject; things: m.Mobject[] } {
  const board = m.Image(clipboardSvg, { height });
  const things = [
    sun(height * 0.27, "sketch").moveTo([0, height * 0.16]),
    earth(height * 0.2, "sketch").moveTo([0, -height * 0.1]),
    moon(height * 0.17, "sketch").moveTo([0, -height * 0.33]),
  ];
  return Object.assign(m.VGroup(board, ...things), { board, things });
}

/** The three things of the example video, drawn and finished. */
export function things(height: number): m.Mobject & { sun: m.Mobject } {
  const theSun = sun(height * 0.6).moveTo([-height * 0.3, height * 0.2]);
  const group = m.VGroup(
    theSun,
    earth(height * 0.5).moveTo([height * 0.3, height * 0.22]),
    moon(height * 0.4).moveTo([height * 0.02, -height * 0.3]),
  );
  return Object.assign(group, { sun: theSun });
}

/** One piece of the storyboard: the sketch of a picture, with its words under it. */
export function storyboard(width: number): m.Mobject & { sketch: Panel; words: m.Mobject } {
  const sketch = panel(width, "sketch");
  const line = words(width * 0.8, Math.max(0.09, width * 0.04)).nextTo(sketch, m.DOWN, { buff: width * 0.09 });
  return Object.assign(m.VGroup(sketch, line), { sketch, words: line });
}

const LEVELS = [0.35, 0.7, 1, 0.55, 0.85, 0.4, 0.65, 0.95, 0.5, 0.75, 0.3, 0.6, 0.9, 0.45, 0.8, 0.35];

/** A voice, `width` wide. `heard` is the sound: solid bars. Not `heard` is the time that aula predicts: a flat line of
 * the same length, with an end at each side and no bars. */
export function voice(width: number, height: number, heard: boolean): m.Mobject {
  if (!heard)
    return m
      .VGroup(
        m.Line([-width / 2, 0], [width / 2, 0]),
        m.Line([-width / 2, -height * 0.25], [-width / 2, height * 0.25]),
        m.Line([width / 2, -height * 0.25], [width / 2, height * 0.25]),
      )
      .setStroke(SOUND, { width: 4 });
  const count = Math.round(width / 0.16);
  const pitch = width / count;
  return m.VGroup(
    ...Array.from({ length: count }, (_, i) =>
      m
        .RoundedRectangle({
          width: pitch * 0.55,
          height: height * (LEVELS[i % LEVELS.length] ?? 1),
          cornerRadius: pitch * 0.27,
        })
        .setStroke({ width: 0 })
        .setFill(SOUND, { opacity: 1 })
        .moveTo([-width / 2 + pitch * (i + 0.5), 0]),
    ),
  );
}

/** The time: a white line that a move takes over a voice from left to right. */
export const time = (height: number): m.Mobject =>
  m.Line([0, -height / 2], [0, height / 2]).setStroke(INK, { width: 5 });

/** The names of the five steps on the screen, in order: the sources, the plan, the objects, the script, the animation. */
export type StepNames = readonly [string, string, string, string, string];

/** The five steps in a row, joined by arrows, each with its result and its name. `drawnSun` is the Sun of the third
 * step, and `screen` is the picture of the fifth step. */
export function steps(stepNames: StepNames): m.Mobject & {
  items: m.Mobject[];
  names: m.Mobject[];
  arrows: m.Mobject[];
  drawnSun: m.Mobject;
  screen: Panel;
} {
  const drawn = things(1.5);
  const screen = panel(1.9);
  const items = [page(1.5), plan(1.6), drawn, storyboard(1.9), screen];
  const x = [-5.7, -3.2, -0.5, 2.3, 5.3];
  items.forEach((item, i) => item.moveTo([x[i] ?? 0, 0]));
  const names = stepNames.map((name, i) =>
    m.Text(name, { fontSize: 30, color: INK }).nextTo([x[i] ?? 0, -0.95], m.DOWN, { buff: 0.1 }),
  );
  const arrows = items.slice(1).map((item, i) => {
    const from = (items[i]?.right() ?? 0) + 0.12;
    return m.Arrow([from, 0], [item.left() - 0.12, 0], { buff: 0, tipLength: 0.18, strokeWidth: 4 }).setColor(GREY);
  });
  return Object.assign(m.VGroup(...items, ...names, ...arrows), { items, names, arrows, drawnSun: drawn.sun, screen });
}
