// The picture of the objects that only this video has, in each state and at the smallest size of the plan. The objects
// that it shares with From Request to Video are in the asset-examples.ts of example-kit/request-video. The comment of an
// import says what the object means, and its largest and smallest height in units.
//
// Teal is the words of the script and their sounds. Amber is code and the time that it uses. Green is sound. Violet is the
// engine and what it makes. White is an actor, a mark or a start of a word. Red, always with a cross, is a finding. Grey is
// structure. The Sun, the Earth and the Moon have their own colours.
//
//   cd projects/en/from-chapter-module-to-video
//   pnpm aula draw /tmp/objects.png --project .. < asset-examples.ts
import { AulaDrawing, m } from "@beff/aula";
import {
  // A dark sheet with rows of teal words and amber tiles of code, one tile below its words. The tiles are dim while
  // nothing runs them. 5 to 0.9.
  chapterFile,
  // The real lines of the chapter, only in chapter 1. A small Moon goes around a small Earth beside it.
  codePanel,
  // Six small pictures of the chapter in the order of time. In one state, the wrong half of one Moon is lit. Widths 9 to
  // 1.4.
  contactSheet,
  // A violet machine with two gears and a window. The window is empty, or it has the Moon, or the Sun and the Earth with
  // the Moon on its orbit. Widths 6 to 1.2.
  engine,
  // The site: a grey folder, empty or with scenes. Widths 4 to 1.2.
  folder,
  // Two groups of teal dashes: a sentence that is too long, and becomes two sentences.
  longWords,
  // An amber bar while the picture changes, then a thin grey line while it stays.
  moveTime,
  // The player on the laptop before it has a scene.
  playButton,
  // A white frame around the row that aula reads.
  reader,
  // The rules that aula checks. It measures, and it does not look. Widths 2.5 to 0.9.
  ruler,
  // A violet sheet with a finished picture and a time line, one for a chapter. 3.6 to 0.55.
  scene,
  // A dashed green line: a voice that waits.
  silence,
  // A green sheet with bars: the sound that aula made before the page opens. Only in chapter 7.
  soundFile,
  // One teal tile for each sound of the word "Moon". The tiles have one width before the voice speaks, and the length of
  // the sound after it. The tiles of "The" stand before them for the sum: a white line under them adds up their lengths and
  // stops at the start of "Moon".
  sounds,
  // The green bars of the voice, with a white tick at the start of each word. Widths 10 to 1.6.
  speech,
  // A violet tag with an outline of the Moon. The code gets it for the Moon in the engine. 1.2 to 0.35.
  tag,
} from "example-kit/chapter-video";
import { moon, panel } from "example-kit/request-video";

import { EXAMPLE } from "./example.ts";

const row = (y: number, ...items: m.Mobject[]) =>
  m
    .VGroup(...items)
    .arrange(m.RIGHT, { buff: 0.4 })
    .moveTo([0, y]);

const CODE = `say\`The Moon goes around the Earth.\`,
show\`the Moon moves\`\`50%\`((s) => {
  s.play(
    m.MoveAlongPath(moon, orbit),
  );
}),`;

const MOON = EXAMPLE.moon.signs;
const STARTS = EXAMPLE.starts;

export default AulaDrawing(() => {
  const holds = engine(2.2);
  const kept = m.VGroup(holds, moon(0.7).moveTo(holds.window.getCenter()));
  return m.VGroup(
    row(2.95, chapterFile(1.8), chapterFile(1.8, false), engine(2.2), kept, scene(1.8), tag(0.7), ruler(1.6)),
    row(
      0.9,
      codePanel(CODE, 13),
      sounds(MOON, [0.7, 0.7, 0.7]),
      sounds(
        MOON,
        EXAMPLE.moon.frames.map((n) => n * 0.1),
      ),
      longWords(2, 0.1),
    ),
    row(-0.45, moveTime(1, 1.2), moveTime(1.8, 0.01), silence(1), reader(1.4, 0.4), speech(2.4, 0.6, STARTS)),
    row(
      -1.95,
      contactSheet(2.6),
      contactSheet(3.4, true),
      folder(1.8),
      folder(1.8, scene(0.62), scene(0.62), scene(0.62)),
      soundFile(1.3),
      playButton(0.9),
    ),
    row(
      -3.4,
      chapterFile(0.9),
      engine(1.2),
      scene(0.9),
      tag(0.35),
      ruler(0.9),
      contactSheet(1.4),
      folder(1.2, scene(0.55), scene(0.55)),
      speech(1.6, 0.4, STARTS),
      panel(1.4),
    ),
  );
});
