import { AulaChapter, m, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";
import { silence, sounds, speech } from "example-kit/chapter-video";
import { INK, WORDS, comeOut, panel, sentence, speaker, time } from "example-kit/request-video";

import { EXAMPLE, NEXT_STARTS } from "./example.ts";

const CH = "../../packages/aula-method/reference/chapters.md";
const NARR = "../../packages/aula-method/reference/narration.md";
const SENTENCE = "../../docs/adr/59-speech-is-one-sentence.md";
const G2P = "../../crates/aula-voice-g2p/src/lib.rs";
const TTS = "../../crates/aula-voice-tts/src/model.rs";
const ALIGN = "../../crates/aula-narration/src/align.rs";
const RULES = "../../packages/aula-method/RULES.md";

/** The frames of the sentence, 12.5 ms each. */
const FRAMES = EXAMPLE.seconds / 0.0125;

export default AulaChapter({
  id: "words-become-times",
  heading: say`Words become times`,
  metaphor:
    "the speech: a row of green bars that grows from the sounds of the words, with a white mark where each word starts.",
  ambientMotion: "drift",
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
    // The focus: the place of the word and its tiles. It is not on the stage, and stays the same while the tiles change.
    const near = m.Rectangle({ width: 6, height: 3 }).moveTo([0.4, 0.1]);
    // The width of one frame of sound. A tile leaves the space between two tiles free.
    const frame = 0.16;
    const wide = (frames: number) => frames * frame - 0.08;
    // The three tiles after the voice gave a length to the first one, to two of them, and to all.
    const measured = [1, 2, 3].map((n) =>
      sounds(
        EXAMPLE.moon.signs,
        EXAMPLE.moon.frames.map((frames, i) => (i < n ? wide(frames) : 1.2)),
        1,
      ).moveTo([0, -0.6]),
    );
    // The sum: the sounds of "The" from the start of the sentence, and then "Moon".
    const zero = -3;
    const add = (frames: readonly number[]) => frames.reduce((sum, n) => sum + n, 0) * frame;
    const starts = zero + add(EXAMPLE.the.frames);
    const ends = starts + add(EXAMPLE.moon.frames);
    const before = sounds(EXAMPLE.the.signs, EXAMPLE.the.frames.map(wide), 1);
    before.moveTo([(zero + starts - 0.08) / 2, -0.6]);
    const under = -1.35;
    const parts = [
      m.Line([zero, under], [zero + EXAMPLE.the.frames[0] * frame, under]),
      m.Line([zero + EXAMPLE.the.frames[0] * frame, under], [starts, under]),
    ].map((part) => part.setStroke(INK, { width: 7 }));
    const from = m.Line([zero, under - 0.2], [zero, under + 0.2]).setStroke(INK, { width: 5 });
    const start = m.Line([starts, under - 0.3], [starts, under + 0.3]).setStroke(INK, { width: 7 });
    const width = 10.5;
    const said = speech(width, 1.1, EXAMPLE.starts);
    said.shift([0, -0.3 - said.voice.getCenter()[1]]);
    // The bars of each word.
    const barsOf = EXAMPLE.starts.map((share, i) =>
      m.VGroup(
        ...said.voice.submobjects.filter((bar) => {
          const at = bar.getCenter()[0] / width + 0.5;
          return at >= share && at < (EXAMPLE.starts[i + 1] ?? 1);
        }),
      ),
    );
    const lettersOf = letters.map((some) => m.VGroup(...some));
    // Two sentences: the scale of the time is the same in the bars and in the gap.
    const half = 4.8;
    const second = (1 / EXAMPLE.seconds) * half;
    const smaller = speech(half, 0.9, EXAMPLE.starts);
    smaller.shift([-6.5 + half / 2, 0.3 - smaller.voice.getCenter()[1]]);
    const next = speech(4.6, 0.9, NEXT_STARTS);
    next.shift([-6.5 + half + second + 2.3 + 0.7, 0.3 - next.voice.getCenter()[1]]);
    const now = time(1.3).moveTo([-6.5, 0.3]);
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
      show`the focus comes on the word, and the sentence above it is blurred; three teal tiles of the same width come out of the word, one after the other, with the signs of its sounds``80%`(
        (s) => {
          s.play(
            s.camera.autoFocus(near),
            m.LaggedStart(...equal.submobjects.map((tile) => comeOut(tile, word)), { lagRatio: 0.6 }),
          );
        },
      ),

      paragraph`the voice gives each sound a length, and the lengths together give the start of each word.`({
        sources: [TTS, ALIGN, NARR],
      }),
      say`Then the voice gives each sound its own length.`,
      show`the three tiles change one after the other to the width of the length that the voice gives them, and the tiles at the right move to make room``80%`(
        (s) => {
          for (const row of measured)
            s.play(...equal.submobjects.map((tile, i) => m.Transform(tile, row.submobjects[i])), { runTime: 0.6 });
        },
      ),
      say`aula adds up the lengths of all the sounds before a word.`,
      show`the focus goes back; the large word fades out, and only The and Moon stay bright in the sentence; the tiles of Moon move to the right; the two sounds of The come out of that word, one after the other, and stand before them; a white line under them grows by the length of each sound and stops at the start of Moon, where a white mark comes down``100%`(
        (s) => {
          s.play(
            m.Restore(s.camera.focus),
            m.FadeOut(word),
            equal.animate.moveTo([(starts + ends - 0.08) / 2, -0.6]),
            ...lettersOf.slice(2).map((some) => some.animate.setOpacity(0.3)),
            { runTime: 0.6 },
          );
          s.play(m.FadeIn(from), comeOut(before.submobjects[0] ?? before, letters[0]?.[0] ?? line), { runTime: 0.5 });
          s.play(m.Create(parts[0] ?? from), { runTime: 0.3 });
          s.play(comeOut(before.submobjects[1] ?? before, letters[0]?.[2] ?? line), { runTime: 0.5 });
          s.play(m.Create(parts[1] ?? from), { runTime: 0.7 });
          s.play(m.FadeIn(start, { shift: [0, -0.5] }), { runTime: 0.4 });
          s.play(m.Wait(0.9));
        },
      ),
      say`The sum tells when that word starts in its sentence.`,
      show`the tiles and the white line shrink to the start of a row of green bars, the speech of the whole sentence, where the bars of Moon are bright and its white mark stands at their start; then each other word of the sentence becomes bright, with its bars, while its white mark comes down from it``100%`(
        (s) => {
          const at: m.Point = [-width / 2 + ((ends - zero) / frame / FRAMES) * (width / 2), -0.3];
          const scale = width / FRAMES / frame;
          barsOf.forEach((bars, i) => {
            if (i !== 1) bars.setOpacity(0.25);
          });
          const mark = said.ticks[1] ?? start;
          s.play(
            m.FadeOut(m.VGroup(before, equal, from, ...parts), { targetPosition: at, scale }),
            m.GrowFromPoint(said.voice, [-width / 2, -0.3]),
            m.ReplacementTransform(start, mark),
            lettersOf[0]?.animate.setOpacity(0.3) ?? m.Wait(1),
            { runTime: 1.4 },
          );
          s.play(
            m.LaggedStart(
              ...said.ticks.flatMap((tick, i) => {
                const [some, bars] = [lettersOf[i], barsOf[i]];
                if (i === 1 || some == null || bars == null) return [];
                return [
                  m.AnimationGroup(
                    some.animate.setOpacity(1),
                    bars.animate.setOpacity(1),
                    m.FadeIn(tick, { targetPosition: letters[i]?.[0] ?? line }),
                  ),
                ];
              }),
              { lagRatio: 0.6 },
            ),
            { runTime: 2.4 },
          );
        },
      ),

      paragraph`aula speaks each sentence alone and puts silence between two sentences, one second or more.`({
        sources: [SENTENCE, NARR, RULES],
      }),
      say`The voice speaks each sentence alone.`,
      show`the sentence fades out, and the bars with their ticks shrink and go to the left; the bars of a second sentence, with their own ticks, come in at the right``60%`(
        (s) => {
          s.play(m.FadeOut(line), { runTime: 0.5 });
          s.play(m.Transform(said, smaller), { runTime: 0.9 });
          s.play(m.FadeIn(next, { shift: [-0.8, 0] }), { runTime: 0.7 });
        },
      ),
      say`aula puts a second of silence or more between them, so the viewer has time to look.`,
      show`the second group moves until the gap between the two groups is one second wide, and a dashed green line fills the gap; a white line runs over the bars of the first sentence and then over the gap, at the speed of the voice``100%`(
        (s) => {
          s.play(next.animate.shift([-0.7, 0]), { runTime: 0.7 });
          s.play(m.Create(gap), { runTime: 0.6 });
          s.play(m.FadeIn(now), { runTime: 0.2 });
          s.play(now.animate({ rateFunc: m.linear }).moveTo([-6.5 + half + second, 0.3]), {
            runTime: EXAMPLE.seconds + 1,
          });
        },
      ),
    ];
  },
});
