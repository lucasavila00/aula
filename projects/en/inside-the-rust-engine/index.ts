import { AulaVideo, say } from "@beff/aula";

export default AulaVideo({
  id: "inside-the-rust-engine",
  music: { seed: "inside-the-rust-engine" },
  title: say`Inside the Rust Engine`,
  storyboard: `What is inside the engine of aula: how it keeps a picture, how it makes a movement, how it measures and counts time, what it saves, and who draws the result. It follows From Chapter Module to Video, where the engine is a machine with a window. This video opens that machine. It uses the same small picture of the Sun, the Earth and the Moon, and the same objects. Every claim about aula comes from a file of this repository, and one from the plan in issue 3283.

One picture goes through all the chapters: the Moon goes around the Earth, and the Sun is at the left.

The chapters, each with its idea and its central object:
1. A picture is a tree: each thing is a leaf, and a branch moves everything on it. The tree.
2. Only the start and the end: the engine makes each picture between two ends, point by point, on a curve. The outline of the Moon.
3. A run with no voice: the code runs as a test with no time, and the engine measures the picture after each jump. The measured names.
4. Time in whole pictures: a word goes to the nearest frame, and a movement gets whole frames. The row of frames.
5. One description of a movement: the scene keeps the thing, its path and its curve, and not a picture for each frame. The card.
6. The engine is in a closed box: one door, and a list of what goes through it. The wall.
7. Two painters, one scene: the aula program and the browser draw the same scene as pixels. The brush. The last paragraph is the recap.

The objects (heights or widths in units, largest to smallest). assets.ts of this video draws the first group:
- The tree: violet lines from the root, at the top, to four leaves. The leaves are tiles with the Sun, the orbit, the Earth and the Moon, in the order of drawing. One branch holds the last three. The part that the words are about is white. Leaves 1.1 to 0.4.
- The outline: the line of the round Moon or of the crescent, white, with amber points or without them. Height 2.6 to 1.5.
- The curve: how far a movement is, in amber on grey axes. The time goes to the right. Widths 4 to 0.35.
- The names: the words Earth and Moon in the picture, each as one icon. Height 0.55.
- The measured box: a thin white line around a name. A finding is a red line with gaps, and a cross.
- The frames: small panels in a row, in the order of time. Widths 13 to 7.
- The card: one movement in a scene. It has the Moon, an arrow for its path, and its curve. For a movement that repeats, the arrow is a ring. For a movement with no description, the card is larger and has sixty Moons. Widths 5 to 1.6.
- The closed box: a thick grey wall around the engine with one door at the right. The list at the door is a white sheet with a code tile and a scene. Widths 7 to 2.7.
- The brush: a painter. Heights 1.8 to 0.6.
- The pixels: the picture as rows of small squares of colour. Widths 6 to 1.6.
From example-kit/chapter-video, with the meaning that they have in From Chapter Module to Video: the engine, the chapter file, the scene sheet, the ruler, the bars of the voice with the marks of the words, the amber bar of a movement.
From example-kit/request-video: the panel, the Sun, the Earth and the Moon, the person, the agent (a robot), the mark (a tick or a cross), the code tile, the time (a white line), the laptop.

Colours: violet is the engine and what it makes; amber is code, and how far or how long a movement goes; green is sound; teal is the words of the script in the chapter file; white is an actor, a mark, a name, or the part that the words are about; red, always with a cross, is a finding or an error; grey is structure; blue is only the handle of a brush. The Sun, the Earth and the Moon have their own colours.

The spoken numbers are exact: sixty frames and twenty-four thousand steps of the voice in each second. The word in chapter 4 is "goes" of "The Moon goes around the Earth.", which starts at frame 27.75 of its sentence.`,
  thumbnail: () => import("./thumbnail.ts"),
  chapters: [
    () => import("./a-picture-is-a-tree.ts"),
    () => import("./only-the-start-and-the-end.ts"),
    () => import("./a-run-with-no-voice.ts"),
    () => import("./time-in-whole-pictures.ts"),
    () => import("./one-description-of-a-movement.ts"),
    () => import("./the-engine-is-in-a-closed-box.ts"),
    () => import("./two-painters-one-scene.ts"),
  ],
});
