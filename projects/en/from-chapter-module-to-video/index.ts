import { AulaVideo, say } from "@beff/aula";

export default AulaVideo({
  id: "from-chapter-module-to-video",
  music: { seed: "from-chapter-module-to-video" },
  title: say`From Chapter Module to Video`,
  storyboard: `What aula does with one chapter file: how its words get their times, how its code becomes a scene, and how a page plays it. It follows From Request to Video, and it uses the same small video about the Moon and the same objects. Every claim about aula comes from a file of this repository.

One chapter file goes through all the chapters. It says "The Moon goes around the Earth.", and its code moves the Moon on its orbit.

The chapters, each with its idea and its central object:
1. A chapter is one file: words to say, and code that draws, in the order of time. The chapter file.
2. The words come first: aula reads the words and runs no move, so the script can be complete before a picture moves. The chapter file, with its code tiles dim.
3. Words become times: a sentence becomes sounds, the voice gives each sound its length, and each word then has a start time. The speech.
4. The picture waits for its words: a move starts at the first word of its sentence, takes its share, then the picture stays. A longer move makes the voice wait. The time of a move, under the speech.
5. Code asks, the engine draws: the code of the chapter asks the engine for a Moon and gets a tag for it. The engine keeps the Moon, moves it, and saves one scene. The engine.
6. Rules first, then eyes: aula checks its rules by itself. Then it draws a few pictures, and an agent looks at them. The contact sheet.
7. The page plays the scenes: the site has the player and the saved scenes, and none of the code of the video. The page speaks, and draws each scene to the voice. The laptop. The last paragraph is the recap.

The objects (heights in units, largest to smallest). example-kit/chapter-video draws the first group:
- The chapter file: a dark sheet with rows of teal words and amber tiles of code, one tile below its words. The tiles are dim while nothing runs them. 5 to 0.9.
- The code panel: the real lines of the chapter, only in chapter 1. A small Moon goes around a small Earth beside it.
- The reader: a white frame around the row that aula reads.
- The sounds: one teal tile for each sound of the word "Moon". The tiles have one width before the voice speaks, and the length of the sound after it. The tiles of "The" stand before them for the sum: a white line under them adds up their lengths and stops at the start of "Moon".
- The speech: the green bars of the voice, with a white tick at the start of each word. Widths 10 to 1.6.
- The time of a move: an amber bar while the picture changes, then a thin grey line while it stays. A dashed green line is the silence of a voice that waits.
- The engine: a violet machine with two gears and a window. The window is empty, or it has the Moon, or the Sun and the Earth with the Moon on its orbit. Widths 6 to 1.2.
- The tag: a violet tag with an outline of the Moon. The code gets it for the Moon in the engine. 1.2 to 0.35.
- The scene: a violet sheet with a finished picture and a time line, one for a chapter. 3.6 to 0.55.
- The ruler: the rules that aula checks. It measures, and it does not look. The narration says what it is in chapter 6. Widths 2.5 to 0.9.
- The contact sheet: six small pictures of the chapter in the order of time. In one state, the wrong half of one Moon is lit. Widths 9 to 1.4.
- The site: a grey folder, empty or with scenes. Widths 4 to 1.2.
- The sound file: a green sheet with bars, the sound that aula made before the page opens. Only in chapter 7.
- The play button: the player on the laptop before it has a scene.
From example-kit/request-video, with the meaning that they have there: the person, the agent (a robot), the magnifier (an agent checks), the mark (a tick or a cross), the panel, the Sun, the Earth and the Moon, the speaker, the laptop.

Colours: teal is the words of the script and their sounds; amber is code and the time that it uses; green is sound; violet is the engine and what it makes; white is an actor, a mark or a start of a word; red, always with a cross, is a finding; grey is structure. The Sun, the Earth and the Moon have their own colours.

The spoken numbers are exact: three sounds in the word Moon, one second between two sentences of a paragraph, half of a sentence for the move of the example, at most twenty-two words in a sentence, and one picture each half second.`,
  thumbnail: () => import("./thumbnail.ts"),
  chapters: [
    () => import("./a-chapter-is-one-file.ts"),
    () => import("./the-words-come-first.ts"),
    () => import("./words-become-times.ts"),
    () => import("./the-picture-waits-for-its-words.ts"),
    () => import("./code-asks-the-engine-draws.ts"),
    () => import("./rules-first-then-eyes.ts"),
    () => import("./the-page-plays-the-scenes.ts"),
  ],
});
