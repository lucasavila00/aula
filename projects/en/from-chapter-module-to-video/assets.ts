// The objects of From Chapter Module to Video that From Request to Video does not have. The others come from
// `example-kit/request-video`. The `storyboard` of index.ts gives the meaning of each one, and asset-examples.ts draws
// all of them in one picture. Nothing here is added to a scene: a move does it.
import { m } from "@beff/aula";
import {
  code,
  goInto,
  GREY,
  INK,
  INSIDE,
  panel,
  SOUND,
  type Panel,
  voice,
  WORDS,
  words,
} from "example-kit/request-video";

import folderBackSvg from "./pictures/folder-back.svg";
import folderFrontSvg from "./pictures/folder-front.svg";
import gearSvg from "./pictures/gear.svg";
import rulerSvg from "./pictures/ruler.svg";
import sceneSheetSvg from "./pictures/scene-sheet.svg";
import sheetSvg from "./pictures/sheet.svg";
import soundSheetSvg from "./pictures/sound-sheet.svg";
import tagSvg from "./pictures/tag.svg";

/** The sentence of the example, and its speech by the English voice of aula, measured: its length in seconds, the start
 * of each word as a share of it, and the sounds of "The" and of "Moon" with their lengths in frames of 12.5 ms. The
 * frames of "The" are the time from the start of the sentence to the start of "Moon". */
export const EXAMPLE = {
  text: "The Moon goes around the Earth.",
  seconds: 1.69,
  starts: [0, 0.089, 0.274, 0.481, 0.682, 0.8],
  the: { signs: ["ð", "ə"], frames: [3, 9] },
  moon: { signs: ["m", "uː", "n"], frames: [5, 12, 7] },
} as const;

/** The start of each word of the sentence after the example, which has no words on the screen. */
export const NEXT_STARTS = [0, 0.11, 0.3, 0.52, 0.66, 0.83];

/** Amber: code, and the time that it uses. */
export const CODE = "#EBB24C";
/** Violet: the engine, and what it makes. */
export const ENGINE = "#A58CF0";

const bar = (width: number, thickness: number, color: string): m.Mobject =>
  m
    .RoundedRectangle({ width, height: thickness, cornerRadius: Math.min(width, thickness) / 2 })
    .setStroke({ width: 0 })
    .setFill(color, { opacity: 1 });

/** The chapter: one file. Each `say` is a row of words, and the `show` below it is a tile of code. The tiles are dim
 * when nothing runs them (not `runs`). */
export function chapterFile(
  height: number,
  runs = true,
): m.Mobject & { sheet: m.Mobject; says: m.Mobject[]; shows: m.Mobject[] } {
  const sheet = m.Image(sheetSvg, { height });
  const left = -height * 0.29;
  const y = (row: number): number => height * (0.23 - row * 0.118);
  const says = [0, 2, 4].map((row) => {
    const line = words(height * 0.5, height * 0.034);
    return line.moveTo([left + line.width / 2, y(row)]);
  });
  const shows = [1, 3, 5].map((row) => {
    const tile = code(height * 0.095).setOpacity(runs ? 1 : 0.25);
    return tile.moveTo([left + tile.width / 2, y(row)]);
  });
  return Object.assign(m.VGroup(sheet, ...says, ...shows), { sheet, says, shows });
}

/** Words that are too many for one sentence: the dashes of two sentences in one row. */
export const longWords = (width: number, thickness: number): m.Mobject =>
  m.VGroup(words(width * 0.485, thickness), words(width * 0.485, thickness)).arrange(m.RIGHT, { buff: width * 0.03 });

/** The lines of a real chapter, in a dark panel. */
export const codePanel = (codeString: string, fontSize = 28): m.CodeMobject =>
  m.Code({
    codeString,
    language: "typescript",
    background: "rectangle",
    addLineNumbers: false,
    paragraphConfig: { fontSize },
  });

/** The place in the file where aula reads. */
export const reader = (width: number, height: number): m.Mobject =>
  m.RoundedRectangle({ width, height, cornerRadius: 0.1 }).setStroke(INK, { width: 4 });

/** The sounds of one word, one tile for each. `lengths` is the width of each tile: all equal before the voice speaks,
 * and the time of each sound after it. */
export function sounds(signs: readonly string[], lengths: readonly number[], height = 0.7): m.Mobject {
  return m
    .VGroup(
      ...signs.map((sign, i) => {
        const tile = m
          .RoundedRectangle({ width: lengths[i] ?? height, height, cornerRadius: 0.1 })
          .setStroke(WORDS, { width: 3 })
          .setFill(INSIDE, { opacity: 1 });
        return m.VGroup(tile, m.Text(sign, { fontSize: 34, color: WORDS }).moveTo(tile.getCenter()));
      }),
    )
    .arrange(m.RIGHT, { buff: 0.08 });
}

/** The speech of one sentence, with a white tick at the start of each word. `starts` are shares of the width. */
export function speech(
  width: number,
  height: number,
  starts: readonly number[],
): m.Mobject & { voice: m.Mobject; ticks: m.Mobject[] } {
  const sound = voice(width, height, true);
  const ticks = starts.map((share) => {
    const x = -width / 2 + share * width;
    return m.Line([x, -height * 0.62], [x, -height * 0.62 - 0.24]).setStroke(INK, { width: 5 });
  });
  return Object.assign(m.VGroup(sound, ...ticks), { voice: sound, ticks });
}

/** The time of a move: an amber bar while the picture changes, and a thin grey line while it stays. */
export function moveTime(moves: number, stays: number): m.Mobject & { moves: m.Mobject; stays: m.Mobject } {
  const change = bar(moves, 0.2, CODE).moveTo([moves / 2, 0]);
  const rest = m.Line([moves, 0], [moves + stays, 0]).setStroke(GREY, { width: 5 });
  return Object.assign(m.VGroup(change, rest).center(), { moves: change, stays: rest });
}

/** The engine: a violet machine with two gears and a window. What it holds is in the window. */
export function engine(width: number): m.Mobject & { window: m.Mobject; gears: m.Mobject[] } {
  const height = width * 0.62;
  const body = m
    .RoundedRectangle({ width, height, cornerRadius: width * 0.07 })
    .setStroke(ENGINE, { width: 6 })
    .setFill("#241F3A", { opacity: 1 });
  const window = m
    .RoundedRectangle({ width: width * 0.56, height: height * 0.8, cornerRadius: width * 0.04 })
    .setStroke({ width: 0 })
    .setFill("#11141B", { opacity: 1 })
    .moveTo([width * 0.16, 0]);
  // The teeth of one gear are in the gaps of the other.
  const gears = [
    m.Image(gearSvg, { height: height * 0.46 }).moveTo([-width * 0.3, height * 0.18]),
    m
      .Image(gearSvg, { height: height * 0.36 })
      .rotate(m.PI / 8)
      .moveTo([-width * 0.33, -height * 0.22]),
  ];
  return Object.assign(m.VGroup(body, window, ...gears), { window, gears });
}

/** The tag that the code gets for the Moon in the engine: it has an outline of that Moon. */
export const tag = (height: number): m.Mobject => m.Image(tagSvg, { height });

/** The scene: one for a chapter, with how its picture looks and moves. `angle` is the place of the Moon. */
export function scene(height: number, angle = 0.9): m.Mobject & { sheet: m.Mobject; screen: Panel; time: m.Mobject } {
  const sheet = m.Image(sceneSheetSvg, { height });
  const screen = panel(height * 0.56, "finished", angle).moveTo([0, -height * 0.03]);
  const time = m
    .VGroup(
      m.Line([-height * 0.26, 0], [height * 0.26, 0]).setStroke(ENGINE, { width: 4 }),
      ...[-0.26, -0.09, 0.15].map((x) => m.Dot([x * height, 0], { radius: height * 0.028, color: ENGINE })),
    )
    .moveTo([0, -height * 0.31]);
  return Object.assign(m.VGroup(sheet, screen, time), { sheet, screen, time });
}

/** Sound that aula made before the page opens: a green file with the bars of the voice. */
export const soundFile = (height: number): m.Mobject =>
  m.VGroup(m.Image(soundSheetSvg, { height }), voice(height * 0.52, height * 0.3, true).moveTo([0, -height * 0.08]));

/** The player on a screen, before a scene is there: a play button. */
export const playButton = (height: number): m.Mobject =>
  m.VGroup(
    m
      .Circle({ radius: height / 2 })
      .setStroke(GREY, { width: 5 })
      .setFill(INSIDE, { opacity: 1 }),
    m
      .Polygon([-height * 0.14, height * 0.22], [-height * 0.14, -height * 0.22], [height * 0.24, 0])
      .setStroke({ width: 0 })
      .setFill(INK, { opacity: 1 }),
  );

/** The automatic check of aula: it measures, and it does not look at a picture. */
export const ruler = (width: number): m.Mobject => m.Image(rulerSvg, { width });

/** A sheet of small pictures of the chapter, in the order of time: the Moon goes on in each one. `wrong` lights the
 * wrong half of the Moon in the fifth picture: the rules of aula cannot find that, and an agent that looks can. */
export function contactSheet(width: number, wrong = false): m.Mobject & { back: m.Mobject; pictures: Panel[] } {
  const pictures = Array.from({ length: 6 }, (_, i) => panel(width * 0.29, "finished", 0.9 + i * 0.5));
  const grid = m.VGroup(...pictures).arrangeInGrid({ rows: 2, cols: 3, buff: width * 0.03 });
  if (wrong) pictures[4]?.moon.rotate(m.PI);
  const back = m
    .RoundedRectangle({ width, height: width * 0.44, cornerRadius: width * 0.02 })
    .setStroke(INK, { width: 3 })
    .setFill("#11141B", { opacity: 1 });
  return Object.assign(m.VGroup(back, grid), { back, pictures });
}

/** The site: a folder. `contents` look out of it, between its back and its front. */
export function folder(width: number, ...contents: m.Mobject[]): m.Mobject & { back: m.Mobject; front: m.Mobject } {
  const back = m.Image(folderBackSvg, { width });
  const front = m.Image(folderFrontSvg, { width }).moveTo([0, -width * 0.135]);
  const inside = m.VGroup(...contents).arrange(m.RIGHT, { buff: width * 0.06 });
  const group = m.VGroup(back, ...(contents.length > 0 ? [inside.moveTo([0, width * 0.2])] : []), front);
  return Object.assign(group, { back, front });
}

/** A row or a tile of a file comes forward: it grows from its left end, so the left ends stay in one line. */
export const forward = (part: m.Mobject, scale = 1.15): m.Animation =>
  part.animate.scale(scale, { aboutPoint: [part.left(), part.getCenter()[1]] });

/** `object` goes over the edge of `target` bright, to `inside`, and only then into it. */
export const enter = (object: m.Mobject, inside: m.Point, target: m.Mobject | m.Point, runTime = 0.9): m.Animation =>
  m.Succession(object.animate({ runTime: runTime * 0.65 }).moveTo(inside), goInto(object, target, runTime * 0.35));

/** The gears of `machine` turn, one against the other. */
export const turn = (machine: { gears: m.Mobject[] }, runTime = 1): m.Animation =>
  m.AnimationGroup(...machine.gears.map((gear, i) => m.Rotate(gear, (i === 0 ? 1 : -1) * m.PI * 0.75, { runTime })));

/** Two parts of the speech of a chapter with silence between them, for a move that is longer than its words. */
export const silence = (width: number): m.Mobject =>
  m.DashedLine([-width / 2, 0], [width / 2, 0], { dashLength: 0.1 }).setStroke(SOUND, { width: 3 });
