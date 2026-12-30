// The picture of all objects of the video, in each state and at the smallest size of the plan. The comment of an import
// says what the object means, and its largest and smallest height in units.
//
// White is an actor, a mark or a sketch. Teal is the words of the script. Amber is code. Green is sound. Red, always with
// a cross, is a finding. Grey is structure. The Sun, the Earth and the Moon have their own colours.
//
//   cd projects/en
//   pnpm aula draw /tmp/objects.png < ../../examples/example-kit/request-video/asset-examples.ts
import { AulaDrawing, m } from "@beff/aula";

import {
  // What a person or an agent asks. The thing that it asks about is in it. 2 to 0.8.
  bubble,
  // An amber tile with the sign </>. 1.4 to 0.5.
  code,
  // As a white sketch (not made yet), and in its colours (finished). 2.4 to 0.5, smaller only inside a panel.
  earth,
  // The video as the person watches it. Widths of its screen 6 to 1.6.
  laptop,
  // The check, and only that. It passes over the thing that an agent checks. 1.5 to 0.55.
  magnifier,
  // A white disc with a tick when a check passed, a red disc with a cross at a finding. 0.7 to 0.4.
  mark,
  // A sketch or finished, as the Earth. The Sun is at its left, so its left half is lit. With its right half lit it is the
  // mistake that a check finds. 2.4 to 0.5, smaller only inside a panel.
  moon,
  // A source, with a picture of the half-lit Moon and lines of text. 4.6 to 0.8.
  page,
  // One picture of the Moon video, in a 16:9 frame: a sketch (what the note describes), or finished. Widths 7 to 1.4.
  panel,
  // A smiling person. 2.6 to 0.8.
  person,
  // A clipboard with a sketch of the Sun, the Earth and the Moon. 4.4 to 0.9.
  plan,
  // The agent, with one antenna. The reviewer is a second one. 2.6 to 0.8.
  robot,
  // One real sentence of the script, in teal.
  sentence,
  // The start of the voice: the bars come out of it.
  speaker,
  // The page, the plan, the three finished things, the storyboard and the finished panel, joined by grey arrows. Their
  // names are on the screen.
  steps,
  // A sketch panel with its words under it. Widths 4.6 to 1.4.
  storyboard,
  // A sketch or finished, as the Earth. It is orange for the change that the person asks for. 2.4 to 0.5, smaller only
  // inside a panel.
  sun,
  // A thin white line that runs over the voice from left to right.
  time,
  // A row of green bars (sound), or, for each sentence, a flat green line with two ends (the time that aula predicts, with
  // no sound). Widths 9 to 1.6, with the speaker.
  voice,
  // The words of the script, as teal dashes.
  words,
} from "example-kit/request-video";

const row = (y: number, ...items: m.Mobject[]) =>
  m
    .VGroup(...items)
    .arrange(m.RIGHT, { buff: 0.35 })
    .moveTo([0, y]);

export default AulaDrawing(() =>
  m.VGroup(
    row(3, person(1.6), bubble(moon(0.8)), robot(1.6), magnifier(1.1), page(1.6), plan(1.7), laptop(2.6)),
    row(
      1.25,
      sun(1),
      sun(1, "orange"),
      earth(1),
      moon(0.8),
      moon(0.8, "wrong"),
      sun(1, "sketch"),
      earth(1, "sketch"),
      moon(0.8, "sketch"),
      storyboard(1.8),
      panel(1.8),
    ),
    row(
      -0.25,
      code(0.8),
      speaker(0.8),
      m.VGroup(voice(2, 0.8, true), time(1.1)),
      voice(2, 0.8, false),
      sentence("The Moon goes around the Earth.", 28),
    ),
    row(
      -1.4,
      person(0.8),
      robot(0.8),
      magnifier(0.55),
      page(0.8),
      plan(0.9),
      bubble(moon(0.4), "right"),
      mark(true, 0.4),
      mark(false, 0.4),
      code(0.5),
      laptop(1.6),
      words(1.4),
    ),
    steps(["Sources", "Plan", "Objects", "Script", "Animation"]).scale(0.75).moveTo([0, -3]),
  ),
);
