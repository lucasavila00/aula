// What aula does with one chapter file: how its words get their times, how its code becomes a scene, and how a page plays it. It follows From Request to Video, and it uses the same small video about the Moon and the same objects. Every claim about aula comes from a file of this repository.
//
// One chapter file goes through all the chapters. It says "The Moon goes around the Earth.", and its code moves the Moon on its orbit.
//
// The chapters, each with its idea and its central object:
// 1. A chapter is one file: words to say, and code that draws, in the order of time. The chapter file.
// 2. The words come first: aula reads the words and runs no move, so the script can be complete before a picture moves. The chapter file, with its code tiles dim.
// 3. Words become times: a sentence becomes sounds, the voice gives each sound its length, and each word then has a start time. The speech.
// 4. The picture waits for its words: a move starts at the first word of its sentence, takes its share, then the picture stays. A longer move makes the voice wait. The time of a move, under the speech.
// 5. Code asks, the engine draws: the code of the chapter asks the engine for a Moon and gets a tag for it. The engine keeps the Moon, moves it, and saves one scene. The engine.
// 6. Rules first, then eyes: aula checks its rules by itself. Then it draws a few pictures, and an agent looks at them. The contact sheet.
// 7. The page plays the scenes: the site has the player and the saved scenes, and none of the code of the video. The page speaks, and draws each scene to the voice. The laptop. The last paragraph is the recap.
//
// The objects (heights in units, largest to smallest). example-kit/chapter-video draws the first group:
// - The chapter file: a dark sheet with rows of teal words and amber tiles of code, one tile below its words. The tiles are dim while nothing runs them. 5 to 0.9.
// - The code panel: the real lines of the chapter, only in chapter 1. A small Moon goes around a small Earth beside it.
// - The reader: a white frame around the row that aula reads.
// - The sounds: one teal tile for each sound of the word "Moon". The tiles have one width before the voice speaks, and the length of the sound after it. The tiles of "The" stand before them for the sum: a white line under them adds up their lengths and stops at the start of "Moon".
// - The speech: the green bars of the voice, with a white tick at the start of each word. Widths 10 to 1.6.
// - The time of a move: an amber bar while the picture changes, then a thin grey line while it stays. A dashed green line is the silence of a voice that waits.
// - The engine: a violet machine with two gears and a window. The window is empty, or it has the Moon, or the Sun and the Earth with the Moon on its orbit. Widths 6 to 1.2.
// - The tag: a violet tag with an outline of the Moon. The code gets it for the Moon in the engine. 1.2 to 0.35.
// - The scene: a violet sheet with a finished picture and a time line, one for a chapter. 3.6 to 0.55.
// - The ruler: the rules that aula checks. It measures, and it does not look. The narration says what it is in chapter 6. Widths 2.5 to 0.9.
// - The contact sheet: six small pictures of the chapter in the order of time. In one state, the wrong half of one Moon is lit. Widths 9 to 1.4.
// - The site: a grey folder, empty or with scenes. Widths 4 to 1.2.
// - The sound file: a green sheet with bars, the sound that aula made before the page opens. Only in chapter 7.
// - The play button: the player on the laptop before it has a scene.
// From example-kit/request-video, with the meaning that they have there: the person, the agent (a robot), the magnifier (an agent checks), the mark (a tick or a cross), the panel, the Sun, the Earth and the Moon, the speaker, the laptop.
//
// Colours: teal is the words of the script and their sounds; amber is code and the time that it uses; green is sound; violet is the engine and what it makes; white is an actor, a mark or a start of a word; red, always with a cross, is a finding; grey is structure. The Sun, the Earth and the Moon have their own colours.
//
// The spoken numbers are exact: three sounds in the word Moon, one second between two sentences of a paragraph, half of a sentence for the move of the example, at most twenty-two words in a sentence, and one picture each half second.

// The picture of the objects that only this video has, in each state and at the smallest size of the plan. The objects
// that it shares with From Request to Video are in the asset-examples.ts of example-kit/request-video.
//
//   cd projects/en/from-chapter-module-to-video
//   pnpm aula draw /tmp/objects.png --project .. < asset-examples.ts
import { m } from "@beff/aula";
import {
  chapterFile,
  codePanel,
  contactSheet,
  engine,
  folder,
  longWords,
  moveTime,
  playButton,
  reader,
  ruler,
  scene,
  silence,
  soundFile,
  sounds,
  speech,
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

export default () => {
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
};
