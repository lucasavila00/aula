import { AulaChapter, m, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";
import { engine, ENGINE, enter, reader, turn } from "example-kit/chapter-video";
import { code, comeOut, goAround, INK, panel } from "example-kit/request-video";

import { tree } from "./assets.ts";

const CRATE = "../../crates/aula-engine/src/lib.rs";
const MOBJECT = "../../crates/aula-mobject/src/mobject.rs";
const ANIM = "../../crates/aula-mobject/src/anim.rs";

export default AulaChapter({
  id: "a-picture-is-a-tree",
  heading: say`A picture is a tree`,
  metaphor: "the tree: the whole picture is at the top, and each thing in it is a leaf.",
  ambientMotion: "breathe",
  timeline: () => {
    const machine = engine(6.4).moveTo([0, 0.6]);
    const gearsAt = machine.gears[0]?.getCenter() ?? m.ORIGIN;
    const start = 2.2;
    // The picture comes out of the window and becomes a panel. Then the panel goes to the right, to make room for the tree.
    const shown = panel(5, "finished", start).moveTo([0, 0.6]);
    shown.frame.setZIndex(-1);
    const { picture } = shown;
    const home = picture.getCenter();
    const small = 0.66;
    picture.scale(small).moveTo(machine.window.getCenter());
    const order = code(0.8).moveTo([-5.6, 1.3]);
    const things = [shown.sun, shown.orbit, shown.earth, shown.moon];

    const kept = tree(1.1).moveTo([-3.7, 0.75]);
    kept.branch.setZIndex(1);
    kept.root.setZIndex(1);
    const { sun, orbit, earth, moon } = kept.leaves;
    const leaves = [sun, orbit, earth, moon];
    const [toSun, toBranch, ...ofBranch] = kept.lines;
    const moonAt = moon.getCenter();
    const forward = 1.35;
    // Between the tree and the panel.
    const middle: m.Point = [0.24, 0.6];
    const large = moon.copy().setZIndex(3);
    const ring = m
      .Circle({ radius: (1.1 * 0.56 * forward) / 2 })
      .moveTo(middle)
      .setStroke(INK, { width: 6 })
      .setZIndex(4);
    const moonPicture = large.submobjects[1] ?? large;
    const branch = m.VGroup(...ofBranch, kept.branch, orbit, earth, moon);
    const thing = m.VGroup(shown.orbit, shown.earth, shown.moon);
    const step = 0.45;
    const longer = m
      .Line([kept.branch.getCenter()[0] + step, kept.branch.getCenter()[1]], kept.root.getCenter())
      .setStroke(ENGINE, { width: 4 });
    const eye = reader(1.3, 1.3);

    return [
      paragraph`the engine turns instructions into pictures, and this video opens it.`({ sources: [CRATE, MOBJECT] }),
      say`The engine of aula is written in Rust, and turns instructions into things that move.`,
      show`the engine fades in at the centre; a code tile comes in from the left and goes into it, its two gears turn, the Sun, the Earth and the Moon on its orbit come up in its window, and the Moon moves along the orbit``90%`(
        (s) => {
          s.play(m.FadeIn(machine), m.FadeIn(order), { runTime: 0.7 });
          s.play(enter(order, [-2.55, 1.3], gearsAt));
          s.play(turn(machine), m.LaggedStart(...things.map((one) => m.FadeIn(one)), { lagRatio: 0.3 }), {
            runTime: 1.2,
          });
          s.play(goAround(shown, start, m.TAU), { runTime: 1.6 });
        },
      ),
      say`This video opens the engine, and follows one small picture through it.`,
      show`the engine goes to the left and fades out; its picture stays at the centre, grows, and becomes a panel``60%`(
        (s) => {
          s.play(
            picture.animate.scale(1 / small).moveTo(home),
            comeOut(shown.frame, machine.window),
            m.FadeOut(machine, { shift: [-3, 0] }),
            { runTime: 1.2 },
          );
        },
      ),

      paragraph`the engine keeps a picture as a tree, and each thing is a leaf with its own outline and colours.`({
        sources: [MOBJECT],
      }),
      say`The engine keeps this picture as a tree.`,
      show`the panel goes to the right; the Sun, the orbit, the Earth and the Moon each come out of it to the left and become a leaf; the lines of the tree then grow from the leaves up to the root``100%`(
        (s) => {
          s.play(shown.animate.shift([3.9, 0]), { runTime: 0.7 });
          s.play(m.LaggedStart(...leaves.map((leaf, i) => comeOut(leaf, things[i] ?? shown)), { lagRatio: 0.35 }), {
            runTime: 1.5,
          });
          s.play(...ofBranch.map((line) => m.Create(line)), { runTime: 0.5 });
          s.play(m.FadeIn(kept.branch, { scale: 0.3 }), m.Create(toSun), m.Create(toBranch), { runTime: 0.5 });
          s.play(m.FadeIn(kept.root, { scale: 0.3 }), { runTime: 0.5 });
        },
      ),
      say`Each leaf is one thing, with its own outline and its own colours.`,
      show`a copy of the leaf of the Moon comes out of it to the right, larger; its colours go, its round outline draws itself in white, and then the colours of the Moon fill it again``90%`(
        (s) => {
          s.add(large);
          s.play(large.animate.scale(forward).moveTo(middle), { runTime: 0.8 });
          s.play(moonPicture.animate.setOpacity(0), { runTime: 0.5 });
          s.play(m.Create(ring), { runTime: 0.9 });
          s.play(moonPicture.animate.setOpacity(1), { runTime: 0.8 });
        },
      ),
      say`A branch holds the things that belong together.`,
      show`the copy goes back into its leaf; the branch and its three lines, to the orbit, the Earth and the Moon, become white``70%`(
        (s) => {
          s.play(m.FadeOut(ring), { runTime: 0.5 });
          s.play(large.animate.scale(1 / forward).moveTo(moonAt), { runTime: 0.7 });
          s.remove(large);
          s.play(kept.branch.animate.setFill(INK), ...ofBranch.map((line) => line.animate.setStroke(INK)), {
            runTime: 0.7,
          });
        },
      ),

      paragraph`a change of a branch is a change of everything on it.`({ sources: [MOBJECT] }),
      say`When a branch moves, everything on it moves too.`,
      show`the branch with its three leaves moves to the right and back, and in the panel the Earth, the Moon and the orbit move with it``90%`(
        (s) => {
          const before = toBranch?.copy();
          s.play(branch.animate.shift([step, 0]), m.Transform(toBranch, longer), thing.animate.shift([step, 0]), {
            runTime: 1,
          });
          s.play(branch.animate.shift([-step, 0]), m.Transform(toBranch, before), thing.animate.shift([-step, 0]), {
            runTime: 1,
          });
        },
      ),
      say`The Sun is not on this branch, so it stays.`,
      show`the white of the branch goes back to violet, and the line and the leaf of the Sun become white; the Sun in the panel stays at its place``50%`(
        (s) => {
          s.play(
            kept.branch.animate.setFill(ENGINE),
            ...ofBranch.map((line) => line.animate.setStroke(ENGINE)),
            toSun?.animate.setStroke(INK) ?? m.Wait(1),
            sun.submobjects[0]?.animate.setStroke(INK) ?? m.Wait(1),
          );
        },
      ),

      paragraph`the order of the leaves is the order of drawing.`({ sources: [MOBJECT, ANIM] }),
      say`The order of the leaves is the order of drawing, from the first to the last.`,
      show`the panel becomes empty; a white frame goes over the leaves from left to right, and at each leaf its thing comes out of it into the panel``100%`(
        (s) => {
          eye.moveTo(sun.getCenter());
          s.play(
            m.FadeOut(picture),
            toSun?.animate.setStroke(ENGINE) ?? m.Wait(1),
            sun.submobjects[0]?.animate.setStroke(ENGINE) ?? m.Wait(1),
            m.FadeIn(eye),
            { runTime: 0.6 },
          );
          leaves.forEach((leaf, i) => {
            const one = things[i] ?? shown;
            if (i > 0) s.play(eye.animate.moveTo(leaf.getCenter()), { runTime: 0.5 });
            s.play(comeOut(one, leaf), { runTime: 0.6 });
          });
        },
      ),
      say`The Moon comes last,`,
      say`so it covers a part of its orbit.`,
      show`the camera goes close to the panel; the Moon in it goes a little along its orbit and back, and the line of the orbit goes under it and comes out again``100%`(
        (s) => {
          s.play(s.camera.autoZoom(shown, { margin: 0.7 }), { runTime: 0.8 });
          s.play(goAround(shown, start, 0.7), { runTime: 1 });
          s.play(goAround(shown, start + 0.7, -0.7), { runTime: 1 });
        },
      ),
    ];
  },
});
