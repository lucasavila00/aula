import { AulaChapter, m, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";
import { WORDS, comeOut, panel, sentence, speaker, voice } from "example-kit/request-video";

import { EXAMPLE, silence, sounds, speech } from "./assets.ts";

const CH = "../../packages/aula-method/reference/chapters.md";
const NARR = "../../packages/aula-method/reference/narration.md";
const SENTENCE = "../../docs/adr/59-speech-is-one-sentence.md";
const G2P = "../../crates/aula-voice-g2p/src/lib.rs";
const TTS = "../../crates/aula-voice-tts/src/model.rs";
const ALIGN = "../../crates/aula-voice-tts/src/align.rs";
const RULES = "../../packages/aula-method/RULES.md";

export default AulaChapter({
  id: "words-become-times",
  heading: say`Words become times`,
  metaphor:
    "the speech: a row of green bars that grows from the sounds of the words, with a white mark where each word starts.",
  camera: "drift",
  timeline: () => {
    const picture = panel(4.6).moveTo([0, 1.35]);
    const line = m.Text(EXAMPLE.text, { fontSize: 46, color: WORDS }).moveTo([0.3, -0.9]);
    // The letters of each word, with no spaces.
    const letters = EXAMPLE.text.split(" ").map((word, i, all) => {
      const from = all.slice(0, i).join("").length;
      return line.submobjects.slice(from, from + word.length);
    });
    const loud = speaker(1.1).moveTo([-5.3, -0.9]);
    const word = sentence("Moon", 76).moveTo([0, 0.9]);
    const equal = sounds(EXAMPLE.moon.signs, [1.2, 1.2, 1.2], 1).moveTo([0, -0.6]);
    const measured = sounds(
      EXAMPLE.moon.signs,
      EXAMPLE.moon.frames.map((n) => n * 0.16),
      1,
    ).moveTo([0, -0.6]);
    const width = 10.5;
    const said = speech(width, 1.1, EXAMPLE.starts);
    said.shift([0, -0.3 - said.voice.getCenter()[1]]);
    const from = -width / 2 + EXAMPLE.starts[1] * width;
    const to = -width / 2 + EXAMPLE.moon.end * width;
    // Two sentences: the scale of the time is the same in the bars and in the gap.
    const half = 4.8;
    const second = (1 / EXAMPLE.seconds) * half;
    const smaller = speech(half, 0.9, EXAMPLE.starts);
    smaller.shift([-6.5 + half / 2, 0.3 - smaller.voice.getCenter()[1]]);
    const next = voice(4.6, 0.9, true).moveTo([-6.5 + half + second + 2.3 + 0.7, 0.3]);
    const gap = silence(second - 0.3).moveTo([-6.5 + half + second / 2, 0.3]);

    return [
      paragraph`a picture can follow a word only when the time of the word is known.`({ sources: [CH, NARR] }),
      say`To move a picture with a word, aula must know when the word is spoken.`,
      show`the sentence The Moon goes around the Earth. fades in at the centre, and a finished panel fades in above it, with the Moon at rest``50%`(
        (s) => {
          s.play(m.FadeIn(line), m.FadeIn(picture));
        },
      ),
      say`That time comes from the voice.`,
      show`the panel fades out; a green speaker comes in at the left of the sentence``60%`((s) => {
        s.play(m.FadeOut(picture), { runTime: 0.5 });
        s.play(m.FadeIn(loud), { runTime: 0.6 });
      }),

      paragraph`the words are first written as sounds.`({ sources: [G2P, NARR] }),
      say`First, aula turns each word into its sounds.`,
      show`the speaker fades out; the sentence goes up, and the word Moon comes out of it and grows below it``60%`(
        (s) => {
          s.play(m.FadeOut(loud), line.animate.moveTo([0.3, 2.3]), { runTime: 0.7 });
          s.play(comeOut(word, letters[1]?.[1] ?? line), { runTime: 0.8 });
        },
      ),
      say`The word Moon has three.`,
      show`three teal tiles of the same width come out of the word, one after the other, with the signs of its sounds``80%`(
        (s) => {
          s.play(m.LaggedStart(...equal.submobjects.map((tile) => comeOut(tile, word)), { lagRatio: 0.6 }));
        },
      ),

      paragraph`the voice gives each sound a length, and the lengths together give the start of each word.`({
        sources: [TTS, ALIGN, NARR],
      }),
      say`Then the voice gives each sound its own length.`,
      show`each of the three tiles changes to the width of the length that the voice gives it, from left to right``70%`(
        (s) => {
          s.play(
            m.LaggedStart(...equal.submobjects.map((tile, i) => m.Transform(tile, measured.submobjects[i])), {
              lagRatio: 0.4,
            }),
          );
        },
      ),
      say`aula adds up the lengths of all the sounds before a word.`,
      show`the tiles shrink into their place in a row of green bars, which grows to the left and to the right into the speech of the whole sentence, below the words``70%`(
        (s) => {
          const at: m.Point = [(from + to) / 2, -0.3];
          s.play(m.FadeOut(word), { runTime: 0.4 });
          s.play(
            m.FadeOut(equal, { targetPosition: at, scale: (to - from) / equal.width }),
            m.GrowFromPoint(said.voice, at),
            { runTime: 1.6 },
          );
        },
      ),
      say`The sum tells when that word starts in its sentence.`,
      show`a white tick comes down from each word of the sentence to its start in the bars, from left to right``90%`(
        (s) => {
          s.play(
            m.LaggedStart(...said.ticks.map((tick, i) => m.FadeIn(tick, { targetPosition: letters[i]?.[0] ?? line })), {
              lagRatio: 0.5,
            }),
          );
        },
      ),

      paragraph`aula speaks each sentence alone and puts silence between two sentences, one second or more.`({
        sources: [SENTENCE, NARR, RULES],
      }),
      say`The voice speaks each sentence alone.`,
      show`the sentence fades out, and the bars with their ticks shrink and go to the left; the bars of a second sentence come in at the right``60%`(
        (s) => {
          s.play(m.FadeOut(line), { runTime: 0.5 });
          s.play(m.Transform(said, smaller), { runTime: 0.9 });
          s.play(m.FadeIn(next, { shift: [-0.8, 0] }), { runTime: 0.7 });
        },
      ),
      say`aula puts a second of silence or more between them, so the viewer has time to look.`,
      show`the second group moves until the gap between the two groups is one second wide, and a dashed green line fills the gap``50%`(
        (s) => {
          s.play(next.animate.shift([-0.7, 0]), { runTime: 0.7 });
          s.play(m.Create(gap), { runTime: 0.8 });
        },
      ),
    ];
  },
});
