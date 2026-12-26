import { AulaChapter, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";

const ENGINE = "../../crates/aula-engine/src/lib.rs";
const MOBJECT = "../../crates/aula-mobject/src/mobject.rs";
const ANIM = "../../crates/aula-mobject/src/anim.rs";

export default AulaChapter({
  id: "a-picture-is-a-tree",
  heading: say`A picture is a tree`,
  metaphor: "the tree: the whole picture is at the top, and each thing in it is a leaf.",
  camera: "breathe",
  timeline: () => [
    paragraph`the engine turns instructions into pictures, and this video opens it.`({ sources: [ENGINE, MOBJECT] }),
    say`The engine of aula turns the instructions of a video into things that move.`,
    show`the engine fades in at the centre; its two gears turn, and the Sun, the Earth and the Moon on its orbit come up in its window``70%`,
    say`It is written in the programming language Rust.`,
    say`This video opens the engine, and follows one small picture through it.`,
    show`the picture comes out of the window to the right and becomes a panel, and the engine goes to the left and fades out``70%`,

    paragraph`the engine keeps a picture as a tree, and each thing is a leaf with its own outline and colours.`({
      sources: [MOBJECT],
    }),
    say`The engine keeps this picture as a tree.`,
    show`the Sun, the orbit, the Earth and the Moon each come out of the panel to the left and become a leaf; the lines of the tree then grow from the leaves up to the root``90%`,
    say`Each leaf is one thing, with its own shape and its own colours.`,
    show`the leaf of the Moon comes forward, large; its round outline draws itself in white, and then the colours of the Moon fill it``80%`,
    say`A branch holds the things that belong together.`,
    show`the leaf goes back to its place; the branch and its three lines, to the orbit, the Earth and the Moon, become white``60%`,

    paragraph`a change of a branch is a change of everything on it.`({ sources: [MOBJECT] }),
    say`When a branch moves, everything on it moves too.`,
    show`the branch comes forward, and in the panel the Earth, the Moon and the orbit move together to the right and back``90%`,
    say`The Sun is not on this branch, so it stays.`,
    show`the white of the branch goes back to violet, and the line and the leaf of the Sun become white; the Sun in the panel stays at its place``50%`,

    paragraph`the order of the leaves is the order of drawing.`({ sources: [MOBJECT, ANIM] }),
    say`The order of the leaves is the order of drawing, from the first to the last.`,
    show`the panel becomes empty; a white frame goes over the leaves from left to right, and at each leaf its thing comes out of it into the panel``100%`,
    say`The Moon comes last, so it covers a part of its orbit.`,
    show`the white frame stays at the leaf of the Moon, and the Moon in the panel grows and goes back to its size, over the line of the orbit``60%`,
  ],
});
